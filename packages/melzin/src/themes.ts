// The themes stories show in, found in the CSS the preview file loads, the way htmlboard finds them
// in a page's stylesheets: the values its rules give the theme's attribute on <html>
// (`[data-theme="dark"]`, or for `class`, the classes of `html` or `:root`), and light and dark when
// it follows the system's mode (prefers-color-scheme, light-dark(), color-scheme: light dark). Light
// and dark come together: CSS that only says how dark looks is light without it.
//
// The server reads that CSS through Vite, compiled as the frames get it (Sass, PostCSS, Tailwind…),
// so it knows every design before a frame loads. The catalog lists the same stylesheets
// (stylesheetsOf), and reads their files as they're written.

import { isCSSRequest, normalizePath, type DevEnvironment } from 'vite'

/** The system's own modes: a theme with one of these names shows in it (its frame's color-scheme). */
export const SCHEMES: readonly string[] = ['light', 'dark']

/** The preview's modules read at most, looking for its CSS: its own and the ones they import. */
const MAX_MODULES = 200

export interface CssThemes {
  /** The themes its rules name, as found. */
  values: string[]
  /** It follows the system's mode. */
  scheme: boolean
}

/** The themes in a stylesheet's text, for an attribute on <html> (or `class`), as htmlboard reads a page's. */
export function themesInCss(css: string, attribute: string): CssThemes {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const values: string[] = []
  const selector =
    attribute === 'class'
      ? /(?:^|[\s,>+~(])(?:html|:root)((?:\.[\w-]+)+)/g
      : new RegExp(`\\[\\s*${escapeRegExp(attribute)}\\s*[~|^$*]?=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s\\]]+))`, 'gi')
  for (const match of text.matchAll(selector)) {
    if (attribute === 'class') values.push(...match[1]!.split('.').filter(Boolean))
    else values.push(match[1] ?? match[2] ?? match[3] ?? '')
  }
  const scheme = /prefers-color-scheme/i.test(text) || /light-dark\(|color-scheme\s*:\s*(?:light\s+dark|dark\s+light)/i.test(text)
  return { values: values.map((value) => value.trim()).filter((value) => /^\S+$/.test(value)), scheme }
}

/** The themes in the order their rows show: light, dark, then the others as found. Light and dark come together. */
export function inOrder(values: Iterable<string>, scheme = false): string[] {
  const unique = [...new Set(values)]
  const paired = scheme || unique.some((value) => SCHEMES.includes(value))
  return [...(paired ? SCHEMES : []), ...unique.filter((value) => !SCHEMES.includes(value))]
}

export interface FoundThemes {
  /** In order (see inOrder). None: the CSS has no themes. */
  values: string[]
  /** The stylesheets they were found in, absolute. */
  sources: string[]
  /** Every file read for them: a change to one can change them. */
  files: Set<string>
  /** What couldn't be read, if anything. */
  problem?: string
}

/**
 * The themes in the CSS the preview file loads: the stylesheets it imports, and the ones the project's
 * modules it imports do, through Vite's client environment. `preview` is its URL on the server.
 */
export async function findThemes(environment: DevEnvironment, preview: string, attribute: string): Promise<FoundThemes> {
  const values: string[] = []
  let scheme = false
  const sources: string[] = []
  const loaded = await stylesheetsOf(environment, preview)
  for (const stylesheet of loaded.stylesheets) {
    if (stylesheet.code === null) continue
    const found = themesInCss(stylesheet.code, attribute)
    if (found.values.length > 0 || found.scheme) sources.push(stylesheet.file ?? stylesheet.url)
    values.push(...found.values)
    scheme ||= found.scheme
  }
  const found: FoundThemes = { values: inOrder(values, scheme), sources, files: loaded.files }
  if (loaded.problems.length > 0) found.problem = loaded.problems.join('; ')
  return found
}

export interface LoadedStylesheet {
  /** Its URL on the server. */
  url: string
  /** Its file, absolute, when it has one. */
  file?: string
  /** Its CSS as a frame gets it: compiled (Sass, PostCSS, Tailwind…), its @imports inlined; null when Vite has none. */
  code: string | null
  /** The files it @imports, absolute, in order. */
  imports: string[]
}

export interface PreviewStylesheets {
  /** In the order they're found: the preview's own first. */
  stylesheets: LoadedStylesheet[]
  /** Every file read for them: a change to one can change them. */
  files: Set<string>
  /** What couldn't be read, a line each. */
  problems: string[]
}

/**
 * The stylesheets the preview file loads: the ones it imports, and the ones the project's modules it
 * imports do (not a package's modules), through Vite's client environment, as the frames get them.
 * `preview` is its URL on the server.
 */
export async function stylesheetsOf(environment: DevEnvironment, preview: string): Promise<PreviewStylesheets> {
  const stylesheets: LoadedStylesheet[] = []
  const files = new Set<string>()
  const problems: string[] = []
  const seen = new Set<string>()
  // Each module with its file, as the module that imports it knows it
  const queue: { url: string; file?: string }[] = [{ url: preview }]
  while (queue.length > 0 && seen.size < MAX_MODULES) {
    const { url, file } = queue.shift()!
    if (seen.has(url)) continue
    seen.add(url)
    try {
      if (isCSSRequest(url)) {
        // ?direct: the stylesheet itself, as a <link> gets it, rather than the module that adds it
        const result = await environment.transformRequest(direct(url))
        const module = await environment.moduleGraph.getModuleByUrl(direct(url))
        if (module?.file) files.add(module.file)
        const imports = [...(module?.importedModules ?? [])].flatMap((imported) => (imported.file ? [imported.file] : []))
        for (const file of imports) files.add(file)
        stylesheets.push({ url, ...(module?.file ? { file: module.file } : {}), code: result?.code ?? null, imports })
        continue
      }
      await environment.transformRequest(url) // so the modules it imports are known
      const module = await environment.moduleGraph.getModuleByUrl(url)
      if (module?.file) files.add(module.file)
      for (const imported of module?.importedModules ?? []) {
        const next = { url: imported.url, ...(imported.file ? { file: imported.file } : {}) }
        if (isCSSRequest(imported.url)) queue.push(next)
        else if (imported.file && !normalizePath(imported.file).includes('/node_modules/')) queue.push(next)
      }
    } catch (error) {
      problems.push(`${url}: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`)
      // A stylesheet Vite can't compile is still one the preview loads: with no code, it's read as
      // written, and a change to it is watched for
      if (isCSSRequest(url)) {
        if (file !== undefined) files.add(file)
        stylesheets.push({ url, ...(file === undefined ? {} : { file }), code: null, imports: [] })
      }
    }
  }
  return { stylesheets, files, problems }
}

/** A stylesheet's URL with `direct` first in its query, as Vite asks for the stylesheet of a <link>. */
function direct(url: string): string {
  const at = url.indexOf('?')
  return at < 0 ? `${url}?direct` : `${url.slice(0, at)}?direct&${url.slice(at + 1)}`
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

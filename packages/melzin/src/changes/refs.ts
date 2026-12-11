// What a stylesheet and an HTML page name, read from their text, for what a change touches (build.ts):
// a stylesheet's @import, @use, @forward, url(), and a CSS module's composes and @value, a page's
// scripts, stylesheets, images and styles, and the files each name can be. They're read from the text rather than compiled, so the files that a
// deleted stylesheet named still count, and loosely: a name read that isn't one, or a file that can't be
// the one named, only makes a change touch a few designs more. Pure.

import { dirname, join } from 'node:path/posix'

/** A file a stylesheet names, as written, and how it loads it. */
export interface CssRef {
  specifier: string
  /** As a stylesheet (@import, @use, @forward, composes and @value), as a script (Tailwind's @config and @plugin), or as itself (url()). */
  kind: 'style' | 'script' | 'file'
}

/** Vite's import aliases: `$lib` for src/lib, and Meteor's /imports/. */
export type Aliases = readonly { find: string | RegExp; replacement: string }[]

/** What a name in a stylesheet or a page is found from: the project's root, absolute, and the aliases. */
export interface Places {
  root: string
  aliases: Aliases
}

/** The rules that load other files: Sass's @use and @forward, Stylus's @require, Tailwind's @reference, @config and @plugin. */
const AT_RULE = /@(import|use|forward|require|reference|config|plugin)\b([^;{}]*)/g
const QUOTED = /"([^"]*)"|'([^']*)'/g
/** A CSS module's classes and values from another: `composes: base from './base.module.css'`, `@value brand from './colors.module.css'`. */
const MODULE_FROM = /(?:\bcomposes\s*:|@value\b)[^;{}]*?\bfrom\s+(?:"([^"]*)"|'([^']*)')/g
const URL_FUNCTION = /\burl\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/g
/** The strings in image-set(), which are files as url()'s are. */
const IMAGE_SET = /image-set\(([^;{}]*)\)/g

/** The files a stylesheet names, in its order. */
export function cssRefs(text: string): CssRef[] {
  const found: CssRef[] = []
  for (const [, rule, params = ''] of text.matchAll(AT_RULE)) {
    const kind = rule === 'config' || rule === 'plugin' ? 'script' : 'style'
    for (const [, double, single] of params.matchAll(QUOTED)) found.push({ specifier: double ?? single ?? '', kind })
  }
  for (const [, double, single] of text.matchAll(MODULE_FROM)) found.push({ specifier: double ?? single ?? '', kind: 'style' })
  for (const [, double, single, bare] of text.matchAll(URL_FUNCTION)) found.push({ specifier: double ?? single ?? bare ?? '', kind: 'file' })
  for (const [, inside = ''] of text.matchAll(IMAGE_SET)) {
    // Not an image's type("image/avif")
    for (const [, double, single] of inside.replace(/\btype\([^)]*\)/g, '').matchAll(QUOTED)) found.push({ specifier: double ?? single ?? '', kind: 'file' })
  }
  return found.filter((ref) => isFileName(ref.specifier))
}

/** The extensions a stylesheet's @import can leave out, by its language. */
const STYLE_EXTENSIONS: Record<string, readonly string[]> = {
  scss: ['.scss', '.sass', '.css'],
  sass: ['.scss', '.sass', '.css'],
  less: ['.less', '.css'],
  styl: ['.styl', '.css'],
  stylus: ['.styl', '.css'],
}
const SCRIPT_EXTENSIONS = ['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts']

/**
 * The files, absolute, that a name in a stylesheet can be: one in `from`, the file it's written in (a
 * stylesheet, a component or a page). `lang`: the stylesheet's language. An @import can leave out the
 * extension, Sass's the _ of a partial, and either can name a folder's index: each of those counts.
 */
export function cssFiles({ specifier, kind }: CssRef, from: string, lang: string, places: Places): string[] {
  const path = fileAt(specifier, from, places)
  if (path === undefined) return []
  if (kind === 'file') return [path]
  const named = path.slice(path.lastIndexOf('/') + 1)
  const partial = `${dirname(path)}/_${named}`
  if (/\.[^.]+$/.test(named)) return [path, partial]
  const extensions = kind === 'script' ? SCRIPT_EXTENSIONS : (STYLE_EXTENSIONS[lang] ?? ['.css'])
  return [path, ...extensions.flatMap((extension) => [path + extension, partial + extension, `${path}/index${extension}`, `${path}/_index${extension}`])]
}

/** What an HTML page names: the files its elements load, its own scripts' code, and what its styles name. */
export interface PageRefs {
  /** The addresses of its scripts, stylesheets, images, media and frames, as written. */
  addresses: string[]
  /** The code of its scripts that are written in it. */
  scripts: string[]
  /** What its <style> blocks and style attributes name. */
  css: CssRef[]
}

/** The elements that load a file, and their attributes that name it. */
const LOADING_TAG = /<(?:script|link|img|source|video|audio|track|iframe|embed|object|input|image|use)\b[^>]*>/gi
const ADDRESS = /\s(src|href|srcset|poster|data|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi
const SCRIPT = /<script\b([^>]*)>([^]*?)<\/script\s*>/gi
/** The types of a <script> whose code runs. */
const SCRIPT_TYPES = new Set(['', 'module', 'text/javascript', 'application/javascript'])

export function pageRefs(html: string): PageRefs {
  const addresses: string[] = []
  for (const [tag] of html.matchAll(LOADING_TAG)) {
    for (const [, name, double, single, bare] of tag.matchAll(ADDRESS)) {
      const value = double ?? single ?? bare ?? ''
      // A srcset lists its images, each with its size
      const values = name!.toLowerCase() === 'srcset' ? value.split(',').map((each) => each.trim().split(/\s+/)[0] ?? '') : [value]
      addresses.push(...values.filter(isFileName))
    }
  }
  const scripts: string[] = []
  for (const [, attributes = '', code = ''] of html.matchAll(SCRIPT)) {
    const type = /\btype\s*=\s*["']?([^"'\s>]*)/i.exec(attributes)?.[1]?.toLowerCase() ?? ''
    if (!/\bsrc\s*=/i.test(attributes) && SCRIPT_TYPES.has(type) && code.trim() !== '') scripts.push(code)
  }
  return { addresses, scripts, css: cssRefs(html) }
}

/**
 * The file a name leads to, absolute: through an alias, from the root for '/…', or else from the file
 * it's written in, as a stylesheet's names and a page's addresses are. A pattern's too, like
 * './icons/*.svg'. Undefined when an alias leads to a package.
 */
export function placeOf(name: string, from: string, { root, aliases }: Places): string | undefined {
  for (const { find, replacement } of aliases) {
    if (typeof find === 'string' ? name === find || name.startsWith(`${find}/`) : find.test(name)) {
      const replaced = typeof find === 'string' ? replacement + name.slice(find.length) : name.replace(find, replacement)
      return replaced.startsWith('/') || /^[a-zA-Z]:\//.test(replaced) ? join(replaced) : undefined
    }
  }
  return name.startsWith('/') ? join(root, name) : join(dirname(from), name)
}

/**
 * The file, absolute, at an address written in a file: a page's, a stylesheet's, or new URL()'s in a
 * module. A page's is from its own address, which is its path from the root. Without the address's query
 * and fragment, and decoded. Undefined for a package's, as webpack writes them (~).
 */
export function fileAt(specifier: string, from: string, places: Places): string | undefined {
  let name = specifier.replace(/[?#].*$/, '')
  try {
    name = decodeURI(name)
  } catch {}
  return name === '' || name.startsWith('~') ? undefined : placeOf(name, from, places)
}

/** Whether a name in a stylesheet or a page can be a file of the project's: not a URL elsewhere, an element's #id, data, or what's worked out when it runs. */
function isFileName(name: string): boolean {
  return name.trim() !== '' && !/^(?:[a-zA-Z][\w+.-]*:|\/\/|#)/.test(name) && !/[$@#]\{|var\(|^\$|^@[\w-]+$/.test(name)
}

/** JSON with comments and trailing commas, as tsconfig.json is written. Throws when it isn't JSON even so. */
export function parseJsonc(text: string): unknown {
  let json = ''
  for (let at = 0; at < text.length; at++) {
    const character = text[at]!
    if (character === '"') {
      const end = endOfString(text, at)
      json += text.slice(at, end)
      at = end - 1
    } else if (character === '/' && text[at + 1] === '/') {
      at = text.indexOf('\n', at) - 1
      if (at < 0) break
    } else if (character === '/' && text[at + 1] === '*') {
      const end = text.indexOf('*/', at + 2)
      if (end < 0) break
      at = end + 1
    } else json += character
  }
  return JSON.parse(json.replace(/,(\s*[}\]])/g, '$1'))
}

/** Where a JSON string that starts at `start` ends: just after its closing quote. */
function endOfString(text: string, start: number): number {
  for (let at = start + 1; at < text.length; at++) {
    if (text[at] === '\\') at++
    else if (text[at] === '"') return at + 1
  }
  return text.length
}

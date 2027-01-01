// The Vite plugins that have the files of a direction load what they name as they will once they're in their place, by the
// rules of direction-imports.ts: what their scripts import, as Vite asks where it is, and what their styles name, which
// the first plugin writes by where it is before anything else reads them, the Svelte plugin and its preprocessors too.
// The second does the same for the addresses in the scripts, once they're compiled to JavaScript. And this tells which
// modules to compile again, as a file comes to a direction or goes, and has Tailwind do so (stamp.ts).

import { extname, join } from 'node:path'
import { isCSSRequest, normalizePath, type EnvironmentModuleGraph, type EnvironmentModuleNode, type HotUpdateOptions, type Plugin, type ResolvedConfig } from 'vite'
import { addressesIn } from './analyzer/loads.ts'
import { addressesInDirection, importerIn, inPlaceOf, namedInTurn, outdatedBy, resolveInDirection, sourcesInDirection, stylesInDirection, type Importer, type NamedFile } from './direction-imports.ts'
import { pathIn } from './explore.ts'
import { stampIn, TAILWIND_LANGS, type Stamp } from './stamp.ts'

/** A stylesheet that a module imports as its text or its address, not to be compiled. */
const AS_DATA = /[?&](?:raw|url)\b/
const COMPONENT = /\.svelte$/
/** In the `custom` options of a look for an import, what says that it's one of several: what it doesn't find can be in the next place. */
export const LOOKS_ON = 'melzin-directions'

export interface DirectionPlugin {
  /** Comes before the app's own plugins, which would find the project's files. */
  plugin: Plugin
  /** Comes after them, which compile the scripts, and before Vite's own, which looks for what the addresses in them lead to. */
  addresses: Plugin
  /** The modules of a direction to compile again, as a file comes to it, goes or is saved, that Vite doesn't know of. */
  outdatedBy(change: Pick<HotUpdateOptions, 'type' | 'file'>, graph: EnvironmentModuleGraph): EnvironmentModuleNode[]
}

/** `roots`: the project's root, then the same with its links followed, when it has any, as Vite names the files it resolves. */
export function directionPlugin(roots: readonly string[]): DirectionPlugin {
  let config: ResolvedConfig
  let stamp: Stamp
  /**
   * The files that the styles of each component in a direction name, and those that they do in turn, by its id, as it
   * was last compiled, and whether they weren't the same the time before. Vite may know of none of them: a preprocessor
   * puts a stylesheet that they import in the component's own, and tells the Svelte plugin alone.
   */
  const components = new Map<string, { files: ReadonlySet<string>; areOthers: boolean }>()

  const stamped = (styles: string, { root, direction, path }: Importer) => stamp.importedBy(styles, join(root, pathIn(direction, path)))

  return {
    plugin: {
      name: 'melzin:directions',
      enforce: 'pre',
      configResolved(resolved) {
        config = resolved
        stamp = stampIn(resolved.cacheDir)
      },
      resolveId(id, importer, options) {
        const from = importer === undefined ? undefined : importerIn(importer, roots)
        if (from === undefined) return undefined
        const custom = { ...options.custom, [LOOKS_ON]: true }
        return resolveInDirection(id, from, (specifier, file) => this.resolve(specifier, file, { ...options, custom, skipSelf: true }))
      },
      transform: {
        order: 'pre',
        handler(code, id) {
          const isComponent = COMPONENT.test(id)
          if (!isComponent && (!isCSSRequest(id) || AS_DATA.test(id))) return undefined
          const from = importerIn(id, roots)
          if (from === undefined) return undefined
          const named: NamedFile[] = []
          const placed = (text: string, lang: string) => {
            const styles = stylesInDirection(text, from, config.resolve.alias, lang)
            named.push(...styles.files)
            // Tailwind's PostCSS plugin tells of the files it read the time before. Vite finds a url()'s by itself
            if (!isComponent) for (const { file, kind } of styles.files) if (kind !== 'file') this.addWatchFile(file)
            if (!TAILWIND_LANGS.has(lang)) return styles.text
            const isComponents = COMPONENT.test(from.path)
            const sourced = isComponents ? styles.text : sourcesInDirection(styles.text, from)
            // A component's own may have named some before a preprocessor put them in
            return styles.files.length > 0 || (isComponents && !isComponent) ? stamped(sourced, from) : sourced
          }
          const placedCode = isComponent ? withOwnStyles(code, placed) : placed(code, COMPONENT.test(from.path) ? 'css' : extname(from.path).slice(1))
          if (isComponent) {
            const files = namedInTurn(named, roots, config.resolve.alias)
            const before = components.get(id)?.files ?? files
            components.set(id, { files, areOthers: before.size !== files.size || [...files].some((file) => !before.has(file)) })
          }
          return placedCode === code ? undefined : { code: placedCode, map: null }
        },
      },
      watchChange(file, { event }) {
        if (event !== 'update' && importerIn(normalizePath(file), roots) !== undefined) stamp.renew()
      },
    },
    addresses: {
      name: 'melzin:direction-addresses',
      transform: {
        filter: { code: 'import.meta.url' },
        handler(code, id) {
          const from = importerIn(id, roots)
          if (from === undefined) return undefined
          let tree: unknown
          try {
            tree = this.parse(code)
          } catch {
            return undefined // Vite says what's wrong with it
          }
          const placed = addressesInDirection(code, addressesIn(tree), id.replace(/\?.*$/s, ''), from, config.resolve.alias)
          for (const file of placed.files) this.addWatchFile(file) // Vite does it for those that aren't a worker's
          return placed.code === code ? undefined : { code: placed.code, map: null }
        },
      },
    },
    outdatedBy(change, graph) {
      const isInPlace = change.type === 'update' ? undefined : inPlaceOf(change.file, roots)
      const isOutdated = ({ files, areOthers }: { files: ReadonlySet<string>; areOthers: boolean }) => (isInPlace === undefined ? areOthers && files.has(change.file) : [...files].some(isInPlace))
      // A component and its own styles are two modules of its file. Tailwind's compile makes one with no id for each file
      // that it reads, which the stylesheets of every page have among what they import
      const named = [...components].flatMap(([id, styles]) => (isOutdated(styles) ? [...(graph.getModulesByFile(id) ?? [])] : []))
      return [...new Set([...outdatedBy(change, roots, graph), ...named.filter((module) => module.id !== null)])]
    },
  }
}

/** What a component's text has that may hold a `<style>`: a comment, a script, the page's head, whose styles go from the page, and its own styles. */
const PARTS = /<!--[^]*?-->|<(script|svelte:head)\b[^]*?<\/\1\s*>|(<style(\s[^>]*)?>)([^]*?)(?=<\/style\s*>)/g

/** A component's text with its own styles, each by its language, as `written` has them. */
function withOwnStyles(source: string, written: (styles: string, lang: string) => string): string {
  return source.replace(PARTS, (part, _other, tag: string | undefined, attributes: string = '', styles: string = '') => {
    if (tag === undefined) return part
    const lang = /\blang\s*=\s*["']?([\w-]+)/.exec(attributes)?.[1] ?? 'css'
    return tag + written(styles, lang)
  })
}

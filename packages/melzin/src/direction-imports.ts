// What a file in a direction imports (directions.ts), found as it will be once the file is moved to its place: what
// the direction has there, else what the project has. Vite's `resolveId` asks, so the frames, the catalog, the
// rules and what a change touches all go by it.
//
// Two of the project's files load in a direction's frames as if they were in it too: the preview file, and the stories
// file that lends its stories to an alternative. A frame asks for them with the direction in their address (asIfIn), so
// what they import is the direction's where it has it, and nothing of the current version loads for it.
//
// What a project's file imports is the project's, also when a direction's file led to it: a direction changes the
// files it has and no other. To change a part that another file passes on, as an index.ts does, it needs that file too.
//
// What styles name, as an @import and a url() do, doesn't come to `resolveId`: Vite, Tailwind and the preprocessors
// find it by themselves, from the folder of the styles. So the names in a direction's styles are written anew before
// any of them reads the styles (stylesInDirection, for direction-plugin.ts), and what finds an @import of the
// stylesheets that those import is replaced (style-imports.ts). The same goes for a file that a script points to by its
// address, as new URL('./logo.svg', import.meta.url) does (addressesInDirection). An import.meta.glob finds the
// direction's files alone, by a pattern from the file, and the project's, by one from the root.

import { readFileSync, statSync } from 'node:fs'
import { dirname, extname, isAbsolute, join, relative } from 'node:path'
import { isCSSRequest, normalizePath, type EnvironmentModuleGraph, type EnvironmentModuleNode, type HotUpdateOptions } from 'vite'
import type { WrittenAddress } from './analyzer/loads.ts'
import { cssFiles, cssRefs, fileAt, type Aliases, type CssRef } from './changes/refs.ts'
import { pathIn, placeIn, type Place } from './explore.ts'
import { fromRoot } from './stories.ts'

/** What names the direction in the address of a project's file that loads as if it were in it. */
const AS_IF_IN = 'melzin-direction'

/**
 * The address of a project's file whose imports are found as if it were in a direction. It ends like the file's name:
 * Vite and the app's own plugins take one for a file of the kind that its end says, and v1.2, the direction's, says .2.
 */
export function asIfIn(direction: string, address: string): string {
  return `${address}?${AS_IF_IN}=${encodeURIComponent(direction)}&as${extname(address)}`
}

/** A file in a direction, or a project's one loaded as if it were, that imports others. */
export interface Importer extends Place {
  /** The project's root, as the file's id names it. */
  root: string
}

/** The file in a direction that a module's id names, from one of the roots; undefined for any other module. */
export function importerIn(id: string, roots: readonly string[]): Importer | undefined {
  const at = id.indexOf('?')
  const path = at < 0 ? id : id.slice(0, at)
  if (!isAbsolute(path)) return undefined
  for (const root of roots) {
    const file = fromRoot(root, path)
    if (file === undefined) continue
    const place = placeIn(file)
    if (place !== undefined) return { ...place, root }
    const direction = at < 0 ? null : new URLSearchParams(id.slice(at + 1)).get(AS_IF_IN)
    return direction === null ? undefined : { direction, path: file, root }
  }
  return undefined
}

/** What resolving an import gives: Vite's, of which this uses the id. */
interface Resolved {
  id: string
  external?: boolean | 'absolute' | 'relative' | undefined
}

/**
 * Resolves what a file in a direction imports. `resolve` does it as Vite and the project's plugins do, from
 * the file whose path it's given, and gives null for what isn't there.
 */
export async function resolveInDirection<T extends Resolved>(specifier: string, { root, direction, path }: Importer, resolve: (specifier: string, from: string) => Promise<T | null>): Promise<T | null> {
  const inDirection = join(root, pathIn(direction, path))
  const inPlace = join(root, path)
  if (/^\.\.?(?:\/|$)/.test(specifier)) return (await resolve(specifier, inDirection)) ?? resolve(specifier, inPlace)
  const named = pathNamed(specifier, root)
  // One already in a direction is what it says, as Svelte names the styles of a component there
  if (named !== undefined && placeIn(named) !== undefined) return resolve(specifier, inDirection)
  if (named !== undefined) return (await resolve(join(root, pathIn(direction, named)), inDirection)) ?? resolve(specifier, inPlace)

  // By a name of the project's, as a tsconfig.json's paths and a package.json's imports give, or a package
  const found = await resolve(specifier, inPlace)
  if (found === null) return resolve(specifier, inDirection) // or a file beside it that styles name without a ./
  if (found.external) return found
  const [, file = found.id, query = ''] = /^([^?]*)(\?.*)?$/s.exec(found.id) ?? []
  const projects = isAbsolute(file) ? fromRoot(root, file) : undefined
  // A package is the project's, also when the direction has a node_modules, as a git worktree can: a page can't have two Sveltes
  if (projects === undefined || /(?:^|\/)node_modules\//.test(projects)) return found
  const own = join(root, pathIn(direction, projects))
  return isFile(own) ? resolve(`${own}${query}`, inDirection) : found
}

/** The path from the root that a specifier names by itself: a file's, as an alias gives it, or an address, like `/src/app.css`. */
function pathNamed(specifier: string, root: string): string | undefined {
  if (!isAbsolute(specifier) || specifier.startsWith('/@')) return undefined // Vite's own, like /@fs/
  return fromRoot(root, specifier) ?? (specifier.startsWith('/') ? specifier.slice(1) : undefined)
}

/** Styles in a direction, with the files they name by where they are, and those files. */
export interface PlacedStyles {
  text: string
  files: NamedFile[]
}

/** A file that styles name, absolute, and how they load it: as a stylesheet, a script or itself. */
export interface NamedFile {
  file: string
  kind: CssRef['kind']
}

/**
 * The styles of a file in a direction, with each file they name by where it is: the direction's when it has it,
 * else the project's. `lang`: their language, which for a component's own isn't the file's extension.
 */
export function stylesInDirection(text: string, { root, direction, path }: Importer, aliases: Aliases, lang = extname(path).slice(1)): PlacedStyles {
  const folder = dirname(join(root, pathIn(direction, path)))
  const files: NamedFile[] = []
  let [styles, done] = ['', 0]
  for (const ref of cssRefs(text)) {
    // As if they were in their place: the path named, and those it can stand for, like one with its extension
    const candidates = cssFiles(ref, normalizePath(join(root, path)), lang, { root, aliases }).flatMap((file) => fromRoot(root, file) ?? [])
    const [named] = candidates
    if (named === undefined) continue
    const inDirection = (file: string) => pathIn(direction, file)
    const isThere = (file: string) => isFile(join(root, file))
    const own = candidates.map(inDirection).find(isThere)
    const found = own ?? candidates.find(isThere)
    if (found === undefined) continue // a package's, say
    files.push({ file: join(root, found), kind: ref.kind })
    const name = normalizePath(relative(folder, join(root, own === undefined ? named : inDirection(named))))
    const written = `${name.startsWith('.') ? '' : './'}${ref.kind === 'file' ? addressOf(name) : name}${/[?#].*$/s.exec(ref.specifier)?.[0] ?? ''}`
    const isQuoted = /["']/.test(text[ref.at - 1] ?? '')
    styles += text.slice(done, ref.at) + (isQuoted || !/[\s()'"]/.test(written) ? written : JSON.stringify(written))
    done = ref.at + ref.specifier.length
  }
  return { text: styles + text.slice(done), files }
}

/** The files that styles in a direction name, and those that its own stylesheets among them name in turn: what one of the project's names is the project's. */
export function namedInTurn(named: readonly NamedFile[], roots: readonly string[], aliases: Aliases): Set<string> {
  const files = new Set<string>()
  const follow = ({ file, kind }: NamedFile) => {
    if (files.has(file)) return
    files.add(file)
    const from = kind === 'style' ? importerIn(file, roots) : undefined
    if (from !== undefined) stylesInDirection(readFileSync(file, 'utf8'), from, aliases).files.forEach(follow)
  }
  named.forEach(follow)
  return files
}

/** Where a stylesheet has Tailwind look for classes: an @source, and the source() of its @import. Or a comment, which can have either. */
const SOURCE = /\/\*[^]*?\*\/|@source\s+(not\s+)?("[^"]*"|'[^']*')|(?<=\bsource\(\s*)("[^"]*"|'[^']*')/g

/**
 * A stylesheet of a direction's that has Tailwind look for classes where it says, in the direction and in the project,
 * as what the direction hasn't is the project's. The source() of its @import, of which there's one, names the
 * project's folder, as Tailwind fails when it isn't there, and an @source at the end each other place.
 */
export function sourcesInDirection(text: string, { root, direction, path }: Importer): string {
  const [folder, inPlace] = [join(root, pathIn(direction, path)), join(root, path)].map((file) => dirname(file)) as [string, string]
  const added: string[] = []
  const styles = text.replace(SOURCE, (rule: string, not = '', listed?: string, base?: string) => {
    const place = listed ?? base
    if (place === undefined) return rule
    const named = place.slice(1, -1)
    const inProject = JSON.stringify(normalizePath(relative(folder, join(inPlace, named))))
    added.push(`@source ${not}${listed === undefined ? base : inProject};`)
    return listed === undefined ? inProject : rule
  })
  if (added.length === 0) return styles
  // The last rule of a stylesheet may have no ; after it. A glob can have what looks like a comment
  const rules = text.replace(/\/\*[^]*?\*\/|"[^"]*"|'[^']*'/g, (part) => (part.startsWith('/') ? '' : '""')).trimEnd()
  return `${styles}${/[;}]$/.test(rules) ? '' : ';'}${added.join('')}`
}

/** A script with the files that it points to by where they are, and those files. */
export interface PlacedScript {
  code: string
  files: string[]
}

/**
 * A script of a direction's, or one loaded as if it were there, with each file that it points to by its address (new
 * URL('./logo.svg', import.meta.url)) by where it is: the direction's when it has it, else the project's. Vite finds it
 * then, and has the script load again as it's saved. `file`: the script's own, and `addresses`: those its code has.
 */
export function addressesInDirection(code: string, addresses: readonly WrittenAddress[], file: string, { root, direction, path }: Importer, aliases: Aliases): PlacedScript {
  const files: string[] = []
  let placed = code
  // From the last to the first, so the others stay where they're written
  for (const { address, start, end } of addresses.toSorted((a, b) => b.start - a.start)) {
    // One from the root is the project's, as in a page
    const named = address.startsWith('/') ? undefined : fileAt(address, normalizePath(join(root, path)), { root, aliases })
    const inProject = named === undefined ? undefined : fromRoot(root, named)
    const found = inProject === undefined ? undefined : [pathIn(direction, inProject), inProject].map((each) => join(root, each)).find(isFile)
    if (found === undefined) continue
    files.push(found)
    if (found === join(dirname(file), address)) continue
    const name = normalizePath(relative(dirname(file), found))
    const written = `${name.startsWith('.') ? name : `./${name}`}${/[?#].*$/s.exec(address)?.[0] ?? ''}`
    placed = placed.slice(0, start) + JSON.stringify(written) + placed.slice(end)
  }
  return { code: placed, files }
}

/** A path as a url() names it, also one without quotes, where quotes and parentheses would end it. */
function addressOf(path: string): string {
  return encodeURI(path).replace(/['()]/g, (character) => `%${character.charCodeAt(0).toString(16)}`)
}

/**
 * The modules of a direction to resolve the imports of again, as one of its files comes or goes: those that import
 * the project's file whose place a new one takes, or the one that's gone, for which the project's may stand in
 * again. Vite does it by itself only where an import led nowhere.
 */
export function outdatedBy({ type, file }: Pick<HotUpdateOptions, 'type' | 'file'>, roots: readonly string[], graph: Pick<EnvironmentModuleGraph, 'fileToModulesMap'>): EnvironmentModuleNode[] {
  const isInPlace = type === 'update' ? undefined : inPlaceOf(file, roots)
  if (isInPlace === undefined) return []
  const modules = [...graph.fileToModulesMap].flatMap(([path, modules]) => (isInPlace(path) ? [...modules] : []))
  const importers = new Set(modules.flatMap((module) => [...module.importers]))
  const direction = importerIn(file, roots)?.direction
  return [...importers].filter(({ id }) => id !== null && importerIn(id, roots)?.direction === direction)
}

/**
 * What tells the files that an import in a direction can lead to in place of `file`, which came to the direction or is
 * gone from it: the one at its place in the project, and, there or in a direction, any other that the import can name
 * as it does `file`. Undefined for a file in no direction.
 */
export function inPlaceOf(file: string, roots: readonly string[]): ((path: string) => boolean) | undefined {
  const own = importerIn(normalizePath(file), roots)
  if (own === undefined) return undefined
  const name = importedAs(own.path)
  const last = name.slice(Math.max(name.lastIndexOf('/'), name.indexOf(' ')) + 1)
  return (path) => {
    if (!path.includes(last)) return false // at once, as it's asked of every file that the pages have loaded
    const [from] = roots.flatMap((root) => fromRoot(root, path) ?? [])
    return from !== undefined && importedAs(placeIn(from)?.path ?? from) === name
  }
}

const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx|json)$/

/**
 * What an import can name a file by: `./icons` is icons.ts or icons/index.js, `./names.js` can be names.ts, and
 * `./tokens` _tokens.scss. A script and a stylesheet are only found in place of their kind, and any other file by its
 * whole name.
 */
function importedAs(path: string): string {
  const kind = SCRIPT.test(path) ? 'script' : isCSSRequest(path) ? 'stylesheet' : extname(path)
  const name = path.replace(/(?:\/_?index)?\.[^./]+$/, '')
  return `${kind} ${kind === 'stylesheet' ? name.replace(/(^|\/)_(?=[^/]*$)/, '$1') : name}`
}

function isFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() === true
}

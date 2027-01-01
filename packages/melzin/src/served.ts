// The addresses that Melzin's server has the project's files at, and the files that decide what's at one. Vite serves
// a file at its path from the root, and one of the public folder at its path from there.
//
// A page in a direction (explore.ts) loads its files by the paths between them, as the page it stands in for does:
// `css/site.css` is `explore/bold/pages/css/site.css`. Where the direction hasn't that file, the project's answers,
// so the page shows as it will once it's in its place. An address from the root, like `/site.css`, is the project's.
//
// A browser runs a module once for each address it has for it. Where a page names one by another address than the
// modules that import it have, it gets one that passes theirs on, so it runs once, as it does where the page is served
// on its own.

import { existsSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, sep } from 'node:path'
import { normalizePath, parseSync } from 'vite'
import { pathIn, placeIn } from './explore.ts'
import { fromRoot } from './stories.ts'

/** Where the files served are. */
export interface Folders {
  /** The project's root. */
  root: string
  /** Its public folder, if it has one. */
  publicDir: string | false
}

/** The address of a file: from the root when it's inside, through /@fs/ when it isn't. */
export function fileAddress(root: string, path: string): string {
  const from = relative(root, path)
  if (from !== '' && from !== '..' && !from.startsWith(`..${sep}`) && !isAbsolute(from)) return `/${from.split(sep).join('/')}`
  const absolute = normalizePath(path)
  return `/@fs${absolute.startsWith('/') ? '' : '/'}${absolute}`
}

/**
 * The addresses that pages load a file at: its own, from `/` too for one of the public folder, and the same in each
 * of the directions that hasn't one of its own there. As one `comes` to a direction, the project's too, where the
 * direction's modules had the one it takes the place of.
 */
export function addressesOf(path: string, { root, publicDir }: Folders, directions: Iterable<string>, comes = false): string[] {
  const own = fromRoot(root, path)
  const inPublic = publicDir === false ? undefined : fromRoot(publicDir, path)
  const addresses = [fileAddress(root, path), ...(inPublic === undefined ? [] : [`/${inPublic}`])]
  const standsInFor = own === undefined ? undefined : placeIn(own)?.path
  if (standsInFor !== undefined) return comes ? [...addresses, `/${standsInFor}`] : addresses
  const places = [own, inPublic].flatMap((place) => place ?? [])
  const inDirections = [...directions].flatMap((direction) => places.map((place) => pathIn(direction, place)))
  return [...addresses, ...inDirections.filter((file) => !isFile(join(root, file))).map((file) => `/${file}`)]
}

/** The address to answer a request with: at the place of a file that a direction hasn't, the project's, if it has it. */
export function answeredBy(url: string, folders: Folders): string {
  const [, path = '', query = ''] = /^\/([^?#]*)(.*)$/s.exec(url) ?? []
  const place = placeIn(path)
  if (place === undefined || !isDirection(place.direction, folders.root)) return url
  const isThere = (at: string) => [folders.root, folders.publicDir].some((folder) => folder !== false && isFile(fileAt(folder, at)))
  return !isThere(path) && isThere(place.path) ? `/${place.path}${query}` : url
}

/**
 * Whether a name in an address is a direction's. The public folder can have an explore/ of its own. And Vite writes a
 * name in an import as it is, where a bare % can't be read: the address stays then, and fails, rather than show the
 * project's file as the direction's.
 */
function isDirection(name: string, root: string): boolean {
  const folder = fileAt(root, pathIn(name, ''))
  return folder !== undefined && existsSync(folder)
}

/**
 * An address as Vite writes it in the modules that import what's there, with the files' names as they are. Undefined
 * when it can't be read, or when a % is left in it, which a browser would take for the start of a character's code.
 */
export function asImported(url: string): string | undefined {
  try {
    const written = decodeURI(url)
    return written.includes('%') ? undefined : written
  } catch {
    return undefined
  }
}

/** Whether a script is a module by what's in it: a classic one has no import, export or import.meta. */
export function isModule(code: string): boolean {
  return parseSync('module.js', code).module.hasModuleSyntax
}

/**
 * A module that passes another on, with all that it exports, from the address that the modules importing it have: its
 * own, to which Vite adds the time it was last saved (`savedAt`, 0 when it wasn't). `code`: the other's, as `export *`
 * leaves out a default export.
 */
export function passedOn(address: string, savedAt: number, code: string): string {
  const from = JSON.stringify(savedAt === 0 ? address : address.replace(/\?|$/, (query) => `?t=${savedAt}${query && '&'}`))
  const exported = parseSync('module.js', code).module.staticExports.flatMap(({ entries }) => entries)
  const hasDefault = exported.some(({ exportName }) => exportName.kind === 'Default' || exportName.name === 'default')
  return `export * from ${from}\n${hasDefault ? `export { default } from ${from}\n` : ''}`
}

/**
 * The files that decide what a design's page loads at an address, by their paths from the root: the one it's served
 * from, and those that aren't there and would be served in its place. `path`: the address's, from the root;
 * `direction`: the one that the design is of, whose own files take the place of the project's. One that would come to
 * the public folder and hide a file at the root isn't told: every file has that one to wait for, and next to none
 * gets it.
 */
export function filesBehind(path: string, folders: Folders, direction?: string): string[] {
  const { root, publicDir } = folders
  const isThere = isFile(join(root, path))
  // Vite looks in the public folder first
  const inPublic = publicDir === false ? undefined : join(publicDir, path)
  const fromPublic = inPublic === undefined || (isThere && !isFile(inPublic)) ? undefined : normalizePath(relative(root, inPublic))
  const own = fromPublic === undefined ? [path] : [path, fromPublic]
  const place = placeIn(path)
  if (place !== undefined) return isThere || isFile(inPublic) ? own : [...own, ...filesBehind(place.path, folders)]
  return direction === undefined ? own : [...own, pathIn(direction, path)]
}

/** The file at a path as an address has it, encoded; undefined when it can't be one. */
function fileAt(folder: string, path: string): string | undefined {
  try {
    const file = decodeURIComponent(path)
    return fromRoot(folder, join(folder, file)) === undefined ? undefined : join(folder, file)
  } catch {
    return undefined
  }
}

function isFile(path: string | undefined): boolean {
  try {
    return path !== undefined && statSync(path, { throwIfNoEntry: false })?.isFile() === true
  } catch {
    return false // a path no file can have
  }
}

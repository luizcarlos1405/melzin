// Stylesheets that scan the project's files, as Tailwind does for the classes it builds. Vite compiles
// a stylesheet again when a file its last compile read changes. PostCSS tells it the folders a compile
// scanned too (a dir-dependency), but Vite keeps only the files that were in them then, so a file
// added later changes nothing until the stylesheet compiles again for another reason. The server
// compiles it again itself when such a file is added (server.ts).
//
// Here, which files added count. The server knows what a stylesheet's last compile read from Vite's
// module graph, where only those files are left of the folders it scanned: files of the kinds Tailwind
// scans, in folders at the top of the project, at its root, or outside it.

import { dirname, extname } from 'node:path/posix'

/**
 * The kinds of files Tailwind 4 scans for classes, as its scanner names them in the globs it gives
 * PostCSS, but stylesheets: a stylesheet added changes nothing until a module imports it, and that
 * module's change compiles what it changes.
 */
export const SCANNED_KINDS: ReadonlySet<string> = new Set(
  'aspx astro cjs cts eex erb gjs gts haml handlebars hbs heex html jade js json jsx liquid md mdx mjs mts mustache njk nunjucks php pug py razor rb rhtml rs slim svelte tpl ts tsx twig vue'
    .split(' ')
    .map((kind) => `.${kind}`),
)

/** Where a stylesheet's last compile read files of the kinds Tailwind scans: nowhere, when it scanned none. */
export interface Scan {
  /** The folders at the top of the project that hold files it read: '' for the root itself. */
  folders: Set<string>
  /** The folders outside the root that hold files it read, from the root like `../packages/ui`, none inside another. */
  outside: string[]
}

/**
 * Where a stylesheet's last compile read files of the kinds Tailwind scans, from its files: paths from
 * the root, with `/`, and `../` for one outside it. Files in node_modules don't count, as Tailwind
 * leaves them out and the server hears of no file added there, nor files in a folder that holds the
 * root: the server doesn't watch one, which can be as big as the home folder.
 */
export function scanOf(read: Iterable<string>): Scan {
  const folders = new Set<string>()
  const outside = new Set<string>()
  for (const path of read) {
    if (!SCANNED_KINDS.has(kindOf(path)) || path.split('/').includes('node_modules')) continue
    if (!path.startsWith('../')) folders.add(topFolder(path))
    else if (!dirname(path).split('/').every((part) => part === '..')) outside.add(dirname(path))
  }
  // A folder inside another adds nothing to it
  const all = [...outside].sort()
  return { folders, outside: all.filter((folder) => !all.some((other) => within(folder, other))) }
}

/**
 * Whether a file added, from the root, can change what a stylesheet compiles to: when Tailwind scans
 * its kind, and the last compile read files in the folder at the top of the project that holds it, or
 * at the root, as Tailwind does when it scans the whole project; outside the root, in a folder that
 * holds it.
 */
export function scansFile(scan: Scan, file: string): boolean {
  if (!SCANNED_KINDS.has(kindOf(file))) return false
  if (file.startsWith('../')) return isInside(scan.outside, file)
  return scan.folders.has(topFolder(file)) || scan.folders.has('')
}

/** Whether a path is in one of these folders, at any depth: both from the root. */
export function isInside(folders: Iterable<string>, path: string): boolean {
  return [...folders].some((folder) => within(path, folder))
}

/** A file's kind, by its extension in lower case: `.svelte`, or '' for a file with none. */
function kindOf(path: string): string {
  return extname(path).toLowerCase()
}

/** The folder at the top of the project that holds a file, from the root: '' for a file at the root. */
function topFolder(path: string): string {
  const slash = path.indexOf('/')
  return slash < 0 ? '' : path.slice(0, slash)
}

/** Whether a path is in a folder, at any depth. */
function within(path: string, folder: string): boolean {
  return path.startsWith(`${folder}/`)
}

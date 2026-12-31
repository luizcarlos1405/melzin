// The files that decide what Melzin's server has at an address. Vite serves a file at its path from the root, and
// one of the public folder at its path from there: /site.css can be public/site.css.

import { statSync } from 'node:fs'
import { join } from 'node:path'
import { fromRoot } from './stories.ts'

/** Where the files served are. */
export interface Folders {
  /** The project's root. */
  root: string
  /** Its public folder, if it has one. */
  publicDir: string | false
}

/**
 * The files that decide what's at an address, by their paths from the root: the one it's served from, and one that
 * isn't there and would be served in its place. `path`: the address's, from the root. A file at the root comes alone,
 * though one that comes to the public folder at the same address would take its place: every file has that one to wait
 * for, and next to none gets it.
 */
export function filesBehind(path: string, { root, publicDir }: Folders): string[] {
  const inPublic = publicDir === false ? undefined : join(publicDir, path)
  // Vite looks in the public folder first
  if (inPublic === undefined || (isFile(join(root, path)) && !isFile(inPublic))) return [path]
  const fromPublic = fromRoot(root, inPublic)
  return fromPublic === undefined ? [path] : [path, fromPublic]
}

function isFile(path: string): boolean {
  try {
    return statSync(path, { throwIfNoEntry: false })?.isFile() === true
  } catch {
    return false // a path no file can have
  }
}

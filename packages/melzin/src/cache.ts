// The folder that what Melzin makes for a project is kept in, between runs: Vite's cache, the pictures of
// the designs (canvas/server/pictures.ts) and the shots (commands/shot.ts).

import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { join } from 'node:path'

/**
 * A project's cache: node_modules/.cache/melzin. With a link for node_modules, as a git worktree can have
 * to its checkout's, that folder is another project's too, so this one's is a folder in it, named after its
 * root. In one folder, the two would write over each other's: Vite fills its cache again for another root,
 * and the frames of a canvas open on the first would load two copies of Svelte, and break.
 */
export function cacheFolder(root: string): string {
  const cache = join(root, 'node_modules', '.cache', 'melzin')
  let project: string
  let modules: string
  try {
    project = realpathSync(root)
    modules = realpathSync(join(root, 'node_modules'))
  } catch {
    return cache // no node_modules yet: one is made for the cache
  }
  if (modules === join(project, 'node_modules')) return cache
  return join(cache, 'roots', createHash('sha256').update(project).digest('hex').slice(0, 16))
}

// Paths in `explore/`, where `explore/<direction>/` holds alternatives to the project's files, each at the path
// from there that the file it stands in for has from the project's root (decisions 9 and 21). By the paths
// alone, as the story index (in Node) and the frames (in the browser) both go by them.

/** Where a file in a direction belongs. */
export interface Place {
  direction: string
  /** The path from the root of the file it stands in for, which may not be there. */
  path: string
}

/** The direction that a file is in, and its place there, by its path from the root; undefined for any other file. */
export function placeIn(file: string): Place | undefined {
  const [, direction, path] = /^explore\/([^/]+)\/(.+)$/.exec(file) ?? []
  return direction === undefined || path === undefined ? undefined : { direction, path }
}

/** The path from the root of what stands in for a file in a direction, which may not be there. */
export function pathIn(direction: string, path: string): string {
  return `explore/${direction}/${path}`
}

/**
 * Globs from the root, and the same from each direction's folder: a file is found there where the one it stands in for
 * would be. The ./ that a glob can start with would match nothing after a folder. And a path named whole, like
 * SvelteKit's `src/routes/(app)/[id]/+page.svelte`, is found as it's written, though with a wildcard before it its
 * brackets mean something else.
 */
export function inDirections(globs: readonly string[]): string[] {
  const inFolder = globs.map((glob) => glob.replace(/^(?:\.\/)+/, '')).flatMap((glob) => (isWhole(glob) ? [glob, glob.replace(/[()[\]]/g, '\\$&')] : [glob]))
  return [...globs, ...inFolder.map((glob) => pathIn('*', glob))]
}

/** Whether a glob can be a path named whole, with brackets in it: it has no other wildcard. */
function isWhole(glob: string): boolean {
  return /[()[\]]/.test(glob) && !/[*?{|]|[!+@]\(/.test(glob)
}

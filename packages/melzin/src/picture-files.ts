// The files that a design's picture is of, for the canvas to make it again once one of them changes: those that decide
// what its page has at each address it loaded (served.ts), and those that are in its styles, which no page asks for.
// Vite, or the Svelte plugin for a component's own styles, puts in a stylesheet the ones it @imports and the small
// images it names.
//
// The styles' text says which those are. Vite's module graph has what a stylesheet's compile read too: one named as a
// package's, or one that a preprocessor or a PostCSS plugin found by itself. But Tailwind's reads every file of the
// project for the classes in it, stylesheets and images too, and those don't count: any save would have every picture
// made again.

import { readFileSync, statSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'
import { isCSSRequest, normalizePath, type ViteDevServer } from 'vite'
import { cssFiles, cssRefs, type Aliases } from './changes/refs.ts'
import { importerIn, stylesInDirection } from './direction-imports.ts'
import { SCANNED_KINDS } from './scans.ts'
import { filesBehind, type Folders } from './served.ts'
import { STAMP } from './stamp.ts'
import { fromRoot } from './stories.ts'

/** What starts Vite's address of a file outside the root: the rest is its path. */
const OUTSIDE = '@fs/'
/** The files of Vite's own client, which it imports by their paths: a page with no others is of a story that has gone. */
const VITES_CLIENT = /\/vite\/dist\/client\//
/** The language of a component's styles, which says what a name in them can leave out. */
const STYLE_LANG = /<style\b[^>]*\slang=["']?(\w+)/

/**
 * The files that decide what a design's page has by an address it loaded, by their paths from the root, with `../` for
 * one outside it: none for an address of Vite's or Melzin's own, like /@vite/client. `path`: the address's, from the
 * root; `direction`: the one that the design is of.
 */
export function pictureFiles(path: string, direction: string | undefined, { config, realRoot }: { config: Folders; realRoot: string }, vite: ViteDevServer): string[] {
  if ((path.startsWith('@') && !path.startsWith(OUTSIDE)) || VITES_CLIENT.test(path)) return []
  // As Vite names it, with the root's links followed
  const file = normalizePath(path.startsWith(OUTSIDE) ? resolve('/', path.slice(OUTSIDE.length)) : join(realRoot, path))
  return withStyles(file, realRoot, vite).flatMap((each) => {
    const inside = fromRoot(realRoot, each)
    return inside === undefined ? [normalizePath(relative(config.root, each))] : filesBehind(inside, config, direction)
  })
}

/** A file, and those that are in its styles when it has some, at any depth. All absolute. */
function withStyles(file: string, root: string, vite: ViteDevServer): string[] {
  const styles = [...(vite.environments.client.moduleGraph.getModulesByFile(file) ?? [])].filter((module) => isCSSRequest(module.url))
  if (styles.length === 0) return [file]
  // Some read one that has nothing in it, and a new time as any file comes (stamp.ts)
  const read = styles.flatMap((module) => [...module.importedModules].flatMap((each) => each.file ?? [])).filter((each) => !each.endsWith(`/${STAMP}`))
  // Of what Tailwind read, a stylesheet outside the root is one that a package's name led to
  const scans = read.some((each) => SCANNED_KINDS.has(extname(each)))
  const files = new Set([file, ...read.filter((each) => !scans || (isCSSRequest(each) && fromRoot(root, each) === undefined))])
  for (const each of files) {
    // It grows while it's gone through
    if (each === file || isCSSRequest(each)) for (const named of filesNamed(each, root, vite.config.resolve.alias)) files.add(named)
  }
  return [...files]
}

/** The files that the styles in a file name, absolute: those that are there. */
function filesNamed(file: string, root: string, aliases: Aliases): string[] {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return [] // gone since
  }
  const from = importerIn(file, [root])
  const lang = STYLE_LANG.exec(text)?.[1] ?? extname(file).slice(1)
  const styles = from === undefined ? text : stylesInDirection(text, from, aliases, lang).text
  return cssRefs(styles).flatMap((ref) => cssFiles(ref, file, lang, { root, aliases })).filter(isFile)
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false // not there, or a path no file can have
  }
}

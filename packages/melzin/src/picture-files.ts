// The files that a design's picture is of, for the canvas to make it again once one of them changes: those that decide
// what its page has at each address it loaded (served.ts), and those that are in its styles, which no page asks for.
// Vite, or the Svelte plugin for a component's own styles, puts in a stylesheet the ones it @imports and the small
// images it names.
//
// The styles' text says which those are. Vite's module graph has what a stylesheet's compile read too: one named as a
// package's, or one that a preprocessor or a PostCSS plugin found by itself. But Tailwind's reads every file of the
// project for the classes in it, stylesheets and images too, and those don't count: any save would have every picture
// made again.
//
// And those that aren't there yet, as when an agent writes a view before its parts. A module or a stylesheet that
// imports one fails, so no page asks for the file, and the picture, which shows the error, waits for it.

import { readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { isCSSRequest, normalizePath, type Plugin, type ViteDevServer } from 'vite'
import { cssFiles, cssRefs, type Aliases } from './changes/refs.ts'
import { importerIn, stylesInDirection } from './direction-imports.ts'
import { LOOKS_ON } from './direction-plugin.ts'
import { placeIn } from './explore.ts'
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
/** A name that's a path, from the file that has it or from the root: any other can be a package's. */
const IS_PATH = /^\.{0,2}\//

export interface PictureFiles {
  /** Notes the files that modules import and that aren't there. It comes after every other plugin, so it hears of what none finds. */
  plugin: Plugin
  /**
   * The files that decide what a design's page has by an address it loaded, by their paths from the root, with `../` for
   * one outside it: none for an address of Vite's or Melzin's own, like /@vite/client. `path`: the address's, from the
   * root; `direction`: the one that the design is of.
   */
  of(path: string, direction: string | undefined): string[]
}

/** `realRoot`: the project's root with its links followed, as Vite names the files it resolves. */
export function pictureFiles({ config, realRoot }: { config: Folders; realRoot: string }, vite: () => ViteDevServer): PictureFiles {
  /** Where the files that each module imports and that weren't there could come, by the module's file. All absolute. */
  const missing = new Map<string, Set<string>>()
  /** What an import can leave out of a file's name. */
  let extensions: readonly string[]
  return {
    plugin: {
      name: 'melzin:missing',
      enforce: 'post',
      // From here, as an app's plugin may look for a file before there's a server
      configResolved({ resolve }) {
        extensions = resolve.extensions
      },
      resolveId(id, importer, { custom }) {
        // What a direction hasn't can be the project's, which is looked for next
        if (importer === undefined || custom?.[LOOKS_ON] === true) return
        const [name, from] = [withoutQuery(id), withoutQuery(importer)]
        if (!IS_PATH.test(name)) return
        // An alias gives the whole path, where an address is from the root
        const path = name.startsWith('/') && fromRoot(realRoot, name) === undefined ? join(realRoot, name) : resolve(dirname(from), name)
        missing.set(from, new Set([...(missing.get(from) ?? []), ...namedBy(normalizePath(path), extensions)]))
      },
    },
    of(path, direction) {
      if ((path.startsWith('@') && !path.startsWith(OUTSIDE)) || VITES_CLIENT.test(path)) return []
      // As Vite names it
      const file = normalizePath(path.startsWith(OUTSIDE) ? resolve('/', path.slice(OUTSIDE.length)) : join(realRoot, path))
      // A page in a direction can have asked for the project's at a place of the direction's, where it answers (served.ts)
      const asked = new Set([file, normalizePath(join(realRoot, placeIn(path)?.path ?? path))])
      return [...withStyles(file, realRoot, vite()), ...[...asked].flatMap((each) => [...(missing.get(each) ?? [])])].flatMap((each) => {
        const inside = fromRoot(realRoot, each)
        return inside === undefined ? [normalizePath(relative(config.root, each))] : filesBehind(inside, config, direction)
      })
    },
  }
}

const withoutQuery = (id: string) => id.replace(/\?.*$/s, '')

/** The files that an import can name by a path, as Vite looks for them: itself, with an extension, a folder's index, and a .ts by its .js. */
function namedBy(path: string, extensions: readonly string[]): string[] {
  return [path, path.replace(/\.([cm]?)js(x?)$/, '.$1ts$2'), ...extensions.flatMap((extension) => [`${path}${extension}`, `${path}/index${extension}`])]
}

/** A file, and those that are in its styles when it has some, at any depth. All absolute. */
function withStyles(file: string, root: string, vite: ViteDevServer): string[] {
  const styles = [...(vite.environments.client.moduleGraph.getModulesByFile(file) ?? [])].filter((module) => isCSSRequest(module.url))
  // A component that failed for want of a stylesheet that its own styles name has none there
  if (styles.length === 0 && !file.endsWith('.svelte')) return [file]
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

/** The files that the styles in a file name, absolute: those that are there, and where one that isn't could come. */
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
  return cssRefs(styles).flatMap((ref) => {
    const named = cssFiles(ref, file, lang, { root, aliases })
    const found = named.filter(isFile)
    return found.length > 0 || !IS_PATH.test(ref.specifier) ? found : named
  })
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false // not there, or a path no file can have
  }
}

// The `on…` props each story file's frames leave out when a story doesn't set them, where they give any
// other a logger (analyzer/types.ts' leftOut). The frames' module names them, since a frame knows nothing
// more of its view. They're read from the view's file as Vite asks for the module, and from the files that its
// props' types come from, which can say that one like `online` is no callback. And they're read again as one of
// those is saved: Vite writes a module anew when it changed itself, not when one it imports did.

import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { normalizePath, type HotUpdateOptions, type ViteDevServer } from 'vite'
import { analyzeView } from './analyzer/index.ts'
import { isData } from './analyzer/shape.ts'
import { CALLBACK_NAME, leftOut, type ViewInfo } from './analyzer/types.ts'
import { sourceReads } from './rules/reads.ts'
import { typeSources, viewFields } from './shapes.ts'
import { indexStoryFile, type StoryFile } from './stories.ts'
import { storyComponent } from './views.ts'

/** What a story file's frames leave out, and what says so. */
interface Reading {
  /** Undefined when it can't be told: the view isn't found, or can't be read. */
  names?: readonly string[]
  /** The files it was read from: the story file, those its component is exported through, the view's, and those of its props' types. */
  files: readonly string[]
  /** What they import it from, or one of those types, where that leads to no file of the project's. */
  missing: readonly string[]
}

export interface FrameCallbacks {
  /** What the frames of a story file leave out, for their module, by its id: nothing when it can't be told. */
  leftOut(module: string, storyFile: StoryFile | undefined): Promise<readonly string[]>
  /** The frames' modules, by id, that leave out others than they should now that this file changed. */
  outdated(change: Pick<HotUpdateOptions, 'type' | 'file' | 'read'>): Promise<string[]>
}

export function frameCallbacks(root: string, vite: () => ViteDevServer): FrameCallbacks {
  /** What each view's own file says, with the text that says it: it isn't read again for each of its story files, nor while it stays as it is. */
  const views = new Map<string, { source: string; says: Promise<{ names: readonly string[]; isWhole: boolean } | undefined> }>()
  /** What each frames' module was last written with, by its id. */
  const written = new Map<string, { storyFile: string; reading: Promise<Reading> }>()
  /** The files of the props' types. */
  const reads = sourceReads(root)

  const readView = async (view: string): Promise<Reading> => {
    const source = await readFile(view, 'utf8')
    let read = views.get(view)
    if (read?.source !== source) {
      const says = analyzeView(view, source, root).then((info) => ('problem' in info ? undefined : { names: leftOut(info), isWhole: !hasTypesElsewhere(info) }))
      views.set(view, (read = { source, says }))
    }
    const said = await read.says
    return said === undefined || said.isWhole ? { names: said?.names, files: [], missing: [] } : readTypes(view, said.names)
  }
  /** What a view leaves out by its props' types too, through the files they come from. */
  const readTypes = async (view: string, names: readonly string[]): Promise<Reading> => {
    const [files, missing] = [new Set<string>(), new Set<string>()]
    const { read, resolve } = typeSources(vite(), (path) => reads.read(path, path))
    const fields = await viewFields(view, {
      read(path) {
        files.add(path)
        return read(path)
      },
      async resolve(specifier, importer) {
        const path = await resolve(specifier, importer)
        if (path === undefined) missing.add(specifier)
        return path
      },
    })
    const others = Object.entries(fields ?? {}).flatMap(([name, { shape }]) => (CALLBACK_NAME.test(name) && isData(shape) && !names.includes(name) ? [name] : []))
    return { names: [...names, ...others], files: [...files], missing: [...missing] }
  }
  /** From the story file itself: the index may not have heard of a save yet. */
  const readStoryFile = async (storyFile: string): Promise<Reading> => {
    const path = join(root, storyFile)
    const files = [normalizePath(path)]
    try {
      const component = await storyComponent(vite(), root, indexStoryFile(storyFile, await readFile(path, 'utf8')))
      files.push(...component.files)
      if (component.missing !== undefined) return { files, missing: [component.missing] }
      const { names, files: more, missing } = await readView(files.at(-1)!)
      return { names, files: [...files, ...more], missing }
    } catch {
      return { files, missing: [] } // gone meanwhile
    }
  }

  return {
    async leftOut(module, storyFile) {
      if (storyFile === undefined || storyFile.view !== undefined) return [] // a view with no stories file takes no props
      const reading = readStoryFile(storyFile.file)
      written.set(module, { storyFile: storyFile.file, reading })
      return (await reading).names ?? []
    },
    async outdated({ type, file, read }) {
      const isOutdated = async ({ storyFile, reading }: { storyFile: string; reading: Promise<Reading> }) => {
        const { names = [], files, missing } = await reading
        if (!files.includes(file) && !(type === 'create' && missing.some((specifier) => isNamed(file, specifier)))) return false
        if (type === 'update') await Promise.allSettled([read()]) // Vite's own wait for a file that's still empty, as its editor writes it
        const now = (await readStoryFile(storyFile)).names
        // While it can't be told, the frames open stay as they are
        return now !== undefined && !(now.length === names.length && now.every((name) => names.includes(name)))
      }
      const modules = await Promise.all([...written].map(async ([module, each]) => ((await isOutdated(each)) ? [module] : [])))
      return modules.flat()
    },
  }
}

/** Whether other files may say more of a view's props than its own does: all of them, by a type it imports or makes of one, or one, by its own. */
function hasTypesElsewhere({ extends: elsewhere, unread, callbacks }: ViewInfo): boolean {
  return elsewhere.length > 0 || unread.length > 0 || callbacks.some(({ type }) => type !== undefined && !type.includes('=>'))
}

/** Whether a new file can be the one a specifier leads to, by its name: './Card', '$lib/Card.svelte', or a folder's index. */
function isNamed(file: string, specifier: string): boolean {
  const nameOf = (path: string) => basename(path).split('.')[0]
  return ['index', nameOf(specifier)].includes(nameOf(file))
}

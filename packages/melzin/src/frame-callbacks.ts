// The `on…` props each story file's frames leave out when a story doesn't set them, where they give any
// other a logger (analyzer/types.ts' leftOut). The frames' module names them, since a frame knows nothing
// more of its view. They're read from the view's file as Vite asks for the module, and again as a file they
// come from is saved: Vite writes a module anew when it changed itself, not when one it imports did.

import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { normalizePath, type HotUpdateOptions, type ViteDevServer } from 'vite'
import { analyzeView } from './analyzer/index.ts'
import { leftOut } from './analyzer/types.ts'
import { indexStoryFile, type StoryFile } from './stories.ts'
import { storyComponent } from './views.ts'

/** What a story file's frames leave out, and what says so. */
interface Reading {
  /** Undefined when it can't be told: the view isn't found, or can't be read. */
  names?: readonly string[]
  /** The files it was read from: the story file, those its component is exported through, and the view's. */
  files: readonly string[]
  /** What one of them imports it from, when that leads to no file. */
  missing?: string
}

export interface FrameCallbacks {
  /** What the frames of a story file leave out, for their module, by its id: nothing when it can't be told. */
  leftOut(module: string, storyFile: StoryFile | undefined): Promise<readonly string[]>
  /** The frames' modules, by id, that leave out others than they should now that this file changed. */
  outdated(change: Pick<HotUpdateOptions, 'type' | 'file' | 'read'>): Promise<string[]>
}

export function frameCallbacks(root: string, vite: () => ViteDevServer): FrameCallbacks {
  /** What each view says, with the text that says it: it isn't read again for each of its story files, nor while it stays as it is. */
  const views = new Map<string, { source: string; names: Promise<readonly string[] | undefined> }>()
  /** What each frames' module was last written with, by its id. */
  const written = new Map<string, { storyFile: string; reading: Promise<Reading> }>()

  const readView = async (view: string) => {
    const source = await readFile(view, 'utf8')
    let read = views.get(view)
    if (read?.source !== source) {
      const names = analyzeView(view, source, root).then((info) => ('problem' in info ? undefined : leftOut(info)))
      views.set(view, (read = { source, names }))
    }
    return read.names
  }
  /** From the story file itself: the index may not have heard of a save yet. */
  const readStoryFile = async (storyFile: string): Promise<Reading> => {
    const path = join(root, storyFile)
    const files = [normalizePath(path)]
    try {
      const { files: more, missing } = await storyComponent(vite(), root, indexStoryFile(storyFile, await readFile(path, 'utf8')))
      files.push(...more)
      return missing === undefined ? { names: await readView(files.at(-1)!), files } : { files, missing }
    } catch {
      return { files } // gone meanwhile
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
        if (!files.includes(file) && !(type === 'create' && missing !== undefined && isNamed(file, missing))) return false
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

/** Whether a new file can be the one a specifier leads to, by its name: './Card', '$lib/Card.svelte', or a folder's index. */
function isNamed(file: string, specifier: string): boolean {
  const nameOf = (path: string) => basename(path).split('.')[0]
  return ['index', nameOf(specifier)].includes(nameOf(file))
}

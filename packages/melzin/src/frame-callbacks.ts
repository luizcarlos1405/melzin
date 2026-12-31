// The `on…` props each story file's frames leave out when a story doesn't set them, where they give any
// other a logger (analyzer/types.ts' leftOut). The frames' module names them, since a frame knows nothing
// more of its view. They're read from the view's file as Vite asks for the module, and from the files that its
// props' types come from, which can say that one like `online` is no callback. And they're read again as one of
// those is saved: Vite writes a module anew when it changed itself, not when one it imports did.

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { normalizePath, type HotUpdateOptions, type ViteDevServer } from 'vite'
import { analyzeView } from './analyzer/index.ts'
import { isData } from './analyzer/shape.ts'
import { CALLBACK_NAME, leftOut, type ViewInfo } from './analyzer/types.ts'
import { inPlaceOf } from './direction-imports.ts'
import { sourceReads } from './rules/reads.ts'
import { typeSources, viewFields } from './shapes.ts'
import { indexStoryFile, isItsView, type StoryFile } from './stories.ts'
import { canLeadTo, storyComponent } from './views.ts'

/** What a story file's frames leave out, and what says so. */
interface Reading {
  /** Undefined when it can't be told: the view isn't found, or can't be read. */
  names?: readonly string[]
  /** Whether the view takes props: undefined when it can't be told. */
  takesProps?: boolean
  /** The files it was read from: the story file, those its component is exported through, the view's, and those of its props' types. */
  files: readonly string[]
  /** What they import it from, or one of those types, where that leads to no file of the project's. */
  missing: readonly string[]
}

export interface FrameCallbacks {
  /** What the frames of a story file leave out, for their module, by its id: nothing when it can't be told. */
  leftOut(module: string, storyFile: StoryFile | undefined): Promise<readonly string[]>
  /** Whether the view takes props, as it was read for the frames' module: undefined when it can't be told. */
  takesProps(module: string): Promise<boolean | undefined>
  /** The frames' modules, by id, that leave out others than they should now that this file changed, or whose view came to take props, or takes none now. */
  outdated(change: Pick<HotUpdateOptions, 'type' | 'file' | 'read'>): Promise<string[]>
}

/** `roots`: the project's root, then the same with its links followed, when it has any, as Vite names the files it resolves. */
export function frameCallbacks(roots: readonly string[], vite: () => ViteDevServer): FrameCallbacks {
  const root = roots[0]!
  /** What each view's own file says, with the text that says it: it isn't read again for each of its story files, nor while it stays as it is. */
  const views = new Map<string, { source: string; says: Promise<{ names: readonly string[]; isWhole: boolean; takesProps: boolean } | undefined> }>()
  /** What each frames' module was last written with, by its id. */
  const written = new Map<string, { storyFile: StoryFile; reading: Promise<Reading> }>()
  /** The files of the props' types. */
  const reads = sourceReads(root)

  const readView = async (view: string): Promise<Reading> => {
    const source = await readFile(view, 'utf8')
    let read = views.get(view)
    if (read?.source !== source) {
      const says = analyzeView(view, source, root).then((info) => ('problem' in info ? undefined : { names: leftOut(info), isWhole: !hasTypesElsewhere(info), takesProps: info.stage > 1 }))
      views.set(view, (read = { source, says }))
    }
    const said = await read.says
    if (said === undefined) return { files: [], missing: [] }
    const { names, isWhole, takesProps } = said
    return isWhole ? { names, takesProps, files: [], missing: [] } : { ...(await readTypes(view, names)), takesProps }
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
  /** From the files themselves: the index may not have heard of a save yet. */
  const readStoryFile = async (storyFile: StoryFile): Promise<Reading> => {
    const { file } = storyFile
    const path = join(root, file)
    const files = [normalizePath(path)]
    try {
      const component = await storyComponent(vite(), root, isItsView(storyFile) ? storyFile : indexStoryFile(file, await readFile(path, 'utf8')))
      files.push(...component.files)
      if (component.missing !== undefined) return { files, missing: [component.missing] }
      const { files: more, ...said } = await readView(files.at(-1)!)
      return { ...said, files: [...files, ...more] }
    } catch {
      return { files, missing: [] } // gone meanwhile
    }
  }

  return {
    async leftOut(module, storyFile) {
      if (storyFile === undefined || (storyFile.view !== undefined && storyFile.borrows === undefined)) return [] // a view with no stories file takes no props
      const reading = readStoryFile(storyFile)
      written.set(module, { storyFile, reading })
      return (await reading).names ?? []
    },
    async takesProps(module) {
      return (await written.get(module)?.reading)?.takesProps
    },
    async outdated({ type, file, read }) {
      // One that comes to a direction takes the place of the project's
      const isReplaced = type === 'create' ? inPlaceOf(file, roots) : undefined
      const isOutdated = async ({ storyFile, reading }: { storyFile: StoryFile; reading: Promise<Reading> }) => {
        const { names = [], takesProps, files, missing } = await reading
        const comes = type === 'create' && (missing.some((specifier) => canLeadTo(specifier, file)) || (isReplaced !== undefined && files.some(isReplaced)))
        if (!comes && !files.includes(file)) return false
        if (type === 'update') await Promise.allSettled([read()]) // Vite's own wait for a file that's still empty, as its editor writes it
        const now = await readStoryFile(storyFile)
        // While it can't be told, the frames open stay as they are
        if (now.names === undefined) return false
        // An alternative that takes no props sets aside what the stories it shows in say of them
        if (storyFile.borrows !== undefined && now.takesProps !== takesProps) return true
        return !(now.names.length === names.length && now.names.every((name) => names.includes(name)))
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

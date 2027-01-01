// The views: the components the story files show, found where the server knows how Vite resolves a
// story file's imports, as its frames do (the config's aliases, $lib, tsconfig paths, Meteor's
// /imports), and the components with no stories file that show as their own AsDesigned. For the
// catalog and for the rules. A plain HTML page has neither yet: the analyzer reads Svelte only.

import { readFile } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, sep } from 'node:path'
import { normalizePath, type ViteDevServer } from 'vite'
import { isView, readSource, VIEW_EXTENSIONS } from './analyzer/index.ts'
import type { RoutesContext } from './routes/index.ts'
import { isItsView, type StoryFile } from './stories.ts'

/** The modules a component's import is followed through at most, to the file it's written in. */
const MOST_HOPS = 4

/** Paths as they're shown: from the project's root, as the index has it or with its links followed. */
export interface Paths {
  root: string
  show(path: string): string
}

export function pathsFrom(context: RoutesContext): Paths {
  const roots = [...new Set([context.index.root, context.root])]
  return {
    root: context.index.root,
    show(path) {
      for (const root of roots) {
        const from = relative(root, path)
        if (from !== '' && from !== '..' && !from.startsWith(`..${sep}`) && !isAbsolute(from)) return from.split(sep).join('/')
      }
      return normalizePath(path)
    },
  }
}

/** The views these files show, story files or views that no stories file names, by file (absolute), each with its stories as `file:Export`. */
export async function findViews(files: readonly StoryFile[], vite: ViteDevServer, paths: Paths, problems: { file: string; message: string }[]): Promise<Map<string, string[]>> {
  const views = new Map<string, string[]>()
  const read = readOnce(vite)
  for (const storyFile of files) {
    if (storyFile.stories.length === 0) continue // the index says what's wrong with it
    if (storyFile.view === 'page') continue // the analyzer reads Svelte only (#20)
    const stories = storyFile.stories.map((story) => `${story.file}:${story.story}`)
    if (isItsView(storyFile)) {
      const path = join(paths.root, storyFile.file)
      views.set(path, [...(views.get(path) ?? []), ...stories])
      continue
    }
    const { component } = storyFile
    if (component === undefined) {
      problems.push({ file: storyFile.file, message: "its default export names no component it imports, so the catalog can't find its view" })
      continue
    }
    const path = (await componentFiles(vite, component, join(paths.root, storyFile.file), read)).files.at(-1)
    if (path === undefined) {
      problems.push({ file: storyFile.file, message: `${component.name} comes from ${component.specifier}, which doesn't resolve to a file` })
      continue
    }
    if (!isView(path)) {
      const message = `${component.name} comes from ${component.specifier}, which leads to ${paths.show(path)}, not a ${VIEW_EXTENSIONS.join(' or ')} file, so the catalog can't read its view`
      problems.push({ file: storyFile.file, message })
      continue
    }
    views.set(path, [...(views.get(path) ?? []), ...stories])
  }
  return views
}

/** Where a story file's component is found. */
export interface ComponentFiles {
  /**
   * The files it's found through, absolute, the one it's written in last: its import resolved as the frames
   * resolve it, then followed through the modules that export it again, like a folder's index.ts.
   */
  files: string[]
  /** The specifier that leads to no file, when one of them, or the story file, imports it from there. */
  missing?: string
}

/** The component a story file shows, resolved as its frames resolve it: in no file when it names none, and in its own when that's the view. */
export async function storyComponent(vite: ViteDevServer, root: string, storyFile: StoryFile): Promise<ComponentFiles> {
  const path = join(root, storyFile.file)
  if (isItsView(storyFile)) return { files: storyFile.view === 'page' ? [] : [normalizePath(path)] }
  return storyFile.component === undefined ? { files: [] } : componentFiles(vite, storyFile.component, path)
}

/** Reads modules, each once: an index.js that hundreds of stories files import their views through takes long to parse for each. */
function readOnce(vite: ViteDevServer): (file: string) => ReturnType<typeof readSource> {
  const reading = new Map<string, ReturnType<typeof readSource>>()
  return (file) => {
    const source = reading.get(file) ?? readFile(file, 'utf8').catch(() => '').then((text) => readSource(file, text, vite.config.root))
    reading.set(file, source)
    return source
  }
}

async function componentFiles(vite: ViteDevServer, component: NonNullable<StoryFile['component']>, importer: string, read = readOnce(vite)): Promise<ComponentFiles> {
  const files: string[] = []
  let from = importer
  let { specifier, imported: name } = component
  while (files.length <= MOST_HOPS) {
    const file = await resolvedFile(vite, specifier, from)
    if (file === undefined) return { files, missing: specifier }
    files.push(file)
    if (isView(file)) break
    const exported = (await read(file))?.exports?.byName.get(name)
    if (exported === undefined || !('specifier' in exported)) break
    from = file
    specifier = exported.specifier
    name = exported.name
  }
  return { files }
}

/** Whether a file can be the one a specifier leads to, by its name: './Card', '$lib/Card.svelte', or a folder's index. */
export function canLeadTo(specifier: string, file: string): boolean {
  const nameOf = (path: string) => basename(path).split('.')[0]
  return ['index', nameOf(specifier)].includes(nameOf(file))
}

/** Resolves as Vite does when it looks through a project's imports, before it bundles the packages they name. */
const AS_SCANNED = { scan: true } as object

/**
 * A specifier resolved as the frames resolve it, from `importer`: the file, absolute, or undefined. An import
 * of types alone, with `ofTypes`, isn't one that the pages load: resolved as theirs are, it would have Vite
 * bundle its package for them, and load them all again.
 */
export async function resolvedFile(vite: ViteDevServer, specifier: string, importer: string, { ofTypes = false } = {}): Promise<string | undefined> {
  try {
    const resolved = await vite.environments.client.pluginContainer.resolveId(specifier, importer, ofTypes ? AS_SCANNED : {})
    if (resolved === null || resolved.external || resolved.id.startsWith('\0')) return undefined
    const id = resolved.id.replace(/[?#].*$/, '')
    return isAbsolute(id) ? id : undefined
  } catch {
    return undefined
  }
}

/** The package a file under node_modules is in, like `@fontsource/inter`; undefined for the project's own. */
export function packageOf(path: string): string | undefined {
  const normalized = normalizePath(path)
  const at = normalized.lastIndexOf('/node_modules/')
  if (at < 0) return undefined
  const parts = normalized.slice(at + '/node_modules/'.length).split('/')
  return parts[0]?.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

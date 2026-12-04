// Builds the catalog in the server, which knows what the canvas shows and where Vite resolves a story
// file's imports as its frames do (the config's aliases, $lib, tsconfig paths, Meteor's /imports).
// The shell around the analyzer, the CSS reader and the icons, which decide: it resolves, lists and
// reads the files, every time it's asked, so the catalog is never out of date.

import { readFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { glob } from 'tinyglobby'
import { normalizePath, parseSync, type ViteDevServer } from 'vite'
import { analyzeView, isView, VIEW_EXTENSIONS } from '../analyzer/index.ts'
import { STAGES } from '../analyzer/types.ts'
import { VERSION } from '../package.ts'
import type { RoutesContext } from '../routes/index.ts'
import type { StoryFile } from '../stories.ts'
import { stylesheetsOf } from '../themes.ts'
import { readStylesheet } from './css.ts'
import { iconSet, iconsFolder, iconsOf, type ViewImports } from './icons.ts'
import type { Catalog, CatalogView, Stylesheet } from './types.ts'

/** The files of an icons folder listed at most. */
const MOST_ICON_FILES = 500
/** The modules a component's import is followed through at most, to the file it's written in. */
const MOST_HOPS = 4
/** The files an icons folder lists, by extension: views', images and modules. */
const ICON_FILES = [...new Set([...VIEW_EXTENSIONS.map((extension) => extension.slice(1)), 'svg', 'js', 'ts', 'jsx', 'tsx'])]

export async function buildCatalog(context: RoutesContext): Promise<Catalog> {
  const vite = context.vite()
  const paths = pathsFrom(context)
  const problems = [...context.problems()]
  const board = context.board()
  const themes = context.themes()
  const preview = context.preview()

  const found = await findViews(context, vite, paths, problems)
  const views: CatalogView[] = []
  const imports: ViewImports[] = []
  const folders = new Map<string, string[]>()
  for (const [path, stories] of found) {
    const file = paths.show(path)
    let read: Awaited<ReturnType<typeof analyzeView>>
    try {
      read = await analyzeView(file, await readFile(path, 'utf8'), context.root)
    } catch (error) {
      read = { problem: `it couldn't be read: ${messageOf(error)}` }
    }
    if ('problem' in read) {
      views.push({ file, stories, problem: read.problem })
      continue
    }
    views.push({ file, stage: read.stage, stageName: STAGES[read.stage], stories, info: read })
    imports.push({ file, info: read, resolved: await iconImports(vite, path, read.imports, paths, folders) })
  }
  views.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))

  const listed: Record<string, string[]> = {}
  for (const folder of folders.keys()) listed[folder] = await iconFiles(paths, folder)

  return {
    version: VERSION,
    project: board.title,
    root: context.root,
    stories: context.index.stories().length,
    sizes: (board.sizes ?? []).map(({ name, width, height }) => ({ name, width, height })),
    themes: { attribute: themes.attribute, values: themes.values, from: themes.from, sources: themes.sources, ...(themes.problem === undefined ? {} : { problem: themes.problem }) },
    preview: preview === undefined ? null : paths.show(preview),
    stylesheets: preview === undefined ? [] : await globalStyles(vite, preview, paths, problems),
    views,
    icons: iconsOf(imports, listed),
    problems,
  }
}

/** Paths for the catalog: shown from the project's root, as the index has it or with its links followed. */
interface Paths {
  root: string
  show(path: string): string
}

function pathsFrom(context: RoutesContext): Paths {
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

/** The views the story files show, by file (absolute), each with its stories as `file:Export`. */
async function findViews(context: RoutesContext, vite: ViteDevServer, paths: Paths, problems: Catalog['problems']): Promise<Map<string, string[]>> {
  const views = new Map<string, string[]>()
  for (const storyFile of context.index.files()) {
    if (storyFile.stories.length === 0) continue // the index says what's wrong with it
    const { component } = storyFile
    if (component === undefined) {
      problems.push({ file: storyFile.file, message: "its default export names no component it imports, so the catalog can't find its view" })
      continue
    }
    const path = await componentFile(vite, component, join(paths.root, storyFile.file))
    if (path === undefined) {
      problems.push({ file: storyFile.file, message: `${component.name} comes from ${component.specifier}, which doesn't resolve to a file` })
      continue
    }
    if (!isView(path)) {
      const message = `${component.name} comes from ${component.specifier}, which leads to ${paths.show(path)}, not a ${VIEW_EXTENSIONS.join(' or ')} file, so the catalog can't read its view`
      problems.push({ file: storyFile.file, message })
      continue
    }
    views.set(path, [...(views.get(path) ?? []), ...storyFile.stories.map((story) => `${story.file}:${story.story}`)])
  }
  return views
}

/**
 * The file a story file's component is written in: its import resolved as the frames resolve it, then
 * followed through the modules that export it again, like a folder's index.ts. Undefined when it
 * doesn't resolve.
 */
async function componentFile(vite: ViteDevServer, component: NonNullable<StoryFile['component']>, importer: string): Promise<string | undefined> {
  let file = await resolvedFile(vite, component.specifier, importer)
  let name = component.imported
  for (let hop = 0; hop < MOST_HOPS && file !== undefined && /\.[cm]?[jt]sx?$/.test(file); hop++) {
    let source: string
    try {
      source = await readFile(file, 'utf8')
    } catch {
      return file
    }
    const from = reexported(file, source, name)
    const next = from === undefined ? undefined : await resolvedFile(vite, from.specifier, file)
    if (from === undefined || next === undefined) return file
    file = next
    name = from.imported
  }
  return file
}

/**
 * Where a module gets what it exports as `name`, when it exports it again: the specifier, and the
 * name that module exports it by. `export { default as Card } from './Card.svelte'`, or
 * `import Root from './button.svelte'` with `export { Root as Button }`. Undefined when it defines
 * it, or that can't be told.
 */
export function reexported(file: string, source: string, name: string): { specifier: string; imported: string } | undefined {
  let body: Node[]
  try {
    body = (parseSync(file, source).program as unknown as { body: Node[] }).body
  } catch {
    return undefined
  }
  const imports = new Map<string, { specifier: string; imported: string }>()
  for (const statement of body) {
    if (statement.type !== 'ImportDeclaration' || statement.importKind === 'type') continue
    for (const each of (statement.specifiers ?? []) as Node[]) {
      const imported = each.type === 'ImportDefaultSpecifier' ? 'default' : each.type === 'ImportSpecifier' ? nameOf(each.imported) : undefined
      if (imported !== undefined && each.importKind !== 'type') imports.set(each.local.name, { specifier: statement.source.value, imported })
    }
  }
  for (const statement of body) {
    if (statement.type === 'ExportNamedDeclaration' && statement.exportKind !== 'type') {
      const each = ((statement.specifiers ?? []) as Node[]).find((specifier) => nameOf(specifier.exported) === name)
      const local = nameOf(each?.local)
      if (each === undefined || local === undefined) continue
      return statement.source ? { specifier: statement.source.value, imported: local } : imports.get(local)
    }
    if (statement.type === 'ExportDefaultDeclaration' && name === 'default' && statement.declaration?.type === 'Identifier') return imports.get(statement.declaration.name)
  }
  return undefined
}

// The few ESTree shapes the catalog reads in a module, loosely typed: Vite's parser returns oxc's ESTree.
interface Node {
  type: string
  [key: string]: any
}

/** A name in an import or an export: `Card`, or `'Card'`. */
function nameOf(node: Node | undefined): string | undefined {
  return typeof node?.name === 'string' ? node.name : typeof node?.value === 'string' ? node.value : undefined
}

/** A specifier resolved as the frames resolve it, from `importer`: the file, absolute, or undefined. */
async function resolvedFile(vite: ViteDevServer, specifier: string, importer: string): Promise<string | undefined> {
  try {
    const resolved = await vite.environments.client.pluginContainer.resolveId(specifier, importer)
    if (resolved === null || resolved.external || resolved.id.startsWith('\0')) return undefined
    const id = resolved.id.replace(/[?#].*$/, '')
    return isAbsolute(id) ? id : undefined
  } catch {
    return undefined
  }
}

/**
 * Where a view's imports into icons folders resolve (files from the root), by specifier; and each
 * such folder, in `folders`. Icon packages are known by name, and need no resolving.
 */
async function iconImports(vite: ViteDevServer, view: string, imports: ViewImports['info']['imports'], paths: Paths, folders: Map<string, string[]>): Promise<Record<string, string>> {
  const resolved: Record<string, string> = {}
  for (const entry of imports) {
    if (iconSet(entry) !== undefined || entry.names.every((name) => name.startsWith('type '))) continue
    const path = await resolvedFile(vite, entry.specifier, view)
    const file = path === undefined ? undefined : paths.show(path)
    const folder = file === undefined || isAbsolute(file) ? undefined : iconsFolder(file)
    if (file === undefined || folder === undefined) continue
    resolved[entry.specifier] = file
    folders.set(folder, [])
  }
  return resolved
}

/** The icons in an icons folder (from the root): its components, images and modules, not its index. */
async function iconFiles(paths: Paths, folder: string): Promise<string[]> {
  const files = await glob([`**/*.{${ICON_FILES.join(',')}}`], {
    cwd: join(paths.root, folder),
    ignore: ['**/node_modules/**', '**/index.*', '**/*.d.ts', '**/*.stories.*', '**/*.test.*', '**/*.spec.*'],
    onlyFiles: true,
  })
  return files
    .sort()
    .slice(0, MOST_ICON_FILES)
    .map((file) => `${folder}/${file}`)
}

/**
 * The stylesheets the preview file loads, read as they're written. A file under node_modules is
 * named, not read; one in another language than CSS (Sass, Less…) is read as Vite compiles it.
 */
async function globalStyles(vite: ViteDevServer, preview: string, paths: Paths, problems: Catalog['problems']): Promise<Stylesheet[]> {
  const loaded = await stylesheetsOf(vite.environments.client, urlOf(vite.config.root, preview))
  for (const problem of loaded.problems) problems.push({ file: paths.show(preview), message: `some of the CSS it loads couldn't be read: ${problem}` })
  const stylesheets: Stylesheet[] = []
  const seen = new Set<string>()
  const add = async (path: string, compiled: string | null) => {
    if (seen.has(path)) return
    seen.add(path)
    const file = paths.show(path)
    const inPackage = packageOf(path)
    if (inPackage !== undefined) {
      stylesheets.push({ file, variables: [], classes: [], keyframes: [], fonts: [], imports: [], package: inPackage })
      return
    }
    try {
      const text = /\.css$/i.test(path) || compiled === null ? await readFile(path, 'utf8') : compiled
      stylesheets.push({ file, ...readStylesheet(text) })
    } catch (error) {
      stylesheets.push({ file, variables: [], classes: [], keyframes: [], fonts: [], imports: [], problem: messageOf(error) })
    }
  }
  for (const stylesheet of loaded.stylesheets) {
    if (stylesheet.file === undefined) continue
    await add(stylesheet.file, stylesheet.code)
    // What it @imports from the project: its own stylesheet each. A package's, its `imports` names.
    for (const imported of stylesheet.imports) {
      if (/\.(css|scss|sass|less|styl|stylus|pcss|postcss)$/i.test(imported) && packageOf(imported) === undefined) await add(imported, null)
    }
  }
  return stylesheets
}

/** The package a file under node_modules is in, like `@fontsource/inter`; undefined for the project's own. */
function packageOf(path: string): string | undefined {
  const normalized = normalizePath(path)
  const at = normalized.lastIndexOf('/node_modules/')
  if (at < 0) return undefined
  const parts = normalized.slice(at + '/node_modules/'.length).split('/')
  return parts[0]?.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

/** A file's URL on the server, as the frames import it: from the root, or through /@fs/. */
function urlOf(root: string, path: string): string {
  const from = relative(root, path)
  if (from !== '' && from !== '..' && !from.startsWith(`..${sep}`) && !isAbsolute(from)) return `/${from.split(sep).join('/')}`
  const absolute = normalizePath(resolve(path))
  return `/@fs${absolute.startsWith('/') ? '' : '/'}${absolute}`
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message.split('\n')[0]! : String(error)
}

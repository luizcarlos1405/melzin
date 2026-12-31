// Builds the catalog in the server, which knows what the canvas shows and where Vite resolves a story
// file's imports as its frames do (the config's aliases, $lib, tsconfig paths, Meteor's /imports).
// The shell around the analyzer, the CSS reader and the icons, which decide: it resolves, lists and
// reads the files, every time it's asked, so the catalog is never out of date.

import { readFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { glob } from 'tinyglobby'
import { normalizePath, type ViteDevServer } from 'vite'
import { analyzeView, VIEW_EXTENSIONS } from '../analyzer/index.ts'
import { STAGES } from '../analyzer/types.ts'
import { placeIn } from '../explore.ts'
import { VERSION } from '../package.ts'
import type { RoutesContext } from '../routes/index.ts'
import { stylesheetsOf } from '../themes.ts'
import { findViews, packageOf, pathsFrom, resolvedFile, type Paths } from '../views.ts'
import { readStylesheet } from './css.ts'
import { iconSet, iconsFolder, iconsOf, type ViewImports } from './icons.ts'
import type { Catalog, CatalogView, Stylesheet } from './types.ts'

/** The files of an icons folder listed at most. */
const MOST_ICON_FILES = 500
/** The files an icons folder lists, by extension: views', images and modules. */
const ICON_FILES = [...new Set([...VIEW_EXTENSIONS.map((extension) => extension.slice(1)), 'svg', 'js', 'ts', 'jsx', 'tsx'])]

export async function buildCatalog(context: RoutesContext): Promise<Catalog> {
  const vite = context.vite()
  const paths = pathsFrom(context)
  // What's in a direction isn't the project's until it's moved into place
  const isProjects = ({ file }: { file: string }) => placeIn(file) === undefined
  const problems = context.problems().filter(isProjects)
  const board = context.board()
  const themes = context.themes()
  const preview = context.preview()

  const found = await findViews(context.index.files().filter(isProjects), vite, paths, problems)
  const views: CatalogView[] = []
  const imports: ViewImports[] = []
  const folders = new Map<string, string[]>()
  for (const [path, stories] of found) {
    const file = paths.show(path)
    if (!isProjects({ file })) continue // a stories file of the project's shows it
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
    stories: context.index.stories().filter(isProjects).length,
    sizes: (board.sizes ?? []).map(({ name, width, height }) => ({ name, width, height })),
    themes: { attribute: themes.attribute, values: themes.values, from: themes.from, sources: themes.sources, ...(themes.problem === undefined ? {} : { problem: themes.problem }) },
    preview: preview === undefined ? null : paths.show(preview),
    stylesheets: preview === undefined ? [] : await globalStyles(vite, preview, paths, problems),
    views,
    icons: iconsOf(imports, listed),
    problems,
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

// What the designs load, for what a change touches (touched.ts): the files each story file and HTML page
// loads at any depth, and those every design loads or builds with. A module's imports, the files it
// points to and its patterns are read by the analyzer (analyzer/loads.ts) and resolved as the frames
// resolve them. What stylesheets and pages name is read from their text (refs.ts), so the files that a
// deleted stylesheet named still count, and so does where an import that leads nowhere would lead. A file
// it can't place is touched.ts's to count for every design a page could load it in. What the Vite config
// says of the build is read from it as the server resolved it: the folders it reads .env files and the
// PostCSS config from, and the stylesheets it gives a preprocessor's options.

import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { glob } from 'tinyglobby'
import { isCSSRequest, normalizePath, type ViteDevServer } from 'vite'
import { isView, readSource } from '../analyzer/index.ts'
import type { SourceLoads } from '../analyzer/loads.ts'
import { asIfIn, importerIn } from '../direction-imports.ts'
import { pathIn, placeIn } from '../explore.ts'
import { storyAt } from '../html.ts'
import type { RoutesContext } from '../routes/index.ts'
import { isMissing, isProjects } from '../rules/build.ts'
import type { Target } from '../rules/graph.ts'
import type { SourceReads } from '../rules/reads.ts'
import { fromRoot } from '../stories.ts'
import { pathsFrom, type Paths } from '../views.ts'
import { cssFiles, cssRefs, fileAt, pageRefs, parseJsonc, placeOf, type CssRef, type Places } from './refs.ts'
import type { Loads, Page, Reach, SharedRoot } from './touched.ts'

/** The configs in the root that every module builds with: what they import is followed too. */
const BUILD_CONFIGS = ['vite', 'svelte', 'postcss', 'tailwind'].flatMap((name) => ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].map((extension) => `${name}.config.${extension}`))
/** The files the analyzer reads as modules. */
const MODULE = /\.[cm]?[jt]sx?$/
const PAGE = /\.html?$/i

/** The file that a direction has at the place of one of the project's, or that the project's answers for (standInFor); any other as it is. */
function ownIn(direction: string, file: string, root: string): string {
  const own = fromRoot(root, file)
  return own === undefined || placeIn(own) !== undefined ? file : `${root}/${pathIn(direction, own)}`
}

/** What a file names, one step: the files (absolute, gone ones too), where its imports that lead nowhere would lead, and its patterns. */
interface Names {
  /** The project's file that was read, for one that a direction hasn't (standInFor). */
  readFrom?: string
  files: string[]
  wanted: string[]
  globs: string[]
}

/** What the designs load, from the files as they are now. */
export async function buildLoads(context: RoutesContext, reads: SourceReads): Promise<Loads> {
  const vite = context.vite()
  const paths = pathsFrom(context)
  const root = normalizePath(paths.root)
  const places: Places = { root, aliases: vite.config.resolve.alias }
  const named = new Map<string, Promise<Names | undefined>>()
  const namesOf = (file: string) => {
    let names = named.get(file)
    if (names === undefined) {
      names = readNames(file, { vite, reads, paths, places })
      named.set(file, names)
    }
    return names
  }
  const reachOf = async (start: readonly string[]): Promise<Reach> => {
    const files = new Set(start) // it grows while it's gone through
    const readFrom = new Set<string>()
    const wanted = new Set<string>()
    const globs = new Set<string>()
    for (const file of files) {
      const names = await namesOf(file)
      if (names === undefined) continue
      if (names.readFrom !== undefined) readFrom.add(names.readFrom)
      for (const each of names.files) files.add(each)
      for (const each of names.wanted) wanted.add(each)
      for (const each of names.globs) globs.add(each)
    }
    const show = (set: Set<string>) => new Set([...set].map((each) => paths.show(fileOf(each))))
    return { files: show(files.union(readFrom)), wanted: show(wanted), globs: [...show(globs)] }
  }

  const shared: SharedRoot[] = []
  for (const [file, { why, loads }] of sharedRoots(context, paths)) shared.push({ file: paths.show(file), why, loads, reach: await reachOf([file]) })
  const tsconfig = tsconfigs(paths.root)
  if (tsconfig.length > 0) {
    const files = new Set(tsconfig.map((each) => paths.show(each)))
    shared.push({ file: [...files][0]!, why: 'it says how every module builds', loads: `${[...files][0]} extends it`, reach: { files, wanted: new Set(), globs: [] } })
  }
  const stories = new Map<string, Reach>()
  for (const { file, borrows } of context.index.files()) {
    const direction = placeIn(file)?.direction
    // In a direction, the preview file and the stories file that lends its stories import what they would in it
    const lent = direction === undefined ? [] : [context.preview(), borrows].flatMap((each) => (each === undefined ? [] : [asIfIn(direction, resolve(paths.root, each))]))
    stories.set(file, await reachOf([join(paths.root, file), ...lent]))
  }
  const pages: Page[] = []
  for (const page of pagesOf(context, paths)) pages.push({ ...page, reach: await reachOf([join(paths.root, page.file)]) })

  const publicDir = vite.config.publicDir === '' ? undefined : shown(paths, vite.config.publicDir)
  const served = new Set([root, ...vite.config.server.fs.allow].map((folder) => shown(paths, folder)))
  const { envDir, css } = vite.config
  const buildFolders = [typeof envDir === 'string' ? envDir : undefined, typeof css.postcss === 'string' ? resolve(paths.root, css.postcss) : undefined]
  return {
    root,
    ...(publicDir === undefined ? {} : { publicDir }),
    served: [...served],
    buildFolders: [...new Set(buildFolders.flatMap((folder) => (folder === undefined ? [] : [shown(paths, folder)])))],
    preprocessed: preprocessed(css.preprocessorOptions),
    shared,
    stories,
    pages,
  }
}

/** The stylesheets of each preprocessor: Sass's two kinds load each other, and so do Stylus's. */
const PREPROCESSED: Record<string, readonly string[]> = { scss: ['scss', 'sass'], sass: ['scss', 'sass'], less: ['less'], styl: ['styl', 'stylus'], stylus: ['styl', 'stylus'] }

/** The kinds of stylesheet the config gives a preprocessor's options for, which can load a file into each: additionalData, loadPaths. */
function preprocessed(options: Readonly<Record<string, unknown>> | undefined): string[] {
  const kinds = Object.entries(options ?? {}).flatMap(([name, value]) => (value === undefined || value === null ? [] : (PREPROCESSED[name] ?? [])))
  return [...new Set(kinds)]
}

/** What the reading of a file needs. */
interface Reading {
  vite: ViteDevServer
  reads: SourceReads
  paths: Paths
  places: Places
}

/** A module's file, without the query of one loaded as if it were in a direction (direction-imports.ts). */
function fileOf(module: string): string {
  return module.replace(/\?.*$/, '')
}

/**
 * The project's file that answers for one that a direction hasn't, at its address there (served.ts); undefined for
 * any other file. What a stylesheet or a page names is then found from that address, and what a module imports from
 * the file's own place.
 */
function standInFor(file: string, root: string): string | undefined {
  return existsSync(file) ? undefined : inPlace(file, root)
}

/** The project's file at the place of a direction's; undefined for any other file. */
function inPlace(file: string, root: string): string | undefined {
  const place = placeIn(fromRoot(root, file) ?? '')
  return place === undefined ? undefined : `${root}/${place.path}`
}

/** What a module's file names, read as what it is: a stylesheet, an HTML page, a view or a module. Undefined for one that names none, like an image. */
async function readNames(module: string, reading: Reading): Promise<Names | undefined> {
  const file = fileOf(module)
  const standIn = standInFor(file, reading.places.root)
  const readFrom = standIn === undefined ? {} : { readFrom: standIn }
  if (isCSSRequest(file)) {
    const text = await readFile(standIn ?? file, 'utf8').catch(() => undefined)
    return text === undefined ? undefined : { ...readFrom, files: await cssNames(cssRefs(text), file, file.slice(file.lastIndexOf('.') + 1), reading), wanted: [], globs: [] }
  }
  if (PAGE.test(file)) {
    const text = await readFile(standIn ?? file, 'utf8').catch(() => undefined)
    if (text === undefined) return undefined
    const { addresses, scripts, css } = pageRefs(text)
    const names: Names = { ...readFrom, files: [...addresses.flatMap((address) => fileAt(address, file, reading.places) ?? []), ...(await cssNames(css, file, 'css', reading))], wanted: [], globs: [] }
    for (const code of scripts) {
      const read = await readSource(`${reading.paths.show(file)}.js`, code, reading.paths.root)
      if (read === undefined) continue
      // The browser asks for what it imports: one from the root is the project's, in a direction too
      const isFromRoot = (specifier: string) => specifier.startsWith('/')
      const { specifiers } = read.loads
      add(names, await loadNames({ ...read.loads, specifiers: specifiers.filter((each) => !isFromRoot(each)) }, file, reading))
      add(names, await loadNames({ specifiers: specifiers.filter(isFromRoot), urls: [], globs: [], styles: [] }, inPlace(file, reading.places.root) ?? file, reading))
    }
    return names
  }
  if (standIn !== undefined) return { files: [standIn], wanted: [], globs: [] }
  if (!isView(file) && !MODULE.test(file)) return undefined
  const read = await reading.reads.read(file, reading.paths.show(file))
  return read === undefined ? undefined : loadNames(read.loads, module, reading)
}

/** What a view or a module loads, as files. */
async function loadNames({ specifiers, urls, globs, styles }: SourceLoads, module: string, reading: Reading): Promise<Names> {
  const file = fileOf(module)
  const names: Names = { files: [], wanted: [], globs: [] }
  for (const { target, wanted } of await Promise.all(specifiers.map((specifier) => leadsTo(reading.vite, specifier, module)))) {
    if (typeof target === 'object') names.files.push(target.file)
    if (wanted !== undefined) names.wanted.push(wanted)
  }
  // A package of the same workspace says where its imports lead, even when one leads nowhere since
  for (const specifier of specifiers) {
    const found = workspacePackage(specifier, file, reading.vite.config.cacheDir)
    if (found !== undefined) names.files.push(found)
  }
  const direction = importerIn(module, [reading.places.root])?.direction
  for (const url of urls) {
    const path = fileAt(url, file, reading.places)
    if (path === undefined) continue
    // A folder's address, as htmlboard's components.js has: any file in it
    if (url.endsWith('/')) names.globs.push(`${path}/**`)
    else names.files.push(direction === undefined || url.startsWith('/') ? path : ownIn(direction, path, reading.places.root))
  }
  for (const pattern of globs) {
    const path = await globPlace(pattern, file, reading)
    if (path === undefined) {
      // Any file of its kind, wherever it is
      names.globs.push(`/**/${pattern.slice(pattern.lastIndexOf('/') + 1)}`)
      continue
    }
    names.globs.push(path)
    // The files it finds are loaded as the others are
    names.files.push(...(await filesLike(path)))
  }
  for (const style of styles) names.files.push(...(await cssNames(cssRefs(style.text), file, style.lang, reading)))
  return names
}

/**
 * The files a stylesheet's names can be. One that isn't a path, like `@import 'some-package/theme.css'`, is
 * also resolved as an import is, for a package of the same workspace. In a direction, one named from the root or
 * through an alias can be the direction's own too (direction-imports.ts), and one that the direction hasn't is the
 * project's, which names others from its own place in a view's styles, and from the direction in a page's.
 */
async function cssNames(refs: readonly CssRef[], file: string, lang: string, reading: Reading): Promise<string[]> {
  const files = refs.flatMap((ref) => cssFiles(ref, file, lang, reading.places))
  const { root } = reading.places
  const direction = placeIn(fromRoot(root, file) ?? '')?.direction
  if (direction !== undefined) {
    const places = files.flatMap((each) => fromRoot(root, each) ?? []).filter((each) => placeIn(each) === undefined)
    files.push(...places.map((each) => `${root}/${pathIn(direction, each)}`))
    files.push(...files.flatMap((each) => standInFor(each, root) ?? []))
  }
  for (const { specifier, kind } of refs) {
    if (kind === 'file' || /^[./]/.test(specifier)) continue
    const { target } = await leadsTo(reading.vite, specifier, file)
    if (typeof target === 'object') files.push(target.file)
  }
  return files
}

/**
 * Where a pattern finds files, absolute, as import.meta.glob places it: from the root for '/…' and from
 * the file for './…' and '../…', as the file's other names are, and else as Vite resolves it, through an
 * alias, a tsconfig.json's paths or a package.json's imports. Undefined when Vite can't.
 */
async function globPlace(pattern: string, file: string, reading: Reading): Promise<string | undefined> {
  if (/^\.{0,2}\//.test(pattern)) return placeOf(pattern, file, reading.places)
  if (pattern.startsWith('**')) return undefined
  const custom = { 'vite:import-glob': { isSubImportsPattern: pattern.startsWith('#') && pattern.includes('*') } }
  const resolved = await reading.vite.environments.client.pluginContainer.resolveId(pattern, file, { custom }).catch(() => null)
  const path = resolved === null || resolved.external ? undefined : normalizePath(resolved.id)
  return path !== undefined && isAbsolute(path) ? path : undefined
}

/** The files a pattern finds now, absolute. */
async function filesLike(pattern: string): Promise<string[]> {
  const magic = pattern.search(/[*?[{(!]/)
  if (magic < 0) return existsSync(pattern) ? [pattern] : []
  const base = pattern.slice(0, pattern.lastIndexOf('/', magic))
  const found = await glob(pattern.slice(base.length + 1), { cwd: base, absolute: true, dot: true, ignore: ['**/node_modules/**', '**/.git/**'] }).catch(() => [])
  return found.map((each) => normalizePath(each))
}

/** The files every design loads, absolute, each with why: the preview file, the config, and the configs every module builds with, the Vite config the config names too. */
function sharedRoots(context: RoutesContext, paths: Paths): Map<string, { why: string; loads: string }> {
  const roots = new Map<string, { why: string; loads: string }>()
  const preview = context.preview()
  if (preview !== undefined) roots.set(preview, { why: "it's the preview file, which every story loads", loads: 'the preview file loads it' })
  const config = context.configFile()
  if (config !== undefined) roots.set(config, { why: "it's Melzin's config", loads: "Melzin's config loads it" })
  const viteConfig = context.viteConfig()
  if (viteConfig !== undefined) roots.set(viteConfig, { why: "it's the Vite config Melzin's config names, which every module builds with", loads: `${paths.show(viteConfig)} loads it` })
  for (const name of BUILD_CONFIGS) {
    const file = join(paths.root, name)
    if (existsSync(file)) roots.set(file, { why: 'it says how every module builds', loads: `${name} loads it` })
  }
  return roots
}

/**
 * The tsconfig.json the root's modules build with, and those it extends, at any depth: the root's own,
 * or the first one above it, as Vite finds it.
 */
function tsconfigs(root: string): string[] {
  let folder = root
  while (!existsSync(join(folder, 'tsconfig.json')) && dirname(folder) !== folder) folder = dirname(folder)
  const first = join(folder, 'tsconfig.json')
  const found = existsSync(first) ? [first] : []
  for (const file of found) {
    let extended: unknown
    try {
      extended = (parseJsonc(readFileSync(file, 'utf8')) as { extends?: unknown } | null)?.extends
    } catch {
      continue // one that isn't JSON breaks every build that reads it, and says so itself
    }
    for (const each of [extended].flat()) {
      const path = typeof each === 'string' ? extendedFile(each, file) : undefined
      if (path !== undefined && !found.includes(path)) found.push(path)
    }
  }
  return found
}

/** Where an `extends` leads: a path from the tsconfig.json, or a package's file. */
function extendedFile(specifier: string, from: string): string | undefined {
  if (specifier.startsWith('.') || isAbsolute(specifier)) {
    const path = join(dirname(from), specifier)
    return existsSync(path) || path.endsWith('.json') ? path : `${path}.json`
  }
  const resolve = createRequire(from).resolve
  for (const each of [specifier, `${specifier}.json`, `${specifier}/tsconfig.json`]) {
    try {
      return normalizePath(resolve(each))
    } catch {}
  }
  return undefined
}

/** The HTML designs and the pages that are views, each with its own file and the folders it can load files from. */
function pagesOf(context: RoutesContext, paths: Paths): Omit<Page, 'reach'>[] {
  // A folder by the way its files are named: from the root ('' for the root itself), or whole outside it
  const folders = context.html.map((folder) => paths.show(join(folder, '-')).replace(/\/?-$/, ''))
  const folderOf = (file: string) => {
    const holding = folders.filter((folder) => folder === '' || file.startsWith(`${folder}/`)).sort((a, b) => b.length - a.length)
    return holding[0] ?? file.replace(/\/?[^/]*$/, '')
  }
  const pages: Omit<Page, 'reach'>[] = []
  for (const design of context.board().designs) {
    if (storyAt(design.url) !== undefined || design.ref === undefined) continue
    const file = design.ref.replace(/[?#].*$/, '') // a variant is its page with a query
    pages.push({ id: design.id, kind: 'design', file, folders: [folderOf(file)] })
  }
  for (const { file, view } of context.index.files()) {
    if (view !== 'page') continue
    const place = placeIn(file)
    pages.push({ id: file, kind: 'view', file, folders: [file, ...(place === undefined ? [] : [place.path])].map(folderOf) })
  }
  return pages
}

/**
 * Where an import leads, as the rules resolve it, but an import of a file's text or address leads to the
 * file too: ./icon.svg?raw changes when icon.svg does. For one that leads to no file, where it would:
 * the path it names, or the one its alias gives.
 */
async function leadsTo(vite: ViteDevServer, specifier: string, importer: string): Promise<{ target: Target; wanted?: string }> {
  // Not a package.json's imports, like #lib/money.ts, which start as a fragment does
  const bare = specifier.replace(/(?<=.)[?#].*$/, '')
  const resolved = await vite.environments.client.pluginContainer.resolveId(bare, importer).catch(() => null)
  if (resolved === null || isMissing(resolved)) {
    const aliased = resolved?.meta?.['vite:alias']?.noResolved === true ? resolved.id.replace(/[?#].*$/, '') : undefined
    const named = /^\.\.?\//.test(bare) ? join(dirname(importer), bare) : bare.startsWith('/') ? join(vite.config.root, bare) : undefined
    const wanted = aliased !== undefined && isAbsolute(aliased) ? aliased : named
    return wanted === undefined ? { target: 'nowhere' } : { target: 'nowhere', wanted: normalizePath(wanted) }
  }
  const file = normalizePath(resolved.id.replace(/[?#].*$/, ''))
  return { target: !resolved.external && isAbsolute(file) && isProjects(file, vite.config.cacheDir) ? { file } : 'elsewhere' }
}

/**
 * The package.json of the package that an import names, when it's a package of the same workspace: found
 * as Node finds a package, in the node_modules folders from the importer up, and followed to its real
 * folder. Undefined for an installed package, whose files git doesn't see change.
 */
function workspacePackage(specifier: string, importer: string, cacheDir: string): string | undefined {
  const name = /^(?:@[^/]+\/[^/]+|[^./@\0][^/]*)/.exec(specifier)?.[0]
  if (name === undefined) return undefined
  for (let folder = dirname(importer); ; folder = dirname(folder)) {
    const file = join(folder, 'node_modules', name, 'package.json')
    if (existsSync(file)) {
      const real = normalizePath(realpathSync(file))
      return isProjects(real, cacheDir) ? real : undefined
    }
    if (dirname(folder) === folder) return undefined
  }
}

/** A folder as the server names files: '' for the root, from the root below it, and whole outside it. */
function shown(paths: Paths, folder: string): string {
  return normalizePath(folder) === normalizePath(paths.root) ? '' : paths.show(folder)
}

function add(names: Names, more: Names): void {
  names.files.push(...more.files)
  names.wanted.push(...more.wanted)
  names.globs.push(...more.globs)
}

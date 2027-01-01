// Melzin's own Vite server. It renders stories whatever builds the app (Vite, Rspack in Meteor,
// Bun, SvelteKit), with the project's own `svelte`, a preview file and the project's import aliases.
// The app's Vite config isn't loaded unless the config asks for it.
//
//   /                      the canvas: every story, and every HTML design of the `html` folders
//   /__melzin/board.json   what the canvas shows, as data
//   /__melzin/index.json   every story, with its frame's URL
//   /__melzin/frame?file=src/Poll.stories.ts&story=AsDesigned   one story, in a page of its own
//   /pages/landing.html?melzin-story=AsDesigned                 a plain HTML page's, at its own address
//
// A view that the config's `views` names needs no stories file: a component that takes no props, and
// a plain HTML page, show as their own AsDesigned (view-index.ts), a component in a frame like any
// story's, and a page as itself, served as written (page-views.ts).
//
// The canvas's other routes, for the pictures of the designs, are in canvas/server/routes.ts. The
// pictures are kept in Melzin's cache, by default node_modules/.cache/melzin/pictures. The commands'
// routes (/__melzin/health.json, and the work of check, shot, inspect and catalog) are in routes/.
//
// Each story shows at each size and in each theme. The themes are found in the CSS the preview file
// loads (themes.ts), when the server starts and again when that CSS or the preview file changes.
//
// A stylesheet whose compile scans the project's files, as Tailwind's does, is compiled again when a
// file it would scan is added (scans.ts), which Vite alone doesn't do: in the root, or in a folder
// outside it that the compile read files in, which the server then watches. The frames get its new
// CSS in place, through Vite's hot update.
//
// A file written again within a moment is followed to its last write (writes.ts), as Vite's watcher
// tells of the first one only.
//
// Vite loads every page open again when it optimizes a package that a page imports for the first time
// and that changes the packages it optimized before, and the server does when the preview file
// changes. The server notes when, and a command whose page was loaded again as it loaded it or used
// it uses it again once Vite is done (routes/reloads.ts).

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import {
  createServer as createViteServer,
  isCSSRequest,
  isFileLoadingAllowed,
  loadConfigFromFile,
  mergeConfig,
  normalizePath,
  searchForWorkspaceRoot,
  type Connect,
  type Environment,
  type EnvironmentModuleNode,
  type HotPayload,
  type InlineConfig,
  type LogLevel,
  type Plugin,
  type PluginOption,
  type ViteDevServer,
} from 'vite'
import { analyzeView } from './analyzer/index.ts'
import { cacheFolder } from './cache.ts'
import type { Board } from './canvas/core/types.ts'
import { probeScript } from './canvas/probe.ts'
import type { FoundBrowser } from './canvas/server/browser.ts'
import { canvasRoutes, type CanvasRoutes } from './canvas/server/routes.ts'
import { display, loadConfig, PREVIEW_FILES, resolveConfig, THEME_ATTRIBUTE, type MelzinConfig, type ResolvedConfig } from './config.ts'
import { installDeterminism } from './determinism.ts'
import { asIfIn } from './direction-imports.ts'
import { directionPlugin, type DirectionPlugin } from './direction-plugin.ts'
import { viewsShown } from './directions.ts'
import { inDirections, placeIn } from './explore.ts'
import { frameCallbacks } from './frame-callbacks.ts'
import { installEventLog } from './frame-log.ts'
import { droppedStylesheets, FRAME_MODULE, frameFile, framesAbove, letGo } from './frame-modules.ts'
import { RELOAD_EVENT, STATUS_ATTRIBUTE, type ReloadEvent, type ViteError } from './frame-state.ts'
import { MelzinError } from './errors.ts'
import { FRAME_PARAMS, FRAME_PATH, INDEX_JSON_PATH, frameErrorHtml, frameHtml, frameUrl, pageUrl, scriptJson, storyAt } from './html.ts'
import { DEFAULT_PORT, PACKAGE_ROOT, VERSION } from './package.ts'
import { asksForModule, servePageViews } from './page-views.ts'
import { pictureFiles, type PictureFiles } from './picture-files.ts'
import { Queues } from './queues.ts'
import { commandRoutes, type CommandRoutes } from './routes/index.ts'
import { isInside, scanOf, scansFile, type Scan } from './scans.ts'
import { addressesOf, answeredBy, asImported, fileAddress, isModule, passedOn } from './served.ts'
import { htmlDesigns, serveHtmlFolders } from './sources/html.ts'
import { isPage } from './sources/htmlboard.ts'
import { storyDesigns } from './sources/stories.ts'
import { AS_DESIGNED, fromRoot, indexPreview, StoryIndex, type PreviewEntry } from './stories.ts'
import { StoryComponents, type Change, type ComponentPath } from './story-components.ts'
import { styleImports } from './style-imports.ts'
import { findThemes } from './themes.ts'
import { installTimeZone } from './time-zone.ts'
import { isPageFile, ViewIndex, type ViewRead } from './view-index.ts'
import { moduleReader, storyComponent, type ComponentFiles, type ReadModule } from './views.ts'
import { followWrites } from './writes.ts'

export { DEFAULT_PORT, FRAME_PATH, INDEX_JSON_PATH, VERSION, frameUrl }

/** The instant every frame's clock is frozen at, unless a story's `now` says otherwise. */
export const DEFAULT_NOW = Date.UTC(2026, 0, 15, 12, 0, 0)

/** The frame runtime and its components, built into dist/ whether the server runs from src/ or dist/. */
const CLIENT_DIR = join(PACKAGE_ROOT, 'dist', 'client')
/** The canvas's script and stylesheet, built the same way. */
const CANVAS_DIR = join(PACKAGE_ROOT, 'dist', 'canvas', 'client')

/**
 * The class Svelte scopes a component's styles with, as a RegExp's source: svelte- and a hash of the
 * file's name as compiled, which may have no digit (svelte-qweyia). It changes from build to build,
 * so the board names it, and the selectors of the canvas, check and inspect leave it out.
 */
export const SCOPING_CLASS = '^svelte-[a-z0-9]+$'
/** The module with a component's own styles, as the Svelte plugin names it after the component's path. */
const STYLES = /[?&]svelte&type=style&lang\.css$/
/** What makes a rule or an animation in them everyone's: `:global(…)`, `:global {…}` and `@keyframes -global-…`. */
const GLOBAL = /:global\b|-global-/
/** The queues that aren't a file's own (State's queues): the preview file's changes, whichever name it has, and the looks for the themes. */
const PREVIEW = 'preview'
const THEMES = 'themes'
/** Saves this close together find the themes once. */
const THEMES_MS = 50
/** And changes this close together show the views once: a folder copied into a direction, or a branch checked out, brings hundreds. */
const VIEWS_MS = 20
/**
 * Files added this close together compile the stylesheets that scan them once. As long as a page waits
 * for its quiet (QUIET_MS), so that files written one by one don't hold a check back with a new
 * stylesheet each.
 */
const ADDED_MS = 300
/** The longest a command waits for Vite to optimize what it found, before it uses a page again. */
const OPTIMIZE_MS = 30_000

export interface ServerOptions {
  /** The project's root. Default: the current folder. */
  root?: string
  /** The config file, from the root. Default: melzin.config.* at the root; `false` reads none. */
  configFile?: string | false
  /** Config to use instead of a file's. */
  config?: MelzinConfig
  /** Default 4321, or the next free port after it. 0 takes any free port. */
  port?: number
  /** The address to listen on, as Vite's `server.host`. Default: localhost. */
  host?: string | boolean
  /** Vite's log level. Default: warn, so only warnings and errors show, under Melzin's own lines. */
  logLevel?: LogLevel
  /** Vite's cache, and the pictures of the designs. Default: node_modules/.cache/melzin at the root. */
  cacheDir?: string
  /**
   * The browser to make the canvas's pictures in, out of sight, and to load the commands' pages in;
   * null for none, and the canvas makes its pictures itself. Default: found (MELZIN_BROWSER names one,
   * or "none"; else Chrome, Chromium, Edge or Firefox, whichever is installed).
   */
  browser?: FoundBrowser | null
  /** How long that browser stays open with nothing to do. Default: a minute. */
  browserIdleMs?: number
  /** The tabs that browser loads the commands' pages in at once. Default: PAGE_TABS (canvas/server/pages.ts). */
  tabs?: number
}

export interface MelzinServer {
  /** Where it listens, like `http://localhost:4321/`. */
  url: string
  config: ResolvedConfig
  index: StoryIndex
  /** The version of the project's Svelte the frames use. */
  svelteVersion: string
  /** The themes stories show in, as they are now. */
  themes(): Themes
  /** What's wrong in the story files and the preview file, as it is now. */
  problems(): { file: string; message: string }[]
  vite: ViteDevServer
  close(): Promise<void>
}

/** The themes stories show in. */
export interface Themes {
  /** The attribute on <html> that holds a frame's theme, or `class`. */
  attribute: string
  /** In order: as the config names them, else light and dark first. None: each story shows in its own look. */
  values: string[]
  /** Where they come from: found in the preview's CSS, named by the config, or off. */
  from: 'css' | 'config' | 'off'
  /** The stylesheets they were found in, from the root. */
  sources: string[]
  /** What couldn't be read looking for them. */
  problem?: string
}

interface State {
  config: ResolvedConfig
  /** The project's root with its links followed, as Vite names the files it resolves. */
  realRoot: string
  index: StoryIndex
  /** The files the config's `views` names, and the views in directions, as last read. */
  views: ViewIndex
  /** The component each story file shows, when something goes by it. */
  components: StoryComponents
  /** Whether Vite can resolve them: until then, no component shows without a stories file. */
  resolves: boolean
  /** What keeps a view that `views` names off the canvas. */
  viewProblems: { file: string; message: string }[]
  /** The next time that the views show, for the changes that wait for it. */
  showing: Promise<void> | undefined
  preview: string | undefined
  /** What the preview file says for the canvas and the frames: its parameters.layout and its time zone. */
  previewEntry: PreviewEntry
  project: string
  themes: Themes
  /** The files read to find the themes: a change to one finds them again. */
  themeFiles: ReadonlySet<string>
  /** When Vite last told the pages open to load again, as performance.now() says: -Infinity until it does. */
  reloadedAt: number
  /** The modules that Vite began to read and has yet to compile, but for the frames' own, by their ids: whether each failed, as a page was told. */
  unfinished: Map<string, boolean>
  /** The changes the server has heard of and has yet to read, one file's after another (queueOf), and the looks for the themes (THEMES). */
  queues: Queues
}

export async function startServer(options: ServerOptions = {}): Promise<MelzinServer> {
  const root = resolve(options.root ?? process.cwd())
  const loaded = options.config === undefined ? await loadConfig(root, options.configFile) : { config: options.config, file: undefined }
  const config = resolveConfig(root, loaded.config, loaded.file)
  const svelteVersion = findSvelte(root)
  if (!existsFile(join(CLIENT_DIR, 'frame.js')) || !existsFile(join(CANVAS_DIR, 'canvas.js'))) {
    throw new MelzinError(`the frame runtime and the canvas aren't built: run "bun run build" in ${PACKAGE_ROOT}`)
  }
  const index = new StoryIndex(root, inDirections(config.stories), inDirections(config.ignore))
  const views = new ViewIndex(root, config.views, config.viewsIgnore, (file, source) => readViewFile(root, file, source))
  await Promise.all([index.build(), views.build()])
  let vite: ViteDevServer | undefined
  const readModule = moduleReader(root)
  const state: State = {
    config,
    realRoot: realPath(root),
    index,
    views,
    components: new StoryComponents((file) => componentPath(state, vite!, file, readModule)),
    resolves: false,
    viewProblems: [],
    showing: undefined,
    preview: config.preview,
    previewEntry: await readPreview(config.preview),
    project: projectName(root),
    themes: configuredThemes(config),
    themeFiles: new Set(),
    reloadedAt: -Infinity,
    unfinished: new Map(),
    queues: new Queues(),
  }
  showViews(state) // the pages: the components wait for Vite
  const cacheDir = options.cacheDir ?? cacheFolder(root)

  const origin = () => vite?.resolvedUrls?.local[0] ?? vite?.resolvedUrls?.network[0] ?? 'http://localhost/'
  const pictures = pictureFiles(state, () => vite!)
  const canvas = canvasRoutes({
    board: () => boardOf(state),
    clientDir: CANVAS_DIR,
    root: config.root,
    picturesDir: join(cacheDir, 'pictures'),
    filesBehind: (path, design) => {
      const file = storyAt(design.url)?.file ?? ''
      return [...pictures.of(path, placeIn(file)?.direction), ...(path === file ? filesToCome(state, file) : [])]
    },
    ...(options.browser === undefined ? {} : { browser: options.browser }),
    ...(options.browserIdleMs === undefined ? {} : { idleMs: options.browserIdleMs }),
    origin,
  })
  const configFile = config.configFile === undefined ? undefined : realPath(config.configFile)
  const viteConfigFile = typeof config.viteConfig === 'string' ? realPath(config.viteConfig) : undefined
  const commands = commandRoutes({
    version: VERSION,
    root: realPath(config.root),
    configFile: () => configFile,
    preview: () => state.preview,
    viteConfig: () => viteConfigFile,
    html: config.html,
    index,
    board: () => boardOf(state),
    themes: () => state.themes,
    problems: () => problemsOf(state),
    vite: () => vite!,
    origin,
    reloadedAt: () => state.reloadedAt,
    optimized: () => optimized(vite!),
    ...(options.browser === undefined ? {} : { browser: options.browser }),
    ...(options.browserIdleMs === undefined ? {} : { idleMs: options.browserIdleMs }),
    ...(options.tabs === undefined ? {} : { tabs: options.tabs }),
  })
  const close = async (server: ViteDevServer) => {
    await commands.close()
    await canvas.close()
    await server.close()
  }
  vite = await createViteServer(await viteConfigFor(state, options, cacheDir, canvas, commands, pictures))
  try {
    await vite.listen()
  } catch (error) {
    await close(vite)
    throw error
  }
  const url = vite.resolvedUrls?.local[0] ?? vite.resolvedUrls?.network[0]
  if (url === undefined) {
    await close(vite)
    throw new MelzinError("the server started but didn't say where it listens")
  }
  const server = vite
  // Once it listens, as Vite's dependencies are then ready for the frames: what the themes need
  // compiled, the frames get from Vite's cache, and the story files' components resolve as the frames'
  // do. A canvas that was quicker, left open as Melzin started again, hears of the board in its themes,
  // with the components that show as their own AsDesigned.
  state.resolves = true
  await Promise.all([findStoryThemes(state, server), findComponents(state)])
  showViews(state)
  canvas.changed([])
  return {
    url,
    config,
    index,
    svelteVersion,
    themes: () => state.themes,
    problems: () => problemsOf(state),
    vite,
    close: () => close(server),
  }
}

/** The themes as the config says them: named, off, or to find in the preview's CSS (none until they're found). */
function configuredThemes(config: ResolvedConfig): Themes {
  const attribute = config.themes?.attribute ?? THEME_ATTRIBUTE
  if (config.themes === null) return { attribute, values: [], from: 'off', sources: [] }
  if (config.themes.values !== undefined) return { attribute, values: [...config.themes.values], from: 'config', sources: [] }
  return { attribute, values: [], from: 'css', sources: [] }
}

/**
 * Finds the themes in the CSS the preview file loads, when the config doesn't name them. One look
 * after another: one whose CSS takes long to compile would otherwise end after the next one, and put
 * back the themes the CSS had before.
 */
function findStoryThemes(state: State, vite: ViteDevServer): Promise<void> {
  return state.queues.add(THEMES, () => lookForThemes(state, vite))
}

async function lookForThemes(state: State, vite: ViteDevServer): Promise<void> {
  const configured = configuredThemes(state.config)
  if (configured.from !== 'css' || state.preview === undefined) {
    state.themes = configured
    state.themeFiles = new Set(state.preview === undefined ? [] : [normalizePath(state.preview)])
    return
  }
  const found = await findThemes(vite.environments.client, fileAddress(state.config.root, state.preview), configured.attribute)
  const before = state.themes
  state.themes = { ...configured, values: found.values, sources: found.sources.map((source) => display(state.config.root, source)) }
  if (found.problem !== undefined) state.themes.problem = found.problem
  state.themeFiles = new Set([...found.files, normalizePath(state.preview)])
  if (found.problem !== undefined && found.problem !== before.problem) vite.config.logger.warn(`melzin: the themes couldn't all be read: ${found.problem}`, { timestamp: true })
}

/** What the preview file says for the canvas and the frames, read from its source. */
async function readPreview(preview: string | undefined): Promise<PreviewEntry> {
  if (preview === undefined) return { problems: [] }
  try {
    return indexPreview(preview, await readFile(preview, 'utf8'))
  } catch {
    return { problems: [] } // gone meanwhile
  }
}

/** What's wrong: in the story files, in the sizes and themes they name, in the views `views` names and in the preview file. */
function problemsOf(state: State): { file: string; message: string }[] {
  const preview = state.preview === undefined ? [] : state.previewEntry.problems.map((message) => ({ file: display(state.config.root, state.preview!), message }))
  return [...state.index.problems(), ...storyDesigns(state.index.files(), storySettings(state)).problems, ...state.viewProblems, ...preview]
}

/** What a view's file is: a page, whole or not, or a component that takes props or doesn't, or that can't be read. */
async function readViewFile(root: string, file: string, source: string): Promise<ViewRead | { kind: 'component' }> {
  if (isPageFile(file)) return { kind: 'page', whole: isPage(source) }
  const view = await analyzeView(file, source, root)
  return 'problem' in view ? { kind: 'component' } : { kind: 'component', takesProps: view.stage > 1 }
}

/**
 * Puts in the index the views that show with no stories file of their own, as they are now (directions.ts):
 * the pages, and the components once it's known which ones the story files show.
 */
function showViews(state: State): void {
  const { index, views, components } = state
  const shown = viewsShown({ views: views.read(), isNamed: views.isNamed, storyFiles: index.storyFiles(), components: components.known })
  index.setViews(state.resolves ? shown.stories : shown.stories.filter((view) => view.view === 'page'))
  state.viewProblems = shown.problems
}

/** Does it once for all the changes that come together. */
function showViewsSoon(state: State): Promise<void> {
  state.showing ??= sleep(VIEWS_MS).then(() => {
    state.showing = undefined
    showViews(state)
  })
  return state.showing
}

/**
 * Finds the component each story file shows, when something goes by it: a component that `views` names shows once,
 * through its stories when it has some, and an alternative beside what it stands in for. After a change, finds those
 * that it can matter to. Resolves to whether it looked for any.
 */
async function findComponents(state: State, change?: Change): Promise<boolean> {
  const { index, components } = state
  const isInDirection = (file: string) => placeIn(file) !== undefined
  const isNeeded = state.config.views.length > 0 || [...state.views.read().keys()].some(isInDirection) || index.storyFiles().some(({ file }) => isInDirection(file))
  if (!isNeeded) components.stop()
  else if (components.areKept && change !== undefined) return components.update(change)
  else await components.start(index.storyFiles().map(({ file }) => file))
  return isNeeded
}

/** How the component that a story file shows is found: in no file when it names none that resolves. Undefined once the story file has gone. */
async function componentPath(state: State, vite: ViteDevServer, file: string, read: ReadModule): Promise<ComponentPath | undefined> {
  const storyFile = state.index.get(file)
  if (storyFile === undefined) return undefined
  const { files, specifiers } = await storyComponent(vite, state.config.root, storyFile, read).catch((): ComponentFiles => ({ files: [], specifiers: [] }))
  return { specifiers, files: files.map((path) => fromRoot(state.config.root, path) ?? fromRoot(state.realRoot, path)) }
}

/**
 * The version of the project's own `svelte`, which the frames compile and render with. Throws when
 * there's none, or it isn't Svelte 5. It looks where Vite will, in the node_modules folders from the
 * root up, rather than ask the runtime: without a node_modules, Bun would find it in its global cache.
 */
export function findSvelte(root: string): string {
  for (let folder = root; ; folder = dirname(folder)) {
    const manifest = join(folder, 'node_modules', 'svelte', 'package.json')
    if (existsFile(manifest)) {
      const version = String(JSON.parse(readFileSync(manifest, 'utf8')).version)
      if (Number.parseInt(version, 10) < 5) throw new MelzinError(`Melzin needs Svelte 5, and this project has svelte ${version}`)
      return version
    }
    if (dirname(folder) === folder) break
  }
  throw new MelzinError(`there's no Svelte in ${root}. Melzin renders stories with the project's own Svelte 5: npm install --save-dev svelte`)
}

async function viteConfigFor(state: State, options: ServerOptions, cacheDir: string, canvas: CanvasRoutes, commands: CommandRoutes, pictures: PictureFiles): Promise<InlineConfig> {
  const { config, index } = state
  const root = config.root
  // The story files, the components `views` names, and those in directions: pages load their scripts as they're
  // written. One in a direction that stands in for nothing shows nowhere, and if it can't load, Vite finds no packages
  const isInPlace = (file: string) => state.views.isNamed(file) || existsFile(join(root, placeIn(file)?.path ?? file))
  const components = [...state.views.read()].filter(([file, view]) => view.kind === 'component' && isInPlace(file)).map(([file]) => file)
  const entries = [...index.storyFiles().map((file) => file.file), ...components]
  if (config.preview !== undefined) entries.push(display(root, config.preview))
  const roots = rootsOf(state)
  const directions = directionPlugin(roots)
  const melzin: InlineConfig = {
    configFile: false,
    root,
    base: '/',
    mode: 'development',
    appType: 'custom',
    cacheDir,
    publicDir: config.publicDir,
    clearScreen: false,
    logLevel: options.logLevel ?? 'warn',
    resolve: { alias: config.alias, dedupe: ['svelte'] },
    server: {
      port: options.port ?? DEFAULT_PORT,
      strictPort: false,
      ...(options.host === undefined ? {} : { host: options.host }),
      fs: { allow: [searchForWorkspaceRoot(root), CLIENT_DIR] },
      watch: { ignored: ['**/.meteor/local/**', '**/.svelte-kit/**'] },
    },
    // Vite finds the dependencies to prebundle from the stories, rather than from HTML pages.
    optimizeDeps: { entries },
    plugins: melzinPlugins(state, canvas, commands, roots, directions),
  }

  // Svelte swaps a saved component in place, but its swap doesn't reach a story file loaded again:
  // the frames render their story again instead, with every module that changed (client/frame.ts).
  // It names the files it marks elements with from the root, wherever Melzin runs from.
  const melzinSvelte = () => svelte({ compilerOptions: { hmr: false, rootDir: root } })
  let merged: InlineConfig
  if (config.viteConfig === false) {
    merged = mergeConfig(melzin, { plugins: [melzinSvelte()] })
  } else {
    const file = config.viteConfig === true ? undefined : config.viteConfig
    const loaded = await loadConfigFromFile({ command: 'serve', mode: 'development' }, file, root, options.logLevel ?? 'warn')
    if (loaded === null) throw new MelzinError(`"viteConfig" is on, but there's no vite.config.* in ${root}`)
    const app = loaded.config
    // The app's config usually has the Svelte plugin already, with its own options; two would clash.
    const hasSvelte = (await flatPlugins(app.plugins)).some((plugin) => plugin.name.startsWith('vite-plugin-svelte'))
    merged = mergeConfig(app, hasSvelte ? melzin : mergeConfig(melzin, { plugins: [melzinSvelte()] }))
  }
  if (typeof config.vite === 'function') merged = (await config.vite(merged)) ?? merged
  else if (config.vite !== undefined) merged = mergeConfig(merged, config.vite)
  // What the frames depend on stays Melzin's, whatever the merges did. What a direction imports comes before any
  // plugin of the app's, which would find the project's file by a name of its own
  return { ...merged, plugins: [directions.plugin, merged.plugins, directions.addresses, pictures.plugin], configFile: false, root, base: '/', appType: 'custom' }
}

/** The root as the watcher names files, and as Vite does once it has followed the links. */
function rootsOf(state: State): string[] {
  return [...new Set([state.config.root, state.realRoot].map((root) => normalizePath(root)))]
}

async function flatPlugins(option: PluginOption): Promise<Plugin[]> {
  const value = await option
  if (!value) return []
  if (Array.isArray(value)) return (await Promise.all(value.map(flatPlugins))).flat()
  return [value as Plugin]
}

function melzinPlugins(state: State, canvas: CanvasRoutes, commands: CommandRoutes, roots: readonly string[], directions: DirectionPlugin): Plugin[] {
  let vite: ViteDevServer
  let themesTimer: ReturnType<typeof setTimeout> | undefined
  let scanned: ReturnType<typeof scannedStylesheets> | undefined
  const callbacks = frameCallbacks(roots, () => vite)
  const imports = styleImports(roots)
  /** The pages that a tab has shown by themselves, by their addresses: nobody loads one of those again but Vite's client, where its modules bring that. */
  const alone = new Set<string>()
  /** The stories file that lends its stories to each frames' module, as it was last written, by its id: undefined for stories of its own, null when it had none to show. */
  const lenders = new Map<string, string | undefined | null>()
  const lenderOf = (id: string) => {
    const entry = state.index.get(frameFile(id) ?? '')
    return entry === undefined ? null : entry.borrows
  }
  /** Has the frames of these modules load again, with the modules written anew: those that have the stylesheet, when one is given. */
  const loadAgain = (frames: Iterable<EnvironmentModuleNode>, stylesheet?: string) => {
    const { moduleGraph, hot } = vite.environments.client
    const files = [...frames].flatMap((module) => {
      moduleGraph.invalidateModule(module)
      return frameFile(module.id) ?? []
    })
    if (files.length > 0) hot.send(RELOAD_EVENT, { files, ...(stylesheet === undefined ? {} : { stylesheet }) } satisfies ReloadEvent)
  }
  /** Has those load again that another stories file lends its stories now: theirs was renamed, or a file took its place. And those that had none to show, once they do. */
  const followLenders = () => {
    const outdated = [...lenders].flatMap(([id, lender]) => {
      const now = lenderOf(id)
      return now === null || now === lender ? [] : [id]
    })
    for (const id of outdated) lenders.delete(id) // told once, until they ask for it
    loadAgain(outdated.flatMap((id) => vite.environments.client.moduleGraph.getModuleById(id) ?? []))
  }
  const pages = {
    root: state.config.root,
    publicDir: state.config.publicDir,
    page: (file: string) => {
      const entry = state.index.get(file)
      return entry?.view === 'page' ? entry : undefined
    },
    hasPages: () => state.index.files().some(({ view }) => view === 'page'),
    isServed: (path: string) => isFileLoadingAllowed(vite.environments.client.config, normalizePath(path)),
    themeAttribute: () => state.themes.attribute,
    now: DEFAULT_NOW,
  }
  // After Vite has seen the change too, so the CSS is read as it is now; then the canvases see the
  // stories in the themes found
  const findAgain = () => {
    clearTimeout(themesTimer)
    themesTimer = setTimeout(
      () =>
        void findStoryThemes(state, vite)
          .catch((error) => vite.config.logger.error(String(error)))
          .finally(() => canvas.changed([])),
      THEMES_MS,
    )
  }
  const main: Plugin = {
    name: 'melzin',
    enforce: 'pre',
    resolveId(id) {
      return id.startsWith(`${FRAME_MODULE}?`) ? `\0${id}` : undefined
    },
    load: {
      // Before the app's own plugins, which load some modules themselves
      order: 'pre',
      async handler(id) {
        const file = frameFile(id)
        if (file === undefined) {
          // One that failed stays so until it's whole: the look for the themes has the preview's stylesheets compiled too
          if (this.environment.name === 'client' && !state.unfinished.has(id)) state.unfinished.set(id, false)
          return STYLES.test(id) ? stylesAsSaved(this.environment, id) : undefined
        }
        const leftOut = await callbacks.leftOut(id, state.index.get(file))
        const takesProps = await callbacks.takesProps(id)
        lenders.set(id, lenderOf(id))
        return frameModule(state, file, leftOut, takesProps)
      },
    },
    // After Vite's own hook has put what a stylesheet's compile read in the module graph
    transform: {
      order: 'post',
      handler(_code, id) {
        if (this.environment.name !== 'client') return
        if (isCSSRequest(id)) scanned?.compiled(id)
        state.unfinished.delete(id)
      },
    },
    configureServer(server) {
      vite = server
      const failing = followSent(state, server)
      followDropped(server, loadAgain)
      // The themes come from the CSS the preview loads, found again once it compiles anew
      const stylesheets = (scanned = scannedStylesheets(state, server, findAgain))
      const writes = followWrites(server.watcher)
      server.httpServer?.on('close', () => {
        clearTimeout(themesTimer)
        stylesheets.close()
        writes.close()
      })
      server.middlewares.use((request, response, next) => {
        const page = request.headers['sec-fetch-dest'] === 'document' ? asImported((request.url ?? '').replace(/[?#].*$/s, '')) : undefined
        if (page?.endsWith('.html') === true) alone.add(page)
        if (request.url !== undefined) request.url = answeredBy(request.url, state.config)
        if (canvas.handle(request, response) || commands.handle(request, response) || servePageViews(request, response, pages) || serveHtmlFolders(state.config.root, state.config.html, request, response)) return
        route(state, vite, request, response)
          .then((handled) => handled || passOn(state, vite, request, response))
          .then((handled) => handled || next(), next)
      })
      server.watcher.on('add', stylesheets.added)
      // The stories and the themes as they are now; then the canvases hear of the file, and of the
      // board if it changed. A frame takes the change itself, through Vite's hot reload.
      const changed = ({ removed = false, comes = false }) => (path: string) => {
        if (state.themeFiles.has(normalizePath(path))) findAgain()
        state.queues
          .add(queueOf(state.config, path), async () => {
            const previewChanged = await fileChanged(state, vite, path, { removed, comes })
            followLenders()
            return previewChanged
          })
          .then((previewChanged) => previewChanged && findAgain())
          .finally(() => canvas.changed(addressesOf(path, state.config, directionsOf(state), comes)))
          .catch((error) => vite.config.logger.error(String(error)))
      }
      server.watcher.on('add', changed({ comes: true }))
      server.watcher.on('change', changed({}))
      server.watcher.on('unlink', changed({ removed: true }))
      return () => void server.middlewares.use(failing) // after all that Vite answers with
    },
    // A module that imports a file that isn't there fails, so a page that loads it doesn't ask for the file, and isn't
    // among those that use it. Vite tries such modules again as a file comes, and their pages load again with them.
    // A page in a direction can have asked for the project's at a place of its own, and failed at it.
    hotUpdate({ type, modules }) {
      if (type === 'create') canvas.changed(modules.flatMap(({ url }) => addressesOf(join(state.config.root, url.replace(/\?.*$/s, '')), state.config, directionsOf(state))))
    },
  }
  // A save that changes which callbacks the frames leave out sends them their module, written anew. Vite
  // awaits this before it tells the frames, and might tell them nothing of a view whose types alone changed.
  // And a file that comes to a direction, or leaves it, has the frames that find another in its place load again.
  // In place, they would keep what the one before brought, such as its styles, as Vite takes those out of a page
  // only once nothing imports them, in any page.
  // It comes after the Svelte plugin of the app's own Vite config, which tells them only what changed since
  // the component was last compiled: a page that asked for it while this ran first would have had it compiled
  // as saved, and the other pages would then hear of no change
  const saves: Plugin = {
    name: 'melzin:saves',
    enforce: 'post',
    hotUpdate: {
      order: 'post',
      async handler(change) {
        const { name, moduleGraph, hot } = this.environment
        if (name !== 'client') return undefined // where the frames are
        const changed = new Set(change.modules)
        // A stylesheet that missed the file that came isn't compiled, nor is the component whose own it is. And Vite learns
        // what one imports as it compiles: a save may put right a mistake that kept it from that, in a stylesheet that it
        // imports or, when it's one itself, in anything that it reads.
        const wasMissed = change.type === 'create' && (await imports.foundMissed(change.file))
        for (const [id, hasFailed] of state.unfinished) {
          if (!wasMissed && !(hasFailed && (isCSSRequest(change.file) || isCSSRequest(id)))) continue
          // With the rest of its file, as if that were saved: a component's styles may have been asked for meanwhile
          for (const module of moduleGraph.getModulesByFile(id.replace(/\?.*$/s, '')) ?? []) changed.add(module)
        }
        // Vite tells nobody of a module that it never read whole, as of one that was broken when its first frame
        // opened, or that named a file that wasn't there: those that wait for it load it again. Nobody waits for one
        // that Vite never began to read, as what a view loads only once it's needed, unless it has gone
        for (const module of changed) {
          if (module.isSelfAccepting !== undefined || (change.type === 'update' && !state.unfinished.has(module.id ?? ''))) continue
          for (const frames of framesAbove(module)) changed.add(frames)
        }
        for (const id of await callbacks.outdated(change)) {
          const frames = moduleGraph.getModuleById(id)
          if (frames !== undefined) changed.add(frames)
        }
        const importers = directions.outdatedBy(change, moduleGraph)
        const { modules: told, addresses } = letGo(changed, moduleGraph)
        if (addresses.length > 0) {
          hot.send(RELOAD_EVENT, { files: [], modules: addresses } satisfies ReloadEvent)
          for (const path of alone) hot.send({ type: 'full-reload', path })
        }
        if (importers.length === 0) return told

        for (const module of [...changed, ...importers]) moduleGraph.invalidateModule(module)
        const again = new Set(importers.flatMap((module) => framesAbove(module)))
        loadAgain(again)
        // The others hear of it from Vite, as of any other change
        return told.filter((module) => {
          const frames = framesAbove(module)
          return frames.length === 0 || frames.some((frame) => !again.has(frame))
        })
      },
    },
  }
  return [imports.plugin, main, saves]
}

/**
 * Has a component compiled as it is now before the Svelte plugin writes the module with its styles, which it
 * takes from the component's last compile. A save tells the frames of both at once, and one can ask for the
 * styles first: they'd be the save before's, and stay so until the next save. For a component whose styles
 * were taken away, which no longer imports them, it resolves to none: the plugin would write the last it had.
 */
async function stylesAsSaved(environment: Environment, id: string): Promise<string | undefined> {
  if (environment.mode !== 'dev') return undefined
  const file = id.slice(0, id.indexOf('?'))
  const component = environment.moduleGraph.getModuleById(file)
  if (component === undefined) return undefined
  const isWhole = await environment.transformRequest(component.url).then(() => true, () => false) // the frame hears why as it asks for the component
  // One that names a file that isn't there compiles, and has its styles, but Vite never learns what it imports
  if (!isWhole) return undefined
  // Whatever else this address asks for: the look for the themes has `direct` in it too (themes.ts)
  return [...component.importedModules].some((imported) => imported.id !== null && imported.id.startsWith(`${file}?`) && STYLES.test(imported.id)) ? undefined : ''
}

/**
 * Compiles again the stylesheets whose compile scans the project's files, as Tailwind's does, when a
 * file they would scan is added (scans.ts): Vite compiles a stylesheet again when a file its last
 * compile read changes, but it doesn't know of a file added since. What each compile read is noted as
 * it compiles, and from then on the server watches the folders outside the root it read files in, as
 * Vite watches only the root. Once a burst of such files is over, each stylesheet that scans them goes
 * to the frames open through Vite's hot update, which they take in place, and compiles anew as they
 * ask for it; then `sent` is called, as it is when Vite or a plugin sent them already.
 */
function scannedStylesheets(state: State, vite: ViteDevServer, sent: () => void) {
  /** Where each stylesheet's last compile read files of the kinds Tailwind scans, for those that read any. */
  const scans = new Map<EnvironmentModuleNode, Scan>()
  /** The folders outside the root the server watches for them, from the root. */
  const watched = new Set<string>()
  /** The stylesheets that scan the files added in this burst, each with when Vite last sent it, as it was when the last of them was added. */
  const burst = new Map<EnvironmentModuleNode, number>()
  let timer: ReturnType<typeof setTimeout> | undefined
  // From the root as the watcher names its files, or from its real path as Vite names the files a
  // compile read, and from where the root really is for a file outside it. A path on another drive is
  // left out.
  const fromProject = (path: string) => {
    const from = fromRoot(state.config.root, path) ?? normalizePath(relative(state.realRoot, path))
    return isAbsolute(from) ? undefined : from
  }
  // Vite gives its watcher each file outside the root that a compile read, and the watcher tells of no
  // file it was given: one added while a stylesheet compiles, for the themes say, would go unheard. So the
  // files in the folders watched here are left to the watcher, which finds each one and tells of it.
  const watch = vite.watcher.add.bind(vite.watcher)
  vite.watcher.add = (paths) => watch([paths].flat().filter((path) => !isInside(watched, fromProject(path) ?? '')))
  // Once a burst, as a stylesheet may have read a thousand files, and a checkout add as many
  const send = () => {
    timer = undefined
    for (const [stylesheet, sentThen] of burst) {
      // Unless Vite, or a plugin, sent it since, compiled with the files added
      if (stylesheet.lastHMRTimestamp === sentThen) void vite.environments.client.reloadModule(stylesheet)
    }
    const any = burst.size > 0
    burst.clear()
    if (any) sent()
  }
  return {
    /** Notes what the stylesheet `id` read as it compiled, once Vite has put it in the module graph. */
    compiled(id: string) {
      const stylesheet = vite.environments.client.moduleGraph.getModuleById(id)
      if (stylesheet === undefined) return
      const scan = scanOf([...stylesheet.importedModules].flatMap((imported) => (imported.file === null ? [] : (fromProject(imported.file) ?? []))))
      if (scan.folders.size === 0 && scan.outside.length === 0) {
        scans.delete(stylesheet)
        return
      }
      scans.set(stylesheet, scan)
      for (const folder of scan.outside) {
        if (watched.has(folder)) continue
        watched.add(folder)
        vite.watcher.add(resolve(state.realRoot, folder))
      }
    },
    added(path: string) {
      const file = fromProject(path)
      if (file === undefined) return
      let scannedBy = 0
      for (const [stylesheet, scan] of scans) {
        if (!scansFile(scan, file)) continue
        burst.set(stylesheet, stylesheet.lastHMRTimestamp)
        scannedBy++
      }
      // A file no stylesheet scans doesn't make the burst last longer
      if (scannedBy === 0) return
      clearTimeout(timer)
      timer = setTimeout(send, ADDED_MS)
    },
    close() {
      clearTimeout(timer)
    },
  }
}

/**
 * Sees what Vite sends to the pages open, as it tells no plugin of it. It notes when they're told to load again, for the
 * commands (routes/reloads.ts): Vite tells them all (`full-reload`) when it optimized packages anew, when the server
 * does as the preview file changes, and when a change reaches no module that takes it in place; and the server tells a
 * direction's frames, as a file they load gives way to another. It has the root's index.html load again alone: an app shows
 * it at all its addresses, so Vite's client takes it for every page. And it says which frames an error is for. It gives a
 * handler for the requests that Vite couldn't answer, to run before Vite tells the pages why: it notes the module that failed.
 */
function followSent(state: State, vite: ViteDevServer): Connect.ErrorHandleFunction {
  const { hot, moduleGraph } = vite.environments.client
  const send = hot.send.bind(hot) as (...args: unknown[]) => void
  /** The module that a page asked for and couldn't have, while Vite tells the pages why. */
  let failing: EnvironmentModuleNode | undefined
  /** The story files whose frames an error is for, when something says so. The file it's in may be one that Vite knows nothing of, as a stylesheet that another imports. */
  const framesOf = (id: string | undefined) => {
    const modules = failing !== undefined ? [failing] : id === undefined ? undefined : moduleGraph.getModulesByFile(normalizePath(id.replace(/\?.*$/s, '')))
    return modules === undefined ? undefined : [...new Set([...modules].flatMap((module) => framesAbove(module)).flatMap((module) => frameFile(module.id) ?? []))]
  }
  hot.send = ((...args: unknown[]) => {
    const [payload] = args as [string | HotPayload]
    if (payload === RELOAD_EVENT || (typeof payload === 'object' && payload.type === 'full-reload')) state.reloadedAt = performance.now()
    if (typeof payload === 'object' && payload.type === 'error') send({ ...payload, err: { ...payload.err, frames: framesOf(payload.err.id) } } satisfies HotPayload & ViteError)
    // The client leaves out a path's first character to see which page it names
    else if (typeof payload === 'object' && payload.type === 'full-reload' && payload.path === '/index.html') send({ ...payload, path: '.index.html' } satisfies HotPayload)
    else send(...args)
  }) as typeof hot.send

  const moduleAt = async (url: string) => moduleGraph.getModuleByUrl(decodeURI(url))
  return async (error, request, _response, next) => {
    failing = await moduleAt(request.url ?? '').catch(() => undefined)
    const id = failing?.id ?? ''
    if (state.unfinished.has(id)) state.unfinished.set(id, true)
    next(error) // Vite has told the pages once this returns
    failing = undefined
  }
}

/**
 * Sees a module that was saved stop importing a stylesheet, by itself or with another module, and has the frames that no
 * longer load it load again, without its styles. Vite takes them out of the pages only once no module imports the
 * stylesheet, and here another view may, or the current version, when a direction began as a copy of it. And it puts them
 * back in those pages once the stylesheet is saved.
 */
function followDropped(vite: ViteDevServer, loadAgain: (frames: Iterable<EnvironmentModuleNode>, stylesheet?: string) => void): void {
  const { moduleGraph } = vite.environments.client
  // Where Vite puts what a module imports once it has compiled it
  const update = moduleGraph.updateModuleInfo.bind(moduleGraph)
  moduleGraph.updateModuleInfo = async (module, ...imports) => {
    const before = module.importedModules
    const unused = await update(module, ...imports)
    for (const { stylesheet, id, frames } of droppedStylesheets(module, before)) {
      if (!(await isScoped(stylesheet))) loadAgain(frames, id)
    }
    return unused
  }
}

/** Whether a stylesheet is a component's own, with rules for that component's elements alone: in a page without it they change nothing. */
async function isScoped({ id, file }: EnvironmentModuleNode): Promise<boolean> {
  if (!STYLES.test(id ?? '') || file === null) return false
  const source = await readFile(file, 'utf8').catch(() => undefined) // gone, with what it said
  return source !== undefined && !GLOBAL.test(source)
}

/**
 * Resolves once Vite has optimized the packages it found the pages import, and loaded the pages open
 * again if it had to; at the latest after OPTIMIZE_MS.
 */
async function optimized(vite: ViteDevServer): Promise<void> {
  const until = Date.now() + OPTIMIZE_MS
  for (;;) {
    // The metadata is new after each time Vite optimizes, and may have more packages to optimize
    const discovered = Object.values(vite.environments.client.depsOptimizer?.metadata.discovered ?? {})
    const processing = discovered.flatMap((dep) => (dep.processing === undefined ? [] : [dep.processing]))
    const left = until - Date.now()
    if (processing.length === 0 || left <= 0) break
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([Promise.all(processing), new Promise((resolve) => (timer = setTimeout(resolve, left)))])
    clearTimeout(timer)
  }
  // Vite tells the pages to load again just after it's done, a step after the promises resolve
  await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Serves Melzin's own pages. Resolves to false for every other request, which Vite then serves. */
async function route(state: State, vite: ViteDevServer, request: IncomingMessage, response: ServerResponse): Promise<boolean> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false
  const url = new URL(request.url ?? '/', 'http://melzin.invalid')
  if (url.pathname === INDEX_JSON_PATH) {
    send(response, 200, 'application/json; charset=utf-8', `${JSON.stringify(indexJson(state), null, 2)}\n`)
    return true
  }
  if (url.pathname !== FRAME_PATH) return false
  const file = url.searchParams.get('file') ?? ''
  // A frame that a save loads again can ask before the save is read, and its page starts in its time zone
  await state.queues.done(resolve(state.config.root, file), PREVIEW)
  const lender = state.index.get(file)?.borrows
  if (lender !== undefined) await state.queues.done(resolve(state.config.root, lender))

  const story = url.searchParams.get('story') ?? ''
  const entry = state.index.get(file)
  if (entry === undefined) {
    send(response, 404, 'text/html; charset=utf-8', frameErrorHtml(notAStoryFile(state, file)))
    return true
  }
  const theme = url.searchParams.get('theme') || undefined
  if (entry.view === 'page') {
    // A page's frame is the page itself, at its own address, where its links to its own files work
    response.statusCode = 302
    response.setHeader('Location', pageUrl(entry.file, story, theme))
    response.setHeader('Cache-Control', 'no-store')
    response.end()
    return true
  }
  const found = entry.stories.find((candidate) => candidate.story === story)
  const title = found === undefined ? `${story || 'No story'} · ${entry.title}` : `${found.name} · ${found.title}`
  const timeZone = found?.timeZone ?? state.previewEntry.timeZone
  // A theme named light or dark is the system's mode too, wherever the frame is opened
  const scheme = theme === 'light' || theme === 'dark' ? theme : undefined
  const html = frameHtml({
    title,
    theme: theme === undefined ? undefined : { attribute: state.themes.attribute, value: theme },
    // The probe first, so the canvas hears of every file the story loads and the page is in its mode;
    // then the frozen clock and randomness seeded alike in every version of a story, its time zone, and the log
    // of what happens in the frame
    setup: [
      probeScript(scheme),
      `(${installDeterminism.toString()})(globalThis, ${scriptJson(`${entry.borrows ?? placeIn(file)?.path ?? file}:${story}`)}, ${DEFAULT_NOW});`,
      `(${installTimeZone.toString()})(globalThis${timeZone === undefined ? '' : `, ${scriptJson(timeZone)}`});`,
      `(${installEventLog.toString()})(globalThis, ${scriptJson(FRAME_PARAMS)});`,
    ].join('\n'),
    module: `${FRAME_MODULE}?file=${encodeURIComponent(file)}`,
  })
  send(response, 200, 'text/html; charset=utf-8', await vite.transformIndexHtml(request.url ?? FRAME_PATH, html))
  return true
}

/**
 * Answers a page that asks for a module with one that passes it on, when the modules that import it have another
 * address for it: in a direction the project's own, and once it's saved Vite's, with the time of that. At two
 * addresses it would run twice, with two of what it holds. Resolves to false for every other request. It isn't a
 * plugin's module, as Vite would then know of one more that imports the other, and that takes no change in place: a
 * save of what a view imports too would load every frame again.
 */
async function passOn(state: State, vite: ViteDevServer, request: Connect.IncomingMessage, response: ServerResponse): Promise<boolean> {
  const { headers, originalUrl, url = '' } = request
  // As a browser asks for a module, whether a <script>, a preload or an import names it
  if (headers['sec-fetch-dest'] !== 'script' || headers['sec-fetch-mode'] !== 'cors') return false
  const { client } = vite.environments
  const address = asImported(url)
  if (address === undefined) return false
  const wasSaved = (client.moduleGraph.urlToModuleMap.get(address)?.lastHMRTimestamp ?? 0) > 0
  if (url === originalUrl && !wasSaved) return false
  // Of one that doesn't compile, Vite says why as the page asks for it at its own address
  const compiled = await client.transformRequest(address).catch(() => null)
  const module = await client.moduleGraph.getModuleByUrl(address)
  // Not what a plugin writes, nor a file of the public folder, which Vite serves as it is
  if (!existsFile(module?.file ?? '')) return false
  // Nor what can be a classic script, which a browser asks for in the same way when it has `crossorigin`
  if (!isModule(compiled?.code ?? '') && !asksForModule(request, state.config)) return false
  send(response, 200, 'text/javascript; charset=utf-8', passedOn(address, module?.lastHMRTimestamp ?? 0, compiled?.code ?? ''))
  return true
}

function notAStoryFile(state: State, file: string): string {
  const files = state.index.storyFiles().map((candidate) => candidate.file)
  const known = files.length === 0 ? 'There are no story files yet.' : `The story files are: ${files.join(', ')}.`
  const { views } = state.config
  const asked = file === '' ? "The frame's address names no story file (?file=…)." : `${file} isn't a story file${views.length === 0 ? '' : ', nor a view with no stories file'}.`
  const shown = views.length === 0 ? '' : ` Views with no stories file match ${views.join(', ')}, and a component among them shows while it takes no props.`
  return `${asked} Story files match ${state.config.stories.join(', ')}.${shown} ${known}`
}

/**
 * The module a frame loads: it imports the project's Svelte, Melzin's runtime, and then the story.
 * It takes Vite's hot updates of the story file and the preview file, which load through it: it runs
 * anew in the frames that have it, and renders their story again, in place. `leftOut`: the `on…` props
 * the frames leave out when a story doesn't set them, and `takesProps`: whether the view takes any, when it can
 * be told (frame-callbacks.ts).
 */
function frameModule(state: State, file: string, leftOut: readonly string[], takesProps: boolean | undefined): string {
  const { root } = state.config
  const entry = state.index.get(file)
  if (entry === undefined || entry.view === 'page') {
    // Only story files: the frame page checks too, but a file can go between the page and its module. Its page says so,
    // or a picture of it would wait for the story, and loads again once it's back, as the server tells it (followLenders)
    const says = JSON.stringify(notAStoryFile(state, file))
    return [
      `import.meta.hot?.on(${JSON.stringify(RELOAD_EVENT)}, ({ files }) => { if (files.includes(${JSON.stringify(file)})) location.reload(); });`,
      `if (window.__melzin.status === 'loading') {`,
      `  Object.assign(window.__melzin, { status: 'error', error: ${says} });`,
      `  document.documentElement.setAttribute(${JSON.stringify(STATUS_ATTRIBUTE)}, 'error');`,
      `}`,
      `throw new Error(${says});`,
      '',
    ].join('\n')
  }
  const direction = placeIn(file)?.direction
  /** Imports a file of the project's, which in a direction's frame imports what it would once the direction is in place. */
  const importOf = (path: string) => {
    const address = fileAddress(root, resolve(root, path))
    return `import(${JSON.stringify(direction === undefined ? address : asIfIn(direction, address))})`
  }
  const preview = state.preview === undefined ? 'null' : `() => ${importOf(state.preview)}`
  let stories = `import(${JSON.stringify(fileAddress(root, resolve(root, file)))})`
  if (entry.borrows !== undefined) {
    // An alternative in the stories of what it stands in for
    stories = `Promise.all([${stories}, ${importOf(entry.borrows)}]).then(([view, stories]) => storiesFor(view.default, stories, ${takesProps ?? entry.view === undefined}))`
  } else if (entry.view === 'component') {
    // A component with no stories file is its own story file: it renders as it's written, its AsDesigned
    stories = `${stories}.then((view) => ({ default: { component: view.default }, ${JSON.stringify(AS_DESIGNED)}: {} }))`
  }
  return [
    `import { mount, unmount, tick } from "svelte";`,
    `import Frame, { stateOf } from ${JSON.stringify(fileAddress(root, join(CLIENT_DIR, 'Frame.svelte')))};`,
    `import { renderFrame, storiesFor } from ${JSON.stringify(fileAddress(root, join(CLIENT_DIR, 'frame.js')))};`,
    `renderFrame({`,
    `  svelte: { mount, unmount, tick },`,
    `  Frame,`,
    `  stateOf,`,
    `  file: ${JSON.stringify(file)},`,
    `  stories: () => ${stories},`,
    `  preview: ${preview},`,
    `  hot: import.meta.hot,`,
    `  url: import.meta.url,`,
    `  runtime: ${JSON.stringify(svelteName(root, CLIENT_DIR))},`,
    `  leftOut: ${JSON.stringify(leftOut)},`,
    `});`,
    `if (import.meta.hot) import.meta.hot.accept();`,
    '',
  ].join('\n')
}

/** How Svelte names a file where it marks the elements it makes, from its `rootDir`: from the root when it's inside, else whole. */
function svelteName(root: string, path: string): string {
  const from = relative(root, path)
  const inside = from !== '' && from !== '..' && !from.startsWith(`..${sep}`) && !isAbsolute(from)
  return normalizePath(inside ? from : path)
}

/** The directions there are: each has a view in its folder. */
function directionsOf(state: State): Set<string> {
  return new Set([...state.views.read().keys()].flatMap((file) => placeIn(file)?.direction ?? []))
}

/** Where the preview file may be: where the config names it, or at the root under the names it has by default. */
function previewFiles(config: ResolvedConfig): string[] {
  if (config.previewIsDefault) return PREVIEW_FILES.map((name) => resolve(config.root, name))
  return config.preview === undefined ? [] : [config.preview]
}

/**
 * The files that a story's frame would load too once they come, by their paths from the root: the preview file, and the
 * stories file that lends its stories to a direction's view, which is the one beside the view it stands in for.
 */
function filesToCome({ index, config }: State, file: string): string[] {
  const entry = index.get(file)
  if (entry === undefined || entry.view === 'page') return []
  const standsInFor = placeIn(file)?.path.replace(/\.[^./]+$/, '')
  const stories = standsInFor === undefined ? [] : ['js', 'ts'].map((type) => `${standsInFor}.stories.${type}`)
  return [...previewFiles(config).map((path) => display(config.root, path)), ...stories]
}

/** The queue a file's changes are read in, one after another: its own, but for the preview file's names, as a change to one can choose another. */
function queueOf(config: ResolvedConfig, path: string): string {
  return previewFiles(config).includes(path) ? PREVIEW : path
}

/**
 * Keeps the index, the views and the preview file up to date with a file that changed. Resolves to true
 * when it was the preview file: its layout and the CSS it loads may have changed.
 */
async function fileChanged(state: State, vite: ViteDevServer, path: string, { removed, comes }: { removed: boolean; comes: boolean }): Promise<boolean> {
  const { config } = state
  const isPreview = previewFiles(config).includes(path)
  if (isPreview && config.previewIsDefault) {
    const preview = previewFiles(config).find((each) => !(removed && each === path) && existsFile(each))
    if (preview !== state.preview) {
      state.preview = preview
      // Every frame module names the preview file, so they're all stale.
      const graph = vite.environments.client.moduleGraph
      for (const module of graph.idToModuleMap.values()) {
        if (frameFile(module.id) !== undefined) graph.invalidateModule(module)
      }
      vite.environments.client.hot.send({ type: 'full-reload', path: '*' })
    }
  }
  if (isPreview) {
    state.previewEntry = await readPreview(state.preview)
    return true
  }
  const file = state.index.relative(path) ?? path
  const before = state.index.get(file)?.problems.join('\n')
  const isView = await state.views.update(path, removed)
  const isStoryFile = !isView && (await state.index.update(path, removed))
  if (isStoryFile) {
    const after = state.index.get(file)?.problems ?? []
    if (after.join('\n') !== (before ?? '')) for (const problem of after) vite.config.logger.warn(`melzin: ${file}: ${problem}`, { timestamp: true })
  }
  if (!state.resolves) {
    if (isView) showViews(state)
    return false
  }
  // The component that a story file shows doesn't show as its own AsDesigned. And another story file may show another
  // since: a direction's own, say, in place of the project's, or the one that a file between the two leads to now
  const areFound = await findComponents(state, { file, comes, isStoryFile })
  if (isView || areFound) await showViewsSoon(state)
  return false
}

/** What the canvas shows: the stories, then the HTML designs, each section in order. */
export function boardOf(state: Pick<State, 'index' | 'config' | 'project' | 'themes' | 'previewEntry' | 'components'>): Board {
  const taken = new Set<string>()
  const stories = storyDesigns(state.index.files(), storySettings(state), taken)
  const html = htmlDesigns(state.config.root, state.config.html, taken, (file) => state.index.get(file)?.view === 'page')
  return {
    title: state.project,
    sections: [...stories.sections, ...html.sections],
    designs: [...stories.designs, ...html.designs],
    sizes: stories.sizes,
    themes: stories.themes,
    generatedClasses: SCOPING_CLASS,
  }
}

/** How stories show: at the config's sizes, in the themes, as tall as the preview's layout says, and beside what they stand in for. */
function storySettings(state: Pick<State, 'config' | 'themes' | 'previewEntry' | 'components'>) {
  return { sizes: state.config.sizes, themes: state.themes.values, layout: state.previewEntry.layout, components: state.components.known }
}

/**
 * `/__melzin/index.json`: every story with its frame's URL, the sizes and themes they show at, and
 * what's wrong in the story files and the preview file.
 */
export function indexJson(state: State) {
  const { attribute, values } = state.themes
  return {
    version: VERSION,
    preview: state.preview === undefined ? null : display(state.config.root, state.preview),
    sizes: state.config.sizes,
    themes: { attribute, values },
    stories: state.index.files().flatMap((file) => file.stories.map((story) => ({ ...story, url: file.view === 'page' ? pageUrl(story.file, story.story) : frameUrl(story.file, story.story) }))),
    problems: problemsOf(state),
  }
}

function send(response: ServerResponse, status: number, type: string, body: string): void {
  response.statusCode = status
  response.setHeader('Content-Type', type)
  response.setHeader('Cache-Control', 'no-store')
  response.end(body)
}

function projectName(root: string): string {
  try {
    const name = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name
    if (typeof name === 'string' && name.trim() !== '') return name
  } catch {
    // no package.json, or not JSON: the folder's name will do
  }
  return basename(root)
}

function existsFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile()
}

/** The path with its links followed, as the commands compare paths; as it is when it can't be. */
function realPath(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

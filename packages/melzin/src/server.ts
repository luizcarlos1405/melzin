// Melzin's own Vite server. It renders stories whatever builds the app (Vite, Rspack in Meteor,
// Bun, SvelteKit), with the project's own `svelte`, a preview file and the project's import aliases.
// The app's Vite config isn't loaded unless the config asks for it.
//
//   /                      the canvas: every story, and every HTML design of the `html` folders
//   /__melzin/board.json   what the canvas shows, as data
//   /__melzin/index.json   every story, with its frame's URL
//   /__melzin/frame?file=src/Poll.stories.ts&story=AsDesigned   one story, in a page of its own
//
// The canvas's other routes, for the pictures of the designs, are in canvas/server/routes.ts. The
// pictures are kept in Melzin's cache, by default node_modules/.cache/melzin/pictures.

import { existsSync, readFileSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import {
  createServer as createViteServer,
  loadConfigFromFile,
  mergeConfig,
  normalizePath,
  searchForWorkspaceRoot,
  type InlineConfig,
  type LogLevel,
  type Plugin,
  type PluginOption,
  type ViteDevServer,
} from 'vite'
import type { Board } from './canvas/core/types.ts'
import { probeScript } from './canvas/probe.ts'
import type { FoundBrowser } from './canvas/server/browser.ts'
import { canvasRoutes, type CanvasRoutes } from './canvas/server/routes.ts'
import { display, loadConfig, PREVIEW_FILES, resolveConfig, type MelzinConfig, type ResolvedConfig } from './config.ts'
import { installDeterminism } from './determinism.ts'
import { MelzinError } from './errors.ts'
import { FRAME_PATH, INDEX_JSON_PATH, frameErrorHtml, frameHtml, frameUrl, scriptJson } from './html.ts'
import { htmlDesigns, serveHtmlFolders } from './sources/html.ts'
import { storyDesigns } from './sources/stories.ts'
import { StoryIndex, type StoryEntry } from './stories.ts'

export { FRAME_PATH, INDEX_JSON_PATH, frameUrl }

export const DEFAULT_PORT = 4321
/** The instant every frame's clock is frozen at, unless a story's `parameters.melzin.now` says otherwise. */
export const DEFAULT_NOW = Date.UTC(2026, 0, 15, 12, 0, 0)

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
/** The frame runtime and its components, built into dist/ whether the server runs from src/ or dist/. */
const CLIENT_DIR = join(PACKAGE_ROOT, 'dist', 'client')
/** The canvas's script and stylesheet, built the same way. */
const CANVAS_DIR = join(PACKAGE_ROOT, 'dist', 'canvas', 'client')
export const VERSION: string = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')).version

/** The URL of the module a frame loads; the plugin below writes it. */
const FRAME_MODULE = '/@melzin/frame.js'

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
   * The browser to make the canvas's pictures in, out of sight; null for none, and the canvas makes
   * them itself. Default: found (MELZIN_BROWSER names one, or "none"; else Chrome, Chromium, Edge or
   * Firefox, whichever is installed).
   */
  browser?: FoundBrowser | null
  /** How long that browser stays open with no pictures to make. Default: a minute. */
  browserIdleMs?: number
}

export interface MelzinServer {
  /** Where it listens, like `http://localhost:4321/`. */
  url: string
  config: ResolvedConfig
  index: StoryIndex
  /** The version of the project's Svelte the frames use. */
  svelteVersion: string
  vite: ViteDevServer
  close(): Promise<void>
}

interface State {
  config: ResolvedConfig
  index: StoryIndex
  preview: string | undefined
  project: string
}

export async function startServer(options: ServerOptions = {}): Promise<MelzinServer> {
  const root = resolve(options.root ?? process.cwd())
  const loaded = options.config === undefined ? await loadConfig(root, options.configFile) : { config: options.config, file: undefined }
  const config = resolveConfig(root, loaded.config, loaded.file)
  const svelteVersion = findSvelte(root)
  if (!existsFile(join(CLIENT_DIR, 'frame.js')) || !existsFile(join(CANVAS_DIR, 'canvas.js'))) {
    throw new MelzinError(`the frame runtime and the canvas aren't built: run "bun run build" in ${PACKAGE_ROOT}`)
  }
  const index = new StoryIndex(root, config.stories, config.ignore)
  await index.build()
  const state: State = { config, index, preview: config.preview, project: projectName(root) }
  const cacheDir = options.cacheDir ?? join(root, 'node_modules', '.cache', 'melzin')

  let vite: ViteDevServer | undefined
  const canvas = canvasRoutes({
    board: () => boardOf(state),
    clientDir: CANVAS_DIR,
    root: config.root,
    picturesDir: join(cacheDir, 'pictures'),
    ...(options.browser === undefined ? {} : { browser: options.browser }),
    ...(options.browserIdleMs === undefined ? {} : { idleMs: options.browserIdleMs }),
    origin: () => vite?.resolvedUrls?.local[0] ?? vite?.resolvedUrls?.network[0] ?? 'http://localhost/',
  })
  const close = async (server: ViteDevServer) => {
    await canvas.close()
    await server.close()
  }
  vite = await createViteServer(await viteConfigFor(state, options, cacheDir, canvas))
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
  return { url, config, index, svelteVersion, vite, close: () => close(server) }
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

async function viteConfigFor(state: State, options: ServerOptions, cacheDir: string, canvas: CanvasRoutes): Promise<InlineConfig> {
  const { config, index } = state
  const root = config.root
  const entries = index.files().map((file) => file.file)
  if (config.preview !== undefined) entries.push(display(root, config.preview))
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
    plugins: [melzinPlugin(state, canvas)],
  }

  let merged: InlineConfig
  if (config.viteConfig === false) {
    merged = mergeConfig(melzin, { plugins: [svelte()] })
  } else {
    const file = config.viteConfig === true ? undefined : config.viteConfig
    const loaded = await loadConfigFromFile({ command: 'serve', mode: 'development' }, file, root, options.logLevel ?? 'warn')
    if (loaded === null) throw new MelzinError(`"viteConfig" is on, but there's no vite.config.* in ${root}`)
    const app = loaded.config
    // The app's config usually has the Svelte plugin already, with its own options; two would clash.
    const hasSvelte = (await flatPlugins(app.plugins)).some((plugin) => plugin.name.startsWith('vite-plugin-svelte'))
    merged = mergeConfig(app, hasSvelte ? melzin : mergeConfig(melzin, { plugins: [svelte()] }))
  }
  if (typeof config.vite === 'function') merged = (await config.vite(merged)) ?? merged
  else if (config.vite !== undefined) merged = mergeConfig(merged, config.vite)
  // What the frames depend on stays Melzin's, whatever the merges did.
  return { ...merged, configFile: false, root, base: '/', appType: 'custom' }
}

async function flatPlugins(option: PluginOption): Promise<Plugin[]> {
  const value = await option
  if (!value) return []
  if (Array.isArray(value)) return (await Promise.all(value.map(flatPlugins))).flat()
  return [value as Plugin]
}

function melzinPlugin(state: State, canvas: CanvasRoutes): Plugin {
  let vite: ViteDevServer
  return {
    name: 'melzin',
    enforce: 'pre',
    resolveId(id) {
      return id.startsWith(`${FRAME_MODULE}?`) ? `\0${id}` : undefined
    },
    load(id) {
      if (!id.startsWith(`\0${FRAME_MODULE}?`)) return undefined
      const file = new URLSearchParams(id.slice(id.indexOf('?') + 1)).get('file') ?? ''
      return frameModule(state, file)
    },
    configureServer(server) {
      vite = server
      server.middlewares.use((request, response, next) => {
        if (canvas.handle(request, response) || serveHtmlFolders(state.config.root, state.config.html, request, response)) return
        route(state, vite, request, response).then((handled) => handled || next(), next)
      })
      const changed = (removed: boolean) => (path: string) => {
        canvas.filesChanged() // pictures that couldn't be made are tried again
        void fileChanged(state, vite, path, removed).catch((error) => vite.config.logger.error(String(error)))
      }
      server.watcher.on('add', changed(false))
      server.watcher.on('change', changed(false))
      server.watcher.on('unlink', changed(true))
    },
  }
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
  const story = url.searchParams.get('story') ?? ''
  const entry = state.index.get(file)
  if (entry === undefined) {
    send(response, 404, 'text/html; charset=utf-8', frameErrorHtml(notAStoryFile(state, file)))
    return true
  }
  const found = entry.stories.find((candidate) => candidate.story === story)
  const title = found === undefined ? `${story || 'No story'} · ${entry.title}` : `${found.name} · ${found.title}`
  const html = frameHtml({
    title,
    // The probe first, so the canvas hears of every file the story loads; then the frozen clock and seeded randomness
    setup: `${probeScript()}\n(${installDeterminism.toString()})(globalThis, ${scriptJson(`${file}:${story}`)}, ${DEFAULT_NOW});`,
    module: `${FRAME_MODULE}?file=${encodeURIComponent(file)}`,
  })
  send(response, 200, 'text/html; charset=utf-8', await vite.transformIndexHtml(request.url ?? FRAME_PATH, html))
  return true
}

function notAStoryFile(state: State, file: string): string {
  const files = state.index.files().map((candidate) => candidate.file)
  const known = files.length === 0 ? 'There are no story files yet.' : `The story files are: ${files.join(', ')}.`
  const asked = file === '' ? "The frame's address names no story file (?file=…)." : `${file} isn't a story file.`
  return `${asked} Story files match ${state.config.stories.join(', ')}. ${known}`
}

/** The module a frame loads: it imports the project's Svelte, Melzin's runtime, and then the story. */
function frameModule(state: State, file: string): string {
  const { root } = state.config
  // Only story files: the frame page checks too, but a file can go between the page and its module.
  if (state.index.get(file) === undefined) return `throw new Error(${JSON.stringify(notAStoryFile(state, file))});\n`
  const preview = state.preview === undefined ? 'null' : `() => import(${JSON.stringify(specifier(root, state.preview))})`
  return [
    `import { mount, tick } from "svelte";`,
    `import Frame from ${JSON.stringify(specifier(root, join(CLIENT_DIR, 'Frame.svelte')))};`,
    `import { renderFrame } from ${JSON.stringify(specifier(root, join(CLIENT_DIR, 'frame.js')))};`,
    `renderFrame({`,
    `  svelte: { mount, tick },`,
    `  Frame,`,
    `  file: ${JSON.stringify(file)},`,
    `  stories: () => import(${JSON.stringify(specifier(root, resolve(root, file)))}),`,
    `  preview: ${preview},`,
    `});`,
    '',
  ].join('\n')
}

/** How the frame module imports a file: from the root when it's inside, through /@fs/ when it isn't. */
function specifier(root: string, path: string): string {
  const from = relative(root, path)
  if (from !== '' && from !== '..' && !from.startsWith(`..${sep}`) && !isAbsolute(from)) return `/${from.split(sep).join('/')}`
  const absolute = normalizePath(path)
  return `/@fs${absolute.startsWith('/') ? '' : '/'}${absolute}`
}

async function fileChanged(state: State, vite: ViteDevServer, path: string, removed: boolean): Promise<void> {
  const { config } = state
  const candidates = PREVIEW_FILES.map((name) => resolve(config.root, name))
  if (config.previewIsDefault && candidates.includes(path)) {
    const preview = candidates.find((candidate) => !(removed && candidate === path) && existsFile(candidate))
    if (preview !== state.preview) {
      state.preview = preview
      // Every frame module names the preview file, so they're all stale.
      const graph = vite.environments.client.moduleGraph
      for (const module of graph.idToModuleMap.values()) {
        if (module.id?.startsWith(`\0${FRAME_MODULE}?`)) graph.invalidateModule(module)
      }
      vite.environments.client.hot.send({ type: 'full-reload', path: '*' })
    }
    return
  }
  const before = state.index.get(state.index.relative(path) ?? '')?.problems.join('\n')
  if (!(await state.index.update(path, removed))) return
  const file = state.index.relative(path) ?? path
  const after = state.index.get(file)?.problems ?? []
  if (after.join('\n') !== (before ?? '')) for (const problem of after) vite.config.logger.warn(`melzin: ${file}: ${problem}`, { timestamp: true })
}

/** What the canvas shows: the stories, then the HTML designs, each section in order. */
export function boardOf(state: Pick<State, 'index' | 'config' | 'project'>): Board {
  const taken = new Set<string>()
  const stories = storyDesigns(state.index.files(), taken)
  const html = htmlDesigns(state.config.root, state.config.html, taken)
  return { title: state.project, sections: [...stories.sections, ...html.sections], designs: [...stories.designs, ...html.designs] }
}

/** `/__melzin/index.json`: every story with its frame's URL, and what's wrong in the story files. */
export function indexJson(state: Pick<State, 'index' | 'preview' | 'config'>) {
  return {
    version: VERSION,
    preview: state.preview === undefined ? null : display(state.config.root, state.preview),
    stories: state.index.stories().map((story: StoryEntry) => ({ ...story, url: frameUrl(story.file, story.story) })),
    problems: state.index.problems(),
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

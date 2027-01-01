// What the end-to-end tests share: a browser to load frames in, Melzin servers on the fixtures, and
// the commands run in this process.

import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { chromium as playwrightChromium, type Browser, type Page } from 'playwright-core'
import { hashOf } from '../src/canvas/core/links.ts'
import { designKey, type PictureAsk } from '../src/canvas/core/pictures.ts'
import type { Board, Design } from '../src/canvas/core/types.ts'
import { PICTURES_PATH } from '../src/canvas/paths.ts'
import type { FoundBrowser } from '../src/canvas/server/browser.ts'
import type { Pages } from '../src/canvas/server/pages.ts'
import { runCommand } from '../src/cli.ts'
import type { FrameState } from '../src/frame-state.ts'
import type { RouteModule, RoutesContext } from '../src/routes/index.ts'
import { sourceReads } from '../src/rules/reads.ts'
import { startServer, type MelzinServer, type ServerOptions } from '../src/server.ts'

export const FIXTURES = join(import.meta.dir, 'fixtures')

/** How long a browser test, and a hook that starts a browser or a server, may take: CI is slower. */
export const TEST_TIMEOUT = 30_000
export const HOOK_TIMEOUT = 60_000

/**
 * A Chromium-family browser to drive: MELZIN_TEST_BROWSER, else the first on the PATH. CI has
 * Google Chrome. Without one the browser tests are skipped, except in CI, where they fail.
 */
export const BROWSER_PATH: string | undefined = (() => {
  const named = process.env.MELZIN_TEST_BROWSER
  if (named) return named
  for (const name of ['google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge']) {
    const path = Bun.which(name)
    if (path !== null) return path
  }
  const downloaded = playwrightChromium.executablePath()
  return existsSync(downloaded) ? downloaded : undefined
})()

if (BROWSER_PATH === undefined && process.env.CI) throw new Error('The browser tests need Chrome or Chromium: set MELZIN_TEST_BROWSER to one.')

/** The tests' browser, which hides its scrollbars, as Playwright launches it; `options` change that. */
export function launchBrowser(options: Parameters<typeof playwrightChromium.launch>[0] = {}): Promise<Browser> {
  return playwrightChromium.launch({ executablePath: BROWSER_PATH, timeout: 30_000, ...options })
}

/** The tests' browser, for a Melzin server to drive out of sight (ServerOptions.browser); null without one. */
export function chromium(): FoundBrowser | null {
  return BROWSER_PATH === undefined ? null : { path: BROWSER_PATH, name: 'Chromium', engine: 'chromium' }
}

/**
 * A Melzin server on a fixture, quiet, on a free port, with its cache (Vite's, the pictures) out of
 * the fixture, removed when it closes. Unless a test asks for one, it opens no browser out of sight: a
 * canvas zoomed out makes its pictures itself.
 */
export async function serve(fixture: string, options: ServerOptions = {}): Promise<MelzinServer> {
  const cacheDir = await mkdtemp(join(tmpdir(), 'melzin-vite-'))
  const server = await startServer({ root: join(FIXTURES, fixture), port: 0, logLevel: 'silent', cacheDir, browser: null, ...options })
  return {
    ...server,
    async close() {
      await server.close()
      await rm(cacheDir, { recursive: true, force: true })
    },
  }
}

export interface Frame {
  status: FrameState['status']
  error?: string
  events: FrameState['events']
  story?: FrameState['story']
  title: string
  /** The rendered story's text as the browser lays it out, with whitespace collapsed. */
  text: string
}

/** Opens a story's frame and waits until it's ready or has failed. */
export async function openFrame(page: Page, server: MelzinServer, file: string, story: string): Promise<Frame> {
  const url = new URL(`/__melzin/frame?file=${encodeURIComponent(file)}&story=${encodeURIComponent(story)}`, server.url)
  await page.goto(url.href)
  await page.waitForFunction(() => ['ready', 'error'].includes(document.documentElement.getAttribute('data-melzin-status') ?? ''), null, { timeout: 20_000 })
  return readFrame(page)
}

export function readFrame(page: Page): Promise<Frame> {
  return page.evaluate(() => {
    const frame = window.__melzin
    const result: Frame = {
      status: frame.status,
      events: frame.events,
      title: document.title,
      text: (document.getElementById('melzin-root')?.innerText ?? '').replace(/\s+/g, ' ').trim(),
    }
    if (frame.error !== undefined) result.error = frame.error
    if (frame.story !== undefined) result.story = frame.story
    return result
  })
}

/** A style of the first element that matches, as the browser computed it. */
export function styleOf(page: Page, selector: string, property: string): Promise<string | null> {
  return page.evaluate(
    ([selector, property]) => {
      const element = document.querySelector(selector!)
      return element === null ? null : getComputedStyle(element).getPropertyValue(property!)
    },
    [selector, property],
  )
}

/** Retries `check` until it passes, for what the file watcher does in its own time. */
export async function eventually<T>(check: () => Promise<T>, timeout = 10_000): Promise<T> {
  const until = Date.now() + timeout
  for (;;) {
    try {
      return await check()
    } catch (error) {
      if (Date.now() > until) throw error
      await Bun.sleep(100)
    }
  }
}

/**
 * Selects a design of the canvas by a click in its middle, and by another once it has moved away from there: the frames
 * above it go on growing to fit their pages after their stories are ready.
 */
export async function selectDesign(page: Page, id: string): Promise<void> {
  await eventually(async () => {
    const box = (await page.locator(`.frame[data-id="${id}"]`).boundingBox())!
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForFunction((hash) => location.hash === hash, hashOf(id), { timeout: 1000 })
  })
}

/**
 * Adds a folder with its files, by their paths from it, all at once. On a busy machine Bun's fs.watch
 * misses about one in thirty of the files written in a folder just made, and nothing that listens
 * there hears of them.
 */
export async function addFolder(path: string, files: Record<string, string>): Promise<void> {
  const made = await mkdtemp(join(tmpdir(), 'melzin-folder-'))
  for (const [file, content] of Object.entries(files)) {
    await mkdir(dirname(join(made, file)), { recursive: true })
    await writeFile(join(made, file), content)
  }
  await rename(made, path)
}

/** Writes a file of a project that Melzin serves, by its path from a folder, with the folders it's in when they aren't there (addFolder). */
export async function writeIn(root: string, file: string, content: string): Promise<void> {
  const path = join(root, file)
  let folder = dirname(path)
  if (existsSync(folder)) return writeFile(path, content)
  while (!existsSync(dirname(folder))) folder = dirname(folder)
  await addFolder(folder, { [relative(folder, path)]: content })
}

/** A project in a folder of its own, with these files (by their paths from its root) and Melzin's Svelte. */
export async function makeProject(files: Record<string, string>): Promise<string> {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'melzin-project-')))
  await mkdir(join(root, 'node_modules'))
  await symlink(await realpath(join(import.meta.dir, '..', 'node_modules', 'svelte')), join(root, 'node_modules', 'svelte'))
  await writeFile(join(root, 'package.json'), '{ "name": "project", "private": true, "type": "module" }\n')
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), content)
  }
  return root
}

/** Links packages of Melzin's own node_modules into a project's. */
export async function linkPackages(root: string, names: readonly string[]): Promise<void> {
  for (const name of names) {
    await mkdir(dirname(join(root, 'node_modules', name)), { recursive: true })
    await symlink(await realpath(join(import.meta.dir, '..', 'node_modules', name)), join(root, 'node_modules', name))
  }
}

const SVELTE_PLUGIN = '@sveltejs/vite-plugin-svelte'
const PREPROCESSED = { 'svelte.config.js': `import { vitePreprocess } from '${SVELTE_PLUGIN}'\nexport default { preprocess: vitePreprocess() }\n` }
const TAILWIND_IN_VITE = { 'melzin.config.js': "import tailwind from '@tailwindcss/vite'\nexport default { vite: { plugins: [tailwind()] } }\n" }
const TAILWIND_IN_POSTCSS = { 'postcss.config.js': "import tailwind from '@tailwindcss/postcss'\nexport default { plugins: [tailwind({ base: import.meta.dirname })] }\n" }

/** How a project compiles its styles: what its config files say, and the packages they take (linkPackages). */
export interface StyleSetup {
  files: Record<string, string>
  packages: string[]
  /** It misses each save of a stylesheet that a component's styles import: Tailwind's plugin has no word of it then. */
  missesSaves?: true
}

/** Each way there is, by how the styles are "compiled". */
export const STYLE_SETUPS: Record<string, StyleSetup> = {
  'by Vite': { files: {}, packages: [] },
  'by Vite, as the Svelte plugin preprocesses them': { files: PREPROCESSED, packages: [SVELTE_PLUGIN] },
  "by Tailwind's Vite plugin": { files: TAILWIND_IN_VITE, packages: ['tailwindcss', '@tailwindcss/vite'] },
  "by Tailwind's Vite plugin, once the Svelte plugin has preprocessed them": { files: { ...TAILWIND_IN_VITE, ...PREPROCESSED }, packages: ['tailwindcss', '@tailwindcss/vite', SVELTE_PLUGIN], missesSaves: true },
  "by Tailwind's PostCSS plugin": { files: TAILWIND_IN_POSTCSS, packages: ['tailwindcss', '@tailwindcss/postcss'] },
  "by Tailwind's PostCSS plugin, as the Svelte plugin preprocesses them": { files: { ...TAILWIND_IN_POSTCSS, ...PREPROCESSED }, packages: ['tailwindcss', '@tailwindcss/postcss', SVELTE_PLUGIN] },
}

// A PNG of 1 × 1 px, as a browser would make one
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

/**
 * Has a design be `height` tall the last time the canvas showed it: sends the server a picture that
 * says so, as a canvas does, of a page that used a file no test changes. It's of the dark mode, so the
 * tests' canvases, in light, have no picture, unless `ask` says which one it is.
 */
export async function keepHeight(server: MelzinServer, design: Design, height: number, ask: PictureAsk = { scheme: 'dark', scale: 0.25, scrollbars: 'overlay' }): Promise<void> {
  const files = [new URL('/package.json', server.url).href]
  const picture = { design: designKey(design), ...ask, height, files, since: Date.now(), type: 'image/png', image: PNG }
  const { status } = await fetch(new URL(PICTURES_PATH, server.url), { method: 'POST', body: JSON.stringify(picture) })
  if (status !== 204) throw new Error(`The server didn't keep the picture of ${design.id}: it answered ${status}`)
}

/**
 * Runs `melzin <argv>`, a command, in this process, as if from `cwd` (a fixture's folder): its exit
 * code, and what it printed on stdout and stderr. MELZIN_BROWSER is the tests' browser unless `env`
 * says otherwise, so a server the command starts out of sight drives it.
 */
export async function runCli(
  argv: string[],
  options: { cwd?: string; env?: Record<string, string | undefined>; signal?: AbortSignal; tty?: boolean } = {},
): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = []
  const err: string[] = []
  const code = await runCommand(argv, {
    out: (text) => void out.push(text),
    err: (text) => void err.push(text),
    cwd: options.cwd ?? process.cwd(),
    env: { ...process.env, ...(BROWSER_PATH === undefined ? {} : { MELZIN_BROWSER: BROWSER_PATH }), ...options.env },
    signal: options.signal ?? new AbortController().signal,
    tty: options.tty ?? false,
  })
  return { code, out: out.join('\n'), err: err.join('\n') }
}

/**
 * What one of the commands' routes answers to a POST of `body`, on a server of its own, with a board of
 * these designs (and the rest of `board`), no stories files, and a pool of pages that does `use`: its JSON, or its lines
 * of JSON. An error it throws answers 500, as on Melzin's server. No browser and no Vite: what a route
 * makes of what the pages do.
 */
export async function askRoute(
  route: RouteModule['route'],
  body: unknown,
  designs: Design[],
  use: Pages['use'],
  board: Partial<Board> = {},
): Promise<{ status: number; body: unknown }> {
  const context = { board: () => ({ title: '', sections: [], ...board, designs }), origin: () => 'http://127.0.0.1:4321/', root: '/app', index: { files: () => [] } } as unknown as RoutesContext
  const pages: Pages = { tabs: 1, browser: async () => 'Chromium 1', use, close: async () => {} }
  const server = createServer((request, response) => {
    route(request, response, context, { pages: () => pages, reads: () => sourceReads(context.root) }).catch((error: unknown) => {
      response.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, { method: 'POST', body: JSON.stringify(body) })
    const text = await response.text()
    const lines = response.headers.get('Content-Type')?.startsWith('application/x-ndjson') === true
    return { status: response.status, body: lines ? text.trim().split('\n').map((line) => JSON.parse(line) as unknown) : (JSON.parse(text) as unknown) }
  } finally {
    server.close()
  }
}

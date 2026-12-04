// Opens the same HTML designs in htmlboard's canvas and in Melzin's, each in its own headless
// Chromium, and reports what htmlboard's commits measured:
//
//   pan and zoom      frames per second while the wheel moves the canvas, fitted to every design
//   CPU at rest       of the browser's processes, for 15 s once the canvas has settled
//   memory            the browser's processes (proportional set size), at rest
//   pictures          how long after opening until every design shows a picture, made out of sight;
//                     and opened again, with the pictures kept, until they all show
//
// The designs are htmlboard's starter designs, copied into folders: 240 in 24 folders by default.
//
//   bun scripts/benchmark-canvas.ts [--designs 240] [--folders 24] [--only melzin|htmlboard] [--headed]
//
// CPU is the time Chromium says its processes used (one core is 100%). Over less time than 15 s, it
// varies from one run to the next more than the canvases differ. Memory is read from /proc, so it's
// Linux only; elsewhere it shows as n/a.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { startServer as startHtmlboard } from 'htmlboard'
import { chromium, type Browser, type Page } from 'playwright-core'
import { startServer as startMelzin } from '../src/server.ts'
import { BROWSER_PATH } from '../tests/helpers.ts'

const PACKAGE = resolve(import.meta.dir, '..')
const TEMPLATES = join(PACKAGE, 'node_modules', 'htmlboard', 'src', 'templates')
const HTMLBOARD_VERSION: string = JSON.parse(readFileSync(join(PACKAGE, 'node_modules', 'htmlboard', 'package.json'), 'utf8')).version
/** The project the designs go in: inside the package, so Melzin finds its Svelte. */
const PROJECT = join(PACKAGE, 'node_modules', '.cache', 'melzin-benchmark')
const SCREEN = { width: 1440, height: 900 }

const { values: options } = parseArgs({
  options: {
    designs: { type: 'string', default: '240' },
    folders: { type: 'string', default: '24' },
    only: { type: 'string' },
    headed: { type: 'boolean', default: false },
    'pan-ms': { type: 'string', default: '3000' },
    'rest-ms': { type: 'string', default: '15000' },
    'settle-ms': { type: 'string', default: '60000' },
  },
})
const DESIGNS = Number(options.designs)
const FOLDERS = Number(options.folders)
const PAN_MS = Number(options['pan-ms'])
const REST_MS = Number(options['rest-ms'])
/** How long the pictures, or the pages, may take before the canvas counts as settled anyway. */
const SETTLE_MS = Number(options['settle-ms'])

interface Result {
  canvas: string
  designs: number
  loadedMs: number | null
  picturesMs: number | null
  keptMs: number | null
  panFps: number
  zoomFps: number
  cpu: number
  memoryMb: number | null
  heapMb: number
}

/** Writes the designs: htmlboard's screens and its UI kit, in turn, in numbered folders. */
function writeDesigns(): string {
  rmSync(PROJECT, { recursive: true, force: true })
  const designs = join(PROJECT, 'design')
  mkdirSync(designs, { recursive: true })
  writeFileSync(join(PROJECT, 'package.json'), `${JSON.stringify({ name: 'melzin-benchmark', private: true, type: 'module' }, null, 2)}\n`)
  for (const name of ['styles.css', 'components.js', 'components']) cpSync(join(TEMPLATES, name), join(designs, name), { recursive: true })
  const pages = ['01-screens', '02-ui-kit'].flatMap((folder) =>
    readdirSync(join(TEMPLATES, folder))
      .filter((name) => name.endsWith('.html'))
      .sort()
      .map((name) => readFileSync(join(TEMPLATES, folder, name), 'utf8')),
  )
  const perFolder = Math.ceil(DESIGNS / FOLDERS)
  for (let index = 0; index < DESIGNS; index++) {
    const folder = Math.floor(index / perFolder)
    const dir = join(designs, `${String(folder + 1).padStart(2, '0')}-folder-${folder + 1}`)
    mkdirSync(dir, { recursive: true })
    const page = pages[index % pages.length]!.replace(/<title>([^<]*)<\/title>/, `<title>$1 ${index + 1}</title>`)
    writeFileSync(join(dir, `${String((index % perFolder) + 1).padStart(2, '0')}-design.html`), page)
  }
  return designs
}

/** The browser's processes, as it lists them: their ids and the CPU time each has used, in seconds. */
async function processes(browser: Browser): Promise<{ id: number; cpuTime: number }[]> {
  const session = await browser.newBrowserCDPSession()
  try {
    return (await session.send('SystemInfo.getProcessInfo')).processInfo
  } finally {
    await session.detach()
  }
}

/** The processes' proportional set size, in MB: shared pages counted once in all. */
function pssMb(pids: number[]): number {
  let kb = 0
  for (const pid of pids) {
    try {
      const match = readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8').match(/^Pss:\s+(\d+) kB/m)
      if (match !== null) kb += Number(match[1])
    } catch {
      // gone meanwhile
    }
  }
  return kb / 1024
}

/** Frames the page drew per second while `drive` ran, counted by requestAnimationFrame. */
async function fps(page: Page, drive: () => Promise<void>): Promise<number> {
  await page.evaluate(() => {
    const state = { frames: 0, running: true }
    ;(window as unknown as { __bench: typeof state }).__bench = state
    const count = () => {
      state.frames++
      if (state.running) requestAnimationFrame(count)
    }
    requestAnimationFrame(count)
  })
  const start = performance.now()
  await drive()
  const elapsed = performance.now() - start
  const frames = await page.evaluate(() => {
    const state = (window as unknown as { __bench: { frames: number; running: boolean } }).__bench
    state.running = false
    return state.frames
  })
  return (frames * 1000) / elapsed
}

/** Wheel events at 60 a second for `ms`, from the middle of the screen. */
async function wheel(page: Page, ms: number, delta: (index: number) => { dx: number; dy: number }): Promise<void> {
  await page.mouse.move(SCREEN.width / 2, SCREEN.height / 2)
  const end = performance.now() + ms
  for (let index = 0; performance.now() < end; index++) {
    const next = performance.now() + 1000 / 60
    const { dx, dy } = delta(index)
    await page.mouse.wheel(dx, dy)
    const wait = next - performance.now()
    if (wait > 0) await new Promise((done) => setTimeout(done, wait))
  }
}

async function measure(name: 'htmlboard' | 'melzin', url: string): Promise<Result> {
  const browser: Browser = await chromium.launch({ executablePath: BROWSER_PATH, headless: !options.headed, args: [`--window-size=${SCREEN.width},${SCREEN.height}`] })
  try {
    const page = await browser.newPage({ viewport: SCREEN, deviceScaleFactor: 1 })
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Performance.enable')
    const opened = performance.now()
    await page.goto(url)
    await page.waitForFunction(() => document.querySelectorAll('.frame').length > 0)
    const designs = await page.evaluate(() => document.querySelectorAll('.frame').length)

    // Settled: every design shows a picture, or every page has loaded, whichever this canvas does
    let loadedMs: number | null = null
    let picturesMs: number | null = null
    const deadline = opened + SETTLE_MS
    while (performance.now() < deadline) {
      // Both canvases mark a design that shows its picture with .is-picture
      const state = await page.evaluate(() => {
        const designs = document.querySelectorAll('.frame').length
        const iframes = [...document.querySelectorAll('iframe')]
        return {
          designs,
          pictures: document.querySelectorAll('.frame.is-picture').length,
          loaded: iframes.length === designs && iframes.every((iframe) => iframe.contentDocument?.readyState === 'complete'),
        }
      })
      if (loadedMs === null && state.loaded) loadedMs = performance.now() - opened
      if (state.pictures === state.designs) {
        picturesMs = performance.now() - opened
        break
      }
      if (name === 'melzin' && state.loaded && state.pictures === 0) break // no pictures yet
      await new Promise((done) => setTimeout(done, 100))
    }
    await page.waitForTimeout(1000)

    const cpuTime = async () => (await processes(browser)).reduce((total, info) => total + info.cpuTime, 0)
    const cpuBefore = await cpuTime()
    const restStart = performance.now()
    await page.waitForTimeout(REST_MS)
    const cpu = ((await cpuTime()) - cpuBefore) / ((performance.now() - restStart) / 1000) * 100
    const memoryMb = process.platform === 'linux' ? pssMb((await processes(browser)).map((info) => info.id)) : null
    const metrics = (await cdp.send('Performance.getMetrics')).metrics
    const heapMb = (metrics.find((metric) => metric.name === 'JSHeapUsedSize')?.value ?? 0) / 1024 / 1024

    const panFps = await fps(page, () => wheel(page, PAN_MS, (index) => ({ dx: index % 120 < 60 ? 12 : -12, dy: index % 80 < 40 ? 8 : -8 })))
    await page.waitForTimeout(500)
    await page.keyboard.down('Control')
    const zoomFps = await fps(page, () => wheel(page, PAN_MS, (index) => ({ dx: 0, dy: index % 60 < 30 ? -6 : 6 })))
    await page.keyboard.up('Control')

    // Opened again, fitted to every design as the first time: the pictures kept show
    let keptMs: number | null = null
    if (picturesMs !== null) {
      await page.evaluate(() => localStorage.clear())
      const reopened = performance.now()
      await page.reload()
      const shown = () => {
        const designs = document.querySelectorAll('.frame').length
        return designs > 0 && document.querySelectorAll('.frame.is-picture').length === designs
      }
      if (await page.waitForFunction(shown, null, { timeout: SETTLE_MS, polling: 16 }).then(() => true, () => false)) keptMs = performance.now() - reopened
    }
    return { canvas: name === 'htmlboard' ? `htmlboard ${HTMLBOARD_VERSION}` : 'Melzin', designs, loadedMs, picturesMs, keptMs, panFps, zoomFps, cpu, memoryMb, heapMb }
  } finally {
    await browser.close()
  }
}

function report(results: Result[]): void {
  const rows: [string, (result: Result) => string][] = [
    ['designs', (result) => String(result.designs)],
    ['pan', (result) => `${result.panFps.toFixed(0)} fps`],
    ['zoom', (result) => `${result.zoomFps.toFixed(0)} fps`],
    ['CPU at rest', (result) => `${result.cpu.toFixed(1)}%`],
    ['memory (PSS)', (result) => (result.memoryMb === null ? 'n/a' : `${result.memoryMb.toFixed(0)} MB`)],
    ['JS heap', (result) => `${result.heapMb.toFixed(0)} MB`],
    ['every page loaded', (result) => (result.loadedMs === null ? '-' : `${(result.loadedMs / 1000).toFixed(1)} s`)],
    ['every picture made', (result) => (result.picturesMs === null ? '-' : `${(result.picturesMs / 1000).toFixed(1)} s`)],
    ['every picture shown again', (result) => (result.keptMs === null ? '-' : `${(result.keptMs / 1000).toFixed(1)} s`)],
  ]
  const header = ['', ...results.map((result) => result.canvas)]
  const table = [header, ...rows.map(([label, value]) => [label, ...results.map(value)])]
  const widths = header.map((_, column) => Math.max(...table.map((row) => row[column]!.length)))
  for (const row of table) console.log(row.map((cell, column) => (column === 0 ? cell.padEnd(widths[column]!) : cell.padStart(widths[column]!))).join('   '))
}

if (BROWSER_PATH === undefined) {
  console.error('The benchmark needs Chrome or Chromium: set MELZIN_TEST_BROWSER to one.')
  process.exit(1)
}
const designsDir = writeDesigns()
console.log(`${DESIGNS} designs in ${FOLDERS} folders, at ${SCREEN.width} × ${SCREEN.height}, in ${BROWSER_PATH}\n`)
const results: Result[] = []

if (options.only !== 'melzin') {
  const server = await startHtmlboard({ dir: designsDir, port: 0, quiet: true, watch: false })
  try {
    results.push(await measure('htmlboard', server.url))
  } finally {
    await server.close()
  }
  // Its pictures are kept in the designs folder: Melzin's run starts from none either way
  rmSync(join(designsDir, '.htmlboard'), { recursive: true, force: true })
}
if (options.only !== 'htmlboard') {
  const cacheDir = await mkdtemp(join(tmpdir(), 'melzin-vite-'))
  const server = await startMelzin({ root: PROJECT, config: { html: 'design' }, port: 0, logLevel: 'silent', cacheDir })
  try {
    results.push(await measure('melzin', server.url))
  } finally {
    await server.close()
    rmSync(cacheDir, { recursive: true, force: true })
  }
}
report(results)
if (existsSync(PROJECT) && dirname(PROJECT).endsWith('.cache')) rmSync(PROJECT, { recursive: true, force: true })

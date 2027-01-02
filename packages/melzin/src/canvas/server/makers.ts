// Pictures of the designs, kept between visits (pictures.ts) and made out of sight while a canvas asks
// for them, a few at once, so the canvas has nothing to do but show them. The server opens a browser
// out of sight (browser.ts) on its maker page (client/maker.ts), which asks for a design to picture,
// then the next: Chromium's tabs (PICTURE_MAKERS of them) load each design, with the scrollbars of
// the canvas's browser, and the server takes a screenshot of it through the DevTools pipe (cdp.ts) and
// gives it to the tab, which knows whether its page is still the one it measured; Firefox's page draws
// each one as the canvas would (client/picture.ts), with its own scrollbars. Each sends its picture here
// to keep. The browser quits a minute after the last one. With no browser, the canvas makes the
// pictures itself and sends them.
//
//   GET  /__melzin/pictures?scheme&scale&scrollbars  the pictures kept, whether a browser makes them, how far they've got
//   POST /__melzin/pictures/wanted                   the pictures a canvas wants: the ones missing or out of date are made
//   POST /__melzin/pictures/next?maker=N             a maker asks for a picture to make (browser=N: of which browser)
//   POST /__melzin/pictures?shoot&maker=N            a maker's page is ready: its screenshot, for the maker to send
//   POST /__melzin/pictures                          a picture made, to keep, or a failure
//   GET  /__melzin/images/<name>                     a picture's image, for good: a picture made again gets another name

import { createReadStream, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { availableParallelism, cpus } from 'node:os'
import { extname, isAbsolute, join, relative } from 'node:path'
import { builds } from '../core/fit.ts'
import { designKey, pictureClip, pictureKey, pictureParams, type PictureAsk, type Scrollbars } from '../core/pictures.ts'
import type { Design } from '../core/types.ts'
import { IMAGES_PATH, MAKER_PATH, PICTURES_PATH } from '../paths.ts'
import { findBrowser, launchBrowser, type FoundBrowser, type RunningBrowser } from './browser.ts'
import type { Cdp } from './cdp.ts'
import type { Events } from './events.ts'
import { IMAGE_TYPES, openPictures, pictureQueue, type Job, type Kept, type PictureStore } from './pictures.ts'

/** How long a browser opened out of sight has to open the maker page, and stays open with nothing to make. */
const HEADLESS_OPEN_MS = 30_000
const HEADLESS_IDLE_MS = 60_000
/** How long a maker waits to be given a picture to make, before it asks again. */
const PICTURE_WAIT_MS = 20_000
/** A maker that has had a picture this long makes no other: another takes its place (see replaceMaker). */
const PICTURE_WORK_MS = 60_000
/** Pictures made at once out of sight: tabs of Chromium (Firefox makes as many in its one page). */
export const PICTURE_MAKERS = Math.max(1, Math.min(4, (availableParallelism?.() ?? cpus().length) - 1))
/** The most a picture sent to be kept can weigh, as base64. */
const PICTURE_LIMIT = 32 * 1024 * 1024
/** The browser out of sight quitting by itself while making pictures is opened again this many times in a row. */
const PICTURE_RESTARTS = 2
/** A browser that couldn't be opened to make pictures is tried again after this long. */
const PICTURE_RETRY_MS = 10 * 60 * 1000
/** The canvases hear how far the pictures have got this often at most. */
const PROGRESS_MS = 150

const MIME: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(IMAGE_TYPES).map(([type, extension]) => [extension, type]))

export interface MakersOptions {
  /** The designs on the canvas, as they are when asked. */
  designs(): readonly Design[]
  /** The project's root: the files the pages use are kept by their path from it. */
  root: string
  /**
   * The files that decide what a design's page has by an address it loaded, by their paths from the root, with `../` for
   * one outside it: one that isn't there too, as it would be served in the other's place. `path`: the address's, from
   * the root; what one that starts with @ leads to is the host's to know. Default: the file at that path, and none for
   * such an address.
   */
  filesBehind?(path: string, design: Design): readonly string[]
  /** The folder the pictures are kept in. */
  folder: string
  /** The browser to make them in out of sight; null for none. Default: found (MELZIN_BROWSER, else the PATH). */
  browser?: FoundBrowser | null
  /** Where the server listens, for the browser to open its maker page: like `http://localhost:4321/`. */
  origin(): string
  /** The canvases, which hear of each picture made and how far they've got. */
  events: Events
  /** How long the browser stays open with nothing to make. */
  idleMs?: number
  /** How long a maker has for a picture. */
  workMs?: number
}

export interface PictureMakers {
  /** Serves the pictures' requests; returns false for every other one. */
  handle(request: IncomingMessage, response: ServerResponse): boolean
  /** How tall the designs that Board.heights is of were last time, by id, as their pictures kept say: those with none aren't in it. */
  heights(designs: readonly Design[]): Record<string, number>
  /** Files changed: pictures that couldn't be made are tried again, and the next read the files afresh. */
  filesChanged(): void
  /** Writes what's kept and quits the browser: the server stops. */
  close(): Promise<void>
}

/** A picture a maker made, or couldn't, as it reports it. */
interface Report {
  job?: unknown
  width?: unknown
  height?: unknown
  files?: unknown
  failed?: unknown
  /** The image, as base64, and its type. */
  type?: unknown
  image?: unknown
  /** A canvas's: of which design, in which mode, scale and scrollbars, and since when its page may lack a save. */
  design?: unknown
  scheme?: unknown
  scale?: unknown
  scrollbars?: unknown
  since?: unknown
}

export function pictureMakers(options: MakersOptions): PictureMakers {
  const { root, events } = options
  const idleMs = options.idleMs ?? HEADLESS_IDLE_MS
  const workMs = options.workMs ?? PICTURE_WORK_MS
  let found: FoundBrowser | null | undefined = options.browser
  let store: PictureStore | null = null
  /** How many times files have changed: a maker that hears another number reads them afresh. */
  let saves = 0
  const headless = {
    running: null as RunningBrowser | null,
    opening: null as Promise<void> | null,
    idle: undefined as ReturnType<typeof setTimeout> | undefined,
    /** Resolves the ones waiting for its first maker to ask for a picture. */
    waiting: new Set<() => void>(),
    /** Which browser it is, in its pages' URL: the pages of one that quits are given nothing more. */
    number: 1,
  }
  const pictures = {
    queue: pictureQueue({ onChange: (progress) => progressOf(progress) }),
    /** maker → its DevTools session (a promise): Chromium's tabs. */
    sessions: new Map<number, Promise<string>>(),
    /** Chromium's other tabs are open. */
    tabs: false,
    /** The number of the next maker that takes another's place. */
    next: PICTURE_MAKERS,
    restarts: 0,
    /** The browser couldn't be opened to make them: the canvases make them for a while. */
    failedAt: 0,
    progress: { done: 0, total: 0 },
    progressTimer: null as ReturnType<typeof setTimeout> | null,
  }
  const pictureStore = () => (store ??= openPictures(options.folder, root))
  const describe = (picture: Kept) => ({ url: `${IMAGES_PATH}${picture.image}`, height: picture.height, fresh: picture.fresh })
  const browserFound = () => (found === undefined ? (found = findBrowser()) : found)

  // The canvases hear how far the pictures have got (the toolbar says so), a few times a second at most
  function progressOf(progress: { done: number; total: number }): void {
    pictures.progress = progress
    if (progress.done === progress.total) idleHeadless()
    if (pictures.progressTimer !== null) return
    pictures.progressTimer = setTimeout(() => {
      pictures.progressTimer = null
      events.send('pictures', pictures.progress)
    }, PROGRESS_MS)
  }

  function makerUrl(maker: number, engine: FoundBrowser['engine']): string {
    return new URL(`${MAKER_PATH}?maker=${maker}&browser=${headless.number}&engine=${engine}`, options.origin()).href
  }

  function openHeadless(): Promise<void> {
    headless.opening ??= (async () => {
      const browser = browserFound()
      if (browser === null) throw new Error("there's no browser to make pictures in out of sight")
      // Its first page makes pictures (maker 0), as Chromium's other tabs do (see makePictures)
      const running = launchBrowser(browser, makerUrl(0, browser.engine))
      headless.running = running
      void running.exited.then(() => {
        if (headless.running !== running) return
        headless.running = null // quit by itself (a crash): its profile goes, and the next pictures open another
        void running.close()
        stopMakers()
        if (!pictures.queue.idle() && pictures.restarts++ < PICTURE_RESTARTS) makePictures()
      })
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        await Promise.race([
          new Promise<void>((resolve) => headless.waiting.add(resolve)),
          running.exited.then(({ error, code, signal }) => {
            throw new Error(`${browser.name} couldn't open Melzin's maker page (${error?.message ?? (signal ? `stopped by ${signal}` : `exit code ${code}`)})`)
          }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${browser.name} didn't open Melzin's maker page in ${HEADLESS_OPEN_MS / 1000} s`)), HEADLESS_OPEN_MS)
          }),
        ])
      } catch (error) {
        headless.waiting.clear()
        await closeHeadless()
        throw error
      } finally {
        clearTimeout(timer)
      }
    })().finally(() => {
      headless.opening = null
    })
    return headless.opening
  }

  // Quits it after a while with no pictures to make
  function idleHeadless(): void {
    clearTimeout(headless.idle)
    if (headless.running !== null && headless.opening === null && pictures.queue.idle()) headless.idle = setTimeout(() => void closeHeadless(), idleMs)
  }

  function closeHeadless(): Promise<void> {
    clearTimeout(headless.idle)
    const { running } = headless
    headless.running = null
    stopMakers()
    return running === null ? Promise.resolve() : running.close()
  }

  // The browser out of sight quit, or was told to, which takes it a moment: its pages are given nothing
  // more, and what they were making waits for the next one
  function stopMakers(): void {
    headless.number++
    pictures.sessions.clear()
    pictures.tabs = false
    pictures.queue.stopAll()
  }

  // The browser that makes the pictures out of sight, unless it couldn't be opened lately
  function pictureMaker(): FoundBrowser | null {
    const browser = browserFound()
    return browser !== null && !(pictures.failedAt && Date.now() - pictures.failedAt < PICTURE_RETRY_MS) ? browser : null
  }

  /** The pictures kept for the canvas's designs, in a system mode, scale and scrollbars. */
  function listPictures(ask: PictureAsk) {
    const designs = options.designs()
    const kept = pictureStore()
    const shown = new Set(designs.map(designKey))
    kept.prune((key) => shown.has(key))
    const keys = designs.map((design) => pictureKey(design, ask))
    const found = kept.find(keys)
    const list: Record<string, ReturnType<typeof describe>> = {}
    designs.forEach((design, index) => {
      const picture = found.get(keys[index]!)
      if (picture !== undefined) list[designKey(design)] = describe(picture)
    })
    const browser = pictureMaker()
    return { maker: browser === null ? null : { name: browser.name, engine: browser.engine }, pictures: list, progress: pictures.queue.progress() }
  }

  /**
   * The canvas wants pictures of these designs (their keys, the first first) in a system mode, scale
   * and scrollbars: the ones not kept, or out of date, are made out of sight. Without a browser to
   * make them, `maker` is false and the canvas makes them itself.
   */
  function wantPictures(body: { designs?: unknown; scheme?: unknown; scale?: unknown; scrollbars?: unknown }) {
    if (pictureMaker() === null) return { maker: false, queued: 0 }
    const ask = pictureParams(body)
    const byKey = new Map(options.designs().map((design) => [designKey(design), design]))
    const designs = (Array.isArray(body.designs) ? body.designs : []).map((key) => byKey.get(String(key))).filter((design) => design !== undefined)
    const kept = pictureStore().find(designs.map((design) => pictureKey(design, ask)))
    const jobs = designs
      .filter((design) => !kept.get(pictureKey(design, ask))?.fresh)
      .map((design) => ({ key: pictureKey(design, ask), design, ...ask }))
    const queued = pictures.queue.want(jobs)
    makePictures()
    return { maker: true, queued }
  }

  // Makes the pictures waiting: the browser out of sight opened if it isn't, with Chromium's other tabs
  function makePictures(): void {
    if (pictures.queue.idle()) return
    clearTimeout(headless.idle)
    ;(async () => {
      if (headless.running === null) await openHeadless()
      const running = headless.running
      if (running?.cdp && !pictures.tabs) {
        pictures.tabs = true
        for (let maker = 1; maker < PICTURE_MAKERS; maker++) await openMaker(running.cdp, maker).catch(() => {})
      }
    })().catch((error: unknown) => {
      // No browser can make them: the canvases make them themselves, for a while
      pictures.failedAt = Date.now()
      pictures.queue.clear()
      events.send('pictures', { done: 0, total: 0, maker: false, error: error instanceof Error ? error.message : String(error) })
    })
  }

  /** Opens one more maker in Chromium, in its own window: a tab behind another isn't drawn, and its pictures would wait forever. */
  async function openMaker(cdp: Cdp, maker: number): Promise<void> {
    await cdp.send('Target.createTarget', { url: makerUrl(maker, 'chromium'), newWindow: true })
  }

  /**
   * A maker has had a picture for too long: a script of the design's is in an endless loop, which its page can't get out
   * of, or its tab has crashed. It'd ask for no other, and the loop would keep a core busy for good. So another takes
   * its place, and the picture counts as one that failed. The canvases aren't told once it's given up on: they'd show
   * the design's page in its place, and would hang too.
   */
  async function replaceMaker(maker: number, job: string): Promise<void> {
    const cdp = headless.running?.cdp
    if (!cdp) {
      void closeHeadless() // Firefox's one page makes them all
      makePictures()
      return
    }
    pictures.queue.done(job, false)
    const targetId = await tabOf(cdp, maker)
    await openMaker(cdp, pictures.next++) // first, as Chromium may quit with its last window
    await cdp.send('Target.closeTarget', { targetId })
  }

  // A maker asks for a picture to make: given one as soon as there is one
  async function givePicture(response: ServerResponse, params: URLSearchParams): Promise<void> {
    if (Number(params.get('browser')) !== headless.number) {
      json(response, 410, { error: 'Another browser makes the pictures now' })
      return
    }
    for (const resolve of headless.waiting) resolve() // the browser has opened its maker page
    headless.waiting.clear()
    const stop = new AbortController()
    response.on('close', () => stop.abort())
    const job = await pictures.queue.next(PICTURE_WAIT_MS, stop.signal)
    if (job === null) {
      if (!response.destroyed) response.writeHead(204).end()
      return
    }
    if (response.destroyed) {
      pictures.queue.giveBack(job)
      return
    }
    // Chromium's tab lays the page out with the canvas's scrollbars, so its text wraps as it does there
    const cdp = headless.running?.cdp
    const maker = Number(params.get('maker'))
    if (cdp) await setScrollbars(cdp, maker, job.scrollbars).catch(() => {}) // else shot as they are
    if (response.destroyed) {
      pictures.queue.giveBack(job)
      return
    }
    pictures.restarts = 0
    const { id, design, scheme, scale } = job
    json(response, 200, { id, design, scheme, scale, saves })
    setTimeout(() => {
      if (pictures.queue.job(id) !== null) replaceMaker(maker, id).catch(() => {}) // its browser quit
    }, workMs).unref()
  }

  /** The tab of a maker. */
  async function tabOf(cdp: Cdp, maker: number): Promise<string> {
    const { targetInfos } = await cdp.send<{ targetInfos: { targetId: string; type: string; url: string }[] }>('Target.getTargets')
    const tab = targetInfos.find((info) => info.type === 'page' && makerOf(info.url) === maker)
    if (tab === undefined) throw new Error(`no tab makes pictures as maker ${maker}`)
    return tab.targetId
  }

  /** A maker's (Chromium's tab's) DevTools session, attached the first time it's needed. */
  function sessionOf(cdp: Cdp, maker: number): Promise<string> {
    let session = pictures.sessions.get(maker)
    if (session === undefined) {
      session = (async () => {
        const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId: await tabOf(cdp, maker), flatten: true })
        await cdp.send('Page.enable', {}, sessionId) // for the dialogs that its designs open (launchBrowser)
        return sessionId
      })()
      session.catch(() => pictures.sessions.delete(maker))
      pictures.sessions.set(maker, session)
    }
    return session
  }

  /**
   * Gives a maker's tab the canvas's scrollbars before it loads the page: Chromium's own take room
   * from the page, and hidden ones take none, as the ones a browser draws over the page do.
   */
  async function setScrollbars(cdp: Cdp, maker: number, scrollbars: Scrollbars): Promise<void> {
    await cdp.send('Emulation.setScrollbarsHidden', { hidden: scrollbars === 'overlay' }, await sessionOf(cdp, maker))
  }

  /**
   * The files a page used (`urls`, as it loaded them), by their path from the root: the ones it
   * loaded from the project, with its own, and those that would be loaded in their place. Melzin's
   * own requests and Vite's are left out.
   */
  function filesOf(urls: unknown, design: Design): string[] {
    const files = new Set<string>()
    for (const url of [design.url, ...(Array.isArray(urls) ? urls : [])]) {
      let path: string
      try {
        path = decodeURIComponent(new URL(String(url), 'http://melzin.invalid').pathname)
      } catch {
        continue
      }
      const file = path.replace(/^\/+/, '')
      if (file === '' || file.startsWith('__melzin/')) continue
      const from = relative(root, join(root, file))
      if (from === '' || from.startsWith('..') || isAbsolute(from)) continue
      for (const each of options.filesBehind?.(file, design) ?? (file.startsWith('@') ? [] : [file])) files.add(each)
    }
    return [...files]
  }

  /**
   * Keeps a picture made of a job, and tells the canvases. Every design's page uses a file of the project. One that
   * used none says there's no such design, as it has gone since it was asked for: with no file to change, its picture
   * would be up to date for good, and show when the design is back.
   */
  function keepMade(job: Job, report: Report, image: Uint8Array, type: string): void {
    const files = filesOf(report.files, job.design)
    if (files.length === 0) {
      pictureFailed(job, "its page used none of the project's files")
      return
    }
    const picture = pictureStore().put(job.key, { height: Number(report.height), files, since: job.startedAt ?? 0 }, image, type)
    pictures.queue.done(job.id, true, { fresh: picture.fresh })
    const { scheme, scale, scrollbars } = job
    events.send('picture', { design: designKey(job.design), scheme, scale, scrollbars, ...describe(picture) })
  }

  // A picture that couldn't be made: tried again, or given up on, and then the canvases show its page
  function pictureFailed(job: Job, error: unknown): void {
    const given = pictures.queue.done(job.id, false)
    if (given?.gaveUp) {
      const { scheme, scale, scrollbars } = job
      events.send('picture', { design: designKey(job.design), scheme, scale, scrollbars, failed: true, error: String(error ?? 'unknown') })
    }
  }

  // Chromium's screenshot of the frame a maker (one of its tabs) has its design in, at the top left, as base64
  async function shoot(maker: number, job: Job, report: Report): Promise<string> {
    const cdp = headless.running?.cdp
    if (!cdp) throw new Error('the browser out of sight has no DevTools pipe')
    const sessionId = await sessionOf(cdp, maker)
    const width = Math.max(1, Math.ceil(Number(report.width) || 1))
    const height = Math.max(1, Math.ceil(Number(report.height) || 1))
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId)
    const clip = { x: 0, y: 0, ...pictureClip(width, height, job.scale), scale: job.scale }
    const { data } = await cdp.send<{ data: string }>('Page.captureScreenshot', { format: 'webp', quality: 90, clip, fromSurface: true }, sessionId)
    return data
  }

  // A maker's page is ready to shoot (Chromium), or its picture is made, or a canvas's
  async function takePicture(request: IncomingMessage, response: ServerResponse, params: URLSearchParams): Promise<void> {
    let report: Report
    try {
      report = await readJson(request, PICTURE_LIMIT)
    } catch {
      json(response, 400, { error: 'Not a picture' })
      return
    }
    const job = report.job === undefined ? null : pictures.queue.job(String(report.job))
    if (params.has('shoot')) {
      if (job === null) {
        json(response, 404, { error: 'No such picture to make' })
        return
      }
      // One that fails answers 500, and the maker says then that the picture couldn't be made
      json(response, 200, { type: 'image/webp', image: await shoot(Number(params.get('maker')) || 0, job, report) })
      return
    }
    if (report.failed !== undefined) {
      if (job !== null) pictureFailed(job, report.failed)
      response.writeHead(204).end()
      return
    }
    const type = typeof report.type === 'string' && Object.hasOwn(IMAGE_TYPES, report.type) ? report.type : null
    const image = typeof report.image === 'string' ? Buffer.from(report.image, 'base64') : null
    if (type === null || image === null || image.length === 0) {
      json(response, 400, { error: 'Not a picture' })
      return
    }
    if (job !== null) {
      keepMade(job, report, image, type)
    } else {
      // Made by a canvas, of a page it shows (no browser out of sight)
      const ask = pictureParams(report)
      const design = options.designs().find((each) => designKey(each) === String(report.design))
      const files = design === undefined ? [] : filesOf(report.files, design)
      // Gone, or back since its page said that it had (see keepMade)
      if (design === undefined || files.length === 0) {
        json(response, 404, { error: 'No such design on the canvas' })
        return
      }
      const picture = pictureStore().put(pictureKey(design, ask), { height: Number(report.height), files, since: Number(report.since) || 0 }, image, type)
      events.send('picture', { design: designKey(design), ...ask, ...describe(picture) })
    }
    response.writeHead(204).end()
  }

  function serveImage(request: IncomingMessage, response: ServerResponse, name: string): void {
    const file = pictureStore().imageFile(name)
    if (file === null || !isFile(file)) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('No such picture')
      return
    }
    // A picture made again gets another name: what's kept under one never changes
    response.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable' })
    if (request.method === 'HEAD') response.end()
    else createReadStream(file).on('error', () => response.destroy()).pipe(response)
  }

  const failure = (response: ServerResponse) => (error: unknown) => json(response, 500, { error: error instanceof Error ? error.message : String(error) })

  return {
    handle(request, response) {
      const url = new URL(request.url ?? '/', 'http://melzin.invalid')
      const { pathname } = url
      const method = request.method ?? 'GET'
      if (pathname === PICTURES_PATH && method === 'GET') {
        try {
          json(response, 200, listPictures(pictureParams(Object.fromEntries(url.searchParams))))
        } catch (error) {
          failure(response)(error)
        }
        return true
      }
      if (pathname === `${PICTURES_PATH}/wanted` && method === 'POST') {
        readJson(request).then(
          (body) => json(response, 200, wantPictures(body)),
          () => json(response, 400, { error: 'Say which pictures (JSON)' }),
        ).catch(failure(response))
        return true
      }
      if (pathname === `${PICTURES_PATH}/next` && method === 'POST') {
        givePicture(response, url.searchParams).catch(failure(response))
        return true
      }
      if (pathname === PICTURES_PATH && method === 'POST') {
        takePicture(request, response, url.searchParams).catch(failure(response))
        return true
      }
      if (pathname.startsWith(IMAGES_PATH) && (method === 'GET' || method === 'HEAD')) {
        serveImage(request, response, pathname.slice(IMAGES_PATH.length))
        return true
      }
      return false
    },

    heights(designs) {
      const building = designs.filter(builds)
      const kept = pictureStore().heights(building.map(designKey))
      const byId: [string, number][] = []
      for (const design of building) {
        const height = kept.get(designKey(design))
        if (height !== undefined) byId.push([design.id, height])
      }
      return Object.fromEntries(byId)
    },

    filesChanged() {
      pictures.queue.forgetFailures()
      saves++
    },

    async close() {
      if (pictures.progressTimer !== null) clearTimeout(pictures.progressTimer)
      pictures.progressTimer = null
      pictures.queue.clear()
      store?.flush()
      await closeHeadless()
    },
  }
}

/** Which maker a page out of sight is (its ?maker=), or -1. */
function makerOf(url: string): number {
  try {
    const parsed = new URL(url)
    return parsed.pathname === MAKER_PATH && parsed.searchParams.has('maker') ? Number(parsed.searchParams.get('maker')) : -1
  } catch {
    return -1
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function json(response: ServerResponse, status: number, body: unknown): void {
  if (response.headersSent || response.destroyed) return // answered already, or the asker is gone
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(body))
}

function readBody(request: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('Too large'))
        request.destroy()
      } else {
        chunks.push(chunk)
      }
    })
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}

async function readJson(request: IncomingMessage, limit = 16 * 1024 * 1024): Promise<Record<string, unknown>> {
  const value: unknown = JSON.parse(await readBody(request, limit))
  if (value === null || typeof value !== 'object') throw new Error('Not JSON')
  return value as Record<string, unknown>
}

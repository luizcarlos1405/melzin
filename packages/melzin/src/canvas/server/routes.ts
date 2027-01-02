// The canvas's routes on Melzin's server:
//
//   /                          the canvas
//   /__melzin/design#<id>      a design opened by itself, beside its panel
//   /__melzin/board.json       what it shows: its sections and designs, and how tall those that build
//                              themselves in a window of their own were last time
//   /__melzin/canvas/…         its scripts and stylesheet
//   /__melzin/events           what the server tells it, as it happens: the pictures made, files
//                              saved and the board changed
//   /__melzin/state            what it shows: each canvas tells it (POST ?tab=…), and a GET says the
//                              tab used last's, and when it was used, for `melzin state` (see tabs.ts)
//   /__melzin/maker            the page the browser out of sight makes pictures in
//   /__melzin/pictures…        the pictures of the designs, and /__melzin/images/… their images (see makers.ts)

import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { Board } from '../core/types.ts'
import { ASSETS_PATH, BOARD_PATH, DESIGN_PATH, EVENTS_PATH, MAKER_PATH, PICTURES_PATH, STATE_PATH } from '../paths.ts'
import type { FoundBrowser } from './browser.ts'
import { eventStream } from './events.ts'
import { pictureMakers, type MakersOptions } from './makers.ts'
import { canvasHtml, makerHtml, openedHtml } from './page.ts'
import { reportOf, tabOf, tabs } from './tabs.ts'

export interface CanvasOptions {
  /** What the canvas shows, as it is when it's asked. */
  board(): Board
  /** The folder of the built client: canvas.js, opened.js, maker.js and canvas.css. */
  clientDir: string
  /** The project's root: the files the pages use are found from it. */
  root: string
  /** The folder the pictures are kept in. */
  picturesDir: string
  /** The files that decide what's at an address that a design's page loaded (makers.ts). Default: the one at its path. */
  filesBehind?: MakersOptions['filesBehind']
  /** The browser to make pictures in out of sight; null for none. Default: found. */
  browser?: FoundBrowser | null
  /** Where the server listens: like `http://localhost:4321/`. */
  origin(): string
  /** How long the browser out of sight stays open with nothing to make. */
  idleMs?: number
  /** How long it has for a picture. */
  workMs?: number
}

export interface CanvasRoutes {
  /** Serves the canvas's requests; returns false for every other one. */
  handle(request: IncomingMessage, response: ServerResponse): boolean
  /**
   * Files were saved, added or removed (their addresses, like `/src/app.css`), and the server has
   * taken them in; none when only what the board is made of changed. The canvases hear of them
   * together, and of the board when it changed. Pictures that couldn't be made are tried again.
   */
  changed(files: readonly string[]): void
  /** Ends the canvases' connections, keeps the pictures and quits the browser out of sight. */
  close(): Promise<void>
}

/** Changes this close together reach the canvases as one. */
const CHANGES_MS = 50
/** The most a canvas's report of what it shows can weigh. */
const STATE_LIMIT = 64 * 1024

const TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
}

export function canvasRoutes(options: CanvasOptions): CanvasRoutes {
  const { board, clientDir } = options
  const events = eventStream()
  const shown = tabs()
  /**
   * The board the canvases were last told of, from when the first asked for it: one that fetched it
   * since may hear of a change it has already, but none misses one. It's the board without the heights
   * of last time: they change with each picture made, and that isn't a change of the board.
   */
  let told: string | null = null
  const saved = new Set<string>()
  let changes: ReturnType<typeof setTimeout> | undefined
  // The canvases fetch the board again when it changed, and see what the files changed
  const tell = () => {
    changes = undefined
    const now = JSON.stringify(board())
    if (told !== null && now !== told) {
      told = now
      events.send('board', {})
    }
    if (saved.size > 0) events.send('files', { files: [...saved] })
    saved.clear()
  }
  /**
   * A canvas tells what it shows, at `?tab=<id>`, and `&used` while it has the focus: 204, or 409
   * when its tab isn't connected to the events yet (it tells again once it is).
   */
  const takeState = async (request: IncomingMessage, response: ServerResponse, url: URL) => {
    const tab = tabOf(url)
    let report = null
    try {
      report = reportOf(JSON.parse(await readBody(request, STATE_LIMIT)))
    } catch {
      // not JSON, or too large
    }
    if (tab === null || report === null) sendJson(response, 400, { error: 'Not a report of what a canvas shows' })
    else if (!shown.report(tab, report, Date.now(), url.searchParams.has('used'))) sendJson(response, 409, { error: "The tab isn't connected to the events: tell again once it is" })
    else response.writeHead(204, { 'Cache-Control': 'no-store' }).end()
  }
  const makers = pictureMakers({
    designs: () => board().designs,
    root: options.root,
    folder: options.picturesDir,
    ...(options.filesBehind === undefined ? {} : { filesBehind: options.filesBehind }),
    ...(options.browser === undefined ? {} : { browser: options.browser }),
    origin: options.origin,
    events,
    ...(options.idleMs === undefined ? {} : { idleMs: options.idleMs }),
    ...(options.workMs === undefined ? {} : { workMs: options.workMs }),
  })
  return {
    handle(request, response) {
      const url = new URL(request.url ?? '/', 'http://melzin.invalid')
      const { pathname } = url
      // Another site's page open in a browser here could tell a made-up state, which `melzin state`
      // would pass on to an agent, or keep the browser out of sight busy with pictures
      if (request.method === 'POST' && takesPosts(pathname) && !fromItsPages(request)) {
        sendJson(response, 403, { error: "The canvas doesn't answer other sites' pages" })
        return true
      }
      if (makers.handle(request, response)) return true
      if (pathname === STATE_PATH && request.method === 'POST') {
        void takeState(request, response, url)
        return true
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') return false
      if (pathname === '/') {
        send(request, response, 200, 'text/html; charset=utf-8', canvasHtml())
        return true
      }
      if (pathname === DESIGN_PATH) {
        send(request, response, 200, 'text/html; charset=utf-8', openedHtml())
        return true
      }
      if (pathname === BOARD_PATH) {
        const now = board()
        told ??= JSON.stringify(now)
        const withHeights: Board = { ...now, heights: makers.heights(now.designs) }
        send(request, response, 200, 'application/json; charset=utf-8', JSON.stringify(withHeights))
        return true
      }
      if (pathname === EVENTS_PATH) {
        events.connect(request, response)
        // A canvas's tab is open while its events are (the browser out of sight names none)
        const tab = tabOf(url)
        if (tab !== null) request.on('close', shown.connect(tab))
        return true
      }
      if (pathname === STATE_PATH) {
        send(request, response, 200, 'application/json; charset=utf-8', JSON.stringify(shown.current()))
        return true
      }
      if (pathname === MAKER_PATH) {
        send(request, response, 200, 'text/html; charset=utf-8', makerHtml())
        return true
      }
      if (!pathname.startsWith(ASSETS_PATH)) return false
      const name = pathname.slice(ASSETS_PATH.length)
      const type = TYPES[name.slice(name.lastIndexOf('.'))]
      if (!/^[\w.-]+$/.test(name) || type === undefined) return false
      let body: string
      try {
        body = readFileSync(join(clientDir, name), 'utf8')
      } catch {
        return false
      }
      send(request, response, 200, type, body)
      return true
    },
    changed(files) {
      if (files.length > 0) makers.filesChanged()
      for (const file of files) saved.add(file)
      clearTimeout(changes)
      changes = setTimeout(tell, CHANGES_MS)
    },
    async close() {
      clearTimeout(changes)
      await makers.close()
      events.close()
    },
  }
}

/** The canvas's routes that take a POST: the state its tabs tell, and the pictures (see makers.ts). */
function takesPosts(pathname: string): boolean {
  return pathname === STATE_PATH || pathname === PICTURES_PATH || pathname.startsWith(`${PICTURES_PATH}/`)
}

/**
 * A request no page sent, or one of this server's pages did: a browser names the page's origin on a
 * POST, and it's the address asked. (The commands' routes have their own copy.)
 */
export function fromItsPages(request: IncomingMessage): boolean {
  const { origin, host } = request.headers
  if (origin === undefined) return true
  try {
    return host !== undefined && new URL(origin).host === host.toLowerCase()
  } catch {
    return false // "null": a sandboxed page's, or a file's
  }
}

function send(request: IncomingMessage, response: ServerResponse, status: number, type: string, body: string): void {
  response.statusCode = status
  response.setHeader('Content-Type', type)
  response.setHeader('Cache-Control', 'no-store')
  response.end(request.method === 'HEAD' ? undefined : body)
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  if (response.headersSent || response.destroyed) return // answered already, or the asker is gone
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(body))
}

/** A request's body, as text; rejects when it's larger than `limit`. (makers.ts has its own copy.) */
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

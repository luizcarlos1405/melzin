// The canvas's routes on Melzin's server:
//
//   /                          the canvas
//   /__melzin/board.json       what it shows: its sections and designs
//   /__melzin/canvas/…         its scripts and stylesheet
//   /__melzin/events           what the server tells it, as it happens: the pictures made, files
//                              saved and the board changed
//   /__melzin/maker            the page the browser out of sight makes pictures in
//   /__melzin/pictures…        the pictures of the designs, and /__melzin/images/… their images (see makers.ts)

import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { Board } from '../core/types.ts'
import { ASSETS_PATH, BOARD_PATH, EVENTS_PATH, MAKER_PATH } from '../paths.ts'
import type { FoundBrowser } from './browser.ts'
import { eventStream } from './events.ts'
import { pictureMakers } from './makers.ts'
import { canvasHtml, makerHtml } from './page.ts'

export interface CanvasOptions {
  /** What the canvas shows, as it is when it's asked. */
  board(): Board
  /** The folder of the built client: canvas.js, maker.js and canvas.css. */
  clientDir: string
  /** The project's root: the files the pages use are found from it. */
  root: string
  /** The folder the pictures are kept in. */
  picturesDir: string
  /** The browser to make pictures in out of sight; null for none. Default: found. */
  browser?: FoundBrowser | null
  /** Where the server listens: like `http://localhost:4321/`. */
  origin(): string
  /** How long the browser out of sight stays open with nothing to make. */
  idleMs?: number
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

const TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
}

export function canvasRoutes(options: CanvasOptions): CanvasRoutes {
  const { board, clientDir } = options
  const events = eventStream()
  /**
   * The board the canvases were last told of, from when the first asked for it: one that fetched it
   * since may hear of a change it has already, but none misses one.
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
  const makers = pictureMakers({
    designs: () => board().designs,
    root: options.root,
    folder: options.picturesDir,
    ...(options.browser === undefined ? {} : { browser: options.browser }),
    origin: options.origin,
    events,
    ...(options.idleMs === undefined ? {} : { idleMs: options.idleMs }),
  })
  return {
    handle(request, response) {
      if (makers.handle(request, response)) return true
      if (request.method !== 'GET' && request.method !== 'HEAD') return false
      const { pathname } = new URL(request.url ?? '/', 'http://melzin.invalid')
      if (pathname === '/') {
        send(request, response, 200, 'text/html; charset=utf-8', canvasHtml())
        return true
      }
      if (pathname === BOARD_PATH) {
        const json = JSON.stringify(board())
        told ??= json
        send(request, response, 200, 'application/json; charset=utf-8', json)
        return true
      }
      if (pathname === EVENTS_PATH) {
        events.connect(request, response)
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

function send(request: IncomingMessage, response: ServerResponse, status: number, type: string, body: string): void {
  response.statusCode = status
  response.setHeader('Content-Type', type)
  response.setHeader('Cache-Control', 'no-store')
  response.end(request.method === 'HEAD' ? undefined : body)
}

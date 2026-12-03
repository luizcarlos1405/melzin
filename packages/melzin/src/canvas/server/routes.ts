// The canvas's routes on Melzin's server:
//
//   /                          the canvas
//   /__melzin/board.json       what it shows: its sections and designs
//   /__melzin/canvas/…         its script and stylesheet

import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { Board } from '../core/types.ts'
import { ASSETS_PATH, BOARD_PATH } from '../paths.ts'
import { canvasHtml } from './page.ts'

export interface CanvasOptions {
  /** What the canvas shows, as it is when it's asked. */
  board(): Board
  /** The folder of the built client: canvas.js and canvas.css. */
  clientDir: string
}

const TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
}

/** Serves the canvas's requests; returns false for every other one. */
export function canvasRoutes({ board, clientDir }: CanvasOptions): (request: IncomingMessage, response: ServerResponse) => boolean {
  return (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return false
    const { pathname } = new URL(request.url ?? '/', 'http://melzin.invalid')
    if (pathname === '/') {
      send(request, response, 200, 'text/html; charset=utf-8', canvasHtml())
      return true
    }
    if (pathname === BOARD_PATH) {
      send(request, response, 200, 'application/json; charset=utf-8', JSON.stringify(board()))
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
  }
}

function send(request: IncomingMessage, response: ServerResponse, status: number, type: string, body: string): void {
  response.statusCode = status
  response.setHeader('Content-Type', type)
  response.setHeader('Cache-Control', 'no-store')
  response.end(request.method === 'HEAD' ? undefined : body)
}

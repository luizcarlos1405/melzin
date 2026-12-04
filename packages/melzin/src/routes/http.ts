// What the commands' routes share to read requests and answer them: JSON both ways, and an answer
// of NDJSON lines, one JSON value per line, written as they're ready. (canvas/server/makers.ts has its
// own copies, so the canvas imports nothing outside itself.)

import type { IncomingMessage, ServerResponse } from 'node:http'

/** The body of a request, as JSON: an object. Rejects when it's larger than `limit`, or not a JSON object. */
export async function readJson(request: IncomingMessage, limit = 16 * 1024 * 1024): Promise<Record<string, unknown>> {
  const value: unknown = JSON.parse(await readBody(request, limit))
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('Not a JSON object')
  return value as Record<string, unknown>
}

/** Answers with JSON, unless it was answered already or the asker is gone. */
export function sendJson(response: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  if (response.headersSent || response.destroyed) return
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers })
  response.end(JSON.stringify(body))
}

/** Aborts when the asker goes before the answer has ended: Ctrl+C in the command, for one. */
export function closed(response: ServerResponse): AbortSignal {
  const controller = new AbortController()
  response.on('close', () => {
    if (!response.writableFinished) controller.abort(new Error('the request closed'))
  })
  return controller.signal
}

export interface Lines {
  /** Writes one value as a line of JSON: the answer starts with the first. */
  send(value: unknown): void
  end(): void
  /** Aborts when the asker goes before the end. */
  signal: AbortSignal
}

/** An answer of NDJSON lines, with status 200: application/x-ndjson. */
export function lines(response: ServerResponse): Lines {
  const signal = closed(response)
  const start = () => {
    if (!response.headersSent) response.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' })
  }
  return {
    send(value) {
      if (response.destroyed || response.writableEnded) return
      start()
      response.write(`${JSON.stringify(value)}\n`)
    },
    end() {
      if (response.destroyed || response.writableEnded) return
      start()
      response.end()
    },
    signal,
  }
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

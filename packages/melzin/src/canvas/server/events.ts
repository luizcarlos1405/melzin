// What the server tells the canvases open in a browser, as server-sent events: a picture made, how
// far the pictures have got. A canvas connects once and hears every event from then on; EventSource
// connects again by itself when the server comes back.

import type { IncomingMessage, ServerResponse } from 'node:http'

/** A comment every so often, so proxies and browsers keep a quiet connection open. */
const HEARTBEAT_MS = 25_000

export interface Events {
  /** Takes a canvas's request for the events: it hears `connected`, then every event sent. */
  connect(request: IncomingMessage, response: ServerResponse): void
  send(event: string, data: unknown): void
  /** The canvases connected. */
  size(): number
  /** Ends every connection: the server stops. */
  close(): void
}

export function eventStream(): Events {
  const clients = new Set<ServerResponse>()
  return {
    connect(request, response) {
      response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
      response.write(`event: connected\ndata: ${JSON.stringify({ time: Date.now() })}\n\n`)
      clients.add(response)
      const heartbeat = setInterval(() => response.write(': ping\n\n'), HEARTBEAT_MS)
      request.on('close', () => {
        clearInterval(heartbeat)
        clients.delete(response)
      })
    },
    send(event, data) {
      const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
      for (const client of clients) client.write(message)
    },
    size() {
      return clients.size
    },
    close() {
      for (const client of clients) client.end()
      clients.clear()
    },
  }
}

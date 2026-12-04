// Chromium's DevTools protocol over the pipe it opens with --remote-debugging-pipe: it reads commands
// on its fd 3 and writes answers and events on its fd 4, each message JSON ending in a NUL byte. The
// server takes pictures of the designs this way, in the browser it opens out of sight (see makers.ts).

import type { Readable, Writable } from 'node:stream'

/** How long a command has to be answered. */
const COMMAND_MS = 30_000

export interface CdpMessage {
  id?: number
  method?: string
  params?: Record<string, unknown>
  result?: Record<string, unknown>
  error?: { message?: string; data?: string }
  sessionId?: string
}

export interface Cdp {
  /** Sends a command, to a target's session or to the browser; answers with its result. */
  send<T = Record<string, unknown>>(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<T>
  /** Hears the browser's events; returns what stops hearing them. */
  on(listener: (message: CdpMessage) => void): () => void
  /** Gives up on what's still unanswered. */
  close(): void
}

interface Waiting {
  resolve(result: Record<string, unknown>): void
  reject(error: Error): void
  timer: ReturnType<typeof setTimeout>
}

/** A connection to the browser over `input` (its fd 3, which it reads) and `output` (its fd 4). */
export function connectPipe(input: Writable, output: Readable): Cdp {
  let next = 0
  let closed = false
  const waiting = new Map<number, Waiting>()
  const listeners = new Set<(message: CdpMessage) => void>()
  let pending: Buffer[] = []

  const fail = (error: Error) => {
    closed = true
    for (const { reject, timer } of waiting.values()) {
      clearTimeout(timer)
      reject(error)
    }
    waiting.clear()
  }

  output.on('data', (chunk: Buffer) => {
    let start = 0
    for (let end = chunk.indexOf(0); end >= 0; end = chunk.indexOf(0, start)) {
      pending.push(chunk.subarray(start, end))
      const text = Buffer.concat(pending).toString('utf8')
      pending = []
      start = end + 1
      let message: CdpMessage
      try {
        message = JSON.parse(text) as CdpMessage
      } catch {
        continue
      }
      const asked = message.id === undefined ? undefined : waiting.get(message.id)
      if (asked !== undefined) {
        clearTimeout(asked.timer)
        waiting.delete(message.id!)
        if (message.error) asked.reject(new Error(`${message.error.message || 'CDP error'}${message.error.data ? ` (${message.error.data})` : ''}`))
        else asked.resolve(message.result ?? {})
      } else if (message.method !== undefined) {
        for (const listener of listeners) listener(message)
      }
    }
    if (start < chunk.length) pending.push(chunk.subarray(start))
  })
  output.on('close', () => fail(new Error('the browser closed its pipe')))
  output.on('error', () => {})
  input.on('error', () => {})

  return {
    send<T>(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<T> {
      if (closed) return Promise.reject(new Error('the browser closed its pipe'))
      const id = ++next
      return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(id)
          reject(new Error(`${method} took more than ${COMMAND_MS / 1000} s`))
        }, COMMAND_MS)
        waiting.set(id, { resolve: resolve as (result: Record<string, unknown>) => void, reject, timer })
        input.write(`${JSON.stringify({ id, method, params, ...(sessionId === undefined ? {} : { sessionId }) })}\0`)
      })
    },
    on(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    close() {
      fail(new Error('closed'))
    },
  }
}

// The commands' requests to Melzin's server: JSON asked for and answered, and an answer of NDJSON
// lines (one JSON value per line) read as they come. A server that doesn't answer is Unreachable,
// and an abort (Ctrl+C) is thrown as it is, so the command ends with 130.

import { CommandError } from './types.ts'

/** No answer: the server stopped, or never ran there. Exit 2. */
export class Unreachable extends CommandError {
  override name = 'Unreachable'

  constructor(message: string) {
    super(message, 2)
  }
}

/** An answer that isn't the one asked for: postLines' with a status other than 200, or a body that isn't JSON. Exit 2. */
export class HttpError extends CommandError {
  override name = 'HttpError'
  readonly status: number
  /** The answer's body: JSON, else its text. */
  readonly body: unknown

  constructor(message: string, status: number, body: unknown) {
    super(message, 2)
    this.status = status
    this.body = body
  }
}

export function getJson<T>(url: string | URL, signal: AbortSignal): Promise<{ status: number; body: T }> {
  return json<T>(url, { signal })
}

export function postJson<T>(url: string | URL, body: unknown, signal: AbortSignal): Promise<{ status: number; body: T }> {
  return json<T>(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
}

/**
 * POST, and the answer's NDJSON lines as they come. An answer other than 200 is an HttpError with
 * the server's `error`. Stopping early (a break, or the signal) closes the request, which tells the
 * server to stop.
 */
export async function* postLines<T>(url: string | URL, body: unknown, signal: AbortSignal): AsyncGenerator<T> {
  const response = await ask(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
  if (response.status !== 200) {
    const text = await response.text().catch(() => '')
    const answer = parse(text)
    throw new HttpError(errorOf(answer) ?? `${where(url)} answered ${response.status}`, response.status, answer ?? text)
  }
  if (response.body === null) return
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  try {
    for (;;) {
      let chunk: Awaited<ReturnType<typeof reader.read>>
      try {
        chunk = await reader.read()
      } catch (error) {
        if (signal.aborted) throw error
        throw new Unreachable(`${where(url)} stopped answering: ${reason(error)}`)
      }
      pending += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true })
      const lines = pending.split('\n')
      pending = chunk.done ? '' : lines.pop()!
      for (const line of lines) {
        if (line.trim() === '') continue
        const value = parse(line)
        if (value === undefined) throw new HttpError(`${where(url)} answered a line that isn't JSON: ${line.slice(0, 200)}`, response.status, line)
        yield value as T
      }
      if (chunk.done) return
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

async function json<T>(url: string | URL, init: RequestInit & { signal: AbortSignal }): Promise<{ status: number; body: T }> {
  const response = await ask(url, init)
  let text: string
  try {
    text = await response.text()
  } catch (error) {
    if (init.signal.aborted) throw error
    throw new Unreachable(`${where(url)} stopped answering: ${reason(error)}`)
  }
  const body = parse(text)
  if (body === undefined) throw new HttpError(`${where(url)} answered ${response.status} with no JSON`, response.status, text)
  return { status: response.status, body: body as T }
}

async function ask(url: string | URL, init: RequestInit & { signal: AbortSignal }): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch (error) {
    if (init.signal.aborted) throw error
    throw new Unreachable(`nothing answers at ${where(url)}: ${reason(error)}`)
  }
}

/** JSON's value, or undefined when it isn't JSON. */
function parse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

/** The server's word on what went wrong: its answer's `error`. */
function errorOf(body: unknown): string | undefined {
  const error = body !== null && typeof body === 'object' ? (body as { error?: unknown }).error : undefined
  return typeof error === 'string' && error !== '' ? error : undefined
}

/** The address asked, without its query: http://127.0.0.1:4321/__melzin/check */
function where(url: string | URL): string {
  const parsed = new URL(url)
  return `${parsed.origin}${parsed.pathname}`
}

/** Why a request failed, in a few words: Node says "fetch failed" and puts the reason in its cause. */
function reason(error: unknown): string {
  const cause = error instanceof Error ? (error.cause as { code?: unknown; message?: unknown } | undefined) : undefined
  if (typeof cause?.code === 'string') return cause.code
  if (typeof cause?.message === 'string') return cause.message
  const code = (error as { code?: unknown } | null)?.code
  if (typeof code === 'string') return code
  return error instanceof Error ? error.message : String(error)
}

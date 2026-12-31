// What `melzin check` finds in a design's page, framework-free: the same for stories and HTML
// designs. A problem has a level (an error, a broken layout, or a note, which doesn't fail the check)
// and a kind, which says what its other fields are. The report lists problems in KINDS' order.
// Kinds will come later (drift from the baselines): whatever reads problems has to take kinds it
// doesn't know, by their level.
//
// The page's facts are what the browser saw of it from outside: its exceptions, console errors and
// failed requests, as the server's pages (server/pages.ts) gather them. factsProblems turns them into
// problems. How the server names what it serves, like its own modules, is given with them (Where):
// the canvas knows no server.

import type { PageSaid } from './inspector.ts'

export type Level = 'error' | 'layout' | 'note'
export const LEVELS: readonly Level[] = ['error', 'layout', 'note']

export const KINDS = [
  'file',
  'rule',
  'blank',
  'timeout',
  'check',
  'module',
  'story',
  'script',
  'console',
  'element',
  'missing',
  'icon',
  'load',
  'font',
  'beyond',
  'cut',
  'spill',
  'below',
  'contrast',
  'limit',
] as const
export type Kind = (typeof KINDS)[number]

export type Problem =
  /** A story file Melzin can't read, or a size or theme it names that isn't there. */
  | { level: 'error'; kind: 'file'; message: string }
  /** A file that breaks one of the project's rules, named as the linter names it, at a line and a column from 1. */
  | { level: 'error'; kind: 'rule'; rule: string; line: number; column: number; message: string }
  /** The page shows nothing. */
  | { level: 'error'; kind: 'blank' }
  /** Not done after `seconds`: checked as it was. `while`: where a Melzin frame was, loading, rendering or playing. */
  | { level: 'error'; kind: 'timeout'; seconds: number; while?: 'loading' | 'rendering' | 'playing' }
  /** It couldn't be checked: the browser failed, say. */
  | { level: 'error'; kind: 'check'; message: string }
  /** A module didn't load: Vite's reason, with the file from the root. */
  | { level: 'error'; kind: 'module'; file: string; line?: number; column?: number; message: string; plugin?: string }
  /** The story failed: while loading, rendering or playing. `source`: the first project file in its stack. */
  | { level: 'error'; kind: 'story'; while: 'loading' | 'rendering' | 'playing'; message: string; source?: string }
  | { level: 'error'; kind: 'script'; message: string; source?: string; count?: number }
  | { level: 'error'; kind: 'console'; message: string; count?: number }
  /** A custom element nothing defines. */
  | { level: 'error'; kind: 'element'; tag: string }
  /** A 404 from the page's own server. */
  | { level: 'error'; kind: 'missing'; path: string; type: string; count?: number }
  /** A sprite's <use href> that finds nothing. */
  | { level: 'error'; kind: 'icon'; path?: string; id: string; count?: number }
  /** Any other request that failed: another status, or a network error. */
  | { level: 'error'; kind: 'load'; url: string; type: string; failure: string; count?: number }
  | { level: 'error'; kind: 'font'; family: string }
  /** Content past the frame's right edge. */
  | { level: 'layout'; kind: 'beyond'; frame: number; elements: { selector: string; right: number }[]; more?: number }
  /** Text cut off by overflow: hidden. */
  | { level: 'layout'; kind: 'cut'; selector?: string; overflow?: string; text?: string; count?: number; more?: number }
  /** Text out of its box. */
  | { level: 'layout'; kind: 'spill'; selector?: string; text?: string; count?: number; more?: number }
  /** Content below a frame with a height of its own. */
  | { level: 'note'; kind: 'below'; bottom: number; frame: number }
  /** Text too close in color to its background, by WCAG AA. */
  | {
      level: 'note'
      kind: 'contrast'
      ratio?: number
      needs?: number
      color?: string
      background?: string
      selector?: string
      text?: string
      unmeasured?: boolean
      count?: number
      more?: number
    }
  /**
   * What a view can't hold of the data an app can send it, found by rendering its story with other args. A
   * note, unless the stories file says that the app sends as much: then `problem`, what's wrong in the page, says.
   */
  | {
      level: Level
      kind: 'limit'
      /** The args that change, by their paths, like 'options[].label': several when only all of them at once break it. */
      args: string[]
      /** What changes: a longer text, a longer word, more items or fewer, nothing there, or another value. */
      change: 'text' | 'word' | 'items' | 'without' | 'value'
      /** The most it holds: characters in a text, letters in a word, items in a list. */
      holds?: number
      /** How many items break it, when it's having fewer that does. */
      items?: number
      value?: string | number | boolean | null
      /** The most, or the least, that the stories file says the app sends, of each of the args. */
      declared?: number[]
      /** It couldn't be tried, as the story stopped with it: `problem` says why, and nothing of the view. */
      untried?: true
      problem: Problem
    }
  /** Why they weren't all looked for, or what's wrong with those the stories file says. */
  | { level: 'note' | 'error'; kind: 'limit'; message: string; problem?: Problem }

/** What the page checks find, in the page: the kinds from blank, element, icon and font to contrast. */
export type InPageProblem = Extract<Problem, { kind: 'blank' | 'element' | 'icon' | 'font' | 'beyond' | 'cut' | 'spill' | 'below' | 'contrast' }>

/** Something the page said: an exception, a console error, a log entry. */
export interface Note {
  message: string
  url?: string
  line?: number
  stack?: string
  /** A log entry's: what said it, as the DevTools protocol names it (network, security, javascript…). */
  source?: string
}

export interface FailedRequest {
  url: string
  /** What asked for it, as the DevTools protocol says: Script, Stylesheet, Image, Font… */
  type: string
  /** Its status, when it answered 400 or more. */
  status?: number
  /** Why it failed, when it didn't answer: net::ERR_NAME_NOT_RESOLVED… */
  failure?: string
  /** The page stopped asking for it: it went, or no longer needed it. */
  canceled?: boolean
}

/** What the browser saw of a page, from outside it. */
export interface PageFacts {
  url: string
  /** From navigating to settled. */
  ms: number
  /** It loaded and settled in time. */
  finished: boolean
  /** It loaded again while loading: Vite's reload after optimizing dependencies, a save, or a connection cut. */
  reloads: number
  /** Runtime.exceptionThrown */
  exceptions: Note[]
  /** Runtime.consoleAPICalled: error and assert */
  console: Note[]
  /** Log.entryAdded: level error */
  log: Note[]
  /** Network.loadingFailed, and responses with a status of 400 or more */
  requests: FailedRequest[]
}

/**
 * Where a problem goes in the report: by level, then by kind in KINDS' order. A kind this doesn't know
 * goes after the known ones of its level, and a level it doesn't know after the notes.
 */
export function problemOrder(problem: { level: string; kind: string }): number {
  const level = LEVELS.indexOf(problem.level as Level)
  const kind = KINDS.indexOf(problem.kind as Kind)
  return (level < 0 ? LEVELS.length : level) * (KINDS.length + 1) + (kind < 0 ? KINDS.length : kind)
}

/**
 * Where a page came from: its server's origin, to show the server's files by their paths, and the
 * project's root. And how the server names what it serves, which the routes say: without it, every
 * path on the origin is a file of the project, and every console line is about the page.
 */
export interface Where {
  origin: string
  root: string
  /** Where the server serves its own modules, which aren't the project's files, like Vite's /@vite/. */
  ownPaths?: readonly string[]
  /** Where it serves a file by its absolute path, like Vite's /@fs/: one inside the root is the project's. */
  filePaths?: string
  /** The parts of a query it adds to a module's address, like the time Vite adds after a save (t): left out of the addresses shown. */
  addedQuery?: readonly string[]
  /** How the console lines that aren't about the page start, like those Vite's client says in every page. */
  ownLines?: readonly string[]
  /** The path whose file it answers a path with: a direction's page gets the project's where the direction has none. */
  answeredBy?: (path: string) => string
}

/** A line of a stack: V8's "    at fn (url:1:2)", Firefox's and Safari's "fn@url:1:2". */
const STACK_LINE = /^\s+at\s|^\S*@\S+:\d+(?::\d+)?\s*$/
/** The most lines of a message the report keeps. */
const MOST_LINES = 5
/** A frame that says one of these is done. */
const DONE: readonly string[] = ['ready', 'error']
/** Kinds the same problem can come again as, counted rather than listed again. */
const COUNTED: readonly string[] = ['script', 'console', 'missing', 'icon', 'load']

/**
 * What the browser saw of a page, and what the page says of itself when it's a Melzin frame (`said`),
 * as problems, the story's first: where it failed, its later errors, a load that ran out of time and
 * where the frame was then; then the page's exceptions the frame didn't record, its console errors,
 * and its failed requests. The same problem again is counted. Left out: console lines that aren't
 * about the page (where.ownLines), requests the page stopped making, the favicon Chromium asks for
 * itself, and websockets, like the one of Vite's hot reload.
 */
export function factsProblems(facts: PageFacts, said: PageSaid | null, where: Where): Problem[] {
  const found = new Map<string, Problem>()
  const add = (problem: Problem) => {
    const key = JSON.stringify(problem)
    const same = found.get(key) as { count?: number } | undefined
    if (same === undefined) found.set(key, problem)
    else if (COUNTED.includes(problem.kind)) same.count = (same.count ?? 1) + 1
  }
  const origin = originOf(where.origin)
  // The page's own address in a message, as the path from its root: the same whatever the port
  const message = (text: string) => (origin === undefined ? trimMessage(text) : trimMessage(text).split(`${origin}/`).join('/'))
  const source = (stack: string) => {
    const file = sourceOf(stack, where)
    return file === undefined ? {} : { source: file }
  }

  // The story: where it failed, and its errors after that
  if (said !== null) {
    let later = said.errors
    if (said.status === 'error') {
      const error = said.error ?? said.errors[0] ?? 'it stopped with an error'
      add({ level: 'error', kind: 'story', while: said.failedWhile ?? 'loading', message: message(error), ...source(error) })
      const first = later.indexOf(error)
      if (first >= 0) later = [...later.slice(0, first), ...later.slice(first + 1)]
    }
    for (const error of later) add({ level: 'error', kind: 'script', message: message(error), ...source(error) })
  }
  const done = said === null ? facts.finished : DONE.includes(said.status)
  if (!done) {
    // Where a frame was: loading, rendering or playing
    const where = said?.status
    const at = where === 'loading' || where === 'rendering' || where === 'playing' ? { while: where } : {}
    add({ level: 'error', kind: 'timeout', seconds: Math.max(1, Math.round(facts.ms / 1000)), ...at })
  }

  // The page: its exceptions (a frame records its own), its console, its requests
  const recorded = new Set((said?.errors ?? []).map(gist))
  for (const exception of facts.exceptions) {
    if (recorded.has(gist(exception.message))) continue
    add({ level: 'error', kind: 'script', message: message(exception.message), ...source(exception.stack ?? exception.message) })
  }
  const ownLines = where.ownLines ?? []
  for (const note of [...facts.console, ...facts.log]) {
    // A log entry from the network is a failed request, which the requests say
    if (ownLines.some((start) => note.message.startsWith(start)) || note.source === 'network') continue
    add({ level: 'error', kind: 'console', message: message(note.message) })
  }
  for (const request of facts.requests) {
    if (request.status === undefined && (request.canceled === true || request.failure === 'net::ERR_ABORTED')) continue
    let url: URL
    try {
      url = new URL(request.url)
    } catch {
      continue
    }
    const local = url.origin === origin
    if ((local && url.pathname === '/favicon.ico') || request.type === 'WebSocket' || url.protocol === 'ws:' || url.protocol === 'wss:') continue
    const type = request.type.toLowerCase()
    if (local && request.status === 404) add({ level: 'error', kind: 'missing', path: decoded(url.pathname), type })
    else add({ level: 'error', kind: 'load', url: shownUrl(request.url, where), type, failure: request.status === undefined ? (request.failure ?? 'failed') : `HTTP ${request.status}` })
  }
  return [...found.values()]
}

/**
 * The first file of the project in a stack, from the root: 'src/List.svelte'. Only the file: the
 * lines in a stack are the compiled code's. A project's file is on the server's origin, and not one
 * of its dependencies (node_modules) or of the server's own modules (where.ownPaths); one the server
 * serves by its absolute path (where.filePaths) counts when it's inside the root, and one it answers with
 * another file (where.answeredBy) is that file.
 */
export function sourceOf(stack: string, where: Where): string | undefined {
  const origin = originOf(where.origin)
  const root = where.root.replace(/\\/g, '/').replace(/\/+$/, '')
  const { ownPaths = [], filePaths } = where
  for (const line of stack.split('\n')) {
    if (!STACK_LINE.test(line)) continue
    const address = /https?:\/\/[^\s()]+/.exec(line)?.[0].replace(/(?::\d+){1,2}$/, '')
    if (address === undefined) continue
    let url: URL
    try {
      url = new URL(address)
    } catch {
      continue
    }
    if (url.origin !== origin) continue
    const path = decoded(where.answeredBy?.(url.pathname) ?? url.pathname)
    if (path.includes('/node_modules/') || ownPaths.some((prefix) => path.startsWith(prefix))) continue
    if (filePaths === undefined || !path.startsWith(filePaths)) return path.replace(/^\/+/, '')
    // Served by its absolute path: a file of the project only when it's inside the root
    const file = `/${path.slice(filePaths.length)}`.replace(/^\/+/, '/').replace(/^\/(?=[A-Za-z]:\/)/, '')
    if (file.startsWith(`${root}/`)) return file.slice(root.length + 1)
  }
  return undefined
}

/** Up to the first blank line, at most 5 lines, without stack lines. */
export function trimMessage(message: string): string {
  const lines: string[] = []
  for (const line of message.replace(/\r\n?/g, '\n').split('\n')) {
    if (STACK_LINE.test(line)) continue
    if (line.trim() === '') {
      if (lines.length > 0) break
      continue
    }
    lines.push(line.trimEnd())
    if (lines.length === MOST_LINES) break
  }
  return lines.join('\n')
}

/**
 * A request's address as the report shows it: by its path from the root when it's the server's own,
 * without the parts of the query the server adds (where.addedQuery), else as it is.
 */
export function shownUrl(address: string, where: Where): string {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return address
  }
  if (url.origin !== originOf(where.origin)) return address
  return `${decoded(url.pathname)}${queryWithout(url.search, where.addedQuery ?? [])}`
}

/**
 * A query without the parts named (`t` is t=… and t alone), the rest as it was
 * ('?type=style&lang.css'), or '' when nothing's left.
 */
export function queryWithout(search: string, names: readonly string[]): string {
  const kept = search
    .replace(/^\?/, '')
    .split('&')
    .filter((part) => part !== '' && !names.includes(part.split('=', 1)[0]!))
  return kept.length === 0 ? '' : `?${kept.join('&')}`
}

/** An error's first line, however the browser or the frame put it: to tell when two say the same. */
function gist(message: string): string {
  return (trimMessage(message).split('\n')[0] ?? '')
    .replace(/^Uncaught (?:\(in promise\) )?/, '')
    .replace(/^Thrown: /, '')
    .trim()
}

/** http://127.0.0.1:4321 of http://127.0.0.1:4321/, or undefined. */
function originOf(address: string): string | undefined {
  try {
    return new URL(address).origin
  } catch {
    return undefined
  }
}

function decoded(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

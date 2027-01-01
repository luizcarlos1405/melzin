// The renderer for plain HTML pages (decisions 14 and 16). A page that the config's `views` names
// shows as its `AsDesigned` story, until #20 gives pages stories files of their own, in a frame that's
// the page itself at its own address (html.ts' pageUrl). It's served as written, with Melzin's setup at
// the top of its <head>: the canvas's probe, the frozen clock and seeded randomness (determinism.ts),
// the log of what happens in it (frame-log.ts), and its theme and status (page-frame.ts). Asked for
// without a story, it's served as written, with the probe in a frame, as htmlboard's pages are.
//
// Its links to its own files work as they do when it's served on its own. The stylesheets it loads are
// served as written too, the ones it links and the ones they @import, so the probe sees each file the
// page is made of, and a change to one loads the page again: Vite would put an @import inside the
// stylesheet that has it. Its scripts, images and fonts come from Vite's server, as a story's do.

import { readFileSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import type { Connect } from 'vite'
import { atTop, probeScript, withProbe } from './canvas/probe.ts'
import { installDeterminism } from './determinism.ts'
import { placeIn } from './explore.ts'
import { installEventLog } from './frame-log.ts'
import { frameErrorHtml, PAGE_PARAMS, PAGE_STORY_PARAM, PAGE_THEME_PARAM, scriptJson } from './html.ts'
import { startPageFrame, type PageFrameOptions } from './page-frame.ts'
import { answeredBy, type Folders } from './served.ts'
import { fromRoot, type StoryFile } from './stories.ts'

export interface PageViewsContext extends Folders {
  /** The page that shows as its own AsDesigned at a path from the root, if one does. */
  page(file: string): StoryFile | undefined
  /** Whether any page shows. */
  hasPages(): boolean
  /** Whether Vite's server gives a file out: its `server.fs` names those that it keeps. */
  isServed(path: string): boolean
  /** The attribute on <html> that holds a frame's theme, or `class`. */
  themeAttribute(): string
  /** The instant the frames' clocks are frozen at. */
  now: number
}

/** Serves a page, or a stylesheet that a page loads. Returns false for every other request, which Vite then serves. */
export function servePageViews(request: IncomingMessage, response: ServerResponse, context: PageViewsContext): boolean {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false
  const url = new URL(request.url ?? '/', 'http://melzin.invalid')
  const file = fileOf(context.root, url.pathname)
  if (file === undefined) return false
  const page = context.page(file)
  if (page !== undefined) return servePage(request, response, context, page, url)
  if (!/\.css$/i.test(file) || !asksForStylesheet(request) || !fromAPage(request, context)) return false
  const path = resolve(context.root, file)
  const text = context.isServed(path) ? readText(path) : undefined
  if (text === undefined) return false // Vite says why it can't have it
  send(request, response, 200, 'text/css; charset=utf-8', text)
  return true
}

/** A page: in a frame of one of its stories when the address names it, else as written. */
function servePage(request: IncomingMessage, response: ServerResponse, context: PageViewsContext, page: StoryFile, url: URL): boolean {
  const html = readText(resolve(context.root, page.file))
  if (html === undefined) return false // gone meanwhile: Vite says it isn't there
  const asked = url.searchParams.get(PAGE_STORY_PARAM)
  if (asked === null) {
    send(request, response, 200, 'text/html; charset=utf-8', request.headers['sec-fetch-dest'] === 'iframe' ? withProbe(html) : html)
    return true
  }
  const story = page.stories.find((each) => each.story === asked)
  if (story === undefined) {
    const stories = page.stories.map((each) => each.story).join(', ')
    send(request, response, 404, 'text/html; charset=utf-8', frameErrorHtml(`${page.file} has no story named ${asked || '…'}. Its stories: ${stories}.`))
    return true
  }
  const theme = url.searchParams.get(PAGE_THEME_PARAM) || undefined
  const options: PageFrameOptions = {
    attribute: context.themeAttribute(),
    story: { id: story.id, file: story.file, story: story.story, name: story.name, title: story.title },
    ...(theme === undefined ? {} : { theme }),
  }
  // A theme named light or dark is the system's mode too, wherever the frame is opened
  const scheme = theme === 'light' || theme === 'dark' ? theme : undefined
  const setup = [
    probeScript(scheme),
    `(${installDeterminism.toString()})(globalThis, ${scriptJson(`${placeIn(page.file)?.path ?? page.file}:${story.story}`)}, ${context.now});`,
    `(${installEventLog.toString()})(globalThis, ${scriptJson(PAGE_PARAMS)});`,
    `(${startPageFrame.toString()})(globalThis, ${scriptJson(options)});`,
  ].join('\n')
  send(request, response, 200, 'text/html; charset=utf-8', atTop(html, `<script>${setup}</script>`))
  return true
}

/** A request for a stylesheet, as a <link> or an @import asks for one: what Vite serves as CSS, rather than as a module. */
function asksForStylesheet(request: IncomingMessage): boolean {
  const dest = request.headers['sec-fetch-dest']
  if (dest !== undefined) return dest === 'style'
  return (request.headers.accept ?? '').startsWith('text/css')
}

/**
 * Whether a page asked, or a stylesheet that one loads: the page that asked is the Referer, on this server. A page can
 * have the browser leave it out, or name the server alone (<meta name="referrer">). A component can too, but seldom
 * does, so where pages show, what doesn't say who asks is taken for theirs.
 */
function fromAPage(request: IncomingMessage, context: PageViewsContext): boolean {
  const { referer, host } = request.headers
  if (referer === undefined) return context.hasPages()
  if (host === undefined) return false
  let from: URL
  try {
    from = new URL(referer)
  } catch {
    return false
  }
  if (from.host !== host.toLowerCase()) return false
  if (from.pathname === '/') return context.hasPages()
  // One that a page in a direction links to, or has in an <iframe>, can be the project's
  const file = fileOf(context.root, answeredBy(from.pathname, context))
  return file !== undefined && (context.page(file) !== undefined || /\.css$/i.test(file))
}

/** What a page has as modules, each by its address as it's written: in a <script type="module"> tag, and in an import of its own scripts. */
const MODULES = [
  /<script\b(?=[^>]*\stype\s*=\s*["']?module\b)[^>]*\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi,
  /\b(?:from|import)\s*\(?\s*(?:"([^"]*)"|'([^']*)')/g,
]

/** Whether the page that asks for a script has it as a module: a browser asks for a classic one with `crossorigin` as it does for a module. */
export function asksForModule({ headers, originalUrl }: Connect.IncomingMessage, folders: Folders): boolean {
  const { referer = '' } = headers
  const page = URL.canParse(referer) ? fileOf(folders.root, answeredBy(new URL(referer).pathname, folders)) : undefined
  const html = (page === undefined ? undefined : readText(resolve(folders.root, page))) ?? ''
  return MODULES.flatMap((named) => [...html.matchAll(named)]).some(([, double, single, bare]) => {
    const src = double ?? single ?? bare ?? ''
    if (!URL.canParse(src, referer)) return false
    const { pathname, search } = new URL(src, referer)
    return `${pathname}${search}` === originalUrl
  })
}

/** The file an address names, from the root, or undefined when it names none there. */
function fileOf(root: string, pathname: string): string | undefined {
  let path: string
  try {
    path = decodeURIComponent(pathname)
  } catch {
    return undefined
  }
  return path.includes('\0') ? undefined : fromRoot(root, `.${path}`)
}

function readText(path: string): string | undefined {
  try {
    return statSync(path).isFile() ? readFileSync(path, 'utf8') : undefined
  } catch {
    return undefined
  }
}

function send(request: IncomingMessage, response: ServerResponse, status: number, type: string, body: string): void {
  response.statusCode = status
  response.setHeader('Content-Type', type)
  response.setHeader('Cache-Control', 'no-store')
  response.end(request.method === 'HEAD' ? undefined : body)
}

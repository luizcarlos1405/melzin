// The commands' routes on Melzin's server: for a command to find the server, and to do its work
// where the board, Vite and the browser out of sight are.
//
//   GET  /__melzin/health.json    which Melzin this is: its version, root, config and process
//   POST /__melzin/check          checks designs: a line answers for each as it's done (NDJSON)
//   POST /__melzin/shot           a PNG of a design, or of one element in it
//   POST /__melzin/inspect        a design's elements, as rows
//   GET  /__melzin/catalog.json   what the views share
//   GET  /__melzin/rules.json     what breaks the isolation rules, by file; POSTed stories: in their views only
//   GET  /__melzin/views.json     the views, each with its stories
//   POST /__melzin/changed        the story files and HTML designs that files changed touch
//   GET  /__melzin/takes.json     what a story file's view takes, and keys its lists by: its frames ask for it
//
// Each route is a module of its own, loaded the first time it's asked for, so the server loads none
// it isn't asked for. They answer only this machine: a command always asks from it, and a server
// listening on the network (--host 0.0.0.0) shouldn't let the network drive its browser or read
// where the project is. A frame is open wherever the canvas is, so its own route answers there too: it
// says less than the view's source, which the frame loads. A page of another site open in a browser here
// asks from this machine too, so a POST must be JSON, which such a page can't send without asking first,
// and come from no page (a command sends no Origin) or from one of this server's.

import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { ViteDevServer } from 'vite'
import type { Board } from '../canvas/core/types.ts'
import type { FoundBrowser } from '../canvas/server/browser.ts'
import { openPages, type Pages } from '../canvas/server/pages.ts'
import { MelzinError } from '../errors.ts'
import { PACKAGE_ROOT } from '../package.ts'
import { sourceReads, type SourceReads } from '../rules/reads.ts'
import type { Themes } from '../server.ts'
import type { StoryIndex } from '../stories.ts'
import { sendJson } from './http.ts'
import { CATALOG_PATH, CHANGED_PATH, CHECK_PATH, HEALTH_PATH, INSPECT_PATH, RULES_PATH, SHOT_PATH, TAKES_PATH, VIEWS_PATH } from './paths.ts'
import { throughReloads } from './reloads.ts'

/** What the routes know of the server. */
export interface RoutesContext {
  /** Melzin's version. */
  version: string
  /** The project's root: absolute, a real path. */
  root: string
  /** The config file, absolute, a real path; undefined for none. */
  configFile(): string | undefined
  /** The preview file, absolute, as it is now; undefined for none. */
  preview(): string | undefined
  /** The Vite config the config names by its path (`viteConfig: 'config/vite.app.js'`), absolute, a real path; undefined for none. */
  viteConfig(): string | undefined
  /** The folders of HTML designs, the config's `html`: absolute. */
  html: readonly string[]
  /** The story files and their stories, as they are now. */
  index: StoryIndex
  /** What the canvas shows, as it is now: the designs, story designs first, then HTML designs. */
  board(): Board
  themes(): Themes
  /** What's wrong in the story files and the preview file, as it is now (index.json's problems). */
  problems(): { file: string; message: string }[]
  vite(): ViteDevServer
  /** Where the server listens, for the pages: like http://127.0.0.1:4321/ */
  origin(): string
  /** When Vite last told the pages open to load again, as performance.now() says: -Infinity until it does. */
  reloadedAt(): number
  /** Resolves once Vite has optimized the packages it found the pages import (reloads.ts). */
  optimized(): Promise<void>
  /** As ServerOptions.browser: the browser out of sight, for pictures and for these. */
  browser?: FoundBrowser | null
  /** How long that browser stays open with nothing to do. Default: a minute. */
  idleMs?: number
  /** The tabs it loads pages in at once. Default: PAGE_TABS (canvas/server/pages.ts). */
  tabs?: number
}

/** What the routes share. */
export interface Shared {
  /** One pool of pages, made on first use, for check, shot and inspect: a page Vite loads again as it loads or is used is used again. */
  pages(): Pages
  /** The project's files as the rules read them, kept while they don't change: for the rules, and for what a change touches. */
  reads(): SourceReads
}

export interface RouteModule {
  route(request: IncomingMessage, response: ServerResponse, context: RoutesContext, shared: Shared): Promise<void>
}

export interface CommandRoutes {
  /** Serves the commands' requests; returns false for every other one. */
  handle(request: IncomingMessage, response: ServerResponse): boolean
  /** Closes the pages' browser: the server stops. */
  close(): Promise<void>
}

/** `anywhere`: it answers other machines too, which its frames can be open on. */
const ROUTES: Readonly<Record<string, { methods: readonly string[]; anywhere?: true; load(): Promise<RouteModule> }>> = {
  [HEALTH_PATH]: { methods: ['GET', 'HEAD'], load: () => import('./health.ts') },
  [CHECK_PATH]: { methods: ['POST'], load: () => import('./check.ts') },
  [SHOT_PATH]: { methods: ['POST'], load: () => import('./shot.ts') },
  [INSPECT_PATH]: { methods: ['POST'], load: () => import('./inspect.ts') },
  [CATALOG_PATH]: { methods: ['GET', 'HEAD'], load: () => import('./catalog.ts') },
  [RULES_PATH]: { methods: ['GET', 'HEAD', 'POST'], load: () => import('./rules.ts') },
  [VIEWS_PATH]: { methods: ['GET', 'HEAD'], load: () => import('./views.ts') },
  [CHANGED_PATH]: { methods: ['POST'], load: () => import('./changed.ts') },
  [TAKES_PATH]: { methods: ['GET', 'HEAD'], anywhere: true, load: () => import('./takes.ts') },
}

/** The page script that measures inside a page, built by build.ts. */
const INSPECTOR_FILE = join(PACKAGE_ROOT, 'dist', 'canvas', 'client', 'inspector.js')

export function commandRoutes(context: RoutesContext): CommandRoutes {
  let pages: Pages | null = null
  let reads: SourceReads | null = null
  let inspector: string | undefined
  const shared: Shared = {
    reads: () => (reads ??= sourceReads(context.root)),
    pages: () =>
      (pages ??= throughReloads(
        openPages({
          ...(context.browser === undefined ? {} : { browser: context.browser }),
          origin: context.origin,
          inspector: () => (inspector ??= readInspector()),
          ...(context.idleMs === undefined ? {} : { idleMs: context.idleMs }),
          ...(context.tabs === undefined ? {} : { tabs: context.tabs }),
        }),
        context,
      )),
  }
  return {
    handle(request, response) {
      const { pathname } = new URL(request.url ?? '/', 'http://melzin.invalid')
      const route = Object.hasOwn(ROUTES, pathname) ? ROUTES[pathname] : undefined
      if (route === undefined) return false
      if (route.anywhere !== true && !fromThisMachine(request)) {
        sendJson(response, 403, { error: "Melzin's commands answer only requests from this machine" })
        return true
      }
      if (!route.methods.includes(request.method ?? 'GET')) {
        sendJson(response, 405, { error: `${pathname} takes ${route.methods.join(' and ')}` }, { Allow: route.methods.join(', ') })
        return true
      }
      if (request.method === 'POST' && !fromItsPages(request)) {
        sendJson(response, 403, { error: "Melzin's commands don't answer other sites' pages" })
        return true
      }
      if (request.method === 'POST' && !sendsJson(request)) {
        sendJson(response, 415, { error: `${pathname} takes JSON (Content-Type: application/json)` })
        return true
      }
      route
        .load()
        .then((module) => module.route(request, response, context, shared))
        .catch((error: unknown) => {
          // Halfway through an answer, the asker must see it break rather than end as if done
          if (response.headersSent) response.destroy()
          else sendJson(response, 500, { error: error instanceof Error ? error.message : String(error) })
        })
      return true
    },
    async close() {
      await pages?.close()
    },
  }
}

/** A request from this machine: from a loopback address, 127.0.0.0/8 or ::1, IPv4 in IPv6's form too. */
export function fromThisMachine(request: IncomingMessage): boolean {
  const address = request.socket.remoteAddress ?? ''
  return address === '::1' || /^(::ffff:)?127\./i.test(address)
}

/**
 * A request no page sent, as a command's, or one of this server's pages did: a browser names the
 * page's origin, and it's the address asked.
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

/** A request whose body is JSON, as its Content-Type says: application/json, with a charset or not. */
export function sendsJson(request: IncomingMessage): boolean {
  const type = request.headers['content-type']
  return type !== undefined && type.split(';')[0]!.trim().toLowerCase() === 'application/json'
}

function readInspector(): string {
  try {
    return readFileSync(INSPECTOR_FILE, 'utf8')
  } catch {
    throw new MelzinError(`the inspector isn't built: run "bun run build" in ${PACKAGE_ROOT}`)
  }
}

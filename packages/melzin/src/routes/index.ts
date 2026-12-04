// The commands' routes on Melzin's server: for a command to find the server, and to do its work
// where the board, Vite and the browser out of sight are.
//
//   GET  /__melzin/health.json    which Melzin this is: its version, root, config and process
//   POST /__melzin/check          checks designs: a line answers for each as it's done (NDJSON)
//   POST /__melzin/shot           a PNG of a design, or of one element in it
//   POST /__melzin/inspect        a design's elements, as rows
//   GET  /__melzin/catalog.json   what the views share
//
// Each route is a module of its own, loaded the first time it's asked for, so the server loads none
// it isn't asked for. They answer only this machine: a command always asks from it, and a server
// listening on the network (--host 0.0.0.0) shouldn't let the network drive its browser or read
// where the project is.

import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { ViteDevServer } from 'vite'
import type { Board } from '../canvas/core/types.ts'
import type { FoundBrowser } from '../canvas/server/browser.ts'
import { openPages, type Pages } from '../canvas/server/pages.ts'
import { MelzinError } from '../errors.ts'
import { PACKAGE_ROOT } from '../package.ts'
import type { Themes } from '../server.ts'
import type { StoryIndex } from '../stories.ts'
import { sendJson } from './http.ts'
import { CATALOG_PATH, CHECK_PATH, HEALTH_PATH, INSPECT_PATH, SHOT_PATH } from './paths.ts'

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
  /** As ServerOptions.browser: the browser out of sight, for pictures and for these. */
  browser?: FoundBrowser | null
  /** How long that browser stays open with nothing to do. Default: a minute. */
  idleMs?: number
}

/** What the routes share. */
export interface Shared {
  /** One pool of pages, made on first use, for check, shot and inspect. */
  pages(): Pages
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

const ROUTES: Readonly<Record<string, { methods: readonly string[]; load(): Promise<RouteModule> }>> = {
  [HEALTH_PATH]: { methods: ['GET', 'HEAD'], load: () => import('./health.ts') },
  [CHECK_PATH]: { methods: ['POST'], load: () => import('./check.ts') },
  [SHOT_PATH]: { methods: ['POST'], load: () => import('./shot.ts') },
  [INSPECT_PATH]: { methods: ['POST'], load: () => import('./inspect.ts') },
  [CATALOG_PATH]: { methods: ['GET', 'HEAD'], load: () => import('./catalog.ts') },
}

/** The page script that measures inside a page, built by build.ts. */
const INSPECTOR_FILE = join(PACKAGE_ROOT, 'dist', 'canvas', 'client', 'inspector.js')

export function commandRoutes(context: RoutesContext): CommandRoutes {
  let pages: Pages | null = null
  let inspector: string | undefined
  const shared: Shared = {
    pages: () =>
      (pages ??= openPages({
        ...(context.browser === undefined ? {} : { browser: context.browser }),
        origin: context.origin,
        inspector: () => (inspector ??= readInspector()),
        ...(context.idleMs === undefined ? {} : { idleMs: context.idleMs }),
      })),
  }
  return {
    handle(request, response) {
      const { pathname } = new URL(request.url ?? '/', 'http://melzin.invalid')
      const route = Object.hasOwn(ROUTES, pathname) ? ROUTES[pathname] : undefined
      if (route === undefined) return false
      if (!fromThisMachine(request)) {
        sendJson(response, 403, { error: "Melzin's commands answer only requests from this machine" })
        return true
      }
      if (!route.methods.includes(request.method ?? 'GET')) {
        sendJson(response, 405, { error: `${pathname} takes ${route.methods.join(' and ')}` }, { Allow: route.methods.join(', ') })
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

function readInspector(): string {
  try {
    return readFileSync(INSPECTOR_FILE, 'utf8')
  } catch {
    throw new MelzinError(`the inspector isn't built: run "bun run build" in ${PACKAGE_ROOT}`)
  }
}

// The inspector: the script the server's pages (server/pages.ts) add to a design's page to measure it
// from inside, for check, shot and inspect. build.ts bundles it as one script,
// dist/canvas/client/inspector.js, and it's injected into the page's own world, where a Melzin
// frame's window.__melzin is. It offers its functions on window.__melzinInspector
// (core/inspector.ts says what they take and give). It knows no framework and no server: said() reads
// what a frame says about itself by its shape, as open.ts reads its data-melzin-status, and the
// server side says the rest with each call.

import { INSPECTOR_GLOBAL, type Inspector, type PageSaid } from '../core/inspector.ts'
import { checkPage } from './checks.ts'
import { changedSince, contentHeight, holdPlaces, openIn, overBottom, sized, steadyIn, stopsMoving, watchChanges } from './fit.ts'
import { inspectPage } from './inspect.ts'
import { settle } from './open.ts'
import { shootBox } from './shoot.ts'

const STATUSES: readonly PageSaid['status'][] = ['loading', 'rendering', 'playing', 'ready', 'error']
const FAILED_WHILE: readonly NonNullable<PageSaid['failedWhile']>[] = ['loading', 'rendering', 'playing']

const inspector: Inspector = {
  settle: () => settle(document),
  contentHeight: () => contentHeight(document),
  async contentIn(height) {
    await sized(window, height, 0)
    watchChanges(document)
    return contentHeight(document)
  },
  changed: () => changedSince(document),
  async openIn(start) {
    if (start === null) return openIn(document, null)
    await stopsMoving(document)
    return (await steadyIn(document, start)) ?? openIn(document, null)
  },
  overBottom: () => overBottom(document),
  holdPlaces: (hold) => holdPlaces(document, hold),
  sized: (height) => sized(window, height),
  said: () => said(window),
  ask: async (name, ...args) => (await ask(window, name, args)) ?? null,
  check(options) {
    removeOverlays(document, options.overlays)
    return checkPage(window, document, options)
  },
  inspect(options) {
    removeOverlays(document, options.overlays)
    return inspectPage(window, document, options)
  },
  shootBox(options) {
    removeOverlays(document, options.overlays)
    return shootBox(window, document, options)
  },
}

;(window as unknown as Record<string, Inspector>)[INSPECTOR_GLOBAL] = inspector

/** What a function that a Melzin frame has on window.__melzin (frame-state.ts) answers. */
function ask(win: Window, name: string, args: readonly unknown[]): unknown {
  const frame = (win as unknown as { __melzin?: Record<string, unknown> }).__melzin
  const answers = frame?.[name]
  return typeof answers === 'function' ? answers.apply(frame, args) : null
}

/** What a Melzin frame says on window.__melzin (frame-state.ts), as plain data; null for any other page. */
function said(win: Window): PageSaid | null {
  const frame: unknown = (win as unknown as { __melzin?: unknown }).__melzin
  if (frame === null || typeof frame !== 'object') return null
  const { status, error, errors, failedWhile, story } = frame as Record<string, unknown>
  if (!STATUSES.includes(status as PageSaid['status'])) return null
  const result: PageSaid = {
    status: status as PageSaid['status'],
    errors: Array.isArray(errors) ? errors.filter((each): each is string => typeof each === 'string') : [],
  }
  if (typeof error === 'string') result.error = error
  if (FAILED_WHILE.includes(failedWhile as NonNullable<PageSaid['failedWhile']>)) result.failedWhile = failedWhile as PageSaid['failedWhile']
  if (story !== null && typeof story === 'object') {
    const { id, file, story: name } = story as Record<string, unknown>
    if (typeof id === 'string' && typeof file === 'string' && typeof name === 'string') result.story = { id, file, story: name }
  }
  return result
}

/**
 * The elements the server adds to its pages, by tag (`overlays`), go before measuring. Vite shows its
 * error overlay in every page connected to it when any module fails, so it isn't about this page (a
 * page's own failure is read from its own requests).
 */
function removeOverlays(doc: Document, overlays: readonly string[] = []): void {
  for (const tag of overlays) for (const overlay of [...doc.getElementsByTagName(tag)]) overlay.remove()
}

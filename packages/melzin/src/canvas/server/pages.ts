// Designs' pages loaded out of sight, for the commands (check, shot, inspect): each in a tab of its own
// of headless Chromium, driven over the DevTools pipe (cdp.ts) as the pictures are, at its frame's
// size and in its system mode. The inspector (core/inspector.ts) is added to each page to measure it
// from inside, and the facts the browser sees from outside (exceptions, console errors, failed
// requests) are gathered as it loads.
//
// Not built yet: `use` throws NoBrowser.

import type { PageFacts } from '../core/checks.ts'
import type { Inspector } from '../core/inspector.ts'
import type { Design, Rect } from '../core/types.ts'
import type { FoundBrowser } from './browser.ts'

export interface PagesOptions {
  /** The browser to open the pages in; null for none. Default: found (MELZIN_BROWSER, else the PATH). */
  browser?: FoundBrowser | null
  /** Where the server listens: like http://127.0.0.1:4321/ */
  origin(): string
  /** The inspector's source (dist/canvas/client/inspector.js), read once. */
  inspector(): string
  /** Tabs at once. Default: PICTURE_MAKERS. */
  tabs?: number
  /** How long the browser stays open with no page to load. Default: a minute. */
  idleMs?: number
}

export interface OpenOptions {
  /** The system's light or dark mode: the design's scheme, else light, as for the pictures. */
  scheme?: 'light' | 'dark'
  /** The longest the page has to load and settle. Default LOAD_MS; a new browser's first page gets 3 times as long. */
  timeoutMs?: number
  /** A design without a height of its own grows to its page's height, then settles again, as on the canvas. Default: true. */
  grow?: boolean
  signal?: AbortSignal
}

export interface OpenPage {
  design: Design
  /** What the browser saw, up to now. */
  facts: PageFacts
  /** The frame's size now: the design's width, and its height after growing. */
  width: number
  height: number
  /** Calls one of the inspector's functions in the page, awaited, and returns the result by value. */
  call<K extends keyof Inspector>(name: K, ...args: Parameters<Inspector[K]>): Promise<Awaited<ReturnType<Inspector[K]>>>
  /** A PNG of part of the page, in CSS px, at a scale. */
  screenshot(clip: Rect, scale: number): Promise<Uint8Array>
}

export interface Pages {
  /** Like "Chrome 142", once the browser is open. Throws NoBrowser when there's none it can drive. */
  browser(): Promise<string>
  /** Loads the design in a tab of its own once one is free, runs `use` on it, then closes the tab. */
  use<T>(design: Design, options: OpenOptions, use: (page: OpenPage) => Promise<T>): Promise<T>
  close(): Promise<void>
}

/** There's no browser to drive: none found, MELZIN_BROWSER=none, or only Firefox. Exit 2 in the command. */
export class NoBrowser extends Error {
  override name = 'NoBrowser'
}

export function openPages(_options: PagesOptions): Pages {
  return {
    async browser() {
      throw new NoBrowser('not built yet')
    },
    async use() {
      throw new NoBrowser('not built yet')
    },
    async close() {},
  }
}

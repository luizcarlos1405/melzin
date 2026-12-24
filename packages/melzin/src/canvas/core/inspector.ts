// The inspector: a script the server's pages (server/pages.ts) add to a design's page to measure it
// from inside, framework-free. client/inspector.ts is it, built as one script; this is what it
// offers, on window.__melzinInspector, and what its functions take and give, by value. What it needs
// to know of a framework or a server comes with each call (Served).

import type { InPageProblem } from './checks.ts'
import type { Opened } from './fit.ts'
import type { Rect } from './types.ts'

/** Where the inspector is in the page: window.__melzinInspector. */
export const INSPECTOR_GLOBAL = '__melzinInspector'

export interface Inspector {
  /** Until the page has built itself: it says it's done, if it says, then its fonts, quiet content and images. */
  settle(): Promise<void>
  /** The page's content's height, as the canvas measures it: the document's, no less than its window. */
  contentHeight(): number
  /**
   * The page's content's height as soon as its window is this tall (half a second at most), without
   * waiting for the page to answer; and from then on, whether it changes itself is watched (changed).
   */
  contentIn(height: number): Promise<number>
  /** Whether the page has changed itself since its content was last measured (contentIn): its elements, their attributes or text. */
  changed(): boolean
  /**
   * What's open in the page, where it ends, and where the boxes a window of another height could move
   * are (client/fit.ts). With `start`, once what's opening has moved into place, the boxes to follow
   * are found afresh: what's open, and the boxes placed against the window or the page that end below
   * `start`, less those that move by themselves; without, the same boxes are measured again.
   */
  openIn(start: number | null): Promise<Opened>
  /** Where what's open over the page ends, found at once: its top layer, and the overlays fixed to its window. */
  overBottom(): number
  /** Holds the boxes placed against an anchor where their first choice puts them, so a shorter window doesn't flip them, or lets them go. */
  holdPlaces(hold: boolean): void
  /** Until the page's window is this tall, half a second at most, then until it has drawn two frames, for the page to answer: whether it is. */
  sized(height: number): Promise<boolean>
  /** What a Melzin frame says about itself on window.__melzin; null for any other page. */
  said(): PageSaid | null
  /**
   * What a Melzin frame answers when its window.__melzin is asked for something by its name, which the canvas
   * knows nothing of; null for a page with no such thing to ask.
   */
  ask(name: string, ...args: unknown[]): Promise<unknown>
  /** htmlboard's page checks, once the page is at rest: its animations finished or stopped. */
  check(options: CheckOptions): Promise<InPageProblem[]>
  /** Rows of elements, once the page is at rest. */
  inspect(options: InspectOptions): Promise<Inspection | { error: 'selector'; matches: 0; invalid?: boolean }>
  /** The box to shoot, once the page is at rest and its caret hidden. */
  shootBox(options: ShootOptions): Promise<{ box: Rect; matches: number } | { error: 'selector' | 'empty'; matches: number; invalid?: boolean }>
}

/**
 * What the server side knows of the pages it serves, and tells the inspector with each call, since
 * the canvas knows no framework and no server.
 */
export interface Served {
  /** Class names the pages' build makes up, as a RegExp's source, like Svelte's scoping class: selectors leave them out. */
  generatedClasses?: string
  /** Tags of the elements the server adds to its pages, like Vite's error overlay: they go before the page is measured. */
  overlays?: string[]
}

/** What a Melzin frame says about itself, read by its shape: the canvas doesn't import the frame's types. */
export interface PageSaid {
  status: 'loading' | 'rendering' | 'playing' | 'ready' | 'error'
  error?: string
  errors: string[]
  /** Where the frame was when it failed. */
  failedWhile?: 'loading' | 'rendering' | 'playing'
  story?: { id: string; file: string; story: string }
}

export interface CheckOptions extends Served {
  /** The frame has a height of its own: content below it is a note. */
  fixedHeight: boolean
  /** Elements listed for each problem; the rest are counted. Default 5. */
  most?: number
  /** Only what's broken in its layout: content or text cut off, and text out of its box. */
  layoutOnly?: boolean
}

export interface InspectOptions extends Served {
  selector?: string
  styles?: string[]
  depth?: number
  most?: number
}

export interface ShootOptions extends Served {
  selector?: string
}

export interface InspectRow {
  depth: number
  selector: string
  x: number
  y: number
  width: number
  height: number
  text?: string
  styles?: Record<string, string>
  problems?: string[]
}

export interface Inspection {
  kind: 'element' | 'outline' | 'levels'
  selector?: string
  matches?: number
  rows: InspectRow[]
  more: number
}

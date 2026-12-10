// What a frame says about itself on `window.__melzin` and `<html data-melzin-status>`, for whatever
// drives it: the canvas, `melzin check`, a test. The inline script at the top of every frame starts it
// (see determinism.ts), and the frame's runtime fills it in.

/** Where a frame is: loading modules, rendering, running `play`, done, or stopped by an error. */
export type FrameStatus = 'loading' | 'rendering' | 'playing' | 'ready' | 'error'

/** A callback the view called that the story didn't set. */
export interface FrameEvent {
  /** The prop without `on`: `vote` for `onvote`. */
  name: string
  prop: string
  /** What the view passed, usually one object: `[{ optionId: 'pizza' }]`. */
  args: unknown[]
}

export interface FrameState {
  status: FrameStatus
  /** The story the frame shows, once its file has loaded. */
  story?: { id: string; file: string; story: string; name: string; title: string }
  /** The first error, which the frame shows. */
  error?: string
  /** Where the frame was when that error stopped it: a failed load can't be told from a failed render by `status` alone. */
  failedWhile?: 'loading' | 'rendering' | 'playing'
  /** Every error the frame saw, including those after it was ready. */
  errors: string[]
  events: FrameEvent[]
  /** The instant the frozen clock shows, in milliseconds. */
  now: number
  /** The text Math.random and crypto's random values are seeded from. */
  seed: string
  setClock(now: number): void
  reseed(seed: string): void
  /**
   * Where an element of the page is written, when the renderer can tell: the canvas names the element
   * picked with it. A story's frame has it, a plain HTML page's doesn't yet.
   */
  sourceOf?(element: Element): SourceLocation | null
}

/** A place in a file: its path from the project's root (or whole, outside it), and its line and column, from 1. */
export interface SourceLocation {
  file: string
  line: number
  column: number
}

/** The attribute on `<html>` that mirrors `status`, for CSS and selectors: `html[data-melzin-status="ready"]`. */
export const STATUS_ATTRIBUTE = 'data-melzin-status'

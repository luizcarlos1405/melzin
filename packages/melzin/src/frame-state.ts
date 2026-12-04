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
}

/** The attribute on `<html>` that mirrors `status`, for CSS and selectors: `html[data-melzin-status="ready"]`. */
export const STATUS_ATTRIBUTE = 'data-melzin-status'

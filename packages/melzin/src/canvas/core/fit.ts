// How tall a design's frame is while its page builds itself, and once it has: the rules the canvas's
// frames (client/stage.ts), its pictures (client/open.ts) and the commands' pages (server/pages.ts)
// share. They measure the page in a browser (client/fit.ts, server/fit.ts) and ask this what to do.
//
// A story's page builds itself (renders, then plays) in a window exactly as tall as its size, so what
// play opens goes where it would on a screen that size: a popover with room below its trigger opens
// there, and not in a fallback above it, which the browser would keep once the frame grows. Then the
// frame fits the page: its content as tall as it is in a window as short as the frame starts, which is
// how a frame has always been measured, and what's open below that, which the document's height leaves
// out: popovers and modal dialogs in the top layer, boxes placed against an anchor, and overlays a
// component library fixes to the window (client/fit.ts says which, and what's shown).
//
// The page's window is then made that tall, and the page has its say (a script that places a list, or
// reads the window's height). What's open, and every box placed against the window that a shorter
// window could move, must be where it was as the page built itself; if any moved, the frame keeps the
// window the page built in, where it was: as tall as that window, or as the page's content or what was
// open then, if taller. A page that changed itself is fitted again, the same way, a few times at most;
// then it keeps that window too, or, with no box followed, is measured as a frame always was: in a
// window as short as the frame starts, once the page has answered it.

import { START_HEIGHT } from './layout.ts'
import type { Design, Rect } from './types.ts'

/** How many times a page's window is fitted to it, at most, before it keeps the one it built itself in. */
export const FIT_PASSES = 3

/** What's open in a page, and where the boxes a window of another height could move are. */
export interface Opened {
  /** Where the lowest of what's open ends, its margin included (one fixed to the window, where the window does at most): a window shorter than that would cut it, or move it. */
  bottom: number
  /** Where the lowest of the other boxes followed ends, as drawn: a window shorter than that could move it. */
  placed: number
  /** Where each box followed is: what's open, and the other boxes placed against the window or the page, in the order they were found. */
  boxes: Rect[]
  /** Whether a box placed against an anchor with a fallback to flip to is open: a shorter window could flip it. */
  fallbacks: boolean
}

/** How tall a design's frame is before its page is measured: its own height, else how tall it starts. */
export function startHeightOf(design: Pick<Design, 'height' | 'startHeight'>): number {
  return design.height ?? design.startHeight ?? START_HEIGHT
}

/** How tall a design's window is while its page builds itself: as it starts, or its buildHeight if that's taller. */
export function buildHeightOf(design: Pick<Design, 'height' | 'startHeight' | 'buildHeight'>): number {
  return design.height ?? Math.max(startHeightOf(design), design.buildHeight ?? 0)
}

/** Whether a design's page builds itself in a window taller than its frame starts, to be fitted once it's done. */
export function builds(design: Pick<Design, 'height' | 'startHeight' | 'buildHeight'>): boolean {
  return design.height === undefined && buildHeightOf(design) !== startHeightOf(design)
}

/** Whether boxes are where they were, within a px: the same boxes, in the same order. */
export function sameBoxes(before: readonly Rect[], after: readonly Rect[]): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 1
  return (
    before.length === after.length &&
    before.every((box, index) => {
      const other = after[index]
      return other !== undefined && near(box.x, other.x) && near(box.y, other.y) && near(box.width, other.width) && near(box.height, other.height)
    })
  )
}

/** Where fitting a page's window to it has got, as measured in its window now. */
export interface FitPass {
  /** How tall the window the page built itself in is. */
  build: number
  /** How tall its window is now. */
  window: number
  /** What was open, and where, as it built itself. */
  opened: Opened
  /** What's open, and where the same boxes are, now. */
  open: Opened
  /** Its content's height in a window as short as the frame starts. */
  content: number
  /** How many times its window has been fitted already. */
  pass: number
}

/**
 * What to do next as a page's window is fitted to it: make the window this tall and measure again
 * (`resize`), make it this tall and stop (`done`), or make it as tall as the frame starts, let the page
 * answer, and end as tall as its content there (`atStart`).
 */
export type FitStep = { resize: number } | { done: number } | { atStart: true }

/**
 * The next step in fitting a page's window to it: as tall as its content, what's open and the other
 * boxes followed, unless what the page built moved once its window changed, or the page doesn't settle
 * on a height with a box followed: then the window it built itself in, or taller for its content, or
 * for what was open in that window, if they're taller. A page that doesn't settle with no box followed
 * has nothing a window could move, and is measured as a frame always was: in a window as tall as the
 * frame starts, once it has answered it. Its content measured there before it answers can grow with
 * each window, as a box a script makes as tall as the window does.
 */
export function fitStep({ build, window, opened, open, content, pass }: FitPass): FitStep {
  const kept = Math.ceil(Math.max(content, build, opened.bottom))
  if (!sameBoxes(opened.boxes, open.boxes)) return { done: kept }
  const fits = Math.ceil(Math.max(content, open.bottom, open.placed))
  if (fits === window) return { done: fits }
  if (pass >= FIT_PASSES) return opened.boxes.length === 0 ? { atStart: true } : { done: kept }
  return { resize: fits }
}

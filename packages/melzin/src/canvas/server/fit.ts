// A tab's window fitted to its page, as the canvas fits a frame (core/fit.ts), for the commands' pages
// (pages.ts). A tab has no page around it to measure it from at once, as the canvas does
// (client/fit.ts), so its window is resized: to the window a frame starts in, where the page's content
// is measured as soon as the window is that short, without waiting for the page to answer, as near as
// a tab comes to the canvas's measure; then to as tall as the page needs, where the page settles. It's
// done then if what it built is where it was, its content fits the window, and it hasn't changed
// itself since it was measured; else it's measured again from the start. A window the page has settled
// in already, it only draws two frames in, to answer its window's changes.
//
// While the window is that short, the boxes placed against an anchor with a fallback to flip to are
// held, or a popover would take its fallback and keep it once the window is tall again. Held, each
// takes its first choice, so they're let go in the window they opened in, where each finds the place
// it found then, before the window is made as tall as the page needs.

import { fitStep, sameBoxes, type Opened } from '../core/fit.ts'
import type { Inspector } from '../core/inspector.ts'

/** What fitting a tab's window to its page needs of the tab. */
export interface Fitting {
  /** Calls one of the inspector's functions in the page. */
  call<K extends keyof Inspector>(name: K, ...args: Parameters<Inspector[K]>): Promise<Awaited<ReturnType<Inspector[K]>>>
  /** Makes its window this tall. */
  resize(height: number): Promise<void>
  /** Until the page has settled in its window's new height: it has laid itself out again, and its scripts have answered. */
  settle(): Promise<void>
}

/**
 * Fits a tab's window to its page, which built itself in a window `built` px tall, the one it has: as
 * tall as its content in a window `start` px tall and what's open, unless what's open, or a box a
 * script placed against the window, moves in a window that tall: then as the window it built itself
 * in (core/fit.ts). At most `most`. Returns the window's height, which it has by then, the page
 * settled in it.
 */
export async function fitWindow(tab: Fitting, start: number, built: number, most: number): Promise<number> {
  const within = (tall: number) => Math.min(most, Math.max(1, Math.ceil(tall) || 1))
  let window = built
  /** The windows the page has settled in: it built itself in the first. */
  const settledIn = new Set([built])
  let answered = true
  const resize = async (tall: number) => {
    if (tall === window) return
    await tab.resize(tall)
    window = tall
    answered = false
  }
  /** Until the page has answered its window: settled in it, or in one it has settled in before, drawn two frames. */
  const answer = async () => {
    if (answered) return
    if (settledIn.has(window)) await tab.call('sized', window)
    else {
      await tab.settle()
      settledIn.add(window)
    }
    answered = true
  }
  // A page: in the window it starts in, as it is
  if (built === start) {
    const tall = within(Math.max(await tab.call('contentHeight'), await tab.call('overBottom')))
    await resize(tall)
    await answer()
    return tall
  }
  const opened = await tab.call('openIn', start)
  /** The page's content in a window `start` px tall; what could flip held meanwhile, and let go in the window it opened in. */
  const contentAtStart = async () => {
    if (!opened.fallbacks) {
      await resize(start)
      return await tab.call('contentIn', start)
    }
    await tab.call('holdPlaces', true)
    let content: number
    try {
      await resize(start)
      content = await tab.call('contentIn', start)
      await resize(built)
    } catch (error) {
      await tab.call('holdPlaces', false).catch(() => {})
      throw error
    }
    await tab.call('holdPlaces', false)
    // Each finds its place again in the window it opened in, drawn there, before the window changes
    await tab.call('sized', built)
    answered = true
    return content
  }
  const capped = (open: Opened): Opened => ({ ...open, bottom: Math.min(most, open.bottom), placed: Math.min(most, open.placed) })
  let content = within(await contentAtStart())
  let open = opened
  let measuredIn = built
  for (let pass = 1; ; pass++) {
    const step = fitStep({ build: within(built), window: measuredIn, opened, open: capped(open), content, pass })
    if ('atStart' in step) {
      // Measured as a frame always was, once the page has settled in a window that short
      await resize(start)
      await answer()
      const tall = within(await tab.call('contentHeight'))
      await resize(tall)
      await answer()
      return tall
    }
    const tall = within('done' in step ? step.done : step.resize)
    await resize(tall)
    await answer()
    if ('done' in step) return tall
    measuredIn = tall
    open = await tab.call('openIn', null)
    // What it built where it was, its content no taller than its window, and the page as it was measured: it fits
    if (sameBoxes(opened.boxes, open.boxes) && open.bottom <= tall && open.placed <= tall && !(await tab.call('changed')) && (await tab.call('contentHeight')) === tall) return tall
    content = within(await contentAtStart())
  }
}

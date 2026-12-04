// The box `melzin shot` takes a picture of, in a design's page: the first element a selector finds,
// or the whole page. Before it's measured, the page stops moving, so the picture shows it at rest: the
// animations that end are finished and the endless ones canceled, the caret is hidden, and two frames
// are drawn. The server takes the picture (server/pages.ts), and clips it to the frame.

import type { Rect } from '../core/types.ts'

/** The longest a frame is waited for: a page that isn't drawn has none. */
const FRAME_MS = 100

export async function shootBox(
  win: Window,
  doc: Document,
  { selector }: { selector?: string },
): Promise<{ box: Rect; matches: number } | { error: 'selector' | 'empty'; matches: number; invalid?: boolean }> {
  stopAnimations(doc)
  hideCaret(doc)
  await frames(win, 2)
  if (selector === undefined) {
    const root = doc.documentElement
    return { box: { x: 0, y: 0, width: root.clientWidth, height: Math.ceil(Math.max(root.scrollHeight, doc.body?.scrollHeight ?? 0)) }, matches: 1 }
  }
  let found: NodeListOf<Element>
  try {
    found = doc.querySelectorAll(selector)
  } catch {
    return { error: 'selector', matches: 0, invalid: true }
  }
  const [first] = found
  if (first === undefined) return { error: 'selector', matches: 0 }
  const rect = first.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return { error: 'empty', matches: found.length }
  // Whole px around it, from the page's top left
  const left = Math.floor(rect.left + win.scrollX)
  const top = Math.floor(rect.top + win.scrollY)
  const right = Math.ceil(rect.right + win.scrollX)
  const bottom = Math.ceil(rect.bottom + win.scrollY)
  return { box: { x: left, y: top, width: right - left, height: bottom - top }, matches: found.length }
}

/** Finishes the animations and transitions that end, and cancels the endless ones, like a spinner's. */
function stopAnimations(doc: Document): void {
  for (const animation of doc.getAnimations()) {
    try {
      const end = Number(animation.effect?.getComputedTiming().endTime)
      if (Number.isFinite(end)) animation.finish()
      else animation.cancel()
    } catch {
      animation.cancel() // one that can't finish, as at a playback rate of 0
    }
  }
}

function hideCaret(doc: Document): void {
  const style = doc.createElement('style')
  style.textContent = '*, *::before, *::after { caret-color: transparent !important; }'
  ;(doc.head ?? doc.documentElement).append(style)
}

/** Until `count` frames have been drawn, or FRAME_MS for each. */
function frames(win: Window, count: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, FRAME_MS * count)
    const next = (left: number) =>
      win.requestAnimationFrame(() => {
        if (left > 1) return next(left - 1)
        clearTimeout(timer)
        resolve()
      })
    next(count)
  })
}

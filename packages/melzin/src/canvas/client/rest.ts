// A design's page brought to rest before the inspector measures it or shoots it, so check, inspect
// and shot see it as it is once it stops moving, never halfway through an animation: the animations
// and transitions that end are finished, the endless ones (a spinner's) canceled, and two frames are
// drawn.

/** The longest a frame is waited for: a page that isn't drawn has none. */
const FRAME_MS = 100

export async function toRest(win: Window, doc: Document): Promise<void> {
  stopAnimations(doc)
  await frames(win, 2)
}

/** An element's endless animations, stopped. */
const endless = new WeakMap<Element, Animation[]>()

/** Finishes the animations and transitions that end, and cancels the endless ones, like a spinner's. */
function stopAnimations(doc: Document): void {
  for (const animation of doc.getAnimations()) {
    const effect = animation.effect as KeyframeEffect
    const { endTime } = effect.getComputedTiming() // in ms; a percentage for one that scrolling drives
    try {
      if (Number.isFinite(endTime)) {
        animation.finish()
        continue
      }
    } catch {
      // it can't finish, as at a playback rate of 0
    }
    if (endTime === Infinity && effect.target !== null && effect.pseudoElement === null) endless.set(effect.target, [...(endless.get(effect.target) ?? []), animation])
    animation.cancel()
  }
}

/** How far an endless animation of an element's, stopped by now, moves it across or down, in px: 0 without one. */
export function travelOf(el: Element, side: 'left' | 'top'): number {
  const travels = (endless.get(el) ?? []).map((animation) => {
    const { delay = 0, duration } = animation.effect!.getComputedTiming()
    const places = [0, 0.25, 0.5, 0.75, 0.99].map((part) => {
      animation.currentTime = delay + Number(duration) * part
      return el.getBoundingClientRect()[side]
    })
    animation.cancel()
    return Math.max(...places) - Math.min(...places)
  })
  return Math.max(0, ...travels)
}

/** Until `count` frames have been drawn, or FRAME_MS for each. */
export function frames(win: Window, count: number): Promise<void> {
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

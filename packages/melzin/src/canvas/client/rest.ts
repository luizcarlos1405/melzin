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

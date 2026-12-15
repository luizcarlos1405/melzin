// The design in use (#9): its page takes the pointer and the keyboard, rather than the canvas. The
// stage lets it (stage.ts: `is-live`, data-focus="tab"), and its page then has the tab's focus, as
// any page does (focus.ts). This moves the focus into the page as the use starts, and back to the
// canvas as it stops, and listens to the page meanwhile: the wheel moves the canvas, unless it
// scrolls something in the page, and Ctrl + scroll zooms it, as over any design; Escape stops the
// use, once nothing the page has open would close with it; and what's done there tells the shell,
// which reads the story's args again.

import type { CanvasEvent } from '../core/state.ts'

/** A field of the canvas's page, which keeps the keyboard as a use starts: the panel's args, the search. */
const FIELDS = 'input, textarea, select, [contenteditable]'
/** What Escape closes in a page by itself: a modal dialog, a popover that isn't manual. */
const OPEN = 'dialog:modal, [popover]:not([popover="manual" i]):popover-open'

export interface UseEvents {
  /** The wheel over the page, for the canvas: at a point of the viewport. */
  wheel(event: Extract<CanvasEvent, { type: 'wheel' }>): void
  /** Escape in the page, with nothing open there that it closes: the use stops. */
  escape(): void
  /** Something was done in the page: a click, a key, a field changed. */
  used(): void
}

export interface Use {
  /**
   * The design whose page takes the pointer and the keyboard now, and its <iframe>; null for none. A
   * page that loads again shows its picture until it has been drawn, so it's none meanwhile, and its
   * new window is listened to once it shows.
   */
  live(id: string | null, iframe: HTMLIFrameElement | null): void
}

export function followUse(viewport: HTMLElement, events: UseEvents): Use {
  let current: { id: string; iframe: HTMLIFrameElement; stop: () => void } | null = null

  return {
    live(id, iframe) {
      if (current?.id === id && current.iframe === iframe) return
      const was = current
      was?.stop()
      current = null
      if (id !== null && iframe !== null) {
        current = { id, iframe, stop: listen(iframe, viewport, events) }
        // The keyboard goes to the page, unless a field of the canvas's page has it
        if (!(document.activeElement instanceof Element && document.activeElement.closest(FIELDS) !== null)) iframe.focus({ preventScroll: true })
      }
      // The page had the keyboard, which comes back to the canvas: the stage has said so to the page first
      if (was !== null && document.activeElement === was.iframe) viewport.focus({ preventScroll: true })
    },
  }
}

/** Listens to the page in a frame, while it's in use; what it returns stops it. A page of another site says nothing. */
function listen(iframe: HTMLIFrameElement, viewport: HTMLElement, events: UseEvents): () => void {
  let win: (Window & typeof globalThis) | null = null
  let doc: Document | null = null
  try {
    win = iframe.contentWindow as (Window & typeof globalThis) | null
    doc = iframe.contentDocument
  } catch {
    // Another site's page
  }
  if (win === null || doc === null) return () => {}
  const page = win
  const pageDoc = doc
  const listeners: [string, EventListener, AddEventListenerOptions][] = []
  const on = <E extends Event>(type: string, listener: (event: E) => void, options: AddEventListenerOptions = {}) => {
    listeners.push([type, listener as EventListener, options])
    page.addEventListener(type, listener as EventListener, options)
  }

  on<WheelEvent>(
    'wheel',
    (event) => {
      const zoom = event.ctrlKey || event.metaKey
      if (!zoom && scrollsThere(page, pageDoc, event)) return
      event.preventDefault()
      // The page's px are the canvas's, scaled by its zoom
      const box = iframe.getBoundingClientRect()
      const scale = iframe.offsetWidth === 0 ? 1 : box.width / iframe.offsetWidth
      const port = viewport.getBoundingClientRect()
      events.wheel({
        type: 'wheel',
        x: box.left + event.clientX * scale - port.left,
        y: box.top + event.clientY * scale - port.top,
        dx: event.deltaX,
        dy: event.deltaY,
        mode: event.deltaMode as 0 | 1 | 2,
        zoom,
        shift: event.shiftKey,
        now: performance.now(),
      })
    },
    { passive: false },
  )
  // Safari's pinch would zoom the page
  on('gesturestart', (event) => event.preventDefault())
  // After the page's own listeners, which may have used it
  on<KeyboardEvent>('keydown', (event) => {
    if (event.key === 'Escape' && !event.defaultPrevented && !hasOpen(pageDoc)) events.escape()
  })
  for (const type of ['pointerup', 'keyup', 'input', 'change']) on(type, () => events.used(), { capture: true })

  return () => {
    for (const [type, listener, options] of listeners) page.removeEventListener(type, listener, options)
  }
}

/**
 * Whether the wheel scrolls something in the page where it turns: an element that scrolls, with room
 * that way. The page itself doesn't scroll in its frame, which is as tall as it, or its design's height.
 */
function scrollsThere(win: Window & typeof globalThis, doc: Document, event: WheelEvent): boolean {
  // Shift turns the wheel sideways
  const sideways = event.shiftKey && event.deltaX === 0
  const dx = sideways ? event.deltaY : event.deltaX
  const dy = sideways ? 0 : event.deltaY
  for (const node of event.composedPath()) {
    if (node === doc.body || node === doc.documentElement) break
    if (!(node instanceof win.Element)) continue
    const style = win.getComputedStyle(node)
    if (dy !== 0 && scrolls(style.overflowY) && hasRoom(node.scrollTop, node.clientHeight, node.scrollHeight, dy)) return true
    if (dx !== 0 && scrolls(style.overflowX) && hasRoom(Math.abs(node.scrollLeft), node.clientWidth, node.scrollWidth, dx)) return true
  }
  return false
}

const scrolls = (overflow: string) => overflow === 'auto' || overflow === 'scroll' || overflow === 'overlay'

/** Whether a box scrolled to `at`, showing `shown` of `size`, can scroll on by `delta`. */
function hasRoom(at: number, shown: number, size: number, delta: number): boolean {
  return delta > 0 ? at + shown < size - 1 : at > 0
}

/** Whether a page has something open that Escape closes by itself. */
function hasOpen(doc: Document): boolean {
  try {
    return doc.querySelector(OPEN) !== null
  } catch {
    return doc.querySelector('dialog[open]') !== null // a browser without :modal or :popover-open
  }
}

// What the designs' frames say, for the panel (core/panel.ts): what happens in each, which a frame
// keeps (`__melzin.events`) and tells as it happens (a `melzin:event` on its window), and its story's
// args (`__melzin.args()`). The canvas listens to each page as it loads, and reads the args of the
// design selected when they may have changed. A page of another site says nothing, and a page can say
// anything: the core reads what it says as data.

import { argsSaid, eventSaid, eventsSaid, type FrameEvent, type StoryArg } from '../core/panel.ts'

/** The event a frame's window gets for each event it logs, with the event as its detail (frame-state.ts says the same). */
export const EVENT_NAME = 'melzin:event'
/** The attribute on a story's <iframe> that edits its args, as JSON (frame-state.ts says the same). */
export const ARGS_ATTRIBUTE = 'data-args'

/** What a page says on `window.__melzin`, when the canvas can read it. */
function saidBy(iframe: HTMLIFrameElement | null): Record<string, unknown> | null {
  try {
    const win: unknown = iframe?.contentWindow
    const said = win === null || typeof win !== 'object' ? undefined : (win as { __melzin?: unknown }).__melzin
    return said !== null && typeof said === 'object' ? (said as Record<string, unknown>) : null
  } catch {
    return null // another site's page
  }
}

/**
 * Listens to a page that has just loaded: `heard` gets what it said so far (`fresh`), then each event
 * as it happens, while the frame holds that page.
 */
export function listenToFrame(iframe: HTMLIFrameElement, heard: (events: FrameEvent[], fresh: boolean) => void): void {
  const said = saidBy(iframe)
  heard(eventsSaid(said?.events), true)
  const win = said === null ? null : iframe.contentWindow
  win?.addEventListener(EVENT_NAME, (event) => {
    if (iframe.contentWindow !== win) return // its frame holds another page now
    const one = eventSaid((event as CustomEvent).detail)
    if (one !== null) heard([one], false)
  })
}

/** Writes the edits to its story's args on a frame's <iframe>, as JSON, or takes them off (undefined). */
export function writeEdits(iframe: HTMLIFrameElement, edits: string | undefined): void {
  if (edits === undefined) iframe.removeAttribute(ARGS_ATTRIBUTE)
  else if (iframe.getAttribute(ARGS_ATTRIBUTE) !== edits) iframe.setAttribute(ARGS_ATTRIBUTE, edits)
}

/** A story's args, as its frame says them now: null for a page, which has none, and for one the canvas can't read. */
export function argsOfFrame(iframe: HTMLIFrameElement | null): StoryArg[] | null {
  const said = saidBy(iframe)
  try {
    return typeof said?.args === 'function' ? argsSaid((said.args as () => unknown)()) : null
  } catch {
    return null // the page's own code failed
  }
}

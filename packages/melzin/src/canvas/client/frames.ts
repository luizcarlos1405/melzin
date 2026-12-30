// What the designs' frames say, for the panel (core/panel.ts): what happens in each, which a frame
// keeps (`__melzin.events`) and tells as it happens (a `melzin:event` on its window), its story's
// args (`__melzin.args()`), and what its view takes and what to try it with (`takes()`, `tries()`). The
// canvas listens to each page as it loads, reads the args of the design selected when they may have
// changed, and asks for the rest once for each time its story renders, and again as files are saved. A
// page of another site says nothing, and a page can say anything: the core reads what it says as data.

import { keysSaid } from '../core/another.ts'
import { zoneSaid } from '../core/local-time.ts'
import { argsSaid, eventSaid, eventsSaid, triesSaid, type FrameEvent, type Offers, type StoryArg, type WrittenEdits } from '../core/panel.ts'
import { fieldsSaid } from '../core/shapes.ts'

/** The event a frame's window gets for each event it logs, with the event as its detail (frame-state.ts says the same). */
export const EVENT_NAME = 'melzin:event'
/** The attribute on a story's <iframe> that edits its args, as JSON (frame-state.ts says the same). */
export const ARGS_ATTRIBUTE = 'data-args'
/** The one that leaves some of them out, by their names, as JSON (frame-state.ts says the same). */
export const WITHOUT_ATTRIBUTE = 'data-without'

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

/**
 * Writes the edits to its story's args on a frame's <iframe>, or takes them off, where there are none. The frame hears
 * of both attributes at once. `again`: also where they say so already, for it to set again what its view changed.
 */
export function writeEdits(iframe: HTMLIFrameElement, { args, without }: WrittenEdits, again = false): void {
  writeAttribute(iframe, ARGS_ATTRIBUTE, args, again)
  writeAttribute(iframe, WITHOUT_ATTRIBUTE, without, again)
}

function writeAttribute(element: Element, name: string, value: string | undefined, again: boolean): void {
  if (value === undefined) element.removeAttribute(name)
  else if (again || element.getAttribute(name) !== value) element.setAttribute(name, value)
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

/**
 * Asks frames what they offer the panel beside their args, one frame at a time, and each once for every time
 * its story renders, or `again`: a file saved can have changed a view's types and nothing that renders. `heard`
 * gets the answer, unless another was asked meanwhile.
 */
export function askingOffers(): (iframe: HTMLIFrameElement, heard: (offers: Offers) => void, again?: boolean) => void {
  let last: { said: Record<string, unknown>; render: unknown } | null = null
  return (iframe, heard, again = false) => {
    const said = saidBy(iframe)
    if (typeof said?.takes !== 'function') return // a page's frame offers nothing
    if (!again && last?.said === said && last.render === said.render) return
    const asked = { said, render: said.render }
    last = asked
    void Promise.all([answerOf(said.takes), answerOf(said.tries)]).then(([takes, tries]) => {
      const { props, keys } = (takes ?? {}) as Record<string, unknown>
      if (last === asked) heard({ takes: fieldsSaid(props), keys: keysSaid(keys), timeZone: zoneSaid(said.timeZone), tries: triesSaid(tries) })
    })
  }
}

/** What a page's function comes to; undefined when it's none, or fails. */
async function answerOf(ask: unknown): Promise<unknown> {
  try {
    return typeof ask === 'function' ? await (ask as () => unknown)() : undefined
  } catch {
    return undefined
  }
}

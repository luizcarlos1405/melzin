// A design's page loaded afresh, out of sight, in a frame of its size, once it has built itself: for
// the pictures made out of sight (maker.ts), and later for checks and shots. A page that says when
// it's ready (Melzin's frames, on <html data-melzin-status>) has built once it says so; any page has
// once it has been quiet a moment, its fonts and images in.

import { BUILD_MS, LOAD_MS, QUIET_MS } from '../core/pictures.ts'
import { fitFrame, measureFrame } from './fit.ts'

/** Where Melzin's frames say how far they've got: loading, rendering, playing, then ready or error. */
export const STATUS = 'data-melzin-status'
const DONE = new Set(['ready', 'error'])

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * A box out of sight, for the frames that load designs afresh; the caller removes it. Not visibility:
 * hidden, which would keep the focus from what's in it: nothing in its pages could take it.
 */
export function hiddenBox(): HTMLDivElement {
  const box = document.createElement('div')
  box.setAttribute('aria-hidden', 'true')
  box.style.cssText = 'position: fixed; left: 0; top: 0; width: 0; height: 0; overflow: hidden; pointer-events: none;'
  document.body.append(box)
  return box
}

/**
 * A box shown at the top left, over everything, on the white a frame of the canvas has behind its
 * page: Chromium's tab out of sight is shot with the design in it. The caller removes it.
 */
export function shownBox(): HTMLDivElement {
  const box = document.createElement('div')
  box.setAttribute('aria-hidden', 'true')
  box.style.cssText = 'position: fixed; inset: 0; z-index: 2147483647; background: #FFFFFF; overflow: hidden; pointer-events: none;'
  document.body.append(box)
  return box
}

/**
 * A design to open: its page's address, its width, its height if it has one, its frame's height, and
 * how tall its window is while its page builds itself, if that's taller (core/fit.ts).
 */
export interface OpenDesign {
  url: string
  width: number
  height?: number | undefined
  frameHeight: number
  buildHeight?: number | undefined
}

/** A design's page in its frame, as it is once it has settled. */
export interface OpenedPage {
  frame: HTMLIFrameElement
  win: Window
}

/** What a design's page may do in a frame with no dialogs: all that it can in any other, but for `allow-modals`. */
const NO_DIALOGS = 'allow-same-origin allow-scripts allow-forms allow-popups allow-pointer-lock allow-downloads allow-presentation allow-orientation-lock'

/** A design whose page loads again while it's open is opened again, up to this many times in all. */
const OPENINGS = 4

/**
 * What `use` makes of a design's page, loaded afresh in a frame of its size in `box`, once it has
 * settled. With `grow`, a design without a height of its own gets a frame that fits its page, as the
 * canvas shows it: a story's page builds itself in a window exactly as tall as its buildHeight, then
 * its frame is fitted to it (fit.ts); another page is measured once, as it is.
 * `scheme`: the system mode its page sees (prefers-color-scheme). `ownFocus`: for a page that isn't
 * alone in its tab (focus.ts). `noDialogs`: its alert(), confirm() and prompt() are told no at once, where the page
 * would stop until someone answers. The caller removes the frame, with its box.
 *
 * A page can load again meanwhile, as Vite has every page do when some files change, or go on to another.
 * What was measured or drawn by then is of a page that's gone, or of one half loaded, so the design is
 * opened again, at the address its frame has gone to.
 */
export async function openDesign<T extends object>(
  design: OpenDesign,
  box: HTMLElement,
  { grow = false, scheme = 'light', ownFocus = false, noDialogs = false }: { grow?: boolean; scheme?: 'light' | 'dark'; ownFocus?: boolean; noDialogs?: boolean },
  use: (page: OpenedPage) => Promise<T>,
): Promise<T> {
  const grows = grow && design.height === undefined
  const start = design.frameHeight
  const window = Math.max(start, grows ? (design.buildHeight ?? 0) : 0)
  let { url } = design
  for (let opening = 1; opening <= OPENINGS; opening++) {
    const frame = document.createElement('iframe')
    frame.setAttribute('scrolling', 'no')
    frame.style.cssText = `position: absolute; left: 0; top: 0; border: 0; width: ${design.width}px; height: ${window}px;`
    frame.style.colorScheme = scheme
    if (ownFocus) frame.dataset.focus = 'own'
    if (noDialogs) frame.setAttribute('sandbox', NO_DIALOGS)
    const loaded = new Promise<boolean>((resolve) => frame.addEventListener('load', () => resolve(true), { once: true }))
    frame.src = url
    box.replaceChildren(frame)
    const finished = await Promise.race([loaded, wait(LOAD_MS).then(() => false)])
    const doc = frame.contentDocument
    const win = frame.contentWindow
    if (doc?.body == null || win === null) throw new Error('the page shows nothing')
    const settled = async () => {
      if (finished) await settle(doc)
      if (grows && window !== start) {
        // Settled in each window it's fitted to: a page that lays itself out again at its new size
        const tall = await fitFrame(frame, doc, { start, build: window }, { settle: () => settle(doc) })
        if (tall === null) frame.style.height = `${window}px`
      } else if (grows) {
        // Measured once: a page always a bit taller than its frame would grow forever
        const tall = measureFrame(frame, doc, start)
        if (tall !== null && tall !== window) {
          frame.style.height = `${tall}px`
          await settle(doc)
        }
      }
    }
    // Nothing happens any more in a page that's gone, and what waits for it can wait for good
    const gone = new Promise<null>((resolve) => win.addEventListener('pagehide', () => resolve(null), { once: true }))
    const isGone = (await Promise.race([gone, settled()])) === null
    const used = isGone ? null : await Promise.race([gone, use({ frame, win })])
    if (used !== null) return used
    await wait(0) // the other page comes in its place
    url = win.location.href
  }
  throw new Error('its page kept loading again')
}

/**
 * Waits for a page to have built itself: until it says it's done if it says, then its fonts in, its
 * content quiet for QUIET_MS (or BUILD_MS, if it keeps changing), the fonts its new content asked for
 * and its images.
 */
export async function settle(doc: Document): Promise<void> {
  await saysDone(doc)
  const start = performance.now()
  await Promise.race([doc.fonts?.ready, wait(BUILD_MS)])
  await new Promise<void>((resolve) => {
    let quiet: ReturnType<typeof setTimeout> | undefined
    const observer = new doc.defaultView!.MutationObserver(() => {
      clearTimeout(quiet)
      quiet = setTimeout(done, QUIET_MS)
    })
    function done(): void {
      observer.disconnect()
      clearTimeout(quiet)
      clearTimeout(cap)
      resolve()
    }
    observer.observe(doc.documentElement, { childList: true, subtree: true, characterData: true })
    quiet = setTimeout(done, QUIET_MS)
    const cap = setTimeout(done, Math.max(QUIET_MS, BUILD_MS - (performance.now() - start)))
  })
  await Promise.race([doc.fonts?.ready, wait(BUILD_MS)]) // the fonts the new content asked for
  await Promise.race([imagesIn(doc), wait(BUILD_MS)]) // a page that builds itself adds them after it loads
}

/** Until a page that says how far it's got says it's done, or LOAD_MS. */
function saysDone(doc: Document): Promise<void> {
  const root = doc.documentElement
  const status = root.getAttribute(STATUS)
  if (status === null || DONE.has(status)) return Promise.resolve()
  return new Promise((resolve) => {
    const observer = new doc.defaultView!.MutationObserver(() => {
      if (DONE.has(root.getAttribute(STATUS) ?? 'ready')) done()
    })
    const timer = setTimeout(done, LOAD_MS)
    function done(): void {
      observer.disconnect()
      clearTimeout(timer)
      resolve()
    }
    observer.observe(root, { attributes: true, attributeFilter: [STATUS] })
  })
}

/** Until the page's images have loaded, or failed to. */
function imagesIn(doc: Document): Promise<void> {
  const loading = [...doc.images].filter((image) => !image.complete)
  return Promise.all(
    loading.map(
      (image) =>
        new Promise<void>((resolve) => {
          image.addEventListener('load', () => resolve(), { once: true })
          image.addEventListener('error', () => resolve(), { once: true })
        }),
    ),
  ).then(() => {})
}

/**
 * The files a page loaded from this server, as it loaded them, with its own, whatever address its scripts have given it
 * since, and those of the pages in its iframes: its picture is made again when one changes.
 */
export function filesOf(win: Window): string[] {
  const [loaded] = win.performance.getEntriesByType('navigation')
  const urls = new Set<string>([loaded?.name ?? win.document.URL])
  try {
    for (const entry of win.performance.getEntriesByType('resource')) {
      const url = new URL(entry.name)
      if (url.origin === location.origin) urls.add(url.href)
    }
  } catch {
    // Can't tell: its own file only
  }
  for (let at = 0; at < win.length; at++) {
    try {
      for (const url of filesOf(win[at]!)) if (url.startsWith('http')) urls.add(url) // not about:srcdoc
    } catch {
      // Another site's page
    }
  }
  return [...urls]
}

/** Whether a page loaded one of the files (their addresses), its own among them; true when it can't tell. */
export function pageUses(iframe: HTMLIFrameElement, paths: ReadonlySet<string>): boolean {
  try {
    const win = iframe.contentWindow
    return win !== null && filesOf(win).some((url) => paths.has(decodeURIComponent(new URL(url).pathname)))
  } catch {
    return true // another site's page
  }
}

/** Whether a design had gone as its page loaded: the page is the server's, and says that there's none. */
export function isGone(iframe: HTMLIFrameElement): boolean {
  try {
    const [loaded] = iframe.contentWindow!.performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
    return loaded?.responseStatus === 404
  } catch {
    return false // another site's page
  }
}

/** The page's own status, as Melzin's frames say it: null for a page that doesn't say. */
export function statusOf(doc: Document): string | null {
  return doc.documentElement?.getAttribute(STATUS) ?? null
}

/** Whether a page says it's still building itself. */
export function isBuilding(doc: Document): boolean {
  const status = statusOf(doc)
  return status !== null && !DONE.has(status)
}

/** A blob's bytes as base64, to send in JSON. */
export function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).slice(String(reader.result).indexOf(',') + 1))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

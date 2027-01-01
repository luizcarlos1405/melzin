// How tall a design's page is, measured in the browser the same way everywhere: by the canvas's frames
// (stage.ts) and its pictures (open.ts), from the page around the frame, and by the commands' pages
// through the inspector (inspector.ts, server/fit.ts). core/fit.ts says what to make of it.
//
// What's open counts where the document's height leaves it out: what's in the top layer (popovers and
// modal dialogs), the boxes CSS places against an anchor, and the overlays fixed to the window that
// say what they are with a role (OVERLAY), as a component library's menus, dialogs and toasts do. Only
// what's shown counts: drawn, at least in part inside the window (a closed drawer or snackbar waits
// outside it), not left out (aria-hidden, inert), and showing something (an empty live region shows
// nothing). One fixed to the window ends where the window does, at most: a screen that size cuts it
// there, and a window made taller for it would only move it lower.
//
// As a page is fitted, the boxes a window of another height could move are followed: what's open, and
// the boxes placed against the window or the page that end below the window the frame starts in, as a
// list a script places against the window is. That's a box fixed to the window, or one positioned
// absolutely that nothing holds in place but the page or a box fixed to the window. Not one as tall as
// the window, like a backdrop, which only follows the window's height, nor one that moves by itself,
// like a ticker, since what the window's height does to it can't be told from that.
//
// A frame's content is measured in the window it starts in, which is shorter than the one a story
// builds itself in. From the page around the frame, that's done at once, in the same task: the frame
// is made that short, measured, and made as tall as it was again, so the page never draws at that
// size, sees no resize, and nothing in it moves, nor takes a fallback it would keep. A tab of its own
// (server/fit.ts) is resized instead.

import { isClear } from '../core/contrast.ts'
import { fitStep, sameBoxes, type Opened } from '../core/fit.ts'
import type { Rect } from '../core/types.ts'

/** What's open in the top layer, which the document's height leaves out. */
const TOP_LAYER = ':popover-open, dialog:modal'
/** The roles of what a component library opens in a box fixed to the window, outside the top layer. */
const OVERLAY = ['dialog', 'alertdialog', 'menu', 'listbox', 'tooltip', 'alert', 'status'].map((role) => `[role="${role}"]`).join(', ')
/** What the page says is closed for now: hidden from a screen reader, or out of reach, with what's in it. */
const LEFT_OUT = '[aria-hidden="true"], [inert]'
/** What shows something with no background or border of its own: text aside, the elements that draw their content. */
const MEDIA = 'img, svg, video, canvas, iframe, embed, object, input, select, textarea, button, meter, progress'
/** What a page's boxes placed against an anchor wear while their window changes: no fallback to flip to. */
const HOLD = '*, ::before, ::after { position-try-fallbacks: none !important; }'
/** The longest the fit waits for what's opening to finish moving into place. */
const MOVING_MS = 1000
/** A box this thin or less is no overlay, nor followed. */
const THIN = 2
/**
 * The longest a page is waited for to draw a frame. A tab draws nothing for a moment after it loads
 * (Chrome waits for something to show, longer on a server's first load), and its page goes on
 * building itself meanwhile.
 */
const DRAW_MS = 3000
const NOWHERE: Rect = { x: 0, y: 0, width: 0, height: 0 }

type Win = Window & typeof globalThis

function viewOf(doc: Document): Win | null {
  return doc.defaultView as Win | null
}

/** The page's content's height, as a frame has always measured it: the document's, no less than its window. */
export function contentHeight(doc: Document): number {
  return Math.ceil(Math.max(doc.documentElement.scrollHeight, doc.body?.scrollHeight ?? 0))
}

/** The elements open in a page's top layer: its popovers and modal dialogs. */
export function topLayer(doc: Document): Element[] {
  try {
    return [...doc.querySelectorAll(TOP_LAYER)]
  } catch {
    return [] // a browser without popovers
  }
}

/** Whether an element is open in its page's top layer. */
export function inTopLayer(element: Element): boolean {
  try {
    return element.matches(TOP_LAYER)
  } catch {
    return false
  }
}

/** Whether an element is in one open in its page's top layer, or is one. */
function withinTopLayer(element: Element): boolean {
  try {
    return element.closest(TOP_LAYER) !== null
  } catch {
    return false
  }
}

/** The modal dialog an element is in, if any: while it's open, the rest of the page is inert. */
export function modalOf(element: Element): Element | null {
  try {
    return element.closest('dialog:modal')
  } catch {
    return null
  }
}

/**
 * Whether a box places the boxes in it positioned absolutely (or, with `fixed`, fixed) in place of the
 * page (or the window): positioned itself (for absolute ones), or transformed, filtered or contained.
 */
function holds(style: CSSStyleDeclaration, fixed: boolean): boolean {
  if (!fixed && style.position !== 'static') return true
  if (style.transform !== 'none' || style.translate !== 'none' || style.rotate !== 'none' || style.scale !== 'none') return true
  if (style.perspective !== 'none' || style.filter !== 'none' || (style.backdropFilter ?? 'none') !== 'none') return true
  if (/\b(paint|layout|strict|content)\b/.test(style.contain) || (style.contentVisibility ?? 'visible') !== 'visible') return true
  if (/\b(transform|translate|rotate|scale|perspective|filter)\b/.test(style.willChange)) return true
  return (style.containerType ?? 'normal') !== 'normal'
}

/** The box a box positioned absolutely (or, with `fixed`, fixed) is placed in, when it isn't the page (or the window). */
function holderOf(win: Win, element: Element, fixed: boolean): Element | null {
  const { body, documentElement } = element.ownerDocument
  for (let at = element.parentElement; at !== null && at !== body && at !== documentElement; at = at.parentElement) {
    if (holds(win.getComputedStyle(at), fixed)) return at
  }
  return null
}

/** Whether a box stays where it is as the page scrolls: it, or a box it's in, is fixed to the window. */
function fixedToWindow(win: Win, element: Element): boolean {
  const body = element.ownerDocument.body
  let at: Element | null = element
  while (at !== null && at !== body) {
    if (win.getComputedStyle(at).position === 'fixed') {
      if (inTopLayer(at)) return true
      const holder = holderOf(win, at, true)
      if (holder === null) return true
      at = holder // it goes where the box that holds it goes
      continue
    }
    at = at.parentElement
  }
  return false
}

/**
 * Whether a box is placed against the window or the page, as a script places a list or a toast: fixed
 * to the window, or positioned absolutely in the page, or in a box fixed to the window.
 */
function againstPage(win: Win, element: Element, style: CSSStyleDeclaration): boolean {
  if (style.position === 'fixed') return fixedToWindow(win, element)
  if (style.position !== 'absolute') return false
  const holder = holderOf(win, element, false)
  return holder === null || fixedToWindow(win, holder)
}

/**
 * Whether a box draws something of its own: a background, a border, an outline or a shadow. A colour
 * shows nothing only when its alpha is 0: rgb(255, 0, 0) ends in 0 too, and it's red.
 */
function paints(style: CSSStyleDeclaration): boolean {
  if (style.backgroundImage !== 'none' || !isClear(style.backgroundColor) || style.boxShadow !== 'none') return true
  if (style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0 && !isClear(style.outlineColor)) return true
  return (
    (style.borderTopStyle !== 'none' && Number.parseFloat(style.borderTopWidth) > 0 && !isClear(style.borderTopColor)) ||
    (style.borderRightStyle !== 'none' && Number.parseFloat(style.borderRightWidth) > 0 && !isClear(style.borderRightColor)) ||
    (style.borderBottomStyle !== 'none' && Number.parseFloat(style.borderBottomWidth) > 0 && !isClear(style.borderBottomColor)) ||
    (style.borderLeftStyle !== 'none' && Number.parseFloat(style.borderLeftWidth) > 0 && !isClear(style.borderLeftColor))
  )
}

/** Whether a box shows something: text, an image or a control in it, or what a box draws, its own or one's in it. */
function showsSomething(win: Win, element: Element): boolean {
  if (paints(win.getComputedStyle(element)) || /\S/.test(element.textContent ?? '') || element.querySelector(MEDIA) !== null) return true
  for (const each of element.querySelectorAll('*')) {
    if (paints(win.getComputedStyle(each))) return true
  }
  return false
}

/**
 * Whether a box is shown: drawn (it has a box more than a line wide and tall, and neither it nor what
 * it's in is hidden or transparent), not left out by the page (aria-hidden, inert), at least in part
 * inside the window (one beside it or above the page is out of sight, and one fixed to the window
 * below it too), and showing something. What a screen reader alone reads is kept 1 px square, out of
 * sight, and an empty box shows nothing.
 */
function shown(win: Win, element: Element, style: CSSStyleDeclaration): boolean {
  if (style.visibility !== 'visible' || Number.parseFloat(style.opacity) === 0) return false
  if (typeof element.checkVisibility === 'function' && !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
  if (element.closest(LEFT_OUT) !== null) return false
  const rect = element.getBoundingClientRect()
  if (rect.width <= THIN || rect.height <= THIN || rect.right <= 0 || rect.left >= win.innerWidth) return false
  const inside = fixedToWindow(win, element) ? rect.bottom > 0 && rect.top < win.innerHeight : rect.bottom + win.scrollY > 0
  return inside && showsSomething(win, element)
}

/** Where a box is in the layout, as its offsets say, its transforms and its ancestors' left out. */
function layoutBox(element: HTMLElement): Rect {
  let x = 0
  let y = 0
  for (let at: Element | null = element; at !== null && 'offsetTop' in at; at = (at as HTMLElement).offsetParent) {
    x += (at as HTMLElement).offsetLeft
    y += (at as HTMLElement).offsetTop
  }
  return { x, y, width: element.offsetWidth, height: element.offsetHeight }
}

/**
 * Where a box is, from the top of the page (or of the window, for one fixed to it, which scrolling
 * doesn't move): where it's drawn, or while it moves into place as it opens (a transition, an
 * animation), where its layout puts it, which is where it lands. One no longer in the page is nowhere.
 */
function boxOf(win: Win, element: Element): Rect {
  if (!element.isConnected) return NOWHERE
  const moving = element.getAnimations().some((animation) => animation.playState === 'running' || animation.playState === 'paused')
  if (moving && element instanceof win.HTMLElement) return layoutBox(element)
  const rect = element.getBoundingClientRect()
  const scrolled = fixedToWindow(win, element) ? 0 : win.scrollY
  return { x: rect.x, y: rect.y + scrolled, width: rect.width, height: rect.height }
}

/**
 * Where an open box ends, its margin below included: a window shorter than that would cut it, or move
 * it. One fixed to the window ends where the window does, at most.
 */
function bottomOf(win: Win, element: Element): number {
  const box = boxOf(win, element)
  const bottom = Math.ceil(box.y + box.height + Math.max(0, Number.parseFloat(win.getComputedStyle(element).marginBottom) || 0))
  return fixedToWindow(win, element) ? Math.min(bottom, win.innerHeight) : bottom
}

/** The overlays shown in boxes fixed to a page's window, outside its top layer, that say what they are. */
function overlaysIn(win: Win, doc: Document): Element[] {
  return [...doc.querySelectorAll(OVERLAY)].filter((element) => !withinTopLayer(element) && fixedToWindow(win, element) && shown(win, element, win.getComputedStyle(element)))
}

/** What's shown open in a page's top layer. */
function shownInTopLayer(win: Win, doc: Document): Element[] {
  return topLayer(doc).filter((element) => shown(win, element, win.getComputedStyle(element)))
}

/** What a scan of a page finds: what's open, the other boxes to follow, and whether one open could flip. */
interface Scan {
  open: Element[]
  placed: Element[]
  fallbacks: boolean
}

/**
 * What's open in a page, shown: what's in its top layer, the boxes placed against an anchor (with an
 * anchor of their own, position-anchor, which position-area needs too, or a fallback to flip to, which
 * may name their anchor in anchor() instead), and the overlays fixed to its window. With `start`, the
 * other boxes placed against the window or the page that end below it, unless as tall as the window.
 */
function scan(win: Win, doc: Document, start: number | null): Scan {
  const open = new Set(shownInTopLayer(win, doc))
  const placed: Element[] = []
  let fallbacks = false
  for (const element of doc.body?.querySelectorAll('*') ?? []) {
    const style = win.getComputedStyle(element)
    if (style.position !== 'absolute' && style.position !== 'fixed') continue
    const anchor = style.getPropertyValue('position-anchor')
    const tries = style.getPropertyValue('position-try-fallbacks')
    const flips = tries !== '' && tries !== 'none'
    const anchored = (anchor !== '' && anchor !== 'normal' && anchor !== 'auto') || flips
    if (!anchored && (start === null || open.has(element))) continue
    if (!shown(win, element, style)) continue
    if (anchored) {
      open.add(element)
      fallbacks ||= flips
      continue
    }
    if (!againstPage(win, element, style)) continue
    const rect = element.getBoundingClientRect()
    const scrolled = fixedToWindow(win, element) ? 0 : win.scrollY
    if (rect.bottom + scrolled > start! && rect.height < win.innerHeight - 1) placed.push(element)
  }
  for (const element of overlaysIn(win, doc)) open.add(element)
  return { open: [...open], placed: placed.filter((element) => !open.has(element)), fallbacks }
}

/** The boxes a page follows as it's fitted, in the order they were found, and those left out since they move by themselves. */
interface Followed {
  boxes: Element[]
  moving: Set<Element>
}

/** The boxes each page follows as it's fitted. */
const followed = new WeakMap<Document, Followed>()

/**
 * What's open in a page, where it and the other boxes followed end, and where each box followed is:
 * the boxes a window of another height could move. With `start`, the boxes to follow are found
 * afresh: what's open, and the other boxes placed against the window or the page that end below
 * `start`. Without, the boxes found then are measured again, and what has opened since after them.
 */
export function openIn(doc: Document, start: number | null): Opened {
  const win = viewOf(doc)
  if (win === null || doc.body === null) return { bottom: 0, placed: 0, boxes: [], fallbacks: false }
  const { open, placed, fallbacks } = scan(win, doc, start)
  let follow: Element[]
  if (start !== null) {
    follow = [...open, ...placed]
    followed.set(doc, { boxes: follow, moving: new Set() })
  } else {
    const known = followed.get(doc) ?? { boxes: [], moving: new Set<Element>() }
    follow = [...known.boxes]
    const seen = new Set(follow)
    for (const element of open) if (!seen.has(element) && !known.moving.has(element)) follow.push(element)
  }
  // Where the other boxes followed end counts too, as drawn: a script can move a box once its window
  // changes (server/fit.ts measures the content in a window that short), and it's to fit where it was
  const isOpen = new Set(open)
  const others = follow.filter((element) => !isOpen.has(element) && element.isConnected && shown(win, element, win.getComputedStyle(element)))
  return {
    bottom: Math.max(0, ...open.map((element) => bottomOf(win, element))),
    placed: Math.max(0, ...others.map((element) => drawnBottom(win, element))),
    boxes: follow.map((element) => boxOf(win, element)),
    fallbacks,
  }
}

/**
 * What's open in a page and the boxes to follow, found afresh in the window it built itself in, as
 * openIn with `start` finds them, less the boxes that move by themselves: when any box is followed,
 * they're measured again two frames later, and one that has moved meanwhile, in the same window, isn't
 * followed. Null when `stop()` says to stop.
 */
export async function steadyIn(doc: Document, start: number, stop: () => boolean = () => false): Promise<Opened | null> {
  const win = viewOf(doc)
  const first = openIn(doc, start)
  const known = followed.get(doc)
  if (win === null || known === undefined || known.boxes.length === 0) return first
  await drawn(win, 2)
  if (stop()) return null
  const boxes = known.boxes.filter((element, index) => {
    const before = first.boxes[index]
    const still = before !== undefined && sameBoxes([before], [boxOf(win, element)])
    if (!still) known.moving.add(element)
    return still
  })
  followed.set(doc, { boxes, moving: known.moving })
  return openIn(doc, null)
}

/**
 * Where a box's drawn part ends: a box positioned absolutely is cut by the boxes around its containing
 * block that clip what overflows them, as a card cuts a shape that sticks out of it. Not by the page's
 * own, whose overflow is the window's. One fixed to the window ends where the window does, at most.
 */
function drawnBottom(win: Win, element: Element): number {
  const box = boxOf(win, element)
  let bottom = box.y + box.height
  const doc = element.ownerDocument
  for (let at = element instanceof win.HTMLElement ? element.offsetParent : null; at !== null && at !== doc.body && at !== doc.documentElement; at = at.parentElement) {
    if (win.getComputedStyle(at).overflowY !== 'visible') bottom = Math.min(bottom, at.getBoundingClientRect().bottom + win.scrollY)
  }
  return Math.ceil(fixedToWindow(win, element) ? Math.min(bottom, win.innerHeight) : bottom)
}

/**
 * Where what's open over a page ends, found at once: what's in its top layer, and the overlays fixed
 * to its window. Not the boxes placed against an anchor, which only a scan of the whole page finds:
 * the fit finds them (openIn), and those not fixed to the window count in the document's height.
 */
export function overBottom(doc: Document): number {
  const win = viewOf(doc)
  if (win === null) return 0
  return Math.max(0, ...[...shownInTopLayer(win, doc), ...overlaysIn(win, doc)].map((element) => bottomOf(win, element)))
}

/**
 * A page's content's height in a window `at` px tall, measured from the page around its frame at
 * once, as this file's opening says. Null when the frame's window doesn't follow its height, as when
 * it isn't drawn (content-visibility: hidden).
 */
export function contentAt(frame: HTMLIFrameElement, doc: Document, at: number): number | null {
  const win = viewOf(doc)
  if (win === null || doc.body === null) return null
  // The content first, which lays the page out: until then, the window of one that isn't drawn says
  // the height it had before its frame last changed
  const content = contentHeight(doc)
  if (win.innerHeight === at) return content
  const { height, minHeight } = frame.style
  try {
    frame.style.height = `${at}px`
    frame.style.minHeight = '0px'
    return win.innerHeight === at ? contentHeight(doc) : null
  } finally {
    frame.style.height = height
    frame.style.minHeight = minHeight
  }
}

/** How tall a page is as it stands, measured at once: its content in a window `at` px tall, and what's open over it. */
export function measureFrame(frame: HTMLIFrameElement, doc: Document, at: number): number | null {
  const content = contentAt(frame, doc, at)
  return content === null ? null : Math.max(content, overBottom(doc))
}

/**
 * How tall a fitted frame's page is once it changes, measured at once: as tall as its window still,
 * unless its content now goes past the window, measured as the fit measures it, in a window `start`
 * px tall, or what's open over it does. Content that only goes past it as a part of the window (`vh`)
 * does in a window of any height, so it doesn't make the frame taller. Null when the frame's window
 * doesn't follow its height, as when it isn't drawn.
 */
export function grownFrame(frame: HTMLIFrameElement, doc: Document, start: number): number | null {
  const win = viewOf(doc)
  if (win === null || doc.body === null) return null
  const window = win.innerHeight
  const over = overBottom(doc)
  if (contentHeight(doc) <= window && over <= window) return window
  const content = contentAt(frame, doc, start)
  return content === null ? null : Math.max(window, content, over)
}

/**
 * Until a page has drawn `count` frames, DRAW_MS at most: whether it has. A drawn frame is when the
 * browser keeps the fallback a box placed against an anchor took, and a page's scripts see its window
 * change.
 */
export function drawn(win: Window, count: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = win.setTimeout(() => resolve(false), DRAW_MS)
    const next = (left: number) =>
      win.requestAnimationFrame(() => {
        if (left > 1) return next(left - 1)
        win.clearTimeout(timer)
        resolve(true)
      })
    next(count)
  })
}

/**
 * Until what's moving into place in a page has (its animations and transitions that end), MOVING_MS
 * at most: what opens is measured where it lands, and the same each time. An animation can start
 * another as it ends: a Svelte transition starts once a first animation, as long as its delay, has
 * ended. The page's next frame shows the new one, and it's waited for too.
 */
export async function stopsMoving(doc: Document): Promise<void> {
  const win = viewOf(doc)
  const until = performance.now() + MOVING_MS
  for (;;) {
    const moving = doc.getAnimations().filter((animation) => {
      const end = animation.effect?.getComputedTiming().endTime
      return animation.playState === 'running' && typeof end === 'number' && Number.isFinite(end)
    })
    const left = until - performance.now()
    if (moving.length === 0 || left <= 0 || win === null) return
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, left)
      void Promise.allSettled(moving.map((animation) => animation.finished)).then(() => {
        clearTimeout(timer)
        resolve()
      })
    })
    // Their finish events come after what waits on their end has run, as this does: by the page's
    // next frame, what they start as they end is running
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, Math.max(0, until - performance.now()))
      win.requestAnimationFrame(() => {
        clearTimeout(timer)
        resolve()
      })
    })
  }
}

/** The style sheet that holds each page's anchored boxes, made in the page's own window. */
const sheets = new WeakMap<Document, CSSStyleSheet>()

/**
 * Holds a page's boxes placed against an anchor, so a shorter window can't flip a popover to its
 * fallback, which the browser would keep once the window is tall again, or lets them go. Held, each
 * takes its first choice; let go, each finds its place afresh, as it did in the window it opened in
 * when it's let go there (server/fit.ts).
 */
export function holdPlaces(doc: Document, hold: boolean): void {
  const win = viewOf(doc)
  if (win === null) return
  let sheet = sheets.get(doc)
  if (hold && sheet === undefined) {
    sheet = new win.CSSStyleSheet()
    sheet.replaceSync(HOLD)
    sheets.set(doc, sheet)
  }
  if (sheet === undefined) return
  const held = doc.adoptedStyleSheets.includes(sheet)
  if (hold && !held) doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet]
  else if (!hold && held) doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((each) => each !== sheet)
}

/** How a frame's page has its say once its window changes, before it's measured again. */
export interface FitOptions {
  /** Whether to stop: the frame has gone, or another fit has started. */
  stop?: () => boolean
  /** Until the page has settled in its new window (the pictures). Without, until it has drawn two frames (the canvas). */
  settle?: () => Promise<void>
}

/**
 * Fits a frame to its page once it has built itself in its window (`build` px tall), from the page
 * around the frame, as core/fit.ts says: what's open is found where it opened, the page's content is
 * measured at once in a window `start` px tall, then the frame is made as tall as they need and the
 * page has its say (FitOptions), until it settles. Returns how tall the frame is then, or null when
 * `stop()` says to stop, or the frame's window doesn't follow its height (as when it isn't drawn): the
 * caller sets its height then.
 */
export async function fitFrame(
  frame: HTMLIFrameElement,
  doc: Document,
  { start, build }: { start: number; build: number },
  { stop = () => false, settle }: FitOptions = {},
): Promise<number | null> {
  const win = viewOf(doc)
  if (win === null || doc.body === null) return null
  // Not drawn, its window doesn't follow its frame: it's fitted once it's drawn (stage.ts)
  if (stop() || contentAt(frame, doc, start) === null) return null
  // The canvas fits a page as soon as it says it's done: two frames later, what it starts moving then,
  // like a transition as it mounts, has started. The pictures' pages have settled already.
  if (settle === undefined && !(await drawn(win, 2))) return null
  await stopsMoving(doc)
  if (stop() || contentAt(frame, doc, start) === null) return null
  const opened = await steadyIn(doc, start, stop)
  if (opened === null || stop()) return null
  // What could flip drawn where it opened, so the browser keeps it there in a window of another height
  if (opened.fallbacks) await drawn(win, 2)
  if (stop()) return null
  /** Makes the frame this tall and lets the page answer: whether its window is that tall then, and it goes on. */
  const resized = async (tall: number) => {
    if (tall !== win.innerHeight) {
      frame.style.height = `${tall}px`
      frame.style.minHeight = '0px'
      await (settle?.() ?? drawn(win, 2))
    }
    return !stop() && win.innerHeight === tall
  }
  let window = win.innerHeight
  let open = opened
  let content = contentAt(frame, doc, start)
  for (let pass = 1; content !== null; pass++) {
    const step = fitStep({ build, window, opened, open, content, pass })
    if ('atStart' in step) {
      // Measured as a frame always was, once the page has answered a window that short
      if (!(await resized(start))) return null
      const tall = Math.ceil(contentHeight(doc))
      return (await resized(tall)) ? tall : null
    }
    const tall = 'done' in step ? step.done : step.resize
    if (!(await resized(tall))) return null
    if ('done' in step) return tall
    window = tall
    open = openIn(doc, null)
    content = contentAt(frame, doc, start)
  }
  return null
}

/** What watches each page for changes, and whether it has seen one since it was last asked to watch. */
const watched = new WeakMap<Document, { observer: MutationObserver; changed: boolean }>()

/** Watches a page for changes it makes to itself (its elements, their attributes and text) from now on, as changedSince says. */
export function watchChanges(doc: Document): void {
  const win = viewOf(doc)
  if (win === null) return
  let watch = watched.get(doc)
  if (watch === undefined) {
    const made = { observer: new win.MutationObserver(() => (made.changed = true)), changed: false }
    made.observer.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, characterData: true })
    watched.set(doc, made)
    watch = made
  }
  watch.observer.takeRecords()
  watch.changed = false
}

/** Whether a page has changed itself since watchChanges, or isn't watched. */
export function changedSince(doc: Document): boolean {
  const watch = watched.get(doc)
  return watch === undefined || watch.changed || watch.observer.takeRecords().length > 0
}

/**
 * Until a page's window is `height` px tall, half a second at most (a tab resized from outside), then
 * until it has drawn `answer` frames (two unless said), for the page to answer: whether it is.
 */
export async function sized(win: Window, height: number, answer = 2): Promise<boolean> {
  for (let tries = 0; win.innerHeight !== height && tries < 30; tries++) {
    await new Promise((resolve) => win.setTimeout(resolve, 16))
  }
  if (answer > 0) await drawn(win, answer)
  return win.innerHeight === height
}

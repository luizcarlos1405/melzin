// The canvas's DOM: a frame for each design, with its page loaded in it when the core says and its
// picture over it or instead of it, and over them, in screen px, the names, the titles, the outlines,
// the size of the design selected and the element picked in it. It writes what the core says (the
// board, the layout, the pages, what each frame shows, the overlay), and only what changed since it
// last wrote it.
//
// It also measures the pages of the designs without a height of their own, and says what it found
// (measured): once a page loads, once its fonts have come, when its content changes, once it's done
// building itself, and when it's drawn again after being away or out of sight. Not when its frame
// grows, or a page always a bit taller than its frame would grow forever: it's measured as if its
// window were as tall as its frame, with what's open over it (fit.ts), and its window is never shorter
// than it measured. A story's page builds itself in a window exactly as tall as its size (its
// buildHeight), cut to its frame or short of it, so what its play opens goes where it would on a
// screen that size; once it's done, the frame is fitted to it (fit.ts, core/fit.ts), from the window
// a frame starts in, so it can come out shorter than it was. And it says when a page's content
// changes, for the pictures the canvas makes of pages that have built themselves.
//
// It writes the edits to a story's args on each frame of the story (`data-args`), which the frame
// takes as it renders and as they change, and lets the page of the design in use take the pointer and
// the tab's focus (`is-live`, data-focus="tab"): the shell does the rest (use.ts).

import { buildHeightOf, startHeightOf } from '../core/fit.ts'
import type { Layout } from '../core/layout.ts'
import type { Page } from '../core/pages.ts'
import type { FrameLook, Overlay } from '../core/state.ts'
import type { Board, Design, Rect } from '../core/types.ts'
import { fitFrame, grownFrame, measureFrame } from './fit.ts'
import { isBuilding } from './open.ts'

/** A page's content changes this close together are measured once. */
const MEASURE_MS = 50
/** The attribute on a story's <iframe> that edits its args, as JSON (frame-state.ts says the same). */
export const ARGS_ATTRIBUTE = 'data-args'

export interface Measure {
  /** The width the page is laid out at: its window's, from inside it. */
  width: number
  height: number
  /** Its fonts have come: before, its text takes more lines. */
  fonts: boolean
}

export interface StageElements {
  viewport: HTMLElement
  world: HTMLElement
  labels: HTMLElement
  hover: HTMLElement
  selection: HTMLElement
  size: HTMLElement
  /** The element picked, outlined, and its selector above it. */
  picked: HTMLElement
  pickedName: HTMLElement
  /** The buttons over a design that copy and save it. */
  actions: HTMLElement
}

interface Frame {
  design: Design
  frame: HTMLDivElement
  page: HTMLDivElement
  iframe: HTMLIFrameElement | null
  picture: HTMLImageElement
  label: HTMLDivElement
  /** Away (well off screen), or its page not drawn: either way, not drawn. */
  away: boolean
  still: boolean
  /** How tall the layout made it last, if it has. */
  box: number | undefined
  /** Measures its page again, once it has loaded. */
  measure: () => void
  /** Stops listening to the page: its content's changes, its fonts. */
  stop: () => void
}

export interface StageEvents {
  /** A page without a height of its own was measured. */
  measured(id: string, measure: Measure): void
  /** A design's page has loaded; `building`: it says it's still building itself. */
  loaded(id: string, building: boolean): void
  /** A loaded page's content changed, or what it says about building itself did (at most once a frame). */
  changed(id: string, building: boolean): void
  /** Whether to say when a design's page's content changes, not only when it says it's done building. */
  following(id: string): boolean
}

/** Writes a value only when it differs from the one written last. */
class Writer {
  readonly #last = new WeakMap<object, Map<string, unknown>>()

  /** Sets a style property, by its CSS name. */
  style(element: HTMLElement, property: string, value: string): void {
    if (this.#changed(element, `style:${property}`, value)) element.style.setProperty(property, value)
  }

  text(element: HTMLElement, value: string): void {
    if (this.#changed(element, 'text', value)) element.textContent = value
  }

  hidden(element: HTMLElement, value: boolean): void {
    if (element.hidden !== value) element.hidden = value
  }

  toggle(element: HTMLElement, name: string, on: boolean): void {
    if (element.classList.contains(name) !== on) element.classList.toggle(name, on)
  }

  #changed(element: object, key: string, value: unknown): boolean {
    let values = this.#last.get(element)
    if (values === undefined) this.#last.set(element, (values = new Map()))
    if (values.get(key) === value) return false
    values.set(key, value)
    return true
  }
}

export class Stage {
  readonly #elements: StageElements
  readonly #events: StageEvents
  readonly #write = new Writer()
  readonly #frames = new Map<string, Frame>()
  readonly #titles = new Map<string, HTMLDivElement>()
  /** The labels shown when it last painted. */
  #named = new Set<string>()
  #titled = new Set<string>()
  /** The edits to each story's args, as JSON, by its ref. */
  #edits: ReadonlyMap<string, string> = new Map()
  /** The design whose page takes the pointer and the keyboard, or null. */
  #live: string | null = null

  constructor(elements: StageElements, events: StageEvents) {
    this.#elements = elements
    this.#events = events
    // A browser that gives a page it doesn't draw a window of almost nothing (Firefox: 10 × 10)
    // only hides the designs it doesn't draw, so their pages keep their size.
    elements.world.classList.toggle('is-hiding', shrinksPagesUndrawn())
  }

  /** Makes a frame for each of the board's designs and a title for each of its sections, and drops the others. */
  sync(board: Board): void {
    const ids = new Set(board.designs.map((design) => design.id))
    for (const [id, frame] of this.#frames) {
      if (!ids.has(id)) this.#remove(frame)
    }
    for (const design of board.designs) {
      const frame = this.#frames.get(design.id)
      if (frame === undefined || frame.design.url !== design.url || frame.design.width !== design.width || frame.design.height !== design.height) {
        if (frame !== undefined) this.#remove(frame)
        this.#frames.set(design.id, this.#make(design))
      } else {
        frame.design = design
        this.#write.text(frame.label, design.name)
        if (frame.iframe !== null) frame.iframe.title = design.name
      }
    }

    const sections = new Set(board.sections.map((section) => section.id))
    for (const [id, title] of this.#titles) {
      if (!sections.has(id)) {
        title.remove()
        this.#titles.delete(id)
        this.#titled.delete(id)
      }
    }
    for (const section of board.sections) {
      let title = this.#titles.get(section.id)
      if (title === undefined) {
        title = element('div', 'section-title')
        title.hidden = true
        // Titles before the names, in the board's order
        this.#elements.labels.insertBefore(title, this.#elements.labels.querySelector('.label'))
        this.#titles.set(section.id, title)
      }
      this.#write.text(title, section.name)
    }
  }

  /** Loads the pages the core wants loaded, and unloads the others. */
  pages(pages: ReadonlyMap<string, Page>): void {
    for (const frame of this.#frames.values()) {
      const wanted = pages.has(frame.design.id)
      if (wanted && frame.iframe === null) this.#load(frame)
      else if (!wanted && frame.iframe !== null) this.#unload(frame)
    }
  }

  /** What each frame shows: its picture, over its page or instead of it, and whether its page is drawn. */
  frames(looks: ReadonlyMap<string, FrameLook>): void {
    for (const [id, frame] of this.#frames) {
      const look = looks.get(id)
      if (look === undefined) continue
      // An image decoded already (the canvas waits for that), so it shows at once
      if (look.picture !== null && frame.picture.getAttribute('src') !== look.picture) frame.picture.src = look.picture
      this.#write.toggle(frame.frame, 'is-picture', look.pictureShown && look.picture !== null)
      this.#write.toggle(frame.frame, 'is-still', !look.pageDrawn)
      this.#drawn(frame, frame.away, !look.pageDrawn)
    }
  }

  /**
   * Writes the edits to each story's args (as JSON, by its ref) on every frame of the story, which
   * shows them; a frame of a story without any shows the story's own.
   */
  edits(edits: ReadonlyMap<string, string>): void {
    this.#edits = edits
    for (const frame of this.#frames.values()) if (frame.iframe !== null) this.#writeEdits(frame, frame.iframe)
  }

  /** A design's page, loaded in its frame, or null. */
  page(id: string): HTMLIFrameElement | null {
    return this.#frames.get(id)?.iframe ?? null
  }

  /** Loads a design's page again in its frame, as it is now; the frame says when it has loaded. */
  reload(id: string): void {
    const frame = this.#frames.get(id)
    if (frame === undefined || frame.iframe === null) return
    try {
      frame.iframe.contentWindow!.location.reload()
    } catch {
      frame.iframe.src = frame.design.url // another site's page
    }
  }

  /** Puts each frame where the layout says; one it leaves out is hidden, keeping its page's window. */
  place(layout: Layout): void {
    for (const [id, frame] of this.#frames) {
      const rect = layout.designs.get(id)
      this.#write.toggle(frame.frame, 'is-out', rect === undefined)
      if (rect === undefined) continue
      frame.box = rect.height
      this.#write.style(frame.frame, 'left', `${rect.x}px`)
      this.#write.style(frame.frame, 'top', `${rect.y}px`)
      this.#write.style(frame.frame, 'width', `${rect.width}px`)
      this.#write.style(frame.frame, 'height', `${rect.height}px`)
    }
  }

  /** Writes what the canvas draws over its designs, and where its layer of designs is. */
  paint(overlay: Overlay): void {
    const { viewport, world, hover, selection, size } = this.#elements
    this.#write.style(world, 'transform', overlay.transform)
    this.#write.toggle(world, 'is-moving', overlay.moving)
    this.#write.toggle(viewport, 'is-panning', overlay.panning)
    this.#write.style(viewport, '--grid', `${overlay.grid.size}px`)
    this.#write.style(viewport, 'background-position', `${overlay.grid.x}px ${overlay.grid.y}px`)

    const titled = new Set<string>()
    for (const title of overlay.titles) {
      const node = this.#titles.get(title.id)
      if (node === undefined) continue
      titled.add(title.id)
      this.#write.hidden(node, false)
      this.#write.style(node, 'font-size', `${title.font}px`)
      this.#write.style(node, 'line-height', `${title.line}px`)
      this.#write.toggle(node, 'is-over', title.over)
      this.#write.style(node, 'transform', `translate(${title.x}px, ${title.y}px)`)
    }
    for (const id of this.#titled) if (!titled.has(id)) this.#hide(this.#titles.get(id))
    this.#titled = titled

    const named = new Set<string>()
    for (const name of overlay.names) {
      const label = this.#frames.get(name.id)?.label
      if (label === undefined) continue
      named.add(name.id)
      this.#write.hidden(label, false)
      this.#write.style(label, 'width', `${name.width}px`)
      this.#write.style(label, 'transform', `translate(${name.x}px, ${name.y}px)`)
      this.#write.toggle(label, 'is-selected', name.mark === 'selected')
      this.#write.toggle(label, 'is-hover', name.mark === 'hover')
      this.#write.toggle(label, 'is-using', name.using === true)
    }
    for (const id of this.#named) if (!named.has(id)) this.#hide(this.#frames.get(id)?.label)
    this.#named = named

    // Well off screen, a design isn't drawn; one the search doesn't find fades
    for (const [id, frame] of this.#frames) {
      const dimmed = overlay.dimmed.has(id)
      this.#write.toggle(frame.frame, 'is-dimmed', dimmed)
      this.#write.toggle(frame.label, 'is-dimmed', dimmed)
      const away = overlay.away.has(id)
      if (frame.away === away) continue
      frame.frame.classList.toggle('is-away', away)
      this.#drawn(frame, away, frame.still)
    }

    this.#outline(hover, overlay.hover)
    this.#outline(selection, overlay.selection)
    this.#write.toggle(selection, 'is-using', overlay.using)
    if (overlay.live !== this.#live) {
      const was = this.#frames.get(this.#live ?? '')
      this.#live = overlay.live
      if (was !== undefined) this.#liven(was, false)
      const now = this.#frames.get(overlay.live ?? '')
      if (now !== undefined) this.#liven(now, true)
    }
    this.#write.hidden(size, overlay.size === null)
    if (overlay.size !== null) {
      this.#write.text(size, overlay.size.text)
      this.#write.style(size, 'transform', `translate(${overlay.size.x}px, ${overlay.size.y}px) translateX(-50%)`)
    }
    const { picked, pickedName } = this.#elements
    this.#outline(picked, overlay.picked)
    this.#write.hidden(pickedName, overlay.picked === null)
    if (overlay.picked !== null) {
      this.#write.text(pickedName, overlay.picked.name)
      this.#write.style(pickedName, 'transform', `translate(${Math.round(overlay.picked.x)}px, ${Math.round(overlay.picked.y)}px) translateY(calc(-100% - 4px))`)
    }
    const { actions } = this.#elements
    this.#write.hidden(actions, overlay.actions === null)
    if (overlay.actions !== null) {
      this.#write.style(actions, 'transform', `translate(${Math.round(overlay.actions.x)}px, ${Math.round(overlay.actions.y)}px)`)
      this.#write.toggle(actions, 'is-below', overlay.actions.below)
      if (overlay.actions.busy) actions.setAttribute('aria-busy', 'true')
      else actions.removeAttribute('aria-busy')
    }
  }

  /**
   * A frame away or not, its page drawn or not. Drawn again, its page is measured again: while it
   * wasn't drawn, it may have been laid out in a window of another size.
   */
  #drawn(frame: Frame, away: boolean, still: boolean): void {
    const was = !frame.away && !frame.still
    frame.away = away
    frame.still = still
    if (!was && !away && !still) requestAnimationFrame(() => frame.measure())
  }

  /** A design's page takes the pointer and the tab's focus, or leaves them to the canvas. */
  #liven(frame: Frame, live: boolean): void {
    this.#write.toggle(frame.frame, 'is-live', live)
    if (frame.iframe !== null) frame.iframe.dataset.focus = live ? 'tab' : 'own'
  }

  /** Writes the edits to its story's args on a frame's <iframe>, or takes them off. */
  #writeEdits(frame: Frame, iframe: HTMLIFrameElement): void {
    const edits = frame.design.ref === undefined ? undefined : this.#edits.get(frame.design.ref)
    if (edits === undefined) iframe.removeAttribute(ARGS_ATTRIBUTE)
    else if (iframe.getAttribute(ARGS_ATTRIBUTE) !== edits) iframe.setAttribute(ARGS_ATTRIBUTE, edits)
  }

  #hide(node: HTMLElement | undefined): void {
    if (node !== undefined) this.#write.hidden(node, true)
  }

  #outline(node: HTMLElement, rect: Rect | null): void {
    this.#write.hidden(node, rect === null)
    if (rect === null) return
    this.#write.style(node, 'transform', `translate(${rect.x}px, ${rect.y}px)`)
    this.#write.style(node, 'width', `${rect.width}px`)
    this.#write.style(node, 'height', `${rect.height}px`)
  }

  #make(design: Design): Frame {
    const frame = element('div', 'frame')
    frame.dataset.id = design.id
    const page = element('div', 'page')
    const picture = element('img', 'picture')
    picture.alt = ''
    picture.draggable = false
    frame.append(page, picture)
    const label = element('div', 'label', design.name)
    label.hidden = true
    this.#elements.labels.append(label)
    const made: Frame = { design, frame, page, iframe: null, picture, label, away: false, still: false, box: undefined, measure: () => {}, stop: () => {} }
    this.#elements.world.append(frame)
    return made
  }

  #remove(frame: Frame): void {
    frame.stop()
    frame.frame.remove()
    frame.label.remove()
    this.#frames.delete(frame.design.id)
    this.#named.delete(frame.design.id)
  }

  /** Loads a design's page in its frame, in its system mode if it has one, with a focus of its own (focus.ts). */
  #load(frame: Frame): void {
    const iframe = element('iframe')
    iframe.title = frame.design.name
    iframe.tabIndex = -1
    iframe.dataset.focus = frame.design.id === this.#live ? 'tab' : 'own'
    // Before its page loads, which takes the edits as it renders
    this.#writeEdits(frame, iframe)
    iframe.setAttribute('scrolling', 'no')
    if (frame.design.scheme !== undefined) iframe.style.colorScheme = frame.design.scheme
    // A story's page builds itself in a window exactly as tall as its size, whatever its frame's height
    if (builds(frame.design)) iframe.style.height = `${buildHeightOf(frame.design)}px`
    iframe.addEventListener('load', () => {
      if (frame.iframe !== iframe) return
      this.#loaded(frame, iframe)
      const doc = iframe.contentDocument
      this.#events.loaded(frame.design.id, doc !== null && isBuilding(doc))
    })
    iframe.src = frame.design.url
    frame.iframe = iframe
    frame.page.append(iframe)
  }

  /** Its page gone from memory. */
  #unload(frame: Frame): void {
    frame.stop()
    frame.stop = () => {}
    frame.measure = () => {}
    frame.iframe?.remove()
    frame.iframe = null
  }

  #loaded(frame: Frame, iframe: HTMLIFrameElement): void {
    frame.stop()
    const doc = iframe.contentDocument
    const view = iframe.contentWindow as (Window & typeof globalThis) | null
    // A page of another origin can't be measured, nor followed.
    if (doc === null || view === null || doc.documentElement === null) return
    const id = frame.design.id
    const grows = frame.design.height === undefined
    /** A story's page, built in a window as tall as its size and fitted once it's done. */
    const fitted = builds(frame.design)
    const start = startHeightOf(frame.design)
    const build = buildHeightOf(frame.design)
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let building = isBuilding(doc)
    let told = 0
    /** The fit running, by its number, or 0; and whether one waits for the page to be drawn. */
    let fitting = 0
    let fits = 0
    let waiting = false
    /** Its window while its page builds itself: exactly as tall as its design asks. */
    const toBuild = () => {
      fitting = 0
      waiting = false
      iframe.style.height = `${build}px`
      iframe.style.minHeight = ''
    }
    /**
     * Its window once measured: as tall as it measured, whatever its frame's height until the layout
     * follows, so what's open stays where it opened.
     */
    const toMeasured = (height: number) => {
      iframe.style.height = `${height}px`
      iframe.style.minHeight = ''
    }
    const current = () => !stopped && frame.iframe === iframe && iframe.contentDocument === doc
    const measure = () => {
      if (!grows || !current() || fitting !== 0 || waiting) return
      // While its page builds itself, as if its window were as tall as its frame, and its window stays
      // as its design asks; then as it is: it never comes out shorter than its window. Fitted, it
      // grows only for what the fit would make it grow for.
      const height =
        fitted && building ? measureFrame(iframe, doc, frame.box ?? start) : fitted ? grownFrame(iframe, doc, start) : measureFrame(iframe, doc, view.innerHeight)
      if (height === null) return
      this.#report(frame, doc, height)
      if (!(fitted && building)) toMeasured(height)
    }
    const fit = () => {
      if (!current()) return
      const run = (fitting = ++fits)
      waiting = false
      void fitFrame(iframe, doc, { start, build }, { stop: () => !current() || fitting !== run }).then((height) => {
        if (fitting !== run || !current()) return
        fitting = 0
        if (height === null) {
          // Not drawn, its window doesn't follow its frame: fitted once it's drawn, from the window it built in
          toBuild()
          waiting = true
        } else {
          this.#report(frame, doc, height)
          toMeasured(height)
        }
        this.#events.changed(id, false)
      })
    }
    frame.measure = () => (waiting ? fit() : measure())
    if (fitted && !building) fit()
    else measure()
    // Loading again (a reload), it builds itself in the window its design asks from the start.
    if (fitted) view.addEventListener('pagehide', toBuild)
    // Measured again once its fonts have come, and whenever more come (text a script adds later can
    // ask for a font the page hadn't used yet).
    void doc.fonts?.ready.then(measure)
    doc.fonts?.addEventListener('loadingdone', measure)
    // A page goes on building itself after it loads (components, scripts): measured again when its
    // content changes, not when only its attributes or text do. Its changes are told once a frame at
    // most, while the canvas follows them, and whenever it says it's done building.
    const observer = new view.MutationObserver((records) => {
      const now = isBuilding(doc)
      if (now !== building || (told === 0 && this.#events.following(id))) {
        const said = now !== building
        building = now
        if (!said) {
          told = requestAnimationFrame(() => {
            told = 0
            if (!stopped) this.#events.changed(id, building)
          })
        } else if (fitted && !building) {
          fit() // it's told once fitted
        } else {
          // Building itself again (a hot reload), in the window its design asks
          if (fitted) toBuild()
          else measure()
          this.#events.changed(id, building)
        }
      }
      if (!grows || !records.some((record) => record.type === 'childList')) return
      clearTimeout(timer)
      timer = setTimeout(measure, MEASURE_MS)
    })
    observer.observe(doc.documentElement, { childList: true, subtree: true, characterData: true, attributes: true })
    frame.stop = () => {
      stopped = true
      clearTimeout(timer)
      cancelAnimationFrame(told)
      observer.disconnect()
      doc.fonts?.removeEventListener('loadingdone', measure)
      view.removeEventListener('pagehide', toBuild)
    }
  }

  /** Says how tall a page measured, with the width it's laid out at and whether its fonts have come. */
  #report(frame: Frame, doc: Document, height: number): void {
    const root = doc.documentElement
    if (root === null) return
    this.#events.measured(frame.design.id, {
      // Its window's width, from the page: the frame's would lay out the canvas too (Chrome)
      width: root.clientWidth,
      height,
      fonts: doc.fonts === undefined || doc.fonts.status === 'loaded',
    })
  }
}

/** Whether a design's page builds itself in a window taller than its frame starts, to be fitted once it's done (core/fit.ts). */
function builds(design: Design): boolean {
  return design.height === undefined && buildHeightOf(design) !== startHeightOf(design)
}

/**
 * Whether the browser gives a page it doesn't draw (content-visibility: hidden) a window of almost
 * nothing, as Firefox does: the page would lay itself out again at that size, its scripts would see
 * it, and it would be measured far too tall.
 */
function shrinksPagesUndrawn(): boolean {
  const box = element('div')
  box.style.cssText = 'position: absolute; left: -9999px; top: 0; width: 100px; height: 80px'
  const frame = element('iframe')
  frame.style.cssText = 'display: block; width: 100%; height: 100%; border: 0'
  box.append(frame)
  document.body.append(box)
  const shown = frame.contentWindow?.innerWidth
  box.style.setProperty('content-visibility', 'hidden')
  const shrinks = frame.contentWindow?.innerWidth !== shown
  box.remove()
  return shrinks
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className !== undefined) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

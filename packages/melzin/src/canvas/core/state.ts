// The canvas's state, and `update`, which every event goes through: a drag, a turn of the wheel, a
// page measured, the time passing. It returns the next state and changes nothing: the shell applies
// what the state says (see `overlay` here, and the layout) and tells the core when time has passed,
// at the moment `nextTick` asks for.

import {
  actualSize,
  boundsOf,
  clamp,
  fitView,
  GLIDE_MS,
  glideAt,
  pinchView,
  startPinch,
  toCanvas,
  toScreen,
  wheelView,
  zoomAt,
  zoomBy,
  zoomTo,
  type Pinch,
  type Wheel,
} from './camera.ts'
import { filtersOn, isShown, NO_FILTERS, showing, toggled, type FilterKind, type Filters } from './filters.ts'
import { builds } from './fit.ts'
import { gridOf, labels, NAME_SPACE, TITLE_SPACE, type Name, type Title } from './labels.ts'
import { heightOf, layout, readingOrder, type Layout } from './layout.ts'
import { steppedTo, type Direction } from './keys.ts'
import { linkedDesign } from './links.ts'
import { foldedNow, hiddenOn } from './list.ts'
import { keepPages, loadingPage, pageChanged, pageLoaded, pageRebuilding, pagesReloading, type Page } from './pages.ts'
import {
  argsEdited,
  cleared,
  logged,
  NO_EDITS,
  NO_LOG,
  panelView,
  sameArgs,
  withEditOver,
  withoutArg,
  withoutEdits,
  withTry,
  type EditedArgs,
  type Edits,
  type FrameEvent,
  type FrameLog,
  type Offers,
  type PanelView,
  type StoryArg,
} from './panel.ts'
import { isEdited, isPictured, keptPick, pagePoint, pickedOverlay, showsPage, withPicked, type PageElement, type Picked, type Picking } from './pick.ts'
import {
  designKey,
  isFresh,
  PICTURE_ZOOM,
  pictureAsk,
  pictureReadyAt,
  PICTURES_AT_ONCE,
  sameAsk,
  shownAt,
  TAKES_MS,
  type KeptPicture,
  type Picture,
  type PictureAsk,
  type Progress,
} from './pictures.ts'
import { found, searchText, searchWords } from './search.ts'
import { awayOf, distanceOf, inSight, isAway } from './sight.ts'
import type { Board, Design, Point, Rect, Size, View } from './types.ts'

/** The canvas has stopped moving once it's been still this long. */
export const SETTLE_MS = 200
/** Screen px a press can move and still be a click. */
export const DRAG_SLOP = 4
/** Two taps this close together are a double tap. */
export const DOUBLE_MS = 350
/** The most an image of a design waits for its page to load and build before it's drawn as it is. */
export const EXPORT_WAIT_MS = 15_000
/** Screen px: the buttons over a design that use it, copy and save it as an image, and open it on its own (see Overlay.actions). */
export const ACTIONS_SIZE: Size = { width: 108, height: 30 }

/** One pointer down on the canvas: a click, or a drag that pans. */
interface Press extends Point {
  pointer: number
  moved: boolean
  /** It can only pan: the middle button, or Space held. */
  pan: boolean
  touch: boolean
  /** The view when the drag started. */
  view: View
}

/** A glide from one view to another, started at `start`. */
interface Glide {
  from: View
  to: View
  start: number
}

/** A picture the canvas is making of a page: of its `load`th load, in a frame of a size, since `at`. */
export interface Picturing extends Size {
  load: number
  at: number
}

/** Who makes the pictures: a browser out of sight (the server's), the canvas itself, or not known yet. */
export type Maker = 'unknown' | 'server' | 'canvas'

export interface CanvasState {
  board: Board
  /** The board's designs, by id. */
  designs: ReadonlyMap<string, Design>
  /**
   * How tall the pages of the designs without a height are, by id: as they measured, or their picture
   * says, or until then as tall as they were last time (Board.heights).
   */
  heights: ReadonlyMap<string, number>
  /** The sizes and themes the filters hide: their designs aren't on the canvas. */
  filters: Filters
  /** The sections hidden from the canvas, by id: their designs aren't on it (see list.ts). */
  hidden: ReadonlySet<string>
  /** The sections folded in the list, by id; while a search runs, the ones folded since it started. */
  folded: ReadonlySet<string>
  searchFolded: ReadonlySet<string>
  /** What was typed in the search, as it was typed. */
  search: string
  /** The search's words (see search.ts), and the designs it doesn't find, which fade on the canvas. */
  query: readonly string[]
  unfound: ReadonlySet<string>
  /** What the search looks in for each design, by id. */
  searchTexts: ReadonlyMap<string, string>
  /** The board's designs in the order the canvas reads (see readingOrder). */
  order: readonly string[]
  /** Where the designs on the canvas go: those the filters show, outside hidden sections. */
  layout: Layout
  /** The designs whose pages are loaded or loading, by id (see pages.ts). */
  pages: ReadonlyMap<string, Page>
  /** Pages loaded so far: each load's number (see Page.load). */
  loads: number
  /**
   * Below PICTURE_ZOOM, designs show as pictures, but for those of an edited story. Zooming in, they
   * come back to life once the canvas stops, not on the way past.
   */
  zoomedOut: boolean
  /** The pictures the canvas shows: in the system's mode, at the screen's density. */
  ask: PictureAsk
  maker: Maker
  /** The picture each design shows, by id. */
  pictured: ReadonlyMap<string, Picture>
  /**
   * The pictures the server keeps up to date that the canvas is still decoding, by design key → their
   * image: their designs need neither a page nor a picture made meanwhile.
   */
  coming: ReadonlyMap<string, string>
  /** The designs no picture could be made of out of sight: their pages show instead. */
  failed: ReadonlySet<string>
  /** The pictures the canvas is making, by id. */
  picturing: ReadonlyMap<string, Picturing>
  /** The designs the canvas couldn't make a picture of: id → the load of its page it couldn't. */
  unpictured: ReadonlyMap<string, number>
  /** How far the pictures made out of sight have got. */
  progress: Progress
  /** The designs by their key for pictures (see pictures.ts): a key the server names. */
  keys: ReadonlyMap<string, readonly string[]>
  view: View
  /** The canvas's size on the screen. */
  screen: Size
  /** Moving, and until `settleAt`: the canvas is then one layer the browser slides and scales. */
  moving: boolean
  settleAt: number
  glide: Glide | null
  /**
   * What the first view fitted: 'all', or a design's id. Until the canvas is moved by hand, it's
   * fitted again when the designs' sizes change, as their pages are measured, and when the screen does.
   */
  autoFit: string | null
  /** The person prefers less motion: views change without gliding. */
  reducedMotion: boolean
  selected: string | null
  /** The element picked in the design selected, by a click inside it (see pick.ts). */
  picked: Picked | null
  /** A click asked for the element at a point of the selected design's page: the shell answers with `picked`. */
  picking: Picking | null
  /** What was picked before the last click that picked, and when that click was: a double click puts it back. */
  beforePick: { time: number; picked: Picked | null } | null
  hover: string | null
  /** The pointers down on the canvas, where they are. */
  pointers: ReadonlyMap<number, Point>
  press: Press | null
  pinch: Pinch | null
  /** The zoom when Safari's pinch gesture started. */
  gestureZoom: number
  /** The last tap, for a touch screen's double tap. */
  lastTap: { time: number; id: string | null }
  /** A screen without hover, like a phone's: the buttons over a design are the selected one's. */
  hoverless: boolean
  /** The design an image is being made of, to copy or save it (see Exporting). */
  exporting: Exporting | null
  /**
   * The design in use: while its page shows, clicks and keys go to it rather than to the canvas (see
   * Overlay.live). It's the one selected, for as long as it is.
   */
  using: string | null
  /** What happened in each design's frame, as it said, by id (see panel.ts). */
  logs: ReadonlyMap<string, FrameLog>
  /** Each design's story's args, as its frame said them last, by id: null when it has none, as a page. */
  args: ReadonlyMap<string, readonly StoryArg[] | null>
  /** What each design's frame offers the panel beside them, as it said last, by id. */
  offers: ReadonlyMap<string, Offers>
  /** The edits to the stories' args, by story (a design's ref): every frame of the story shows them. */
  edits: Edits
}

/**
 * An image being made of a design: its page loads first, whatever the zoom, and is drawn wherever it
 * is, until the image has been made. It's `ready` once the page has loaded, been drawn and built
 * itself, as for a picture, or EXPORT_WAIT_MS after it was asked for.
 */
export interface Exporting {
  id: string
  since: number
  ready: boolean
}

export type CanvasEvent =
  | { type: 'board'; board: Board; now: number }
  | { type: 'resize'; screen: Size; now: number }
  /** The canvas opens: on the view it had last time, or fitting everything. */
  | { type: 'open'; view: View | null; now: number }
  | ({ type: 'wheel'; now: number } & Wheel)
  | { type: 'pointerdown'; pointer: number; point: Point; pan: boolean; touch: boolean; now: number }
  /** `hover`: a mouse over the canvas, which hovers what's under it. */
  | { type: 'pointermove'; pointer: number; point: Point; hover: boolean; now: number }
  | { type: 'pointerup'; pointer: number; point: Point; cancel: boolean; now: number }
  | { type: 'pointerleave'; now: number }
  | { type: 'dblclick'; point: Point; now: number }
  /** Safari's pinch on a trackpad, which it sends as a gesture rather than as Ctrl and the wheel. */
  | { type: 'gesturestart'; now: number }
  | { type: 'gesturechange'; point: Point; scale: number; now: number }
  | { type: 'zoom'; factor: number; now: number }
  /** Zooms to `zoom` (1 is 100%) at the middle of the screen, as typed in the toolbar. */
  | { type: 'zoom-to'; zoom: number; now: number }
  | { type: 'actual-size'; now: number }
  /** Fits everything ('all') or a design, by its id. */
  | { type: 'fit'; target: string; now: number }
  | { type: 'select'; id: string | null; fit: boolean; now: number }
  /** Shows or hides the designs of a size or a theme; then everything is fitted. */
  | { type: 'filter'; kind: FilterKind; name: string; shown: boolean; now: number }
  /** Hides sections from the canvas, or shows them; when nothing on the canvas is in sight then, it fits everything. */
  | { type: 'hide'; ids: readonly string[]; hidden: boolean; now: number }
  /** Shows one section alone on the canvas, or every section again when it was. */
  | { type: 'solo'; id: string; now: number }
  /** Folds sections in the list, or unfolds them. */
  | { type: 'fold'; ids: readonly string[]; folded: boolean; now: number }
  /** What the search looks for (see search.ts). */
  | { type: 'search'; text: string; now: number }
  /** Goes to a design: shows it when a hidden section or the filters keep it off the canvas, selects it and fits it. */
  | { type: 'go'; id: string; now: number }
  /**
   * The address names a design (see links.ts): the canvas goes to it. `open`: it opens on it, fitted
   * at once rather than gliding there, and keeps fitting it as pages are measured. `kept`: the canvas
   * opened on the view of last time, as when it's back from the design's own page, and stays there
   * when the design shows in it.
   */
  | { type: 'link'; name: string; open: boolean; kept?: boolean; now: number }
  /** An arrow key: selects the design it goes to (see keys.ts) and fits it. */
  | { type: 'step'; direction: Direction; now: number }
  /** An image of a design is to be made (see Exporting), or has been: null. */
  | { type: 'export'; id: string | null; now: number }
  /**
   * The element the shell found in a design's page, at the point a click asked for (`picking`), or
   * again by its selector once the page has loaded or built itself again: null for none, or gone.
   */
  | { type: 'picked'; id: string; element: PageElement | null; now: number }
  /** Drops the element picked. */
  | { type: 'unpick'; now: number }
  /**
   * Uses a design: it's selected, and fitted first when its page doesn't show (zoomed out, or well off
   * screen), so its page takes clicks and keys. Null: stops using it.
   */
  | { type: 'use'; id: string | null; now: number }
  /**
   * What a design's frame said happened in it. `fresh`: all of it since its page loaded, which has just
   * happened, at `time` by the real clock (ms since 1970).
   */
  | { type: 'frame-events'; id: string; events: readonly FrameEvent[]; fresh: boolean; time: number; now: number }
  /** Empties a design's log. */
  | { type: 'clear-events'; id: string; now: number }
  /** What a design's frame says its story's args are now: null when it has none, as a page. */
  | { type: 'args'; id: string; args: readonly StoryArg[] | null; now: number }
  /** What a design's frame says its view takes, and what to try it with. */
  | { type: 'offers'; id: string; offers: Offers; now: number }
  /**
   * Edits one of a story's args (`ref`: a design's): every frame of the story shows the value. `args`: those that the
   * frame of the design selected says as it's edited, as its view may have changed some since it said them last.
   */
  | { type: 'edit'; ref: string; name: string; value: unknown; args?: readonly StoryArg[] | null; now: number }
  /** Leaves out one of the args of a design's story, in every frame of the story. */
  | { type: 'leave-out'; id: string; name: string; now: number }
  /** Tries a design's story with something its frame offers, by its name, in place of the story's edits; or no more, when its frames show it. */
  | { type: 'try'; id: string; label: string; now: number }
  /** Puts a story's args back as it sets them: those named, or every one (null). */
  | { type: 'reset-args'; ref: string; names: readonly string[] | null; now: number }
  /** Moves the canvas by screen px at once, as the list comes or goes beside it: what's on screen stays put. */
  | { type: 'pan'; dx: number; dy: number; now: number }
  /**
   * A page said its size: the width it's laid out at, its height, and whether its fonts have come.
   * Pages are measured once they load, once their fonts come and when their content changes.
   */
  | { type: 'measured'; id: string; width: number; height: number; fonts: boolean; now: number }
  /** A design's page has loaded in its frame. `building`: it says it's still building itself. */
  | { type: 'page-loaded'; id: string; building: boolean; now: number }
  /** A loaded page's content changed, or it said whether it's still building. */
  | { type: 'page-changed'; id: string; building: boolean; now: number }
  /** Pages load again, as files they used were saved (see pagesReloading). */
  | { type: 'reload'; ids: readonly string[]; now: number }
  /** The system's mode or the screen's density changed: the pictures shown are of another. */
  | { type: 'ask'; ask: PictureAsk; now: number }
  /** The server's answer to which pictures it keeps (`kept`, by design key), and whether it makes them. */
  | { type: 'pictures'; ask: PictureAsk; maker: 'server' | 'canvas'; kept: Readonly<Record<string, KeptPicture>>; progress: Progress; now: number }
  /** A picture the server keeps, ready to show (its image decoded), for the designs with this key. */
  | { type: 'picture'; ask: PictureAsk; key: string; picture: KeptPicture; now: number }
  /** None could be made out of sight of the designs with this key: their pages show instead. */
  | { type: 'picture-failed'; ask: PictureAsk; key: string; now: number }
  /** How far the pictures made out of sight have got; `maker`: no browser could make them after all. */
  | { type: 'progress'; progress: Progress; maker?: 'canvas'; now: number }
  /** Who makes the pictures, as the server said when asked for them. */
  | { type: 'maker'; maker: 'server' | 'canvas'; now: number }
  /** The canvas made a picture of a page (see `picturing`), ready to show. */
  | ({ type: 'picture-made'; id: string; ask: PictureAsk; url: string; now: number } & Picturing)
  /** The canvas couldn't make a picture of a page. */
  | { type: 'picture-not-made'; id: string; load: number; now: number }
  /** Time has passed: a glide goes on, and a canvas that has been still long enough settles. */
  | { type: 'tick'; now: number }

const EMPTY: Board = { title: '', sections: [], designs: [] }

export interface Options {
  /** The person prefers less motion. */
  reducedMotion?: boolean
  /** The pictures to show. Default: of the system's light mode, on a screen of normal density, with scrollbars that take room. */
  ask?: PictureAsk
  /** What the filters hide. Default: nothing. */
  filters?: Filters
  /** The sections hidden from the canvas, and those folded in the list, by id. Default: none. */
  hidden?: Iterable<string>
  folded?: Iterable<string>
  /** The screen has no hover, like a phone's. */
  hoverless?: boolean
  /** The edits to the stories' args, kept for the tab (see panel.ts). Default: none. */
  edits?: Edits
}

export function initialState(
  screen: Size,
  { reducedMotion = false, ask = pictureAsk(false, 1, 15), filters = NO_FILTERS, hidden = [], folded = [], hoverless = false, edits = new Map() }: Options = {},
): CanvasState {
  return {
    board: EMPTY,
    designs: new Map(),
    heights: new Map(),
    filters,
    hidden: new Set(hidden),
    folded: new Set(folded),
    searchFolded: new Set(),
    search: '',
    query: [],
    unfound: new Set(),
    searchTexts: new Map(),
    order: [],
    layout: layout(EMPTY, new Map()),
    pages: new Map(),
    loads: 0,
    zoomedOut: false,
    ask,
    maker: 'unknown',
    pictured: new Map(),
    coming: new Map(),
    failed: new Set(),
    picturing: new Map(),
    unpictured: new Map(),
    progress: { done: 0, total: 0 },
    keys: new Map(),
    view: { x: 0, y: 0, z: 1 },
    screen,
    moving: false,
    settleAt: 0,
    glide: null,
    autoFit: null,
    reducedMotion,
    selected: null,
    picked: null,
    picking: null,
    beforePick: null,
    hover: null,
    pointers: new Map(),
    press: null,
    pinch: null,
    gestureZoom: 1,
    lastTap: { time: 0, id: null },
    hoverless,
    exporting: null,
    using: null,
    logs: new Map(),
    args: new Map(),
    offers: new Map(),
    edits,
  }
}

export function update(state: CanvasState, event: CanvasEvent): CanvasState {
  // A pick lasts while its design is selected, and so does using it, whatever event changed the selection
  const next = keptUse(keptPick(step(state, event)))
  // Zoomed out, the panel needs the page of the design selected, and a story's edits show in its pages
  const needsPages = next.zoomedOut && (next.selected !== state.selected || next.edits !== state.edits)
  return refresh(needsPages ? withPages(next, event.now) : next, event.now)
}

/** The design in use, only while it's selected. */
function keptUse(state: CanvasState): CanvasState {
  return state.using !== null && state.using !== state.selected ? { ...state, using: null } : state
}

function step(state: CanvasState, event: CanvasEvent): CanvasState {
  const { now } = event
  switch (event.type) {
    case 'board':
      return withPages(withBoard(state, event.board, now), now)
    case 'resize':
      return withPages(refit({ ...state, screen: event.screen }, now), now)
    case 'open':
      if (event.view !== null) return moved(state, event.view, now)
      return refit({ ...state, autoFit: 'all' }, now)
    case 'wheel': {
      const next = moved({ ...state, autoFit: null, glide: null }, wheelView(state.view, event, state.screen), now)
      // The canvas moved under the pointer: what's under it now
      return next.pointers.size === 0 ? { ...next, hover: hit(next, event) } : next
    }
    case 'pointerdown': {
      const pointers = new Map(state.pointers).set(event.pointer, event.point)
      const next = { ...state, pointers, autoFit: null }
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()] as [Point, Point]
        return { ...next, glide: null, press: null, pinch: startPinch(state.view, a, b) }
      }
      if (pointers.size > 2) return next
      const { x, y } = event.point
      return { ...next, press: { pointer: event.pointer, x, y, moved: false, pan: event.pan, touch: event.touch, view: state.view } }
    }
    case 'pointermove':
      return pointerMoved(state, event.pointer, event.point, event.hover, now)
    case 'pointerup':
      return pointerUp(state, event.pointer, event.point, event.cancel, now)
    case 'pointerleave':
      return state.pointers.size === 0 && state.hover !== null ? { ...state, hover: null } : state
    case 'dblclick': {
      const id = hit(state, event.point)
      return id === null ? state : select({ ...undoPick(state, now), autoFit: null }, id, true, now)
    }
    case 'gesturestart':
      return { ...state, gestureZoom: state.view.z }
    case 'gesturechange':
      return moved({ ...state, autoFit: null, glide: null }, zoomAt(state.view, event.point, state.gestureZoom * event.scale), now)
    case 'zoom':
      return glideTo({ ...state, autoFit: null }, zoomBy(state.view, state.screen, event.factor), now)
    case 'zoom-to':
      return glideTo({ ...state, autoFit: null }, zoomTo(state.view, state.screen, event.zoom), now)
    case 'actual-size': {
      const rect = state.selected === null ? undefined : state.layout.designs.get(state.selected)
      return glideTo({ ...state, autoFit: null }, actualSize(state.view, state.screen, NAME_SPACE, rect), now)
    }
    case 'fit': {
      const view = fitOf(state, event.target)
      return view === null ? state : glideTo({ ...state, autoFit: null }, view, now)
    }
    case 'select':
      return select({ ...state, autoFit: event.fit ? null : state.autoFit }, event.id, event.fit, now)
    case 'filter':
      return withPages(filtered(state, toggled(state.filters, state.board, event.kind, event.name, event.shown), now), now)
    case 'hide': {
      const hidden = new Set(state.hidden)
      for (const id of event.ids) {
        if (event.hidden) hidden.add(id)
        else hidden.delete(id)
      }
      return withPages(withHidden(state, hidden, true, now), now)
    }
    case 'solo': {
      const ids = state.board.sections.map((section) => section.id)
      if (!ids.includes(event.id)) return state
      const alone = !state.hidden.has(event.id) && ids.every((id) => id === event.id || state.hidden.has(id))
      return withPages(withHidden(state, new Set(alone ? [] : ids.filter((id) => id !== event.id)), true, now), now)
    }
    case 'fold': {
      const searching = state.query.length > 0
      const before = foldedNow(state)
      const after = new Set(before)
      for (const id of event.ids) {
        if (event.folded) after.add(id)
        else after.delete(id)
      }
      if (sameSet(before, after)) return state
      return searching ? { ...state, searchFolded: after } : { ...state, folded: after }
    }
    case 'search': {
      if (event.text === state.search) return state
      const query = searchWords(event.text)
      // The same words find the same designs
      if (query.length === state.query.length && query.every((word, index) => word === state.query[index])) return { ...state, search: event.text }
      // A new search opens the folded sections, to show what it finds
      return {
        ...state,
        search: event.text,
        query,
        unfound: unfoundBy(state.searchTexts, query),
        searchFolded: state.query.length === 0 ? new Set() : state.searchFolded,
      }
    }
    case 'go':
      return withPages(goTo(state, event.id, true, now), now)
    case 'link': {
      const id = linkedDesign(state, event.name)
      if (id === null) return state
      const shown = goTo(state, id, false, now)
      const rect = shown.layout.designs.get(id)
      if (event.open && event.kept === true && rect !== undefined && !isAway(rect, shown.view, shown.screen)) return withPages(shown, now)
      const went = select(shown, id, true, now)
      return withPages(event.open ? refit({ ...went, glide: null, autoFit: id }, now) : went, now)
    }
    case 'step': {
      const id = steppedTo(state, event.direction)
      return id === null ? state : withPages(select({ ...state, autoFit: null }, id, true, now), now)
    }
    case 'export':
      if (event.id === null) return state.exporting === null ? state : withPages({ ...state, exporting: null }, now)
      if (!state.layout.designs.has(event.id)) return state
      return withPages({ ...state, exporting: { id: event.id, since: now, ready: false } }, now)
    case 'picked':
      return withPicked(state, event.id, event.element)
    case 'unpick':
      return state.picked === null && state.picking === null ? state : { ...state, picked: null, picking: null }
    case 'use': {
      if (event.id === null) return state.using === null ? state : { ...state, using: null }
      const rect = state.layout.designs.get(event.id)
      if (rect === undefined) return state
      // Its page shows, to be used: zoomed out, or well off screen, it's fitted first
      const fit = state.zoomedOut || isAway(rect, state.view, state.screen)
      const selected = select({ ...state, autoFit: fit ? null : state.autoFit }, event.id, fit, now)
      return withPages({ ...selected, using: event.id }, now)
    }
    case 'frame-events': {
      if (!state.designs.has(event.id)) return state
      const log = state.logs.get(event.id) ?? NO_LOG
      const next = logged(log, event.events, event.fresh, event.time)
      return next === log ? state : { ...state, logs: new Map(state.logs).set(event.id, next) }
    }
    case 'clear-events': {
      const log = state.logs.get(event.id)
      if (log === undefined || log.entries.length === 0) return state
      return { ...state, logs: new Map(state.logs).set(event.id, cleared(log)) }
    }
    case 'args':
      if (!state.designs.has(event.id) || (state.args.has(event.id) && sameArgs(state.args.get(event.id), event.args))) return state
      return { ...state, args: new Map(state.args).set(event.id, event.args) }
    case 'offers':
      return state.designs.has(event.id) ? { ...state, offers: new Map(state.offers).set(event.id, event.offers) } : state
    case 'leave-out': {
      const ref = state.designs.get(event.id)?.ref
      const arg = state.args.get(event.id)?.find(({ name }) => name === event.name)
      return ref === undefined || arg === undefined ? state : edited(state, ref, withoutArg(state.edits, ref, arg), { [event.name]: undefined })
    }
    case 'try': {
      const ref = state.designs.get(event.id)?.ref
      const one = state.offers.get(event.id)?.tries.find(({ label }) => label === event.label)
      if (ref === undefined || one === undefined) return state
      const edits = withTry(state.edits, ref, one)
      return edited(state, ref, edits, edits.get(ref)?.args ?? {})
    }
    case 'edit': {
      const { ref, name } = event
      const id = selectedOf(state, ref)
      const was = id === null ? undefined : state.args.get(id)
      const edits = withEditOver(state.edits, ref, name, event.value, was, event.args ?? was)
      const said = id === null || event.args == null ? state : { ...state, args: new Map(state.args).set(id, event.args) }
      return edited(said, ref, edits, { [name]: edits.get(ref)?.args[name] })
    }
    case 'reset-args': {
      const edits = withoutEdits(state.edits, event.ref, event.names)
      return edits === state.edits ? state : { ...state, edits }
    }
    case 'pan':
      // While it fits what it fitted, the canvas fits it again in its new size instead
      if (state.autoFit !== null || (event.dx === 0 && event.dy === 0)) return state
      return withPages(moved({ ...state, glide: null }, { ...state.view, x: state.view.x + event.dx, y: state.view.y + event.dy }, now), now)
    case 'measured':
      return withPages(measured(state, event.id, event.width, event.height, event.fonts, now), now)
    case 'page-loaded': {
      const load = state.loads + 1
      const pages = pageLoaded(state.pages, event.id, load, event.building, now)
      return pages === state.pages ? state : withPages({ ...state, pages, loads: load }, now)
    }
    case 'page-changed': {
      const page = state.pages.get(event.id)
      if (page?.loaded && !page.building && event.building) {
        const load = state.loads + 1
        return withPages({ ...state, pages: pageRebuilding(state.pages, event.id, load, now), loads: load }, now)
      }
      const pages = pageChanged(state.pages, event.id, event.building, now)
      return pages === state.pages ? state : { ...state, pages }
    }
    case 'reload': {
      const pages = pagesReloading(state.pages, event.ids)
      return pages === state.pages ? state : withPages({ ...state, pages }, now)
    }
    case 'ask':
      return sameAsk(event.ask, state.ask) ? state : withPages({ ...state, ask: event.ask, coming: new Map() }, now)
    case 'pictures':
      return sameAsk(event.ask, state.ask) ? withPages(listed(state, event.maker, event.kept, event.progress), now) : state
    case 'picture':
      return sameAsk(event.ask, state.ask) ? withPages(pictureKept(state, event.key, event.picture, now), now) : state
    case 'picture-failed': {
      const ids = state.keys.get(event.key) ?? []
      if (!sameAsk(event.ask, state.ask) || ids.every((id) => state.failed.has(id))) return state
      return withPages({ ...state, failed: new Set([...state.failed, ...ids]) }, now)
    }
    case 'progress': {
      const next = { ...state, progress: event.progress }
      return event.maker === 'canvas' && state.maker !== 'canvas' ? withPages({ ...next, maker: 'canvas' }, now) : next
    }
    case 'maker':
      return event.maker === state.maker ? state : withPages({ ...state, maker: event.maker }, now)
    case 'picture-made':
      return withPages(pictureMade(state, event), now)
    case 'picture-not-made': {
      if (!state.picturing.has(event.id)) return state
      const picturing = new Map(state.picturing)
      picturing.delete(event.id)
      const unpictured = state.pages.get(event.id)?.load === event.load ? new Map(state.unpictured).set(event.id, event.load) : state.unpictured
      return { ...state, picturing, unpictured }
    }
    case 'tick':
      return tick(state, now)
  }
}

/**
 * When the core wants to hear the time again: 'frame' for the next animation frame (a glide goes
 * on), a time to wake at (the canvas settles, a page has been drawn long enough to show, a page is
 * ready to be pictured), or null when nothing is waiting.
 */
export function nextTick(state: CanvasState): 'frame' | number | null {
  if (state.glide !== null) return 'frame'
  let at = state.moving ? state.settleAt : Infinity
  for (const page of state.pages.values()) {
    const shown = shownAt(page)
    if (shown !== null && !page.shown) at = Math.min(at, shown)
  }
  if (makesPictures(state)) for (const candidate of toPicture(state)) at = Math.min(at, candidate.at)
  if (state.exporting !== null && !state.exporting.ready) at = Math.min(at, exportReadyAt(state, state.exporting))
  return at === Infinity ? null : at
}

/** The design under a point of the screen: its frame, or its name just above it. */
export function hit(state: CanvasState, point: Point): string | null {
  const { x, y } = toCanvas(state.view, point)
  const named = new Set(labels(state.board, state.layout, state.view, state.screen).names.map((name) => name.id))
  const designs = state.board.designs
  for (let index = designs.length - 1; index >= 0; index--) {
    const id = designs[index]!.id
    const place = state.layout.designs.get(id)
    if (place === undefined) continue
    const top = place.y - (named.has(id) ? NAME_SPACE / state.view.z : 0)
    if (x >= place.x && x <= place.x + place.width && y >= top && y <= place.y + place.height) return id
  }
  return null
}

/** What the canvas draws over its designs, in screen px, and how the layer of designs is placed. */
export interface Overlay {
  /** The CSS transform of the layer of designs. */
  transform: string
  /** The canvas moves: the layer of designs is one the browser slides and scales. */
  moving: boolean
  /** A drag pans the canvas. */
  panning: boolean
  grid: { size: number; x: number; y: number }
  /** The zoom, in percent. */
  zoom: number
  titles: Title[]
  /** The designs' names; the one selected says whether it's in use. */
  names: (Name & { mark?: 'selected' | 'hover'; using?: boolean })[]
  /** The outlines of the design under the pointer and of the one selected. */
  hover: Rect | null
  selection: Rect | null
  /** The design selected is in use: its outline glows. */
  using: boolean
  /**
   * The design whose page takes clicks and keys rather than the canvas: the one in use, while its page
   * shows. Null for none.
   */
  live: string | null
  /** The selected design's size, under it. */
  size: (Point & { text: string }) | null
  /** The element picked in it, while its page shows, and its selector, shown above it. */
  picked: (Rect & { name: string }) | null
  /** The designs well off screen, which aren't drawn. */
  away: ReadonlySet<string>
  /** The designs the search doesn't find, which fade. */
  dimmed: ReadonlySet<string>
  /**
   * The buttons that copy and save a design as an image, and open it on its own, ACTIONS_SIZE big:
   * over the top right corner of the design under the pointer (on a screen without hover, of the one
   * selected). They go above it, its name making room, or when there's no room there, inside its top,
   * else below it.
   */
  actions: (Point & { id: string; below: boolean; busy: boolean }) | null
}

export function overlay(state: CanvasState): Overlay {
  const { view } = state
  const { titles, names } = labels(state.board, state.layout, view, state.screen)
  const outline = (id: string | null) => {
    const place = id === null ? undefined : state.layout.designs.get(id)
    return place === undefined ? null : toScreen(view, place)
  }
  const selection = outline(state.selected)
  const actions = actionsOf(state)
  const away = awayOf(state.layout, view, state.screen)
  if (state.exporting !== null) away.delete(state.exporting.id) // drawn, for its image
  return {
    transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`,
    moving: state.moving,
    panning: state.press?.moved === true,
    grid: gridOf(view),
    zoom: Math.round(view.z * 100),
    titles,
    names: names.map((name) => {
      // Where the buttons cover the end of its name, the name makes room
      const covered = actions !== null && actions.id === name.id && actions.y < name.y + NAME_SPACE && actions.y + ACTIONS_SIZE.height > name.y
      const width = covered ? Math.max(0, Math.min(name.width, actions.x - name.x - 8)) : name.width
      const shown = width === name.width ? name : { ...name, width }
      if (name.id === state.selected) return { ...shown, mark: 'selected' as const, ...(name.id === state.using ? { using: true } : {}) }
      return name.id === state.hover ? { ...shown, mark: 'hover' as const } : shown
    }),
    hover: state.hover === state.selected ? null : outline(state.hover),
    selection,
    using: selection !== null && state.using !== null,
    live: liveOf(state),
    size:
      selection === null || state.selected === null
        ? null
        : { x: selection.x + selection.width / 2, y: selection.y + selection.height + 8, text: sizeText(state, state.selected) },
    // While the page is used, what's picked in it moves, and it's found again once the use stops
    picked: state.using === null ? pickedOverlay(state) : null,
    away,
    dimmed: state.unfound,
    actions,
  }
}

/** The design the buttons that use, copy, save and open are over: the one under the pointer, else on a screen without hover the one selected. */
export function actionsFor(state: CanvasState): string | null {
  return state.hover ?? (state.hoverless ? state.selected : null)
}

/** The design whose page takes clicks and keys (see Overlay.live): the one in use, while its page shows. */
export function liveOf(state: CanvasState): string | null {
  return state.using !== null && showsPage(state, state.using) ? state.using : null
}

/** The design selected, whose args the panel shows, when it's of this story. */
function selectedOf(state: CanvasState, ref: string): string | null {
  return state.selected !== null && state.designs.get(state.selected)?.ref === ref ? state.selected : null
}

/** The canvas with these edits, and the args of the design selected as `made` has them, when it's of this story. */
function edited(state: CanvasState, ref: string, edits: Edits, made: EditedArgs): CanvasState {
  if (edits === state.edits) return state
  const id = selectedOf(state, ref)
  const args = id === null ? null : state.args.get(id)
  return { ...state, edits, ...(id === null || args == null ? {} : { args: new Map(state.args).set(id, argsEdited(args, made)) }) }
}

/** What the panel shows of the design selected; `timeText` says a time (ms since 1970) as the panel shows it. */
export function panelOf(state: CanvasState, timeText: (time: number) => string): PanelView {
  const design = state.selected === null ? undefined : state.designs.get(state.selected)
  if (design === undefined) return panelView({ design: null, section: '', using: false, log: NO_LOG, args: undefined, edits: NO_EDITS }, timeText)
  return panelView(
    {
      design,
      section: state.board.sections.find((section) => section.id === design.section)?.name ?? '',
      using: state.using === design.id,
      log: state.logs.get(design.id) ?? NO_LOG,
      args: state.args.get(design.id),
      offers: state.offers.get(design.id),
      edits: (design.ref === undefined ? undefined : state.edits.get(design.ref)) ?? NO_EDITS,
    },
    timeText,
  )
}

/** Where the buttons over a design go (see Overlay.actions), or null when there's no design for them. */
function actionsOf(state: CanvasState): Overlay['actions'] {
  const id = actionsFor(state)
  const place = id === null || state.press?.moved === true ? undefined : state.layout.designs.get(id)
  if (id === null || place === undefined) return null
  const box = toScreen(state.view, place)
  const { width, height } = ACTIONS_SIZE
  const x = clamp(box.x + box.width - width, 6, state.screen.width - width - 6)
  let y = box.y - height - 4
  let below = false
  if (y < 6) {
    y = Math.max(6, box.y + 6)
    if (y + height > box.y + box.height - 6) {
      y = box.y + box.height + 4
      below = true
    }
  }
  return { id, x, y, below, busy: state.exporting !== null }
}

/** What a design's frame shows: its page, its picture over it, or its picture instead of it. */
export interface FrameLook {
  /** The address of its picture, or null while it has none. */
  picture: string | null
  /** Its picture shows: zoomed out, or until its page has loaded and been drawn a moment. */
  pictureShown: boolean
  /** Its page is drawn. When it isn't, a page loaded in it stays, out of sight. */
  pageDrawn: boolean
}

/** What each design's frame shows, by id: the designs on the canvas, as the filters hide the others. */
export function framesOf(state: CanvasState): ReadonlyMap<string, FrameLook> {
  const looks = new Map<string, FrameLook>()
  for (const id of state.layout.designs.keys()) {
    const picture = state.pictured.get(id)
    looks.set(id, { picture: picture?.url ?? null, pictureShown: picture !== undefined && !showsPage(state, id), pageDrawn: drawsPage(state, id) })
  }
  return looks
}

/**
 * The pictures to ask the server for, by design key, nearest the middle of the screen first: of the
 * designs on the canvas without a picture of their pages as they are, but for those none could be
 * made of.
 */
export function wantedPictures(state: CanvasState): string[] {
  const wanted = [...state.layout.designs]
    .filter(([id]) => !state.failed.has(id) && !freshOf(state, id) && !comingOf(state, id))
    .map(([id, rect]) => ({ key: designKey(state.designs.get(id)!), distance: distanceOf(rect, state.view, state.screen) }))
    .sort((a, b) => a.distance - b.distance)
  return [...new Set(wanted.map((design) => design.key))]
}

/**
 * Whether the core wants to hear each change of a page's content, not only when it says it's done
 * building: the canvas makes the pictures, and this page's is still to make.
 */
export function followsPage(state: CanvasState, id: string): boolean {
  return state.maker === 'canvas' && state.pages.has(id) && !freshOf(state, id) && !comingOf(state, id)
}

/** Whether the canvas has pictures to make, now or once their pages are ready. */
export function picturesToMake(state: CanvasState): boolean {
  return state.picturing.size > 0 || (state.maker === 'canvas' && toPicture(state).length > 0)
}

function sizeText(state: CanvasState, id: string): string {
  const place = state.layout.designs.get(id)
  return place === undefined ? '' : `${place.width} × ${place.height}`
}

/**
 * The view changed: the canvas is moving, and settles SETTLE_MS after the last change. Zoomed out
 * past PICTURE_ZOOM, designs show as pictures at once; zoomed back in, only once it settles.
 */
function moved(state: CanvasState, view: View, now: number): CanvasState {
  return { ...state, view, moving: true, settleAt: now + SETTLE_MS, zoomedOut: state.zoomedOut || view.z < PICTURE_ZOOM }
}

/** Glides to a view, or jumps there when the person prefers less motion. */
function glideTo(state: CanvasState, to: View, now: number): CanvasState {
  if (state.reducedMotion) return moved({ ...state, glide: null }, to, now)
  return { ...state, glide: { from: state.view, to, start: now } }
}

function tick(state: CanvasState, now: number): CanvasState {
  let next = state
  if (next.glide !== null) {
    const t = (now - next.glide.start) / GLIDE_MS
    next = moved(next, glideAt(next.glide.from, next.glide.to, next.screen, t), now)
    if (t >= 1) next = { ...next, glide: null }
  }
  if (next.moving && now >= next.settleAt) next = withPages({ ...next, moving: false, zoomedOut: next.view.z < PICTURE_ZOOM }, now)
  return next
}

/**
 * Once the canvas has stopped: the pages the canvas needs load, nearest the middle of the screen
 * first, and the ones not needed unload, but for the KEEP_PAGES seen last. The pages of the designs
 * the filters hide unload.
 */
function withPages(state: CanvasState, now: number): CanvasState {
  // The page of the design an image is being made of loads now, even while the canvas moves
  const exporting = state.exporting?.id
  if (exporting !== undefined && !state.pages.has(exporting)) return withPages({ ...state, pages: new Map(state.pages).set(exporting, loadingPage(now)) }, now)
  if (state.moving || state.glide !== null) return state
  const { view, screen } = state
  const needed = [...state.layout.designs]
    .filter(([id, rect]) => needsPage(state, id, rect))
    .map(([id, rect]) => ({ id, distance: distanceOf(rect, view, screen) }))
    .sort((a, b) => a.distance - b.distance)
    .map((design) => design.id)
  const pages = keepPages(state.pages, needed, (id) => state.layout.designs.has(id), now)
  return pages === state.pages ? state : { ...state, pages }
}

/**
 * Whether a design needs its page loaded: on or near the screen zoomed in; zoomed out, when its page is
 * to show, or the canvas makes the pictures and its own is out of date. The panel shows the args of the
 * one selected, which its page says.
 */
function needsPage(state: CanvasState, id: string, rect: Rect): boolean {
  if (id === state.exporting?.id) return true
  if (isAway(rect, state.view, state.screen)) return false
  if (!isPictured(state, id) || (id === state.selected && state.designs.get(id)?.ref !== undefined)) return true
  return state.maker === 'canvas' && !freshOf(state, id) && !comingOf(state, id)
}

/** Whether a design's picture shows its page as it is now (see isFresh). */
function freshOf(state: CanvasState, id: string): boolean {
  const rect = state.layout.designs.get(id)
  return rect !== undefined && isFresh(state.pictured.get(id), rect, state.ask, state.pages.get(id))
}

/** Whether an up-to-date picture of a design is on its way: kept by the server, its image decoding. */
function comingOf(state: CanvasState, id: string): boolean {
  const design = state.designs.get(id)
  return design !== undefined && state.coming.has(designKey(design))
}

/**
 * Whether a design's page is drawn: zoomed in; zoomed out, when it's to show rather than a picture, or
 * the canvas makes the pictures and its own is out of date. Otherwise its picture shows instead, and its
 * page, if it's loaded, isn't drawn.
 */
function drawsPage(state: CanvasState, id: string): boolean {
  if (!state.pages.has(id)) return false
  if (!isPictured(state, id) || id === state.exporting?.id) return true
  return state.maker === 'canvas' && !freshOf(state, id) && !comingOf(state, id)
}

/** Whether the canvas makes the pictures, and can make one more now. */
function makesPictures(state: CanvasState): boolean {
  return state.maker === 'canvas' && !state.moving && state.picturing.size < PICTURES_AT_ONCE
}

/**
 * After every event: since when each page is drawn and whether it shows yet, and the pictures the
 * canvas starts making, nearest the middle of the screen first.
 */
function refresh(state: CanvasState, now: number): CanvasState {
  let pages: Map<string, Page> | null = null
  for (const [id, page] of state.pages) {
    const rect = state.layout.designs.get(id)
    const drawn = rect !== undefined && (id === state.exporting?.id || !isAway(rect, state.view, state.screen)) && drawsPage(state, id)
    let next = page
    if (drawn !== (page.drawnSince !== null)) next = { ...next, drawnSince: drawn ? now : null }
    const at = shownAt(next)
    const shown = at !== null && now >= at
    if (shown !== next.shown) next = { ...next, shown }
    if (next !== page) (pages ??= new Map(state.pages)).set(id, next)
  }
  let next = pages === null ? state : { ...state, pages }
  const { exporting } = next
  if (exporting !== null && !next.layout.designs.has(exporting.id)) next = { ...next, exporting: null } // gone from the canvas
  else if (exporting !== null && !exporting.ready && now >= exportReadyAt(next, exporting)) next = { ...next, exporting: { ...exporting, ready: true } }
  if (!makesPictures(next)) return next
  const ready = toPicture(next)
    .filter((candidate) => candidate.at <= now)
    .sort((a, b) => a.distance - b.distance)
  if (ready.length === 0) return next
  const picturing = new Map(next.picturing)
  for (const { id, load, rect } of ready) {
    if (picturing.size >= PICTURES_AT_ONCE) break
    picturing.set(id, { load, width: rect.width, height: rect.height, at: now })
  }
  return { ...next, picturing }
}

/**
 * The pages the canvas could make a picture of, once each is ready (`at`): loaded and drawn, with no
 * picture of it as it is, being made, or that couldn't be made of this load of it. Not of an edited
 * story: the server keeps it for the story as it is. One that hasn't changed since its last picture, which
 * is out of date, may not have a save yet: it's ready again TAKES_MS after that one.
 */
function toPicture(state: CanvasState): { id: string; load: number; rect: Rect; at: number; distance: number }[] {
  const found = []
  for (const [id, page] of state.pages) {
    if (state.picturing.has(id) || state.unpictured.get(id) === page.load || comingOf(state, id) || isEdited(state, id)) continue
    const ready = pictureReadyAt(page)
    const rect = state.layout.designs.get(id)
    if (ready === null || rect === undefined || freshOf(state, id)) continue
    const at = page.changedAt < page.picturedAt ? Math.max(ready, page.picturedAt + TAKES_MS) : ready
    found.push({ id, load: page.load, rect, at, distance: distanceOf(rect, state.view, state.screen) })
  }
  return found
}

/**
 * The server's list of the pictures it keeps: a design shows its picture once its image has
 * decoded (a `picture` event), and until then one up to date is on its way; one it already shows is
 * up to date or not as the server says, and one the server doesn't keep any more is out of date,
 * unless the canvas made it. One the canvas made of a page no longer loaded is out of date when the
 * server's of it is: the canvas sent it to the server, which knows when the files it used change.
 */
function listed(state: CanvasState, maker: 'server' | 'canvas', kept: Readonly<Record<string, KeptPicture>>, progress: Progress): CanvasState {
  let pictured: Map<string, Picture> | null = null
  const coming = new Map<string, string>()
  for (const [key, ids] of state.keys) {
    const found = Object.hasOwn(kept, key) ? kept[key] : undefined
    if (found?.fresh && ids.some((id) => state.layout.designs.has(id) && state.pictured.get(id)?.url !== found.url)) coming.set(key, found.url)
    for (const id of ids) {
      const picture = state.pictured.get(id)
      if (picture === undefined) continue
      let fresh = picture.fresh
      if (found !== undefined && found.url === picture.url) fresh = found.fresh
      else if (found !== undefined && !found.fresh && picture.load !== undefined && !state.pages.has(id)) fresh = false
      else if (found === undefined && picture.load === undefined) fresh = false
      if (fresh !== picture.fresh) (pictured ??= new Map(state.pictured)).set(id, { ...picture, fresh })
    }
  }
  return { ...state, maker, progress, coming, ...(pictured === null ? {} : { pictured }) }
}

/**
 * A picture the server keeps shows for the designs with its key. Its height is a design's until its
 * page is drawn, for a design that grows with its page: one that isn't drawn can't be fitted.
 */
function pictureKept(state: CanvasState, key: string, kept: KeptPicture, now: number): CanvasState {
  const ids = state.keys.get(key) ?? []
  if (ids.length === 0) return state
  const coming = state.coming.has(key) ? new Map([...state.coming].filter(([other]) => other !== key)) : state.coming
  const pictured = new Map(state.pictured)
  const failed = new Set(state.failed)
  let heights: Map<string, number> | null = null
  for (const id of ids) {
    const design = state.designs.get(id)!
    let height = heightOf(design, heights ?? state.heights)
    if (design.height === undefined && state.pages.get(id)?.drawnSince == null && kept.height > 0 && kept.height !== height) {
      height = kept.height
      ;(heights ??= new Map(state.heights)).set(id, height)
    }
    const previous = state.pictured.get(id)
    if (previous?.url === kept.url && previous.fresh === kept.fresh) continue
    pictured.set(id, { url: kept.url, width: design.width, height: kept.height || height, ...state.ask, fresh: kept.fresh })
    failed.delete(id)
  }
  const next = { ...state, pictured, coming, failed }
  return heights === null ? next : refit({ ...next, heights, layout: placed(state.board, heights, state.filters, state.hidden) }, now)
}

/**
 * The canvas's picture of a page: shown, if it's still of the page as it is, at its size, in the
 * mode, scale and scrollbars shown.
 */
function pictureMade(state: CanvasState, made: Extract<CanvasEvent, { type: 'picture-made' }>): CanvasState {
  const taking = state.picturing.get(made.id)
  if (taking === undefined || taking.load !== made.load) return state
  const picturing = new Map(state.picturing)
  picturing.delete(made.id)
  const page = state.pages.get(made.id)
  const rect = state.layout.designs.get(made.id)
  const current =
    !isEdited(state, made.id) &&
    page?.load === made.load &&
    rect !== undefined &&
    rect.width === made.width &&
    rect.height === made.height &&
    sameAsk(made.ask, state.ask)
  if (!current) return { ...state, picturing }
  const failed = new Set(state.failed)
  failed.delete(made.id)
  const picture: Picture = { url: made.url, width: made.width, height: made.height, ...state.ask, fresh: true, load: made.load }
  const pages = new Map(state.pages).set(made.id, { ...page, picturedAt: taking.at })
  return { ...state, picturing, failed, pages, pictured: new Map(state.pictured).set(made.id, picture) }
}

/** When an image being made can be drawn: once its page could be pictured, or EXPORT_WAIT_MS after it was asked for. */
function exportReadyAt(state: CanvasState, exporting: Exporting): number {
  const page = state.pages.get(exporting.id)
  const at = page === undefined ? null : pictureReadyAt(page)
  return Math.min(at ?? Number.POSITIVE_INFINITY, exporting.since + EXPORT_WAIT_MS)
}

/** The view that fits 'all' (every design on the canvas) or a design, or null when there's nothing to fit. */
function fitOf(state: CanvasState, target: string): View | null {
  if (target === 'all') {
    const bounds = boundsOf(state.layout.designs.values())
    return bounds === null ? null : fitView(bounds, state.screen, TITLE_SPACE)
  }
  const place = state.layout.designs.get(target)
  return place === undefined ? null : fitView(place, state.screen, NAME_SPACE)
}

/** Fits what the first view fitted again, while the canvas hasn't been moved by hand. */
function refit(state: CanvasState, now: number): CanvasState {
  if (state.autoFit === null) return state
  const view = fitOf(state, state.autoFit)
  if (view === null || (view.x === state.view.x && view.y === state.view.y && view.z === state.view.z)) return state
  return moved({ ...state, glide: null }, view, now)
}

function select(state: CanvasState, id: string | null, fit: boolean, now: number): CanvasState {
  const selected = id !== null && state.layout.designs.has(id) ? id : null
  const next = selected === state.selected ? state : { ...state, selected }
  if (selected === null || !fit) return next
  const view = fitOf(next, selected)
  return view === null ? next : glideTo(next, view, now)
}

function pointerMoved(state: CanvasState, pointer: number, point: Point, hover: boolean, now: number): CanvasState {
  let next = state
  if (state.pointers.has(pointer)) next = { ...next, pointers: new Map(state.pointers).set(pointer, point) }
  if (next.pinch !== null) {
    if (next.pointers.size < 2) return next
    const [a, b] = [...next.pointers.values()] as [Point, Point]
    return moved(next, pinchView(next.pinch, a, b), now)
  }
  const press = next.press
  if (press !== null && press.pointer === pointer) {
    if (!press.moved) {
      if (Math.hypot(point.x - press.x, point.y - press.y) <= DRAG_SLOP) return next
      // The drag starts here, from wherever a glide has got to.
      return { ...next, glide: null, hover: null, press: { ...press, moved: true, view: next.view, x: point.x, y: point.y } }
    }
    return moved(next, { ...press.view, x: press.view.x + point.x - press.x, y: press.view.y + point.y - press.y }, now)
  }
  if (!hover || next.pointers.size > 0) return next
  const id = hit(next, point)
  return id === next.hover ? next : { ...next, hover: id }
}

function pointerUp(state: CanvasState, pointer: number, point: Point, cancel: boolean, now: number): CanvasState {
  if (!state.pointers.has(pointer)) return state
  const pointers = new Map(state.pointers)
  pointers.delete(pointer)
  const next = { ...state, pointers }
  if (next.pinch !== null) return pointers.size === 0 ? { ...next, pinch: null } : next
  const press = next.press
  if (press === null || press.pointer !== pointer) return next
  const released = { ...next, press: null }
  if (press.moved || press.pan || cancel) return released
  const id = hit(released, point)
  // In use, a click outside the design stops using it, and does nothing else: it's still selected
  if (released.using !== null && id !== released.using) return { ...released, using: null }
  if (press.touch && id !== null && id === released.lastTap.id && now - released.lastTap.time < DOUBLE_MS) {
    return select(undoPick({ ...released, lastTap: { time: 0, id: null } }, now), id, true, now)
  }
  const tapped = { ...released, lastTap: { time: now, id } }
  // A click inside the design selected, while its page shows, picks the element under the pointer
  const at = id !== null && id === released.selected ? pagePoint(tapped, id, point) : null
  if (id === null || at === null) return select(tapped, id, false, now)
  // The clicks of a double click both pick: what was picked before them is kept, for it to put back
  const before = tapped.beforePick !== null && now - tapped.beforePick.time < DOUBLE_MS ? tapped.beforePick.picked : tapped.picked
  return { ...tapped, picking: { id, point: at }, beforePick: { time: now, picked: before } }
}

/**
 * A double click, or a double tap, fits a design rather than picks: what its clicks picked goes back
 * to what was picked before them, if that was in the design selected.
 */
function undoPick(state: CanvasState, now: number): CanvasState {
  const { beforePick } = state
  if (beforePick === null || now - beforePick.time > DOUBLE_MS * 2) return state
  const picked = beforePick.picked?.id === state.selected ? beforePick.picked : null
  return { ...state, picked, picking: null, beforePick: null }
}

function measured(state: CanvasState, id: string, width: number, height: number, fonts: boolean, now: number): CanvasState {
  const design = state.designs.get(id)
  // Laid out at another width (a frame the browser shrank while it wasn't drawn), a page would come
  // out too tall, and before its fonts come its text takes more lines: frames can't shrink back.
  if (design === undefined || design.height !== undefined || !fonts || width !== design.width) return state
  const measuredHeight = Math.ceil(height)
  if (measuredHeight <= 0 || measuredHeight === state.heights.get(id)) return state
  const heights = new Map(state.heights).set(id, measuredHeight)
  // As tall as it started, it stays where it is. It's noted for a design that a new board says the height
  // of last time of, which can't replace what it measured
  if (measuredHeight === heightOf(design, state.heights)) return builds(design) ? { ...state, heights } : state
  return refit({ ...state, heights, layout: placed(state.board, heights, state.filters, state.hidden) }, now)
}

function withBoard(state: CanvasState, board: Board, now: number): CanvasState {
  const designs = new Map(board.designs.map((design) => [design.id, design]))
  const filters = filtersOn(state.filters, board)
  // A design keeps its page's height while it has none of its own and keeps its width.
  const heights = new Map(
    [...state.heights].filter(([id]) => {
      const design = designs.get(id)
      return design !== undefined && design.height === undefined && design.width === state.designs.get(id)?.width
    }),
  )
  // One not measured yet is as tall as it was last time. That isn't how tall it starts (startHeight),
  // which is the least that its page is fitted to: it could then never come out shorter.
  for (const [id, height] of Object.entries(board.heights ?? {})) {
    const design = designs.get(id)
    if (design !== undefined && design.height === undefined && !heights.has(id)) heights.set(id, height)
  }
  const place = placed(board, heights, filters, state.hidden)
  const keep = (id: string | null) => (id !== null && place.designs.has(id) ? id : null)
  const sections = new Map(board.sections.map((section) => [section.id, section]))
  const searchTexts = new Map(board.designs.map((design) => [design.id, searchText(design, sections.get(design.section))]))
  // A design whose address changed loads its page again.
  const pages = new Map(state.pages)
  for (const [id, page] of pages) {
    const design = designs.get(id)
    if (design === undefined) pages.delete(id)
    else if (page.loaded && design.url !== state.designs.get(id)?.url) pages.set(id, { ...page, loaded: false, shown: false })
  }
  // Pictures are kept by a design's key: a design whose key changed (another address or size) has
  // other pictures, and the canvas asks for them.
  const keys = new Map<string, string[]>()
  for (const design of board.designs) {
    const key = designKey(design)
    const ids = keys.get(key)
    if (ids === undefined) keys.set(key, [design.id])
    else ids.push(design.id)
  }
  const sameKey = (id: string) => {
    const before = state.designs.get(id)
    const after = designs.get(id)
    return before !== undefined && after !== undefined && designKey(before) === designKey(after)
  }
  const pictured = new Map([...state.pictured].filter(([id]) => sameKey(id)))
  const coming = new Map([...state.coming].filter(([key]) => keys.has(key)))
  const failed = new Set([...state.failed].filter(sameKey))
  const picturing = new Map([...state.picturing].filter(([id]) => sameKey(id)))
  const unpictured = new Map([...state.unpictured].filter(([id]) => sameKey(id)))
  // What a design's frame said goes with it; the edits stay with their story, which may come back
  const logs = state.logs.size === 0 ? state.logs : new Map([...state.logs].filter(([id]) => designs.has(id)))
  const args = state.args.size === 0 ? state.args : new Map([...state.args].filter(([id]) => designs.has(id)))
  const offers = state.offers.size === 0 ? state.offers : new Map([...state.offers].filter(([id]) => designs.has(id)))
  return refit(
    {
      ...state,
      board,
      designs,
      heights,
      filters,
      searchTexts,
      unfound: unfoundBy(searchTexts, state.query),
      order: readingOrder(board),
      layout: place,
      pages,
      keys,
      pictured,
      coming,
      failed,
      picturing,
      unpictured,
      logs,
      args,
      offers,
      selected: keep(state.selected),
      hover: keep(state.hover),
    },
    now,
  )
}

/** Where the designs the filters show go, but for those of hidden sections. */
function placed(board: Board, heights: ReadonlyMap<string, number>, filters: Filters, hidden: ReadonlySet<string>): Layout {
  const off = hiddenOn(hidden, board)
  return layout(board, heights, (design) => isShown(filters, design) && !off.has(design.section))
}

/** The designs whose text doesn't have every word of the search: none when it has no words. */
function unfoundBy(texts: ReadonlyMap<string, string>, query: readonly string[]): ReadonlySet<string> {
  const unfound = new Set<string>()
  if (query.length > 0) for (const [id, text] of texts) if (!found(query, text)) unfound.add(id)
  return unfound
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id))
}

/**
 * Sections hidden or shown: their designs leave the canvas or come back, a design gone can't stay
 * selected or hovered, and when nothing on the canvas is in sight then, it glides to fit everything
 * (`reveal`).
 */
function withHidden(state: CanvasState, hidden: ReadonlySet<string>, reveal: boolean, now: number): CanvasState {
  if (sameSet(hidden, state.hidden)) return state
  const place = placed(state.board, state.heights, state.filters, hidden)
  const keep = (id: string | null) => (id !== null && place.designs.has(id) ? id : null)
  const next = refit({ ...state, hidden, layout: place, selected: keep(state.selected), hover: keep(state.hover), autoFit: state.autoFit === null ? null : 'all' }, now)
  if (!reveal || next.autoFit !== null || place.designs.size === 0 || inSight(place, next.view, next.screen)) return next
  const view = fitOf(next, 'all')
  return view === null ? next : glideTo(next, view, now)
}

/** Goes to a design: its section shown, its size and theme shown, and selected; `fit`: and fitted. */
function goTo(state: CanvasState, id: string, fit: boolean, now: number): CanvasState {
  const design = state.designs.get(id)
  if (design === undefined) return state
  let next: CanvasState = { ...state, autoFit: null }
  if (next.hidden.has(design.section)) next = withHidden(next, new Set([...next.hidden].filter((section) => section !== design.section)), false, now)
  const filters = showing(next.filters, design)
  if (filters !== next.filters) {
    const place = placed(next.board, next.heights, filters, next.hidden)
    next = { ...next, filters, layout: place, hover: next.hover !== null && place.designs.has(next.hover) ? next.hover : null }
  }
  return select(next, id, fit, now)
}

/**
 * The filters changed: the rows of what they hide close up, a design hidden can't stay selected or
 * hovered, and the canvas glides to fit everything it shows.
 */
function filtered(state: CanvasState, filters: Filters, now: number): CanvasState {
  if (filters === state.filters) return state
  const place = placed(state.board, state.heights, filters, state.hidden)
  const keep = (id: string | null) => (id !== null && place.designs.has(id) ? id : null)
  const next: CanvasState = { ...state, filters, layout: place, selected: keep(state.selected), hover: keep(state.hover), autoFit: state.autoFit === null ? null : 'all' }
  const view = fitOf(next, 'all')
  return view === null ? next : glideTo(next, view, now)
}

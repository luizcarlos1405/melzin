// The canvas's state, and `update`, which every event goes through: a drag, a turn of the wheel, a
// page measured, the time passing. It returns the next state and changes nothing: the shell applies
// what the state says (see `overlay` here, and the layout) and tells the core when time has passed,
// at the moment `nextTick` asks for.

import {
  actualSize,
  boundsOf,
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
  type Pinch,
  type Wheel,
} from './camera.ts'
import { gridOf, labels, NAME_SPACE, TITLE_SPACE, type Name, type Title } from './labels.ts'
import { heightOf, layout, type Layout } from './layout.ts'
import { keepPages, pageLoaded, type Page } from './pages.ts'
import { awayOf, distanceOf } from './sight.ts'
import type { Board, Design, Point, Rect, Size, View } from './types.ts'

/** The canvas has stopped moving once it's been still this long. */
export const SETTLE_MS = 200
/** Screen px a press can move and still be a click. */
export const DRAG_SLOP = 4
/** Two taps this close together are a double tap. */
export const DOUBLE_MS = 350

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

export interface CanvasState {
  board: Board
  /** The board's designs, by id. */
  designs: ReadonlyMap<string, Design>
  /** What the pages of the designs without a height measured, by id. */
  heights: ReadonlyMap<string, number>
  layout: Layout
  /** The designs whose pages are loaded or loading, by id (see pages.ts). */
  pages: ReadonlyMap<string, Page>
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
  hover: string | null
  /** The pointers down on the canvas, where they are. */
  pointers: ReadonlyMap<number, Point>
  press: Press | null
  pinch: Pinch | null
  /** The zoom when Safari's pinch gesture started. */
  gestureZoom: number
  /** The last tap, for a touch screen's double tap. */
  lastTap: { time: number; id: string | null }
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
  | { type: 'actual-size'; now: number }
  /** Fits everything ('all') or a design, by its id. */
  | { type: 'fit'; target: string; now: number }
  | { type: 'select'; id: string | null; fit: boolean; now: number }
  /**
   * A page said its size: the width it's laid out at, its height, and whether its fonts have come.
   * Pages are measured once they load, once their fonts come and when their content changes.
   */
  | { type: 'measured'; id: string; width: number; height: number; fonts: boolean; now: number }
  /** A design's page has loaded in its frame. */
  | { type: 'page-loaded'; id: string; now: number }
  /** Time has passed: a glide goes on, and a canvas that has been still long enough settles. */
  | { type: 'tick'; now: number }

const EMPTY: Board = { title: '', sections: [], designs: [] }

export function initialState(screen: Size, { reducedMotion = false }: { reducedMotion?: boolean } = {}): CanvasState {
  return {
    board: EMPTY,
    designs: new Map(),
    heights: new Map(),
    layout: layout(EMPTY, new Map()),
    pages: new Map(),
    view: { x: 0, y: 0, z: 1 },
    screen,
    moving: false,
    settleAt: 0,
    glide: null,
    autoFit: null,
    reducedMotion,
    selected: null,
    hover: null,
    pointers: new Map(),
    press: null,
    pinch: null,
    gestureZoom: 1,
    lastTap: { time: 0, id: null },
  }
}

export function update(state: CanvasState, event: CanvasEvent): CanvasState {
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
      return id === null ? state : select({ ...state, autoFit: null }, id, true, now)
    }
    case 'gesturestart':
      return { ...state, gestureZoom: state.view.z }
    case 'gesturechange':
      return moved({ ...state, autoFit: null, glide: null }, zoomAt(state.view, event.point, state.gestureZoom * event.scale), now)
    case 'zoom':
      return glideTo({ ...state, autoFit: null }, zoomBy(state.view, state.screen, event.factor), now)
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
    case 'measured':
      return withPages(measured(state, event.id, event.width, event.height, event.fonts, now), now)
    case 'page-loaded': {
      const pages = pageLoaded(state.pages, event.id)
      return pages === state.pages ? state : withPages({ ...state, pages }, now)
    }
    case 'tick':
      return tick(state, now)
  }
}

/**
 * When the core wants to hear the time again: 'frame' for the next animation frame (a glide goes
 * on), a time to wake at (the canvas settles), or null when nothing is waiting.
 */
export function nextTick(state: CanvasState): 'frame' | number | null {
  if (state.glide !== null) return 'frame'
  if (state.moving) return state.settleAt
  return null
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
  names: (Name & { mark?: 'selected' | 'hover' })[]
  /** The outlines of the design under the pointer and of the one selected. */
  hover: Rect | null
  selection: Rect | null
  /** The selected design's size, under it. */
  size: (Point & { text: string }) | null
  /** The designs well off screen, which aren't drawn. */
  away: ReadonlySet<string>
}

export function overlay(state: CanvasState): Overlay {
  const { view } = state
  const { titles, names } = labels(state.board, state.layout, view, state.screen)
  const outline = (id: string | null) => {
    const place = id === null ? undefined : state.layout.designs.get(id)
    return place === undefined ? null : toScreen(view, place)
  }
  const selection = outline(state.selected)
  return {
    transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`,
    moving: state.moving,
    panning: state.press?.moved === true,
    grid: gridOf(view),
    zoom: Math.round(view.z * 100),
    titles,
    names: names.map((name) =>
      name.id === state.selected ? { ...name, mark: 'selected' as const } : name.id === state.hover ? { ...name, mark: 'hover' as const } : name,
    ),
    hover: state.hover === state.selected ? null : outline(state.hover),
    selection,
    size:
      selection === null || state.selected === null
        ? null
        : { x: selection.x + selection.width / 2, y: selection.y + selection.height + 8, text: sizeText(state, state.selected) },
    away: awayOf(state.layout, view, state.screen),
  }
}

function sizeText(state: CanvasState, id: string): string {
  const place = state.layout.designs.get(id)
  return place === undefined ? '' : `${place.width} × ${place.height}`
}

/** The view changed: the canvas is moving, and settles SETTLE_MS after the last change. */
function moved(state: CanvasState, view: View, now: number): CanvasState {
  return { ...state, view, moving: true, settleAt: now + SETTLE_MS }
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
  if (next.moving && now >= next.settleAt) next = withPages({ ...next, moving: false }, now)
  return next
}

/**
 * Once the canvas has stopped: the pages of the designs on or near the screen load, nearest the
 * middle first, and the ones not needed unload, but for the KEEP_PAGES seen last.
 */
function withPages(state: CanvasState, now: number): CanvasState {
  if (state.moving) return state
  const { layout: placed, view, screen } = state
  const away = awayOf(placed, view, screen)
  const needed = [...placed.designs]
    .filter(([id]) => !away.has(id))
    .map(([id, rect]) => ({ id, distance: distanceOf(rect, view, screen) }))
    .sort((a, b) => a.distance - b.distance)
    .map((design) => design.id)
  const pages = keepPages(state.pages, needed, (id) => state.designs.has(id), now)
  return pages === state.pages ? state : { ...state, pages }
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
  const selected = id !== null && state.designs.has(id) ? id : null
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
  if (press.touch && id !== null && id === released.lastTap.id && now - released.lastTap.time < DOUBLE_MS) {
    return select({ ...released, lastTap: { time: 0, id: null } }, id, true, now)
  }
  return select({ ...released, lastTap: { time: now, id } }, id, false, now)
}

function measured(state: CanvasState, id: string, width: number, height: number, fonts: boolean, now: number): CanvasState {
  const design = state.designs.get(id)
  // Laid out at another width (a frame the browser shrank while it wasn't drawn), a page would come
  // out too tall, and before its fonts come its text takes more lines: frames can't shrink back.
  if (design === undefined || design.height !== undefined || !fonts || width !== design.width) return state
  const measuredHeight = Math.ceil(height)
  if (measuredHeight <= 0 || measuredHeight === heightOf(design, state.heights)) return state
  const heights = new Map(state.heights).set(id, measuredHeight)
  return refit({ ...state, heights, layout: layout(state.board, heights) }, now)
}

function withBoard(state: CanvasState, board: Board, now: number): CanvasState {
  const designs = new Map(board.designs.map((design) => [design.id, design]))
  // A design keeps its page's height while it has none of its own and keeps its width.
  const heights = new Map(
    [...state.heights].filter(([id]) => {
      const design = designs.get(id)
      return design !== undefined && design.height === undefined && design.width === state.designs.get(id)?.width
    }),
  )
  const keep = (id: string | null) => (id !== null && designs.has(id) ? id : null)
  // A design whose address changed loads its page again.
  const pages = new Map(state.pages)
  for (const [id, page] of pages) {
    const design = designs.get(id)
    if (design === undefined) pages.delete(id)
    else if (page.loaded && design.url !== state.designs.get(id)?.url) pages.set(id, { ...page, loaded: false })
  }
  return refit(
    { ...state, board, designs, heights, layout: layout(board, heights), pages, selected: keep(state.selected), hover: keep(state.hover) },
    now,
  )
}

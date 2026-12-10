// Where the canvas looks: panning, zooming at a point, fitting a box on the screen, and gliding from
// one view to another. Screen points are in CSS px from the canvas's top left corner.

import type { Point, Rect, Size, View } from './types.ts'

export const MIN_ZOOM = 0.02
export const MAX_ZOOM = 8
/** Fitting one small design stops at 200%. */
export const MAX_FIT_ZOOM = 2
/** What + and − zoom by, from the keys and the toolbar. */
export const ZOOM_STEP = 1.5
/** Screen px around what a fit shows. */
export const MARGIN = 40
/** Screen px kept clear at the bottom for the toolbar. */
export const TOOLBAR_SPACE = 64
/** How long a glide takes. */
export const GLIDE_MS = 260

export const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/** The canvas point under a point of the screen. */
export function toCanvas(view: View, point: Point): Point {
  return { x: (point.x - view.x) / view.z, y: (point.y - view.y) / view.z }
}

/** Where a box of the canvas shows on the screen. */
export function toScreen(view: View, rect: Rect): Rect {
  return { x: view.x + rect.x * view.z, y: view.y + rect.y * view.z, width: rect.width * view.z, height: rect.height * view.z }
}

/** The view at zoom `z`, with the canvas point under `at` (a point of the screen) kept in place. */
export function zoomAt(view: View, at: Point, z: number): View {
  const zoom = clamp(z, MIN_ZOOM, MAX_ZOOM)
  return { x: at.x - ((at.x - view.x) * zoom) / view.z, y: at.y - ((at.y - view.y) * zoom) / view.z, z: zoom }
}

/** The view at zoom `z`, at the middle of the screen. */
export function zoomTo(view: View, screen: Size, z: number): View {
  return zoomAt(view, { x: screen.width / 2, y: screen.height / 2 }, z)
}

/** The view zoomed by `factor` at the middle of the screen. */
export function zoomBy(view: View, screen: Size, factor: number): View {
  return zoomTo(view, screen, view.z * factor)
}

/** The view that shows `rect` whole and centred, with `top` screen px free above it for its names. */
export function fitView(rect: Rect, screen: Size, top: number): View {
  const width = Math.max(1, screen.width - 2 * MARGIN)
  const height = Math.max(1, screen.height - 2 * MARGIN - top - TOOLBAR_SPACE)
  const z = clamp(Math.min(width / Math.max(1, rect.width), height / Math.max(1, rect.height)), MIN_ZOOM, MAX_FIT_ZOOM)
  return { z, x: MARGIN + (width - rect.width * z) / 2 - rect.x * z, y: MARGIN + top + (height - rect.height * z) / 2 - rect.y * z }
}

/**
 * 100%: `rect` (a design) centred on the screen, below `top` screen px for its name, or its top
 * first when it's taller than the screen. Without one, the middle of the screen.
 */
export function actualSize(view: View, screen: Size, top: number, rect?: Rect): View {
  if (rect === undefined) return zoomBy(view, screen, 1 / view.z)
  const room = screen.height - TOOLBAR_SPACE - top - 2 * MARGIN
  const y = rect.height <= room ? MARGIN + top + (room - rect.height) / 2 - rect.y : MARGIN + top - rect.y
  return { z: 1, x: (screen.width - rect.width) / 2 - rect.x, y }
}

/**
 * Where a glide from `from` to `to` is at `t`, from 0 to 1: the canvas point under the middle of the
 * screen moves along a straight line, easing out, and the zoom changes in proportion.
 */
export function glideAt(from: View, to: View, screen: Size, t: number): View {
  const cx = screen.width / 2
  const cy = screen.height / 2
  const a = { x: (cx - from.x) / from.z, y: (cy - from.y) / from.z }
  const b = { x: (cx - to.x) / to.z, y: (cy - to.y) / to.z }
  const eased = 1 - (1 - clamp(t, 0, 1)) ** 3
  const z = from.z * (to.z / from.z) ** eased
  return { x: cx - (a.x + (b.x - a.x) * eased) * z, y: cy - (a.y + (b.y - a.y) * eased) * z, z }
}

/** A turn of the wheel, a scroll of a trackpad, or a pinch on one (which browsers send with Ctrl). */
export interface Wheel extends Point {
  dx: number
  dy: number
  /** How the deltas are counted, as WheelEvent.deltaMode says: pixels, lines or pages. */
  mode: 0 | 1 | 2
  /** Ctrl or ⌘ held, or a trackpad's pinch: it zooms. */
  zoom: boolean
  /** Shift held: a mouse's wheel moves sideways. */
  shift: boolean
}

/** The view after a wheel event at a point of the screen: it zooms there with Ctrl, else it moves. */
export function wheelView(view: View, wheel: Wheel, screen: Size): View {
  let { dx, dy } = wheel
  if (wheel.mode === 1) {
    dx *= 16
    dy *= 16
  } else if (wheel.mode === 2) {
    dx *= screen.width
    dy *= screen.height
  }
  // Pinches come as Ctrl and small deltas; a mouse wheel's notch is held to one gentle step.
  if (wheel.zoom) return zoomAt(view, wheel, view.z * Math.exp(-clamp(dy, -50, 50) / 100))
  if (wheel.shift && dx === 0) {
    dx = dy
    dy = 0
  }
  return { ...view, x: view.x - dx, y: view.y - dy }
}

/** Two fingers down: how far apart they started, the point between them, and the view then. */
export interface Pinch {
  distance: number
  middle: Point
  view: View
}

export function startPinch(view: View, a: Point, b: Point): Pinch {
  return { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, view }
}

/** The view as two fingers move: the canvas point under where they started follows the point between them. */
export function pinchView(pinch: Pinch, a: Point, b: Point): View {
  const z = clamp((pinch.view.z * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.distance, MIN_ZOOM, MAX_ZOOM)
  const cx = (pinch.middle.x - pinch.view.x) / pinch.view.z
  const cy = (pinch.middle.y - pinch.view.y) / pinch.view.z
  return { x: (a.x + b.x) / 2 - cx * z, y: (a.y + b.y) / 2 - cy * z, z }
}

/** The box around boxes, or null for none. */
export function boundsOf(rects: Iterable<Rect>): Rect | null {
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const rect of rects) {
    left = Math.min(left, rect.x)
    top = Math.min(top, rect.y)
    right = Math.max(right, rect.x + rect.width)
    bottom = Math.max(bottom, rect.y + rect.height)
  }
  return left === Infinity ? null : { x: left, y: top, width: right - left, height: bottom - top }
}

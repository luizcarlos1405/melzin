// The canvas in the browser: the imperative shell around the core (../core). Every event goes through
// the core's `update`, which returns the next state; the stage then writes what changed, and the core
// is told the time again when it asks (`nextTick`): on the next frame while it glides, at a moment
// to settle once it has stopped.

import { MAX_ZOOM, MIN_ZOOM } from '../core/camera.ts'
import { initialState, nextTick, overlay, update, type CanvasEvent, type CanvasState } from '../core/state.ts'
import type { Board, View } from '../core/types.ts'
import { BOARD_PATH } from '../paths.ts'
import { wire } from './input.ts'
import { Stage } from './stage.ts'

/** The view is saved once it has stopped changing this long. */
const SAVE_MS = 300

const byId = (id: string): HTMLElement => {
  const element = document.getElementById(id)
  if (element === null) throw new Error(`The canvas's page has no #${id}`)
  return element
}

async function start(): Promise<void> {
  const viewport = byId('viewport')
  const notice = byId('notice')
  let board: Board
  try {
    const response = await fetch(BOARD_PATH, { cache: 'no-store' })
    if (!response.ok) throw new Error(`${BOARD_PATH} answered ${response.status}`)
    board = (await response.json()) as Board
  } catch (error) {
    notice.textContent = `The designs couldn't load: ${error instanceof Error ? error.message : String(error)}. Is Melzin still running?`
    notice.hidden = false
    return
  }
  document.title = board.title === '' ? 'Melzin' : `${board.title} · Melzin`

  let state: CanvasState = initialState(
    { width: viewport.clientWidth, height: viewport.clientHeight },
    { reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches },
  )
  const stage = new Stage(
    {
      viewport,
      world: byId('world'),
      labels: byId('labels'),
      hover: byId('hover'),
      selection: byId('selection'),
      size: byId('size'),
      zoom: byId('zoom'),
    },
    {
      measured: (id, measure) => dispatch({ type: 'measured', id, ...measure, now: performance.now() }),
      loaded: (id) => dispatch({ type: 'page-loaded', id, now: performance.now() }),
    },
  )
  const storeKey = `melzin:${board.title}:view`

  let frame = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  const tick = () => dispatch({ type: 'tick', now: performance.now() })

  function dispatch(event: CanvasEvent): void {
    const before = state
    state = update(state, event)
    if (state !== before) render(before, state)
    schedule()
  }

  function render(before: CanvasState, after: CanvasState): void {
    if (after.board !== before.board) stage.sync(after.board)
    if (after.layout !== before.layout || after.board !== before.board) stage.place(after.layout)
    if (after.pages !== before.pages || after.board !== before.board) stage.pages(after.pages)
    if (
      after.view !== before.view ||
      after.layout !== before.layout ||
      after.screen !== before.screen ||
      after.hover !== before.hover ||
      after.selected !== before.selected ||
      after.moving !== before.moving ||
      after.board !== before.board ||
      (after.press?.moved ?? false) !== (before.press?.moved ?? false)
    ) {
      stage.paint(overlay(after))
    }
    if (after.view !== before.view) {
      clearTimeout(saveTimer)
      saveTimer = setTimeout(() => writeStore(storeKey, after.view), SAVE_MS)
    }
  }

  /** Tells the core the time when it asks: on the next frame, or at the moment it gave. */
  function schedule(): void {
    const next = nextTick(state)
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    if (next === 'frame') frame = requestAnimationFrame(tick)
    else if (next !== null) timer = setTimeout(tick, Math.max(0, next - performance.now()))
  }

  // Before the first paint, so the stage starts from what the core says rather than from nothing.
  // The canvas opens on its view before the designs come, so no page loads for a view it won't show.
  stage.paint(overlay(state))
  dispatch({ type: 'open', view: savedView(readStore(storeKey)), now: performance.now() })
  dispatch({ type: 'board', board, now: performance.now() })
  wire(
    { viewport, zoomIn: byId('zoom-in'), zoomOut: byId('zoom-out'), zoom: byId('zoom'), fitAll: byId('fit-all') },
    dispatch,
  )
}

/** A view saved last time, if it's one. */
function savedView(value: unknown): View | null {
  if (value === null || typeof value !== 'object') return null
  const { x, y, z } = value as Partial<View>
  if (![x, y, z].every((number) => typeof number === 'number' && Number.isFinite(number)) || z! <= 0) return null
  return { x: x!, y: y!, z: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z!)) }
}

// The browser's storage can be off, or full: the canvas then just doesn't remember.
function readStore(key: string): unknown {
  try {
    const value = localStorage.getItem(key)
    return value === null ? null : JSON.parse(value)
  } catch {
    return null
  }
}

function writeStore(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // not remembered
  }
}

void start()

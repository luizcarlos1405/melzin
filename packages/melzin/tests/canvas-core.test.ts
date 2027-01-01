// The canvas's core: where it looks, where designs go, what it draws over them, and how events change
// its state. All of it pure, so tested without a browser.

import { describe, expect, test } from 'bun:test'
import {
  boundsOf,
  fitView,
  glideAt,
  MARGIN,
  MAX_FIT_ZOOM,
  MAX_ZOOM,
  MIN_ZOOM,
  pinchView,
  startPinch,
  toCanvas,
  toScreen,
  TOOLBAR_SPACE,
  wheelView,
  zoomAt,
} from '../src/canvas/core/camera.ts'
import { filterMenuOf, filtersOn, isShown, keptFilters, NO_FILTERS, optionsOf, toggled } from '../src/canvas/core/filters.ts'
import { FIT_PASSES, buildHeightOf, fitStep, sameBoxes, startHeightOf, type Opened } from '../src/canvas/core/fit.ts'
import { gridOf, labels, NAME_SPACE, TITLE_FONT, TITLE_MIN, TITLE_SPACE } from '../src/canvas/core/labels.ts'
import { FRAME_GAP, layout, readingOrder, ROW_GAP, SECTION_GAP, START_HEIGHT } from '../src/canvas/core/layout.ts'
import { commandOf, steppedTo } from '../src/canvas/core/keys.ts'
import { linkedDesign, linkFilters, linkOf } from '../src/canvas/core/links.ts'
import { firstFound, listOf, listShownAtStart, LOADING_LIST, NARROW } from '../src/canvas/core/list.ts'
import { KEEP_PAGES, keepPages, LOADING_AT_ONCE, loadingPage, pageLoaded, type Page } from '../src/canvas/core/pages.ts'
import {
  designKey,
  designKeyOf,
  DRAWN_MS,
  fileChanged,
  isFresh,
  LOAD_MS,
  PICTURE_ZOOM,
  pictureAsk,
  pictureClip,
  pictureKey,
  pictureParams,
  PICTURES_AT_ONCE,
  QUIET_MS,
  TAKES_MS,
  type Picture,
} from '../src/canvas/core/pictures.ts'
import { searchWords } from '../src/canvas/core/search.ts'
import { picturesNote, typedZoom } from '../src/canvas/core/toolbar.ts'
import { AWAY_MARGIN, distanceOf, inSight, isAway } from '../src/canvas/core/sight.ts'
import {
  ACTIONS_SIZE,
  DOUBLE_MS,
  EXPORT_WAIT_MS,
  followsPage,
  framesOf,
  hit,
  initialState,
  nextTick,
  overlay,
  SETTLE_MS,
  update,
  wantedPictures,
  type CanvasEvent,
  type CanvasState,
} from '../src/canvas/core/state.ts'
import type { Board, Design } from '../src/canvas/core/types.ts'

const design = (id: string, section: string, width: number, more: Partial<Design> = {}): Design => ({ id, url: `/${id}.html`, name: id, section, width, ...more })

/** Two sections like htmlboard's: three screens of fixed sizes, then a page that grows. */
const BOARD: Board = {
  title: 'Project',
  sections: [
    { id: 'screens', name: 'Screens' },
    { id: 'kit', name: 'Kit' },
  ],
  designs: [
    design('home', 'screens', 1280, { height: 820 }),
    design('about', 'screens', 1280, { height: 820 }),
    design('phone', 'screens', 390, { height: 844 }),
    design('overview', 'kit', 780),
  ],
}

const SCREEN = { width: 1400, height: 900 }

/** Runs events through `update` from a state, each at its time. */
function run(state: CanvasState, ...events: CanvasEvent[]): CanvasState {
  return events.reduce(update, state)
}

const opened = (board: Board = BOARD, screen = SCREEN) =>
  run(initialState(screen), { type: 'board', board, now: 0 }, { type: 'open', view: null, now: 0 }, { type: 'tick', now: SETTLE_MS })

describe('camera', () => {
  test('zooming at a point keeps the canvas point under it, within the zoom limits', () => {
    const view = { x: 100, y: 50, z: 1 }
    const at = { x: 400, y: 300 }
    const zoomed = zoomAt(view, at, 2.5)
    expect(toCanvas(zoomed, at)).toEqual(toCanvas(view, at))
    expect(zoomAt(view, at, 100).z).toBe(MAX_ZOOM)
    expect(zoomAt(view, at, 0).z).toBe(MIN_ZOOM)
  })

  test('a fit centres the box below room for its names, and stops at 200% for small ones', () => {
    const view = fitView({ x: 0, y: 0, width: 2000, height: 1000 }, SCREEN, TITLE_SPACE)
    const width = SCREEN.width - 2 * MARGIN
    const height = SCREEN.height - 2 * MARGIN - TITLE_SPACE - TOOLBAR_SPACE
    expect(view.z).toBeCloseTo(Math.min(width / 2000, height / 1000))
    expect(view.x + 1000 * view.z).toBeCloseTo(SCREEN.width / 2)
    expect(view.y).toBeCloseTo(MARGIN + TITLE_SPACE + (height - 1000 * view.z) / 2)
    expect(fitView({ x: 0, y: 0, width: 100, height: 50 }, SCREEN, 0).z).toBe(MAX_FIT_ZOOM)
  })

  test('a glide starts where it was and ends where it goes', () => {
    const from = { x: 0, y: 0, z: 1 }
    const to = { x: -500, y: 200, z: 4 }
    expect(glideAt(from, to, SCREEN, 0)).toEqual(from)
    const end = glideAt(from, to, SCREEN, 1)
    expect(end.x).toBeCloseTo(to.x)
    expect(end.y).toBeCloseTo(to.y)
    expect(end.z).toBeCloseTo(to.z)
    // Halfway in time, more than halfway in zoom: it eases out
    expect(glideAt(from, to, SCREEN, 0.5).z).toBeGreaterThan(2)
  })

  test('the wheel moves the canvas, sideways with Shift, and zooms with Ctrl, a notch at a time', () => {
    const view = { x: 0, y: 0, z: 1 }
    const wheel = { x: 700, y: 450, dx: 0, dy: 3, mode: 1 as const, zoom: false, shift: false }
    expect(wheelView(view, wheel, SCREEN)).toEqual({ x: 0, y: -48, z: 1 }) // lines of 16 px
    expect(wheelView(view, { ...wheel, mode: 0, dy: 40, shift: true }, SCREEN)).toEqual({ x: -40, y: 0, z: 1 })
    expect(wheelView(view, { ...wheel, mode: 2, dy: 1 }, SCREEN).y).toBe(-SCREEN.height)
    const pinch = wheelView(view, { ...wheel, mode: 0, dy: -10, zoom: true }, SCREEN)
    expect(pinch.z).toBeCloseTo(Math.exp(0.1))
    expect(toCanvas(pinch, wheel)).toEqual(toCanvas(view, wheel))
    // A mouse's notch (100 px) zooms as much as a pinch of 50
    expect(wheelView(view, { ...wheel, mode: 0, dy: 100, zoom: true }, SCREEN).z).toBeCloseTo(Math.exp(-0.5))
  })

  test('two fingers zoom about the point between them, which follows them', () => {
    const view = { x: 0, y: 0, z: 1 }
    const pinch = startPinch(view, { x: 100, y: 100 }, { x: 300, y: 100 })
    const after = pinchView(pinch, { x: 50, y: 100 }, { x: 450, y: 100 })
    expect(after.z).toBe(2)
    expect(toCanvas(after, { x: 250, y: 100 })).toEqual(toCanvas(view, { x: 200, y: 100 }))
  })

  test('bounds of boxes, and of none', () => {
    expect(boundsOf([{ x: 10, y: 20, width: 5, height: 5 }, { x: -5, y: 0, width: 10, height: 100 }])).toEqual({ x: -5, y: 0, width: 20, height: 100 })
    expect(boundsOf([])).toBeNull()
  })
})

describe('layout', () => {
  test("sections go down, their designs left to right: htmlboard's layout", () => {
    const placed = layout(BOARD, new Map())
    expect(placed.designs.get('home')).toEqual({ x: 0, y: 0, width: 1280, height: 820 })
    expect(placed.designs.get('about')).toEqual({ x: 1280 + FRAME_GAP, y: 0, width: 1280, height: 820 })
    expect(placed.designs.get('phone')).toEqual({ x: 2 * (1280 + FRAME_GAP), y: 0, width: 390, height: 844 })
    // The tallest design of a section sets where the next one starts
    expect(placed.designs.get('overview')).toEqual({ x: 0, y: 844 + SECTION_GAP, width: 780, height: START_HEIGHT })
    expect(placed.sections.get('screens')).toEqual({ x: 0, y: 0, width: 2 * (1280 + FRAME_GAP) + 390, height: 844 })
  })

  test("a design's height: its own, else its page's, else how tall it starts", () => {
    const board: Board = { ...BOARD, designs: [...BOARD.designs, design('piece', 'kit', 480, { startHeight: 100 })] }
    const placed = layout(board, new Map([['overview', 947]]))
    expect(placed.designs.get('overview')!.height).toBe(947)
    expect(placed.designs.get('piece')!.height).toBe(100)
  })

  test('designs left out close up, and a section left empty takes no room', () => {
    const placed = layout(BOARD, new Map(), (shown) => shown.id !== 'about' && shown.section !== 'screens')
    expect([...placed.designs.keys()]).toEqual(['overview'])
    expect(placed.sections.has('screens')).toBe(false)
    expect(placed.designs.get('overview')).toEqual({ x: 0, y: 0, width: 780, height: START_HEIGHT })
    const closed = layout(BOARD, new Map(), (shown) => shown.id !== 'about')
    expect(closed.designs.get('phone')!.x).toBe(1280 + FRAME_GAP)
  })

  test('designs in the order the canvas reads: sections down, their rows down, each row left to right', () => {
    const story = (id: string, row: string) => design(`${id}:${row}`, 'stories', 390, { row, column: id })
    const board: Board = {
      title: 'Read',
      sections: [
        { id: 'stories', name: 'Stories', rows: [{ id: 'light' }, { id: 'dark' }] },
        { id: 'kit', name: 'Kit' },
      ],
      // Not in that order: a row it doesn't list, and a section that comes later. Columns go in the
      // order they first come: a's, then b's, whatever the row.
      designs: [design('overview', 'kit', 780), story('a', 'dark'), story('b', 'light'), story('a', 'light'), story('c', 'sepia'), story('b', 'dark')],
    }
    expect(readingOrder(board)).toEqual(['a:light', 'b:light', 'a:dark', 'b:dark', 'c:sepia', 'overview'])
  })

  test("rows line their columns up, and a design a row doesn't have leaves its place empty", () => {
    const board: Board = {
      title: '',
      sections: [{ id: 'poll', name: 'Poll', rows: [{ id: 'mobile' }, { id: 'desktop' }] }],
      designs: [
        design('a-desktop', 'poll', 1280, { row: 'desktop', column: 'a', height: 800 }),
        design('b-desktop', 'poll', 1280, { row: 'desktop', column: 'b', height: 700 }),
        design('a-mobile', 'poll', 390, { row: 'mobile', column: 'a', height: 844 }),
        // b skips mobile; c has it
        design('c-mobile', 'poll', 390, { row: 'mobile', column: 'c', height: 844 }),
        design('c-desktop', 'poll', 1280, { row: 'desktop', column: 'c', height: 800 }),
      ],
    }
    const placed = layout(board, new Map())
    // Rows in the section's order, whatever order the designs come in
    expect(placed.rows.get('poll')!.map((row) => [row.id, row.y])).toEqual([
      ['mobile', 0],
      ['desktop', 844 + ROW_GAP],
    ])
    expect(placed.designs.get('a-mobile')).toMatchObject({ x: 0, y: 0 })
    // b's place in the mobile row is empty, as wide as the row's designs
    expect(placed.designs.get('c-mobile')).toMatchObject({ x: 2 * (390 + FRAME_GAP), y: 0 })
    expect(placed.designs.get('c-desktop')).toMatchObject({ x: 2 * (1280 + FRAME_GAP), y: 844 + ROW_GAP })
    expect(placed.sections.get('poll')!.height).toBe(844 + ROW_GAP + 800)
  })
})

describe('fitting a frame', () => {
  test('a story builds itself in a window as tall as its size, while its frame starts short', () => {
    const heights = (design: Pick<Design, 'height' | 'startHeight' | 'buildHeight'>) => [startHeightOf(design), buildHeightOf(design)]
    expect(heights({})).toEqual([START_HEIGHT, START_HEIGHT])
    expect(heights({ buildHeight: 844 })).toEqual([START_HEIGHT, 844])
    // A frame that starts taller, as it was last measured, builds in that
    expect(heights({ startHeight: 1200, buildHeight: 844 })).toEqual([1200, 1200])
    // A design with a height of its own: that, always
    expect(heights({ height: 800, buildHeight: 844 })).toEqual([800, 800])
  })

  test('boxes are where they were within a px: the same boxes, in the same order', () => {
    const box = { x: 24, y: 100, width: 168, height: 40 }
    expect(sameBoxes([], [])).toBe(true)
    expect(sameBoxes([box], [{ ...box, y: 100.6 }])).toBe(true)
    for (const moved of [{ ...box, y: 101 }, { ...box, x: 23 }, { ...box, width: 167 }, { ...box, height: 41.5 }]) expect(sameBoxes([box], [moved])).toBe(false)
    expect(sameBoxes([box], [])).toBe(false)
    expect(sameBoxes([box, { ...box, y: 0 }], [{ ...box, y: 0 }, box])).toBe(false)
  })

  describe('step by step, as the page answers each window', () => {
    const list = { x: 16, y: 200, width: 200, height: 138 }
    const opened: Opened = { bottom: 338, placed: 0, boxes: [list], fallbacks: false }
    const nothing: Opened = { bottom: 0, placed: 0, boxes: [], fallbacks: false }

    test("its window is made as tall as the content and what's open, then it's done once that's what it measures", () => {
      expect(fitStep({ build: 844, window: 844, opened, open: opened, content: 212, pass: 1 })).toEqual({ resize: 338 })
      expect(fitStep({ build: 844, window: 338, opened, open: opened, content: 212, pass: 2 })).toEqual({ done: 338 })
      expect(fitStep({ build: 844, window: 844, opened: nothing, open: nothing, content: 120, pass: 1 })).toEqual({ resize: 120 })
      // Already as tall as it needs: done at once
      expect(fitStep({ build: 844, window: 844, opened: nothing, open: nothing, content: 844, pass: 1 })).toEqual({ done: 844 })
      // A list a script placed against the window counts where it's drawn, so the window can hold it there
      const placed: Opened = { bottom: 0, placed: 361, boxes: [list], fallbacks: false }
      expect(fitStep({ build: 844, window: 844, opened: placed, open: placed, content: 212, pass: 1 })).toEqual({ resize: 361 })
    })

    test('what moved once the window changed keeps the window the page built itself in, or its content or what was open in it if taller', () => {
      const flipped = { ...opened, bottom: 152, boxes: [{ ...list, y: 14 }] }
      expect(fitStep({ build: 844, window: 338, opened, open: flipped, content: 212, pass: 2 })).toEqual({ done: 844 })
      expect(fitStep({ build: 844, window: 1400, opened, open: flipped, content: 1400, pass: 2 })).toEqual({ done: 1400 })
      // What was open below the window it built in, as a list placed against the page can be
      const low = { ...opened, bottom: 1010, boxes: [{ ...list, y: 872 }] }
      expect(fitStep({ build: 844, window: 1010, opened: low, open: { ...low, boxes: [list] }, content: 212, pass: 2 })).toEqual({ done: 1010 })
      // Never where a box moved to, nor where a box followed that isn't open ends: only what was open
      // as the page built itself makes the window it keeps taller
      const away = { bottom: 1052, placed: 1260, boxes: [{ ...list, y: 1052 }], fallbacks: false }
      expect(fitStep({ build: 844, window: 1052, opened: { ...opened, placed: 1052 }, open: away, content: 212, pass: 2 })).toEqual({ done: 844 })
      // What closed, or opened since, moved too
      expect(fitStep({ build: 844, window: 338, opened, open: nothing, content: 212, pass: 2 })).toEqual({ done: 844 })
    })

    test('a page that changed once its window did is fitted again, from its content now; if it never settles, it keeps the window it built in when it follows a box, and when it follows none, it is measured in the window it starts in, once it has answered it', () => {
      // A header as tall as half the window: 400 px in a window of 844, 80 in one of 400
      expect(fitStep({ build: 844, window: 844, opened: nothing, open: nothing, content: 420, pass: 1 })).toEqual({ resize: 420 })
      expect(fitStep({ build: 844, window: 420, opened: nothing, open: nothing, content: 100, pass: 2 })).toEqual({ resize: 100 })
      expect(fitStep({ build: 844, window: 100, opened: nothing, open: nothing, content: 100, pass: 3 })).toEqual({ done: 100 })
      // Content always a bit taller than its window, with a list open
      expect(fitStep({ build: 844, window: 500, opened, open: opened, content: 510, pass: FIT_PASSES })).toEqual({ done: 844 })
      expect(fitStep({ build: 844, window: 2000, opened, open: opened, content: 2010, pass: FIT_PASSES })).toEqual({ done: 2010 })
      // With nothing open or followed, no window could move anything: no blank space below the content,
      // and none for content that grows with each window, as a box a script makes as tall as it does
      expect(fitStep({ build: 844, window: 500, opened: nothing, open: nothing, content: 510, pass: FIT_PASSES })).toEqual({ atStart: true })
    })
  })
})

describe('labels', () => {
  test('zoomed in, titles and names sit above their designs, at full size', () => {
    const placed = layout(BOARD, new Map())
    const { titles, names } = labels(BOARD, placed, { x: 40, y: 100, z: 0.5 }, SCREEN)
    expect(titles[0]).toEqual({ id: 'screens', x: 40, y: 100 - 54, font: TITLE_FONT, line: 24, over: false })
    expect(names.find((name) => name.id === 'home')).toEqual({ id: 'home', x: 40, y: 100 - 22, width: 640 })
  })

  test('zoomed far out, names give way and a title shrinks to its gap, then goes over its designs', () => {
    const placed = layout(BOARD, new Map())
    // The gap above the second section is SECTION_GAP × z screen px
    const shrunk = labels(BOARD, placed, { x: 0, y: 0, z: 25 / SECTION_GAP }, SCREEN)
    const kit = shrunk.titles.find((title) => title.id === 'kit')!
    expect(kit.font).toBeLessThan(TITLE_FONT)
    expect(kit.font).toBeGreaterThanOrEqual(TITLE_MIN)
    expect(shrunk.names.some((name) => name.id === 'overview')).toBe(false)
    const far = labels(BOARD, placed, { x: 0, y: 0, z: 0.02 }, SCREEN).titles.find((title) => title.id === 'kit')!
    expect(far.font).toBe(TITLE_MIN)
    expect(far.over).toBe(true)
  })

  test('names need room: a wide enough design, and a gap above their row', () => {
    const placed = layout(BOARD, new Map())
    const names = (z: number) => labels(BOARD, placed, { x: 0, y: 300, z }, { width: 100_000, height: 100_000 }).names.map((name) => name.id)
    expect(names(0.1)).toEqual(['home', 'about'].concat(390 * 0.1 >= 56 ? ['phone'] : []))
    // Off screen, they aren't drawn
    expect(labels(BOARD, placed, { x: -10_000, y: 300, z: 1 }, SCREEN).names).toEqual([])
  })

  test('the dot grid stays 16 to 64 px apart at any zoom', () => {
    for (const z of [0.02, 0.1, 0.5, 1, 1.7, 8]) {
      const { size } = gridOf({ x: 0, y: 0, z })
      expect(size).toBeGreaterThanOrEqual(16)
      expect(size).toBeLessThan(64)
    }
  })
})

describe('state', () => {
  test('opening fits everything, and keeps fitting as pages are measured until the canvas is moved', () => {
    const state = opened()
    expect(state.autoFit).toBe('all')
    const before = state.view
    const measured = update(state, { type: 'measured', id: 'overview', width: 780, height: 2400, fonts: true, now: 300 })
    expect(measured.layout.designs.get('overview')!.height).toBe(2400)
    expect(measured.view.z).toBeLessThan(before.z)
    const moved = update(measured, { type: 'wheel', x: 10, y: 10, dx: 0, dy: 50, mode: 0, zoom: false, shift: false, now: 400 })
    expect(moved.autoFit).toBeNull()
    const again = update(moved, { type: 'measured', id: 'overview', width: 780, height: 3000, fonts: true, now: 500 })
    expect(again.view).toBe(moved.view)
  })

  test('a saved view opens where it was', () => {
    const state = run(initialState(SCREEN), { type: 'board', board: BOARD, now: 0 }, { type: 'open', view: { x: 5, y: 6, z: 0.7 }, now: 0 })
    expect(state.view).toEqual({ x: 5, y: 6, z: 0.7 })
    expect(state.autoFit).toBeNull()
  })

  test('moving makes the canvas one layer, until it has been still for SETTLE_MS', () => {
    const state = opened()
    expect(state.moving).toBe(false)
    expect(nextTick(state)).toBeNull()
    const moving = update(state, { type: 'wheel', x: 10, y: 10, dx: 30, dy: 0, mode: 0, zoom: false, shift: false, now: 1000 })
    expect(overlay(moving).moving).toBe(true)
    expect(nextTick(moving)).toBe(1000 + SETTLE_MS)
    expect(update(moving, { type: 'tick', now: 1000 + SETTLE_MS - 1 }).moving).toBe(true)
    expect(update(moving, { type: 'tick', now: 1000 + SETTLE_MS }).moving).toBe(false)
  })

  test('zooming from the toolbar glides there, frame by frame; with less motion it jumps', () => {
    const state = opened()
    const gliding = update(state, { type: 'zoom', factor: 1.5, now: 1000 })
    expect(nextTick(gliding)).toBe('frame')
    const middle = update(gliding, { type: 'tick', now: 1100 })
    expect(middle.view.z).toBeGreaterThan(state.view.z)
    expect(middle.view.z).toBeLessThan(state.view.z * 1.5)
    const done = update(middle, { type: 'tick', now: 1300 })
    expect(done.glide).toBeNull()
    expect(done.view.z).toBeCloseTo(state.view.z * 1.5)
    const jumped = update({ ...state, reducedMotion: true }, { type: 'zoom', factor: 1.5, now: 1000 })
    expect(jumped.glide).toBeNull()
    expect(jumped.view.z).toBeCloseTo(state.view.z * 1.5)
  })

  test('a zoom typed in the toolbar glides there, keeping the middle of the screen where it is', () => {
    const state = opened()
    const middle = { x: SCREEN.width / 2, y: SCREEN.height / 2 }
    const gliding = update(state, { type: 'zoom-to', zoom: 1.5, now: 1000 })
    expect(nextTick(gliding)).toBe('frame')
    // The canvas no longer fits everything as pages grow: it stays where it was zoomed to
    expect(state.autoFit).toBe('all')
    expect(gliding.autoFit).toBeNull()
    const done = update(gliding, { type: 'tick', now: 1300 })
    expect(done.glide).toBeNull()
    expect(done.view.z).toBeCloseTo(1.5)
    expect(overlay(done).zoom).toBe(150)
    const before = toCanvas(state.view, middle)
    const after = toCanvas(done.view, middle)
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)
    expect(update({ ...state, reducedMotion: true }, { type: 'zoom-to', zoom: 0.37, now: 1000 }).view.z).toBeCloseTo(0.37)
  })

  test("the toolbar's zoom takes a percentage, with or without %, held within the zooms the canvas has", () => {
    expect(['150', '150%', ' 150 % ', '12.5', '12,5%', '.5', '80.'].map(typedZoom)).toEqual([1.5, 1.5, 1.5, 0.125, 0.125, MIN_ZOOM, 0.8])
    expect(typedZoom('1')).toBe(MIN_ZOOM)
    expect(typedZoom('5000')).toBe(MAX_ZOOM)
    // Not a zoom: the field shows the zoom again
    expect(['', ' ', '%', '0', '0%', '-50', 'abc', '1e3', '50%%', '12,5,0', '100 %x'].map(typedZoom)).toEqual(Array(11).fill(null))
  })

  test('a click selects; a drag pans and selects nothing; a double tap fits', () => {
    const state = opened()
    const home = overlay(state)
    const point = { x: state.view.x + 600 * state.view.z, y: state.view.y + 400 * state.view.z }
    expect(hit(state, point)).toBe('home')
    expect(home.selection).toBeNull()
    const clicked = run(
      state,
      { type: 'pointerdown', pointer: 1, point, pan: false, touch: false, now: 1000 },
      { type: 'pointerup', pointer: 1, point, cancel: false, now: 1050 },
    )
    expect(clicked.selected).toBe('home')
    expect(overlay(clicked).size).toMatchObject({ text: '1280 × 820' })

    const dragged = run(
      state,
      { type: 'pointerdown', pointer: 1, point, pan: false, touch: false, now: 1000 },
      { type: 'pointermove', pointer: 1, point: { x: point.x + 2, y: point.y }, hover: true, now: 1010 },
      { type: 'pointermove', pointer: 1, point: { x: point.x + 50, y: point.y + 10 }, hover: true, now: 1020 },
      { type: 'pointermove', pointer: 1, point: { x: point.x + 80, y: point.y + 20 }, hover: true, now: 1030 },
    )
    expect(overlay(dragged).panning).toBe(true)
    expect(dragged.view.x - state.view.x).toBe(30)
    expect(dragged.view.y - state.view.y).toBe(10)
    expect(update(dragged, { type: 'pointerup', pointer: 1, point, cancel: false, now: 1040 }).selected).toBeNull()

    const tap = (now: number): CanvasEvent[] => [
      { type: 'pointerdown', pointer: 2, point, pan: false, touch: true, now },
      { type: 'pointerup', pointer: 2, point, cancel: false, now: now + 30 },
    ]
    const tapped = run(state, ...tap(1000), ...tap(1000 + DOUBLE_MS - 100))
    expect(tapped.selected).toBe('home')
    expect(tapped.glide?.to).toEqual(expect.objectContaining({ z: expect.any(Number) }))
  })

  test("a design's name is part of it for the pointer, and the selected one has no hover outline", () => {
    const state = run(opened(), { type: 'select', id: 'home', fit: false, now: 0 })
    const name = overlay(state).names.find((label) => label.id === 'home')!
    expect(name.mark).toBe('selected')
    expect(hit(state, { x: name.x + 5, y: name.y + 5 })).toBe('home')
    const hovered = update(state, { type: 'pointermove', pointer: 1, point: { x: name.x + 5, y: name.y + 5 }, hover: true, now: 10 })
    expect(hovered.hover).toBe('home')
    expect(overlay(hovered).hover).toBeNull()
  })

  test('a page measured counts only at its width, with its fonts, for a design without a height', () => {
    const state = opened()
    const measure = (id: string, width: number, fonts = true) => update(state, { type: 'measured', id, width, height: 1500, fonts, now: 10 }).layout
    expect(measure('overview', 780).designs.get('overview')!.height).toBe(1500)
    expect(measure('overview', 10)).toBe(state.layout)
    expect(measure('overview', 780, false)).toBe(state.layout)
    expect(measure('home', 1280)).toBe(state.layout)
  })

  test('a new board keeps what still applies: heights at the same width, the selection', () => {
    const state = run(opened(), { type: 'measured', id: 'overview', width: 780, height: 1500, fonts: true, now: 10 }, { type: 'select', id: 'home', fit: false, now: 20 })
    const same = update(state, { type: 'board', board: { ...BOARD }, now: 30 })
    expect(same.layout.designs.get('overview')!.height).toBe(1500)
    expect(same.selected).toBe('home')
    const changed = update(state, {
      type: 'board',
      board: { ...BOARD, designs: [design('overview', 'kit', 900), ...BOARD.designs.filter((one) => one.id !== 'home' && one.id !== 'overview')] },
      now: 30,
    })
    expect(changed.layout.designs.get('overview')!.height).toBe(START_HEIGHT)
    expect(changed.selected).toBeNull()
  })

  describe('how tall the designs were last time, as the board says', () => {
    /** The overview builds itself in a window of its own, as a story does. */
    const STORY = design('overview', 'kit', 780, { startHeight: 100, buildHeight: 844 })
    const NOW: Board = { ...BOARD, designs: [...BOARD.designs.slice(0, -1), STORY] }
    const LAST: Board = { ...NOW, heights: { overview: 1900, home: 300, gone: 50 } }
    const overviewOf = (state: CanvasState) => state.layout.designs.get('overview')!.height
    const measured = (state: CanvasState, height: number) => update(state, { type: 'measured', id: 'overview', width: 780, height, fonts: true, now: 300 })
    const shows = (state: CanvasState, board: Board) => update(state, { type: 'board', board, now: 400 })

    test('one that grows with its page is laid out as tall at once; one with a height of its own has it', () => {
      const state = opened(LAST)
      expect(overviewOf(state)).toBe(1900)
      expect(state.layout.designs.get('home')!.height).toBe(820)
      expect([...state.heights]).toEqual([['overview', 1900]]) // nor does it note one of a design that's gone
      expect(state.view).toEqual(fitView(boundsOf(state.layout.designs.values())!, SCREEN, TITLE_SPACE))
      // Its page is still fitted from where it starts, so it can come out shorter than it was
      expect(startHeightOf(state.designs.get('overview')!)).toBe(100)
    })

    test("it's a guess: its page corrects it, shorter as well as taller, and so does its picture", () => {
      const state = opened(LAST)
      expect(overviewOf(measured(state, 640))).toBe(640)
      expect(overviewOf(measured(state, 2400))).toBe(2400)
      const picture = { url: '/o.webp', height: 1200, fresh: true }
      expect(overviewOf(update(state, { type: 'picture', ask: state.ask, key: designKey(state.designs.get('overview')!), picture, now: 300 }))).toBe(1200)
    })

    test('a new board says it of the designs not measured yet; the others stay as tall as they measured', () => {
      expect(overviewOf(shows(opened(NOW), LAST))).toBe(1900)
      expect(overviewOf(shows(measured(opened(NOW), 640), LAST))).toBe(640)
      // As tall as it started counts as measured too, though it moves nothing on the canvas
      const start = opened(NOW)
      const same = measured(start, 100)
      expect(same.layout).toBe(start.layout)
      expect(overviewOf(shows(same, LAST))).toBe(100)
      // At another width, what it measured doesn't hold any more, and what the board says does
      const wider: Board = { ...LAST, designs: [{ ...STORY, width: 900 }] }
      expect(overviewOf(shows(measured(opened(NOW), 640), wider))).toBe(1900)
    })

    test('a page that came out as tall as it starts follows its size when that changes', () => {
      const taller: Board = { ...BOARD, designs: [design('overview', 'kit', 780, { startHeight: 1200 })] }
      expect(overviewOf(shows(measured(opened(), START_HEIGHT), taller))).toBe(1200)
    })
  })

  test('the overlay places the layer of designs with one transform', () => {
    const state = run(opened(), { type: 'open', view: { x: 12.5, y: -40, z: 0.25 }, now: 0 })
    expect(overlay(state).transform).toBe('translate(12.5px, -40px) scale(0.25)')
    expect(overlay(state).zoom).toBe(25)
    expect(NAME_SPACE).toBeLessThan(TITLE_SPACE)
  })
})

describe('sight', () => {
  const view = { x: 0, y: 0, z: 1 }
  test('a design more than a quarter screen past an edge is away', () => {
    const margin = SCREEN.width * AWAY_MARGIN
    expect(isAway({ x: SCREEN.width + margin - 1, y: 0, width: 100, height: 100 }, view, SCREEN)).toBe(false)
    expect(isAway({ x: SCREEN.width + margin + 1, y: 0, width: 100, height: 100 }, view, SCREEN)).toBe(true)
    expect(isAway({ x: -margin - 101, y: 0, width: 100, height: 100 }, view, SCREEN)).toBe(true)
    expect(isAway({ x: 0, y: SCREEN.height * (1 + AWAY_MARGIN) + 1, width: 100, height: 100 }, view, SCREEN)).toBe(true)
    // Zoomed out, the same design comes near
    expect(isAway({ x: SCREEN.width + margin + 1, y: 0, width: 100, height: 100 }, { x: 0, y: 0, z: 0.5 }, SCREEN)).toBe(false)
  })

  test("a design's distance from the middle of the screen", () => {
    expect(distanceOf({ x: 600, y: 350, width: 200, height: 200 }, view, SCREEN)).toBe(0)
    expect(distanceOf({ x: 900, y: 350, width: 200, height: 200 }, view, SCREEN)).toBe(300)
  })

  test('something is in sight while a bit of a design is on the screen', () => {
    const placed = layout(BOARD, new Map())
    expect(inSight(placed, view, SCREEN)).toBe(true)
    // Just past the right edge of the last design, and just short of it
    const right = 2 * (1280 + FRAME_GAP) + 390
    expect(inSight(placed, { x: -right, y: 0, z: 1 }, SCREEN)).toBe(false)
    expect(inSight(placed, { x: -right + 1, y: 0, z: 1 }, SCREEN)).toBe(true)
    expect(inSight(layout({ ...BOARD, designs: [] }, new Map()), view, SCREEN)).toBe(false)
  })
})

describe('pages', () => {
  const ids = (pages: ReadonlyMap<string, Page>) => [...pages.keys()].sort()
  const exists = () => true

  test('the needed pages load a few at once, nearest first, and the next ones once they have', () => {
    let pages = keepPages(new Map(), ['a', 'b', 'c', 'd'], exists, 1)
    expect(LOADING_AT_ONCE).toBe(2)
    expect(ids(pages)).toEqual(['a', 'b'])
    // Still loading: no more load, and at the same moment nothing changes at all
    expect(ids(keepPages(pages, ['a', 'b', 'c', 'd'], exists, 2))).toEqual(['a', 'b'])
    expect(keepPages(pages, ['a', 'b', 'c', 'd'], exists, 1)).toBe(pages)
    pages = pageLoaded(pages, 'b', 1, false, 2)
    pages = keepPages(pages, ['a', 'b', 'c', 'd'], exists, 3)
    expect(ids(pages)).toEqual(['a', 'b', 'c'])
    expect(pages.get('b')).toMatchObject({ loaded: true, seenAt: 3, load: 1, loadedAt: 2 })
  })

  test(`of the pages not needed, the ${KEEP_PAGES} seen last stay, and those of designs gone go`, () => {
    const many = new Map<string, Page>()
    for (let index = 0; index < KEEP_PAGES + 5; index++) many.set(`p${index}`, { ...loadingPage(index), loaded: true })
    const kept = keepPages(many, [], exists, 100)
    expect(kept.size).toBe(KEEP_PAGES)
    expect(kept.has('p0')).toBe(false)
    expect(kept.has(`p${KEEP_PAGES + 4}`)).toBe(true)
    expect(ids(keepPages(new Map([['gone', { ...loadingPage(1), loaded: true }]]), [], (id) => id !== 'gone', 2))).toEqual([])
  })

  test('the canvas loads pages once it has stopped, those on or near the screen, nearest the middle first', () => {
    // At 100% on the first design: the second is near; the phone and the kit are away
    const state = run(initialState(SCREEN), { type: 'open', view: { x: 0, y: 0, z: 1 }, now: 0 }, { type: 'board', board: BOARD, now: 0 })
    expect(state.pages.size).toBe(0) // moving
    const settled = update(state, { type: 'tick', now: SETTLE_MS })
    expect(ids(settled.pages)).toEqual(['about', 'home'])
    expect([...overlay(settled).away].sort()).toEqual(['overview', 'phone'])
    const loaded = run(settled, { type: 'page-loaded', id: 'home', building: false, now: 300 }, { type: 'page-loaded', id: 'about', building: false, now: 310 })
    expect(ids(loaded.pages)).toEqual(['about', 'home'])
    // Moved on to the kit: the kit's page loads, and the others stay, as they were seen last
    const moved = run(loaded, { type: 'open', view: { x: 0, y: -(844 + SECTION_GAP), z: 1 }, now: 400 }, { type: 'tick', now: 400 + SETTLE_MS })
    expect(ids(moved.pages)).toEqual(['about', 'home', 'overview'])
    expect(moved.pages.get('overview')).toMatchObject({ loaded: false, seenAt: 400 + SETTLE_MS })
  })

  test('a design whose address changes loads its page again', () => {
    const state = run(
      initialState(SCREEN),
      { type: 'open', view: { x: 0, y: 0, z: 1 }, now: 0 },
      { type: 'board', board: BOARD, now: 0 },
      { type: 'tick', now: SETTLE_MS },
      { type: 'page-loaded', id: 'home', building: false, now: 300 },
    )
    const moved = BOARD.designs.map((one) => (one.id === 'home' ? { ...one, url: '/home.html?v=2' } : one))
    const next = update(state, { type: 'board', board: { ...BOARD, designs: moved }, now: 400 })
    expect(next.pages.get('home')?.loaded).toBe(false)
  })

  test('a page loads again when files it used are saved, and shows its picture until it has and has been drawn', () => {
    const ASK = pictureAsk(false, 1, 15)
    const state = run(
      initialState(SCREEN),
      { type: 'open', view: { x: 0, y: 0, z: 1 }, now: 0 },
      { type: 'board', board: BOARD, now: 0 },
      { type: 'tick', now: SETTLE_MS },
      { type: 'pictures', ask: ASK, maker: 'server', kept: {}, progress: { done: 0, total: 0 }, now: SETTLE_MS },
      { type: 'picture', ask: ASK, key: designKey(BOARD.designs[0]!), picture: { url: '/a.webp', height: 820, fresh: true }, now: 300 },
      { type: 'page-loaded', id: 'home', building: false, now: 300 },
      { type: 'page-loaded', id: 'about', building: false, now: 300 },
      { type: 'tick', now: 300 + DRAWN_MS },
    )
    expect(framesOf(state).get('home')).toEqual({ picture: '/a.webp', pictureShown: false, pageDrawn: true })
    const reloading = update(state, { type: 'reload', ids: ['home'], now: 1000 })
    expect(reloading.pages.get('home')).toMatchObject({ loaded: false, shown: false })
    expect(reloading.pages.get('about')).toMatchObject({ loaded: true, shown: true, load: state.pages.get('about')!.load })
    expect(framesOf(reloading).get('home')).toEqual({ picture: '/a.webp', pictureShown: true, pageDrawn: true })
    // A page still loading, and a design without a page, have nothing to load again
    expect(update(reloading, { type: 'reload', ids: ['home', 'overview'], now: 1100 })).toBe(reloading)
    const loaded = run(reloading, { type: 'page-loaded', id: 'home', building: false, now: 1200 }, { type: 'tick', now: 1200 + DRAWN_MS })
    expect(framesOf(loaded).get('home')).toEqual({ picture: '/a.webp', pictureShown: false, pageDrawn: true })
  })
})

describe('pictures', () => {
  const ASK = pictureAsk(false, 1, 15)
  const [home, about, phone, overview] = BOARD.designs as [Design, Design, Design, Design]
  const kept = (url: string, height: number, fresh = true) => ({ url, height, fresh })

  /** The board at 10%, where only pictures show, once the server has said who makes them. */
  const zoomedOut = (maker: 'server' | 'canvas' = 'server') =>
    run(
      initialState(SCREEN),
      { type: 'open', view: { x: 0, y: 0, z: 0.1 }, now: 0 },
      { type: 'board', board: BOARD, now: 0 },
      { type: 'tick', now: SETTLE_MS },
      { type: 'pictures', ask: ASK, maker, kept: {}, progress: { done: 0, total: 0 }, now: SETTLE_MS },
    )

  test('a picture is kept per design, system mode, scale and scrollbars, sharp at the screen’s density', () => {
    expect(pictureAsk(false, 1, 15)).toEqual({ scheme: 'light', scale: PICTURE_ZOOM, scrollbars: 'classic' })
    expect(pictureAsk(true, 2, 15)).toEqual({ scheme: 'dark', scale: 0.5, scrollbars: 'classic' })
    expect(pictureAsk(false, 3, 15).scale).toBe(0.5)
    expect(pictureAsk(false, 1.5, 15).scale).toBe(0.375)
    // Scrollbars that take no room from the page are drawn over it
    expect(pictureAsk(false, 1, 0).scrollbars).toBe('overlay')
    expect(pictureAsk(false, 1, 10).scrollbars).toBe('classic')
    expect(pictureParams({ scheme: 'dark', scale: '0.5', scrollbars: 'overlay' })).toEqual({ scheme: 'dark', scale: 0.5, scrollbars: 'overlay' })
    expect(pictureParams({ scheme: 'sepia', scale: 9, scrollbars: 'thin' })).toEqual({ scheme: 'light', scale: PICTURE_ZOOM, scrollbars: 'classic' })
    expect(pictureParams()).toEqual({ scheme: 'light', scale: PICTURE_ZOOM, scrollbars: 'classic' })
    expect(designKey(home)).toBe('/home.html|1280|820')
    expect(designKey(overview)).toBe('/overview.html|780|')
    expect(pictureKey(home, { scheme: 'dark', scale: 0.5, scrollbars: 'overlay' })).toBe('/home.html|1280|820|dark|0.5|overlay')
    expect(pictureKey(home, ASK)).not.toBe(pictureKey(home, { ...ASK, scrollbars: 'overlay' }))
    expect(designKeyOf(pictureKey(overview, ASK))).toBe(designKey(overview))
  })

  test('a picture is shot of whole pixels of its page, so none of it shows what’s beside the page', () => {
    // A phone's page is 97.5 px wide at 0.25: its picture leaves out the last half pixel's worth
    expect(pictureClip(390, 844, 0.25)).toEqual({ width: 388, height: 844 })
    expect(pictureClip(390, 802, 0.25)).toEqual({ width: 388, height: 800 })
    expect(pictureClip(1280, 800, 0.25)).toEqual({ width: 1280, height: 800 })
    // 63 × 21 px whole, though 180 × 0.35 comes out a hair under 63, and 21 / 0.35 a hair over 60
    expect(pictureClip(180, 60, 0.35)).toEqual({ width: 180, height: 60 })
    for (const scale of [0.25, 0.3, 0.313, 0.35, 0.375, 0.5]) {
      for (const length of [389, 390, 391, 801, 802, 1279, 1280]) {
        const { width } = pictureClip(length, 100, scale)
        expect(Math.abs(width * scale - Math.round(width * scale))).toBeLessThan(1e-6)
        expect(width).toBeLessThanOrEqual(length)
        expect(length - width).toBeLessThan(1 / scale)
      }
    }
  })

  test('a picture shows its page as it is: at its frame’s size, in the mode, scale and scrollbars shown, of files unchanged since', () => {
    const picture: Picture = { url: '/a.webp', width: 1280, height: 820, ...ASK, fresh: true }
    const size = { width: 1280, height: 820 }
    expect(isFresh(picture, size, ASK, undefined)).toBe(true)
    expect(isFresh({ ...picture, fresh: false }, size, ASK, undefined)).toBe(false)
    expect(isFresh(picture, { width: 1280, height: 900 }, ASK, undefined)).toBe(false)
    expect(isFresh(picture, size, pictureAsk(true, 1, 15), undefined)).toBe(false)
    expect(isFresh(picture, size, pictureAsk(false, 1, 0), undefined)).toBe(false)
    expect(isFresh(undefined, size, ASK, undefined)).toBe(false)
    // One the canvas made is of a load of its page: loaded again, the page may show something else
    const made = { ...picture, load: 3 }
    const page = (load: number): Page => ({ ...loadingPage(0), loaded: true, load })
    expect(isFresh(made, size, ASK, page(3))).toBe(true)
    expect(isFresh(made, size, ASK, page(4))).toBe(false)
    expect(isFresh(made, size, ASK, undefined)).toBe(true)
    // A file it used: changed, gone, or there now when it wasn't
    expect(fileChanged([10, 2], [10, 2])).toBe(false)
    expect(fileChanged([10, 2], [11, 2])).toBe(true)
    expect(fileChanged([10, 2], null)).toBe(true)
    expect(fileChanged(null, null)).toBe(false)
    expect(fileChanged(null, [10, 2])).toBe(true)
  })

  test(`below ${PICTURE_ZOOM * 100}%, only pictures show: no page loads while a browser out of sight makes them`, () => {
    const state = zoomedOut()
    expect(state.zoomedOut).toBe(true)
    expect(state.pages.size).toBe(0)
    // Asked for, nearest the middle of the screen first
    const nearest = BOARD.designs
      .map((one) => ({ key: designKey(one), distance: distanceOf(state.layout.designs.get(one.id)!, state.view, SCREEN) }))
      .sort((a, b) => a.distance - b.distance)
      .map((one) => one.key)
    expect(wantedPictures(state)).toEqual(nearest)
    const shown = update(state, { type: 'picture', ask: ASK, key: designKey(home), picture: kept('/a.webp', 820), now: 300 })
    expect(framesOf(shown).get('home')).toEqual({ picture: '/a.webp', pictureShown: true, pageDrawn: false })
    expect(framesOf(shown).get('about')).toEqual({ picture: null, pictureShown: false, pageDrawn: false })
    expect(wantedPictures(shown)).toEqual(nearest.filter((key) => key !== designKey(home)))
    // Of another mode, the pictures shown are out of date until the new ones come
    const dark = update(shown, { type: 'ask', ask: pictureAsk(true, 1, 15), now: 400 })
    expect(wantedPictures(dark)).toEqual(nearest)
    expect(framesOf(dark).get('home')!.picture).toBe('/a.webp')
    expect(update(dark, { type: 'picture', ask: ASK, key: designKey(about), picture: kept('/b.webp', 820), now: 500 })).toBe(dark)
  })

  test('while the image of a picture the server keeps up to date decodes, its design needs no page, and no picture made', () => {
    const state = run(
      initialState(SCREEN),
      { type: 'open', view: { x: 0, y: 0, z: 0.1 }, now: 0 },
      { type: 'board', board: BOARD, now: 0 },
      { type: 'tick', now: SETTLE_MS },
      {
        type: 'pictures',
        ask: ASK,
        maker: 'canvas',
        kept: { [designKey(phone)]: kept('/p.webp', 844), [designKey(about)]: kept('/b.webp', 820, false) },
        progress: { done: 0, total: 0 },
        now: SETTLE_MS,
      },
    )
    expect([...state.coming.keys()]).toEqual([designKey(phone)])
    // Of the others, the nearest load to be pictured: about's picture is out of date
    expect(state.pages.has('phone')).toBe(false)
    expect(state.pages.has('about')).toBe(true)
    expect(wantedPictures(state)).not.toContain(designKey(phone))
    expect(wantedPictures(state)).toContain(designKey(about))
    const shown = update(state, { type: 'picture', ask: ASK, key: designKey(phone), picture: kept('/p.webp', 844), now: 300 })
    expect(shown.coming.size).toBe(0)
    expect(framesOf(shown).get('phone')).toEqual({ picture: '/p.webp', pictureShown: true, pageDrawn: false })
    expect(shown.pages.has('phone')).toBe(false)
    // In another mode, the ones on their way are of the mode before
    expect(update(state, { type: 'ask', ask: pictureAsk(true, 1, 15), now: 300 }).coming.size).toBe(0)
  })

  test('a picture sizes a design that grows with its page, while its page isn’t drawn', () => {
    const picture = (url: string, height: number, now: number): CanvasEvent => ({ type: 'picture', ask: ASK, key: designKey(overview), picture: kept(url, height), now })
    const tall = (state: CanvasState) => state.layout.designs.get('overview')!.height
    const state = update(zoomedOut(), picture('/o.webp', 1900, 300))
    expect(tall(state)).toBe(1900)
    expect(wantedPictures(state)).not.toContain(designKey(overview))
    // Zoomed in, its page is measured, and says how tall it is
    const { x, y } = state.layout.designs.get('overview')!
    const near = run(state, { type: 'open', view: { x: -x, y: -y, z: 1 }, now: 1000 }, { type: 'tick', now: 1000 + SETTLE_MS })
    expect(tall(update(near, picture('/more.webp', 2000, 1300)))).toBe(1900)
    const measured = run(near, { type: 'page-loaded', id: 'overview', building: false, now: 1300 }, { type: 'measured', id: 'overview', width: 780, height: 2100, fonts: true, now: 1300 })
    expect(tall(update(measured, picture('/more.webp', 2000, 1400)))).toBe(2100)
    // Zoomed out again, its page is still there, and can't be measured: a save shows in its picture first
    const out = update(measured, { type: 'open', view: { x: 0, y: 0, z: 0.1 }, now: 2000 })
    expect(out.pages.has('overview')).toBe(true)
    expect(tall(update(out, picture('/saved.webp', 1200, 2100)))).toBe(1200)
  })

  test("the server's list says which pictures shown are still up to date", () => {
    const shown = update(zoomedOut(), { type: 'picture', ask: ASK, key: designKey(home), picture: kept('/a.webp', 820), now: 300 })
    const list = (kept: Record<string, { url: string; height: number; fresh: boolean }>, now: number): CanvasEvent => ({
      type: 'pictures',
      ask: ASK,
      maker: 'server',
      kept,
      progress: { done: 0, total: 0 },
      now,
    })
    const stale = update(shown, list({ [designKey(home)]: kept('/a.webp', 820, false) }, 400))
    expect(stale.pictured.get('home')!.fresh).toBe(false)
    expect(framesOf(stale).get('home')!.picture).toBe('/a.webp') // shown until the new one comes
    expect(wantedPictures(stale)).toContain(designKey(home))
    expect(update(shown, list({}, 400)).pictured.get('home')!.fresh).toBe(false) // not kept any more
    expect(update(shown, { type: 'progress', progress: { done: 1, total: 4 }, now: 400 }).progress).toEqual({ done: 1, total: 4 })
  })

  test("zoomed in, pages load once the canvas stops, and each shows once it's been drawn a moment; until then, its picture", () => {
    const pictured = update(zoomedOut(), { type: 'picture', ask: ASK, key: designKey(home), picture: kept('/a.webp', 820), now: 300 })
    // Past PICTURE_ZOOM on the way in: still pictures, until the canvas stops
    const zooming = update(pictured, { type: 'open', view: { x: 0, y: 0, z: 1 }, now: 1000 })
    expect(zooming.zoomedOut).toBe(true)
    expect(zooming.pages.size).toBe(0)
    const stopped = update(zooming, { type: 'tick', now: 1000 + SETTLE_MS })
    expect(stopped.zoomedOut).toBe(false)
    expect([...stopped.pages.keys()].sort()).toEqual(['about', 'home'])
    expect(framesOf(stopped).get('home')).toEqual({ picture: '/a.webp', pictureShown: true, pageDrawn: true })
    const loaded = update(stopped, { type: 'page-loaded', id: 'home', building: false, now: 1300 })
    expect(nextTick(loaded)).toBe(1300 + DRAWN_MS)
    const shown = update(loaded, { type: 'tick', now: 1300 + DRAWN_MS })
    expect(framesOf(shown).get('home')).toEqual({ picture: '/a.webp', pictureShown: false, pageDrawn: true })
    // Zoomed out again: its picture at once, and its page, still loaded, not drawn
    const out = update(shown, { type: 'open', view: { x: 0, y: 0, z: 0.1 }, now: 2000 })
    expect(framesOf(out).get('home')).toEqual({ picture: '/a.webp', pictureShown: true, pageDrawn: false })
    expect(out.pages.has('home')).toBe(true)
  })

  test('a design no picture could be made of out of sight shows its page, zoomed out too', () => {
    const state = update(zoomedOut(), { type: 'picture-failed', ask: ASK, key: designKey(phone), now: 300 })
    expect([...state.pages.keys()]).toEqual(['phone'])
    expect(framesOf(state).get('phone')!.pageDrawn).toBe(true)
    expect(wantedPictures(state)).not.toContain(designKey(phone))
  })

  test(`without a browser out of sight, the canvas pictures pages once drawn and built, ${PICTURES_AT_ONCE} at once, nearest first`, () => {
    // Zoomed out, the pages of the designs without pictures load, to be pictured: the nearest two first
    let state = zoomedOut('canvas')
    expect([...state.pages.keys()].sort()).toEqual(['about', 'phone'])
    state = run(state, { type: 'page-loaded', id: 'phone', building: false, now: 300 }, { type: 'page-loaded', id: 'about', building: false, now: 300 })
    state = run(state, { type: 'page-loaded', id: 'overview', building: false, now: 300 }, { type: 'page-loaded', id: 'home', building: true, now: 300 })
    expect(state.pages.size).toBe(4)
    expect(followsPage(state, 'phone')).toBe(true) // its changes tell when it has built itself
    expect(followsPage(zoomedOut('server'), 'phone')).toBe(false)
    // Built: quiet for QUIET_MS (about changed meanwhile), or once it says it's done (home)
    state = update(state, { type: 'page-changed', id: 'about', building: false, now: 500 })
    state = update(state, { type: 'tick', now: 300 + QUIET_MS - 1 })
    expect(state.picturing.size).toBe(0)
    expect(nextTick(state)).toBe(300 + QUIET_MS)
    state = update(state, { type: 'tick', now: 300 + QUIET_MS })
    expect([...state.picturing.keys()].sort()).toEqual(['overview', 'phone'])
    expect(nextTick(state)).toBe(500 + QUIET_MS)
    state = update(state, { type: 'tick', now: 500 + QUIET_MS })
    expect([...state.picturing.keys()].sort()).toEqual(['about', 'overview', 'phone'])
    // Home says it's done: ready, but three are being made
    state = run(state, { type: 'page-changed', id: 'home', building: false, now: 900 }, { type: 'tick', now: 900 + QUIET_MS })
    expect(state.picturing.has('home')).toBe(false)
    const taking = state.picturing.get('phone')!
    state = update(state, { type: 'picture-made', id: 'phone', ask: ASK, url: 'blob:phone', ...taking, now: 1300 })
    expect(state.pictured.get('phone')).toMatchObject({ url: 'blob:phone', fresh: true, load: taking.load })
    expect(framesOf(state).get('phone')).toEqual({ picture: 'blob:phone', pictureShown: true, pageDrawn: false })
    expect(followsPage(state, 'phone')).toBe(false) // pictured: its changes don't matter any more
    expect(state.picturing.has('home')).toBe(true)
    // A picture of a page that loaded again meanwhile isn't shown: its page is pictured again once built
    const overviewTaking = state.picturing.get('overview')!
    state = run(
      state,
      { type: 'page-loaded', id: 'overview', building: false, now: 1350 },
      { type: 'picture-made', id: 'overview', ask: ASK, url: 'blob:old', ...overviewTaking, now: 1400 },
    )
    expect(state.pictured.has('overview')).toBe(false)
    expect(state.picturing.has('overview')).toBe(false)
    expect(update(state, { type: 'tick', now: 1350 + QUIET_MS }).picturing.has('overview')).toBe(true)
    // One that couldn't be made isn't tried again until its page loads again
    const about = state.picturing.get('about')!
    state = update(state, { type: 'picture-not-made', id: 'about', load: about.load, now: 1400 })
    expect(state.picturing.has('about')).toBe(false)
    state = update(state, { type: 'tick', now: 5000 })
    expect(state.picturing.has('about')).toBe(false)
    state = run(state, { type: 'page-loaded', id: 'about', building: false, now: 5000 }, { type: 'tick', now: 5000 + QUIET_MS })
    expect(state.picturing.has('about')).toBe(true)
  })

  describe('of a story whose args are edited', () => {
    const STORY = 'src/Home.stories.ts:Typical'
    const board: Board = { ...BOARD, designs: BOARD.designs.map((one) => (one.id === 'home' ? { ...one, ref: STORY } : one)) }
    const edit = (now: number): CanvasEvent => ({ type: 'edit', ref: STORY, name: 'title', value: 'Dinner', now })
    const reset = (now: number): CanvasEvent => ({ type: 'reset-args', ref: STORY, names: null, now })
    /** At 10%, with a picture of the story as it is. */
    const pictured = (maker: 'server' | 'canvas' = 'server') =>
      run(zoomedOut(maker), { type: 'board', board, now: 300 }, { type: 'picture', ask: ASK, key: designKey(home), picture: kept('/a.webp', 820), now: 300 })

    test('are none: its page shows, zoomed out too, once it is drawn, until its args are put back', () => {
      const edited = update(pictured(), edit(1000))
      expect([...edited.pages.keys()]).toEqual(['home'])
      expect(framesOf(edited).get('home')).toEqual({ picture: '/a.webp', pictureShown: true, pageDrawn: true })
      const shown = run(edited, { type: 'page-loaded', id: 'home', building: false, now: 1100 }, { type: 'tick', now: 1100 + DRAWN_MS })
      expect(framesOf(shown).get('home')).toEqual({ picture: '/a.webp', pictureShown: false, pageDrawn: true })
      expect(framesOf(update(shown, reset(2000))).get('home')).toEqual({ picture: '/a.webp', pictureShown: true, pageDrawn: false })
      // Edited zoomed in, it shows as it zooms out
      const near = run(pictured(), { type: 'open', view: { x: 0, y: 0, z: 1 }, now: 1000 }, { type: 'tick', now: 1000 + SETTLE_MS }, edit(1300), { type: 'page-loaded', id: 'home', building: false, now: 1400 }, { type: 'tick', now: 1400 + DRAWN_MS })
      const out = run(near, { type: 'open', view: { x: 0, y: 0, z: 0.1 }, now: 2000 }, { type: 'tick', now: 2000 + SETTLE_MS })
      expect(framesOf(out).get('home')).toEqual({ picture: '/a.webp', pictureShown: false, pageDrawn: true })
      expect(out.zoomedOut).toBe(true)
    })

    test('are not made by the canvas, which keeps them for the story as it is', () => {
      // The nearest two load first
      const plain = run(zoomedOut('canvas'), { type: 'board', board, now: 300 }, { type: 'page-loaded', id: 'phone', building: false, now: 300 }, { type: 'page-loaded', id: 'about', building: false, now: 300 })
      const edited = run(plain, edit(1000), { type: 'page-loaded', id: 'home', building: false, now: 1100 }, { type: 'tick', now: 1100 + QUIET_MS })
      expect(edited.pages.get('home')?.shown).toBe(true)
      expect(edited.picturing.has('home')).toBe(false)
      const back = run(edited, reset(3000), { type: 'tick', now: 3000 + QUIET_MS })
      expect(back.picturing.has('home')).toBe(true)
      // Edited while one was being made, that one isn't of the story as it is
      const taking = back.picturing.get('home')!
      const made = run(back, edit(4000), { type: 'picture-made', id: 'home', ask: ASK, url: 'blob:home', ...taking, now: 4100 })
      expect(made.pictured.has('home')).toBe(false)
      expect(made.picturing.has('home')).toBe(false)
    })

    test('show for the design selected, whose page loads all the same to say its args', () => {
      const selected = update(pictured(), { type: 'select', id: 'home', fit: false, now: 1000 })
      expect([...selected.pages.keys()]).toEqual(['home'])
      const shown = run(selected, { type: 'page-loaded', id: 'home', building: false, now: 1100 }, { type: 'tick', now: 1100 + DRAWN_MS })
      expect(framesOf(shown).get('home')).toEqual({ picture: '/a.webp', pictureShown: true, pageDrawn: false })
      // One of no story has none to say
      expect(update(pictured(), { type: 'select', id: 'about', fit: false, now: 1000 }).pages.size).toBe(0)
    })
  })

  test(`a page that says it's building is pictured once it says it's done, or ${LOAD_MS / 1000} s after it loaded or started building again`, () => {
    let state = zoomedOut('canvas')
    state = run(state, { type: 'page-loaded', id: 'phone', building: true, now: 300 }, { type: 'page-loaded', id: 'about', building: false, now: 300 })
    state = update(state, { type: 'tick', now: 300 + QUIET_MS })
    expect([...state.picturing.keys()]).toEqual(['about'])
    expect(nextTick(state)).toBe(300 + LOAD_MS)
    expect(update(state, { type: 'tick', now: 300 + LOAD_MS }).picturing.has('phone')).toBe(true)
    // A story that renders again long after has nothing to show yet
    const again = 2 * LOAD_MS
    state = run(phonePictured(), { type: 'page-changed', id: 'phone', building: true, now: again }, { type: 'tick', now: again + DRAWN_MS })
    expect(state.picturing.has('phone')).toBe(false)
    expect(nextTick(state)).toBe(again + LOAD_MS)
  })

  /** Zoomed out, the canvas has pictured the phone's page, and still has it. */
  const phonePictured = () => {
    const state = run(zoomedOut('canvas'), { type: 'page-loaded', id: 'phone', building: false, now: 300 }, { type: 'tick', now: 300 + QUIET_MS })
    const taking = state.picturing.get('phone')!
    return update(state, { type: 'picture-made', id: 'phone', ask: ASK, url: 'blob:phone', ...taking, now: 1300 })
  }

  test('a page that builds itself again, as a story does when its files are saved, is a new load: the canvas pictures it again', () => {
    const state = phonePictured()
    const load = state.pages.get('phone')!.load
    expect(followsPage(state, 'phone')).toBe(false)
    const rebuilding = update(state, { type: 'page-changed', id: 'phone', building: true, now: 2000 })
    expect(rebuilding.pages.get('phone')!.load).toBeGreaterThan(load)
    expect(followsPage(rebuilding, 'phone')).toBe(true)
    // Its picture shows meanwhile, however long its page is drawn
    for (const now of [2000, 2000 + DRAWN_MS]) expect(framesOf(update(rebuilding, { type: 'tick', now })).get('phone')).toEqual({ picture: 'blob:phone', pictureShown: true, pageDrawn: true })
    // Still building, it's the same load; once built, it's pictured again
    const still = update(rebuilding, { type: 'page-changed', id: 'phone', building: true, now: 2100 })
    expect(still.pages.get('phone')!.load).toBe(rebuilding.pages.get('phone')!.load)
    const built = run(still, { type: 'page-changed', id: 'phone', building: false, now: 2200 }, { type: 'tick', now: 2200 + QUIET_MS })
    expect(built.picturing.get('phone')?.load).toBe(rebuilding.pages.get('phone')!.load)
  })

  test(`a picture that's out of date as soon as it's made is made again once its page changes, or ${TAKES_MS / 1000} s after`, () => {
    // The server says that one of its files was saved since: the page may not have the save yet
    const outdated: CanvasEvent = { type: 'picture', ask: ASK, key: designKey(phone), picture: kept('/phone.webp', 844, false), now: 1310 }
    const drawn: CanvasEvent = { type: 'tick', now: 1310 + DRAWN_MS }
    const state = run(phonePictured(), outdated, drawn)
    const started = 300 + QUIET_MS
    expect(state.picturing.has('phone')).toBe(false)
    expect(nextTick(state)).toBe(started + TAKES_MS)
    expect(update(state, { type: 'tick', now: started + TAKES_MS }).picturing.has('phone')).toBe(true)
    // Out of date later, its page is drawn again first
    expect(update(phonePictured(), { ...outdated, now: 2 * TAKES_MS }).picturing.has('phone')).toBe(false)
    // It has it: once it's quiet
    const changed = update(state, { type: 'page-changed', id: 'phone', building: false, now: 1500 })
    expect(nextTick(changed)).toBe(1500 + QUIET_MS)
    // It had it as the picture was being made
    const making = run(zoomedOut('canvas'), { type: 'page-loaded', id: 'phone', building: false, now: 300 }, { type: 'tick', now: started })
    const taking = making.picturing.get('phone')!
    const meanwhile = run(making, { type: 'page-changed', id: 'phone', building: false, now: started + 50 }, { type: 'picture-made', id: 'phone', ask: ASK, url: 'blob:phone', ...taking, now: 1300 })
    expect(run(meanwhile, outdated, drawn).picturing.has('phone')).toBe(true)
  })

  test('a picture of a design that got taller as it was made is made again at once', () => {
    const state = run(zoomedOut('canvas'), { type: 'page-loaded', id: 'phone', building: false, now: 300 }, { type: 'page-loaded', id: 'overview', building: false, now: 300 }, { type: 'tick', now: 300 + QUIET_MS })
    const taking = state.picturing.get('overview')!
    // Its fonts came, which change no content
    const taller = update(state, { type: 'measured', id: 'overview', width: 780, height: 2400, fonts: true, now: 700 })
    const next = update(taller, { type: 'picture-made', id: 'overview', ask: ASK, url: 'blob:overview', ...taking, now: 800 })
    expect(next.pictured.has('overview')).toBe(false)
    expect(next.picturing.get('overview')).toMatchObject({ height: 2400 })
  })

  test("a picture the canvas made of a page it no longer has is out of date once the server's of it is", () => {
    const state = phonePictured()
    const list = (fresh: boolean): CanvasEvent => ({
      type: 'pictures',
      ask: ASK,
      maker: 'canvas',
      kept: { [designKey(phone)]: kept('/phone.webp', 844, fresh) },
      progress: { done: 0, total: 0 },
      now: 1400,
    })
    // With its page, the canvas knows whether it's still of the page as it is
    expect(update(state, list(false)).pictured.get('phone')!.fresh).toBe(true)
    // Without (the canvas keeps only the pages seen last), the server knows whether a file it used changed
    const gone: CanvasState = { ...state, pages: new Map([...state.pages].filter(([id]) => id !== 'phone')) }
    expect(update(gone, list(true)).pictured.get('phone')!.fresh).toBe(true)
    expect(update(gone, list(false)).pictured.get('phone')!.fresh).toBe(false)
  })

  test('the toolbar says how far the pictures made out of sight have got, until none are left to make', () => {
    expect(picturesNote({ done: 0, total: 0 })).toBeNull()
    expect(picturesNote({ done: 0, total: 8 })).toBe('Pictures 0 of 8')
    expect(picturesNote({ done: 3, total: 8 })).toBe('Pictures 3 of 8')
    expect(picturesNote({ done: 8, total: 8 })).toBeNull()
  })
})

describe('filters', () => {
  /** Stories a and b at two sizes, in two themes, rows grouped by size; b only in light. */
  const story = (id: string, size: string, width: number, theme: 'light' | 'dark') =>
    design(`${id}:${size}:${theme}`, 'stories', width, { size, theme, scheme: theme, row: `${size}:${theme}`, column: id, height: 600 })
  const THEMED: Board = {
    title: 'Themed',
    sections: [{ id: 'stories', name: 'Stories', rows: ['mobile:light', 'mobile:dark', 'desktop:light', 'desktop:dark'].map((id) => ({ id })) }],
    designs: [
      story('a', 'mobile', 390, 'light'),
      story('b', 'mobile', 390, 'light'),
      story('a', 'mobile', 390, 'dark'),
      story('a', 'desktop', 1280, 'light'),
      story('b', 'desktop', 1280, 'light'),
      story('a', 'desktop', 1280, 'dark'),
      design('html', 'other', 800, { height: 600 }),
    ],
    sizes: [
      { name: 'mobile', width: 390, height: 844 },
      { name: 'desktop', width: 1280, height: 800 },
    ],
    themes: ['light', 'dark'],
  }
  THEMED.sections.push({ id: 'other', name: 'Other' })
  const filter = (kind: 'sizes' | 'themes', name: string, shown: boolean, now: number): CanvasEvent => ({ type: 'filter', kind, name, shown, now })
  const ids = (state: CanvasState) => [...state.layout.designs.keys()]

  test('they hide the designs of a size or a theme; one of each the board has stays shown', () => {
    expect(optionsOf(THEMED, 'sizes')).toEqual(['mobile', 'desktop'])
    expect(optionsOf(THEMED, 'themes')).toEqual(['light', 'dark'])
    const dark = toggled(NO_FILTERS, THEMED, 'themes', 'dark', false)
    expect(dark).toEqual({ sizes: [], themes: ['dark'] })
    expect(toggled(dark, THEMED, 'themes', 'dark', false)).toBe(dark) // so already
    expect(toggled(dark, THEMED, 'themes', 'light', false)).toBe(dark) // the last theme shown
    expect(toggled(dark, THEMED, 'themes', 'dark', true)).toEqual(NO_FILTERS)
    expect(isShown(dark, THEMED.designs[0]!)).toBe(true)
    expect(isShown(dark, THEMED.designs[2]!)).toBe(false)
    expect(isShown({ sizes: ['mobile'], themes: ['light', 'dark'] }, THEMED.designs[6]!)).toBe(true) // no size, no theme
  })

  test('hidden rows close up, the rest keep their columns, and the canvas glides to fit what shows', () => {
    const state = opened(THEMED)
    expect(state.layout.designs.get('a:desktop:light')).toMatchObject({ x: 0, y: 2 * (600 + ROW_GAP) })
    const next = update(state, filter('themes', 'dark', false, 1000))
    expect(next.filters).toEqual({ sizes: [], themes: ['dark'] })
    expect(ids(next)).toEqual(['a:mobile:light', 'b:mobile:light', 'a:desktop:light', 'b:desktop:light', 'html'])
    expect(next.layout.designs.get('a:desktop:light')).toMatchObject({ x: 0, y: 600 + ROW_GAP })
    expect(next.layout.designs.get('b:desktop:light')).toMatchObject({ x: 1280 + FRAME_GAP })
    expect(next.glide?.to).toEqual(fitView(boundsOf(next.layout.designs.values())!, SCREEN, TITLE_SPACE))
    // Hiding the last theme does nothing
    expect(update(next, filter('themes', 'light', false, 1100))).toBe(next)
    // Hiding a size too
    expect(ids(update(next, filter('sizes', 'mobile', false, 1200)))).toEqual(['a:desktop:light', 'b:desktop:light', 'html'])
  })

  test('the pages of what they hide unload, and no picture is wanted of it; shown again, it is', () => {
    const ASK = pictureAsk(false, 1, 15)
    let start = run(
      initialState(SCREEN, { reducedMotion: true }),
      { type: 'open', view: { x: 0, y: 0, z: 0.5 }, now: 0 },
      { type: 'board', board: THEMED, now: 0 },
      { type: 'tick', now: SETTLE_MS },
      { type: 'pictures', ask: ASK, maker: 'server', kept: {}, progress: { done: 0, total: 0 }, now: SETTLE_MS },
    )
    // Every page near the view loaded, a few at a time
    for (let now = 300; [...start.pages.values()].some((page) => !page.loaded); now += 10) {
      const loading = [...start.pages].find(([, page]) => !page.loaded)![0]
      start = update(start, { type: 'page-loaded', id: loading, building: false, now })
    }
    expect(start.pages.has('a:mobile:dark')).toBe(true)
    const hidden = run(start, filter('themes', 'dark', false, 1000), { type: 'tick', now: 1000 + SETTLE_MS })
    expect([...hidden.pages.keys()].filter((id) => id.endsWith(':dark'))).toEqual([])
    expect(framesOf(hidden).has('a:mobile:dark')).toBe(false)
    const wanted = wantedPictures({ ...hidden, zoomedOut: true })
    expect(wanted.some((key) => key.includes('dark'))).toBe(false)
    const shown = run(hidden, filter('themes', 'dark', true, 2000), { type: 'tick', now: 2000 + SETTLE_MS })
    expect(wantedPictures({ ...shown, zoomedOut: true }).some((key) => key.includes('a:mobile:dark'))).toBe(true)
    expect(framesOf(shown).has('a:mobile:dark')).toBe(true)
  })

  test('the canvas starts with the filters kept for the tab; a design they hide is never selected', () => {
    const kept = keptFilters(JSON.parse(JSON.stringify({ sizes: ['mobile'], themes: [], other: 1 })))
    expect(kept).toEqual({ sizes: ['mobile'], themes: [] })
    expect(keptFilters(null)).toBe(NO_FILTERS)
    expect(keptFilters({ sizes: 'mobile', themes: [1, 'dark'] })).toEqual({ sizes: [], themes: ['dark'] })
    const state = run(initialState(SCREEN, { filters: kept }), { type: 'board', board: THEMED, now: 0 }, { type: 'open', view: null, now: 0 })
    expect(ids(state)).toEqual(['a:desktop:light', 'b:desktop:light', 'a:desktop:dark', 'html'])
    expect(update(state, { type: 'select', id: 'a:mobile:light', fit: false, now: 10 }).selected).toBeNull()
    const selected = update(state, { type: 'select', id: 'a:desktop:dark', fit: false, now: 10 })
    expect(update(selected, filter('themes', 'dark', false, 20)).selected).toBeNull()
  })

  test("the filters' menus list the board's sizes and themes, checked as the filters show them; the last one shown stays", () => {
    expect(filterMenuOf(THEMED, NO_FILTERS, 'sizes')).toEqual({
      kind: 'sizes',
      label: 'Sizes',
      filtered: false,
      options: [
        { name: 'mobile', note: '390 × 844', shown: true, last: false },
        { name: 'desktop', note: '1280 × 800', shown: true, last: false },
      ],
    })
    const dark = toggled(NO_FILTERS, THEMED, 'themes', 'dark', false)
    expect(filterMenuOf(THEMED, dark, 'themes')).toEqual({
      kind: 'themes',
      label: 'Themes 1/2',
      filtered: true,
      options: [
        { name: 'light', note: null, shown: true, last: true },
        { name: 'dark', note: null, shown: false, last: false },
      ],
    })
    expect(filterMenuOf(THEMED, dark, 'sizes')!.filtered).toBe(false)
    // One theme, or no sizes: nothing to choose, so no menu
    expect(filterMenuOf({ ...THEMED, themes: ['light'] }, NO_FILTERS, 'themes')).toBeNull()
    expect(filterMenuOf(BOARD, NO_FILTERS, 'sizes')).toBeNull()
  })

  test('on a new board, filters that would hide every size or every theme it has hide none of them', () => {
    const filters = { sizes: ['mobile'], themes: ['dark', 'sepia'] }
    expect(filtersOn(filters, THEMED)).toBe(filters)
    expect(filtersOn(filters, { ...THEMED, themes: ['dark'] })).toEqual({ sizes: ['mobile'], themes: [] })
    // Dark hidden, then the app keeps only its dark theme
    const DARK: Board = { ...THEMED, designs: THEMED.designs.filter((one) => one.theme !== 'light'), themes: ['dark'] }
    const state = update(opened(THEMED), filter('themes', 'dark', false, 1000))
    const next = update(state, { type: 'board', board: DARK, now: 2000 })
    expect(next.filters).toEqual(NO_FILTERS)
    expect(ids(next)).toEqual(['a:mobile:dark', 'a:desktop:dark', 'html'])
  })
})

describe('the list', () => {
  test('shows when the canvas opens as it did last time, else unless the screen is narrow', () => {
    expect([true, false].map((kept) => [listShownAtStart(kept, 390), listShownAtStart(kept, 1280)])).toEqual([
      [true, true],
      [false, false],
    ])
    // Nothing kept, or what the canvas couldn't have kept
    expect([null, 'shown'].map((kept) => [listShownAtStart(kept, NARROW - 1), listShownAtStart(kept, NARROW)])).toEqual([
      [false, true],
      [false, true],
    ])
  })

  /** A story file's two stories at one size in both themes, then two HTML files. */
  const story = (id: string, theme: 'light' | 'dark') =>
    design(`${id}:mobile:${theme}`, 'stories', 390, { size: 'mobile', theme, row: `mobile:${theme}`, column: id, height: 600, name: `${id} · mobile · ${theme}` })
  const LISTED: Board = {
    title: 'Listed',
    sections: [
      { id: 'stories', name: 'Members', description: 'src/Members.stories.ts', rows: [{ id: 'mobile:light' }, { id: 'mobile:dark' }] },
      { id: 'html', name: 'Screens' },
    ],
    designs: [
      story('typical', 'light'),
      story('typical', 'dark'),
      story('empty', 'light'),
      story('empty', 'dark'),
      design('home', 'html', 1280, { height: 800, name: 'Home', description: 'The front page' }),
      design('coffee', 'html', 1280, { height: 800, name: 'Café' }),
    ],
    sizes: [{ name: 'mobile', width: 390, height: 844 }],
    themes: ['light', 'dark'],
  }
  const STORIES = ['typical:mobile:light', 'empty:mobile:light', 'typical:mobile:dark', 'empty:mobile:dark']
  const listed = (state: CanvasState) => listOf(state).sections.map((section) => [section.id, section.items.map((item) => item.id)])
  const search = (text: string, now: number): CanvasEvent => ({ type: 'search', text, now })
  const hide = (ids: string[], hidden: boolean, now: number): CanvasEvent => ({ type: 'hide', ids, hidden, now })
  const fitsAll = (state: CanvasState) => fitView(boundsOf(state.layout.designs.values())!, SCREEN, TITLE_SPACE)

  test('it has each section with its designs, in the order the canvas reads, and their sizes', () => {
    const state = opened(LISTED)
    expect(state.order).toEqual([...STORIES, 'home', 'coffee'])
    const list = listOf(state)
    expect(list).toMatchObject({ title: 'Listed', grouped: true, count: '6', all: ['stories', 'html'], noMatch: false, empty: null })
    expect(list.can).toEqual({ unfold: false, fold: true, show: false, hide: true })
    expect(listed(state)).toEqual([
      ['stories', STORIES],
      ['html', ['home', 'coffee']],
    ])
    expect(list.sections[0]).toMatchObject({ name: 'Members', description: 'src/Members.stories.ts', hidden: false, folded: false, selected: false })
    expect(list.sections[0]!.items[0]).toEqual({ id: 'typical:mobile:light', name: 'typical · mobile · light', size: '390 × 600', selected: false })
    expect(list.sections[1]!.items[0]).toEqual({ id: 'home', name: 'Home', size: '1280 × 800', description: 'The front page', selected: false })
    // The design selected, and its section
    expect(list.selected).toBeNull()
    const selected = listOf(update(state, { type: 'select', id: 'home', fit: false, now: 500 }))
    expect(selected.selected).toBe('home')
    expect(selected.sections.map((section) => section.selected)).toEqual([false, true])
    expect(selected.sections[1]!.items[0]!.selected).toBe(true)
    // A design without a height: as tall as it starts, then as its page measured
    const growing = opened()
    expect(listOf(growing).sections[1]!.items[0]!.size).toBe(`780 × ${START_HEIGHT}`)
    const measured = update(growing, { type: 'measured', id: 'overview', width: 780, height: 1234, fonts: true, now: 500 })
    expect(listOf(measured).sections[1]!.items[0]!.size).toBe('780 × 1234')
    // A board without a title, of one section, which can't be folded or hidden
    const single = listOf(opened({ title: '', sections: [BOARD.sections[0]!], designs: BOARD.designs.slice(0, 3) }))
    expect(single).toMatchObject({ title: 'Designs', grouped: false, count: '3' })
    expect(single.can).toEqual({ unfold: false, fold: false, show: false, hide: false })
  })

  test('the filters leave their designs out of it, and it counts them', () => {
    const state = update(opened(LISTED), { type: 'filter', kind: 'themes', name: 'dark', shown: false, now: 1000 })
    expect(listed(state)).toEqual([
      ['stories', ['typical:mobile:light', 'empty:mobile:light']],
      ['html', ['home', 'coffee']],
    ])
    expect(listOf(state).count).toBe('4 of 6')
  })

  test("it has the filters' menus, under its search: one for the sizes and one for the themes, when the board has more than one", () => {
    // One size and two themes: only the themes can be filtered
    const state = opened(LISTED)
    expect(listOf(state).filters).toEqual([filterMenuOf(LISTED, NO_FILTERS, 'themes')!])
    const dark = update(state, { type: 'filter', kind: 'themes', name: 'dark', shown: false, now: 1000 })
    expect(listOf(dark).filters.map((menu) => [menu.kind, menu.label, menu.filtered])).toEqual([['themes', 'Themes 1/2', true]])
    // Sizes first, then themes
    const sized: Board = { ...LISTED, sizes: [...LISTED.sizes!, { name: 'desktop', width: 1280, height: 800 }] }
    expect(listOf(opened(sized)).filters.map((menu) => menu.kind)).toEqual(['sizes', 'themes'])
    // Nothing to filter: none, as before the designs come
    expect(listOf(opened()).filters).toEqual([])
    expect(LOADING_LIST.filters).toEqual([])
  })

  test('the search finds the designs with each of its words, whatever the case and the accents; the rest fade', () => {
    expect(searchWords('  Café  MOBILE ')).toEqual(['cafe', 'mobile'])
    expect(searchWords(' ')).toEqual([])
    const state = opened(LISTED)
    const dark = update(state, search('Typical DARK', 1000))
    expect(dark.query).toEqual(['typical', 'dark'])
    expect(listed(dark)).toEqual([['stories', ['typical:mobile:dark']]])
    expect(listOf(dark).count).toBe('1 of 6')
    // On the canvas, the designs it doesn't find stay where they are, faded
    expect(dark.layout).toBe(state.layout)
    expect([...overlay(dark).dimmed].sort()).toEqual(['coffee', 'empty:mobile:dark', 'empty:mobile:light', 'home', 'typical:mobile:light'])
    expect(overlay(state).dimmed.size).toBe(0)
    // The same words find the same, and the search keeps what was typed, for the list to show
    const same = update(dark, search(' typical   dark', 1100))
    expect(same.search).toBe(' typical   dark')
    expect(listOf(same).search).toBe(' typical   dark')
    expect(same.query).toBe(dark.query)
    expect(same.unfound).toBe(dark.unfound)
    expect(update(same, search(' typical   dark', 1150))).toBe(same)
    // By a name with an accent, a description, a section's name and its description (a story file)
    expect(listed(update(state, search('CAFE', 1000)))).toEqual([['html', ['coffee']]])
    expect(listed(update(state, search('front page', 1000)))).toEqual([['html', ['home']]])
    expect(listed(update(state, search('screens', 1000)))).toEqual([['html', ['home', 'coffee']]])
    expect(listed(update(state, search('members.stories', 1000)))).toEqual([['stories', STORIES]])
    // Finding nothing
    const none = update(state, search('zebra', 1000))
    expect(listOf(none)).toMatchObject({ sections: [], noMatch: true, count: '0 of 6' })
    expect(firstFound(none)).toBeNull()
    // The search cleared, every design shows again
    const cleared = update(dark, search('', 1200))
    expect(cleared.unfound.size).toBe(0)
    expect(listOf(cleared).count).toBe('6')
  })

  test('the first design the search finds is on the canvas, else in a hidden section', () => {
    const state = opened(LISTED)
    expect(firstFound(state)).toBe('typical:mobile:light')
    expect(listOf(update(state, search('dark', 1000))).first).toBe('typical:mobile:dark')
    expect(firstFound(update(state, search('dark', 1000)))).toBe('typical:mobile:dark')
    const hidden = update(state, hide(['stories'], true, 1000))
    expect(firstFound(hidden)).toBe('home')
    expect(firstFound(update(hidden, search('empty', 1100)))).toBe('empty:mobile:light')
    // Never one the filters hide
    expect(firstFound(run(state, { type: 'filter', kind: 'themes', name: 'light', shown: false, now: 1000 }, search('typical', 1100)))).toBe('typical:mobile:dark')
  })

  test("a section hidden leaves the canvas, its designs listed faded; one selected isn't any more", () => {
    const state = update(opened(LISTED), { type: 'select', id: 'empty:mobile:dark', fit: false, now: 500 })
    const hidden = run(state, hide(['stories'], true, 1000), { type: 'tick', now: 1000 + SETTLE_MS })
    expect(hidden.hidden).toEqual(new Set(['stories']))
    expect([...hidden.layout.designs.keys()]).toEqual(['home', 'coffee'])
    expect(hidden.selected).toBeNull()
    expect([...hidden.pages.keys()].some((id) => STORIES.includes(id))).toBe(false)
    expect(framesOf(hidden).has('typical:mobile:light')).toBe(false)
    const list = listOf(hidden)
    expect(list.sections.map((section) => [section.id, section.hidden])).toEqual([
      ['stories', true],
      ['html', false],
    ])
    expect(list.sections[0]!.items).toHaveLength(4)
    expect(list).toMatchObject({ count: '2 of 6', empty: null, can: { show: true, hide: true } })
    // Still fitting everything, as when it opened: it fits what's left
    expect(hidden.autoFit).toBe('all')
    expect(hidden.view).toEqual(fitsAll(hidden))
    // Shown again
    const shown = update(hidden, hide(['stories'], false, 2000))
    expect(shown.hidden.size).toBe(0)
    expect(shown.layout.designs.size).toBe(6)
    expect(update(shown, hide(['stories'], false, 2100))).toBe(shown)
  })

  test('with nothing of the canvas in sight once a section is hidden, it glides to fit what is left; otherwise it stays', () => {
    const state = opened(LISTED)
    // Fitted to a page right of the stories, then its section hidden
    const near = run(state, { type: 'select', id: 'coffee', fit: true, now: 500 }, { type: 'tick', now: 5000 })
    const away = update(near, hide(['html'], true, 6000))
    expect(away.glide?.to).toEqual(fitsAll(away))
    // Zoomed in on the middle, where stories still are, the other section hidden
    const zoomed = run(state, { type: 'zoom', factor: 1.25, now: 500 }, { type: 'tick', now: 5000 })
    const stays = update(zoomed, hide(['html'], true, 6000))
    expect(stays.glide).toBeNull()
    expect(stays.view).toEqual(zoomed.view)
  })

  test("Alt + a section's eye shows it alone, and again shows them all; every section hidden, the canvas says so", () => {
    const state = opened(LISTED)
    const alone = update(state, { type: 'solo', id: 'html', now: 1000 })
    expect(alone.hidden).toEqual(new Set(['stories']))
    expect(update(alone, { type: 'solo', id: 'html', now: 1100 }).hidden).toEqual(new Set())
    expect(update(alone, { type: 'solo', id: 'stories', now: 1100 }).hidden).toEqual(new Set(['html']))
    expect(update(state, { type: 'solo', id: 'nowhere', now: 1000 })).toBe(state)
    const none = update(state, hide(['stories', 'html'], true, 1000))
    expect(none.layout.designs.size).toBe(0)
    expect(listOf(none)).toMatchObject({ count: '0 of 6', empty: 'Every section is hidden.', can: { show: true, hide: false } })
    // The filters show only designs of hidden sections
    const SIZED: Board = {
      title: 'Sized',
      sections: [
        { id: 'phones', name: 'Phones' },
        { id: 'desks', name: 'Desks' },
      ],
      designs: [design('phone', 'phones', 390, { size: 'mobile', height: 844 }), design('desk', 'desks', 1280, { size: 'desktop', height: 800 })],
      sizes: [
        { name: 'mobile', width: 390, height: 844 },
        { name: 'desktop', width: 1280, height: 800 },
      ],
    }
    const left = run(opened(SIZED), hide(['phones'], true, 1000), { type: 'filter', kind: 'sizes', name: 'desktop', shown: false, now: 1100 })
    expect(listOf(left).empty).toBe('The designs the filters show are all in hidden sections.')
  })

  test('a board of one section shows it, hidden or not', () => {
    const ONE: Board = { ...LISTED, sections: [LISTED.sections[0]!], designs: LISTED.designs.filter((one) => one.section === 'stories') }
    const state = run(initialState(SCREEN, { hidden: ['stories'] }), { type: 'board', board: ONE, now: 0 }, { type: 'open', view: null, now: 0 })
    expect([...state.layout.designs.keys()]).toEqual(STORIES)
    expect(listOf(state).sections[0]).toMatchObject({ hidden: false, folded: false })
    // Another section comes: then it's hidden
    expect([...update(state, { type: 'board', board: LISTED, now: 1000 }).layout.designs.keys()]).toEqual(['home', 'coffee'])
  })

  test('sections fold in the list only; a search opens them, and one folded while it runs stays folded until it ends', () => {
    const state = opened(LISTED)
    const folded = update(state, { type: 'fold', ids: ['stories'], folded: true, now: 1000 })
    expect(folded.folded).toEqual(new Set(['stories']))
    expect(folded.layout).toBe(state.layout)
    expect(listOf(folded).sections.map((section) => section.folded)).toEqual([true, false])
    expect(listOf(folded).can).toMatchObject({ unfold: true, fold: true })
    expect(update(folded, { type: 'fold', ids: ['stories'], folded: true, now: 1100 })).toBe(folded)
    // A folded section says it holds the design selected
    expect(listOf(update(folded, { type: 'select', id: 'typical:mobile:dark', fit: false, now: 1100 })).sections[0]).toMatchObject({ folded: true, selected: true })
    // Searching
    const searching = update(folded, search('typical', 1200))
    expect(listOf(searching).sections[0]!.folded).toBe(false)
    const refolded = update(searching, { type: 'fold', ids: ['stories'], folded: true, now: 1300 })
    expect(listOf(refolded).sections[0]!.folded).toBe(true)
    expect(refolded.folded).toEqual(new Set(['stories']))
    expect(listOf(update(refolded, search('typical dark', 1400))).sections[0]!.folded).toBe(true)
    const unfolded = update(refolded, { type: 'fold', ids: ['stories'], folded: false, now: 1500 })
    expect(unfolded.folded).toEqual(new Set(['stories'])) // as it was before the search
    // The search over, as before it; searching again opens them again
    const over = update(refolded, search('', 1600))
    expect(listOf(over).sections.map((section) => section.folded)).toEqual([true, false])
    expect(listOf(update(over, search('mobile', 1700))).sections[0]!.folded).toBe(false)
  })

  test('the canvas starts with the sections hidden and folded before', () => {
    const state = run(initialState(SCREEN, { hidden: ['html'], folded: ['stories'] }), { type: 'board', board: LISTED, now: 0 }, { type: 'open', view: null, now: 0 })
    expect([...state.layout.designs.keys()]).toEqual(STORIES)
    expect(listOf(state).sections.map((section) => [section.id, section.hidden, section.folded])).toEqual([
      ['stories', false, true],
      ['html', true, false],
    ])
  })

  test('going to a design shows its section, its size and its theme, selects it and fits it', () => {
    const state = run(
      opened(LISTED),
      hide(['stories'], true, 1000),
      { type: 'filter', kind: 'themes', name: 'dark', shown: false, now: 1100 },
      { type: 'tick', now: 5000 },
    )
    expect(state.layout.designs.has('empty:mobile:dark')).toBe(false)
    const went = update(state, { type: 'go', id: 'empty:mobile:dark', now: 6000 })
    expect(went.hidden.size).toBe(0)
    expect(went.filters).toEqual(NO_FILTERS)
    expect(went.selected).toBe('empty:mobile:dark')
    expect(went.autoFit).toBeNull()
    expect(went.glide?.to).toEqual(fitView(went.layout.designs.get('empty:mobile:dark')!, SCREEN, NAME_SPACE))
    // The rest stay as they were
    const home = update(state, { type: 'go', id: 'home', now: 6000 })
    expect(home.hidden).toEqual(new Set(['stories']))
    expect(home.filters).toEqual({ sizes: [], themes: ['dark'] })
    expect(home.selected).toBe('home')
    const light = update(state, { type: 'go', id: 'typical:mobile:light', now: 6000 })
    expect(light.hidden.size).toBe(0)
    expect(light.filters).toEqual({ sizes: [], themes: ['dark'] })
    // A design the board doesn't have
    expect(update(state, { type: 'go', id: 'nowhere', now: 6000 })).toBe(state)
  })

  test('as the list comes or goes, the canvas moves with it, unless it fits what it fitted again', () => {
    const state = opened(LISTED)
    expect(update(state, { type: 'pan', dx: -272, dy: 0, now: 1000 })).toBe(state)
    const zoomed = run(state, { type: 'zoom', factor: 1.25, now: 500 }, { type: 'tick', now: 5000 })
    const panned = update(zoomed, { type: 'pan', dx: -272, dy: 0, now: 6000 })
    expect(panned.view).toEqual({ ...zoomed.view, x: zoomed.view.x - 272 })
    expect(panned.moving).toBe(true)
    expect(update(zoomed, { type: 'pan', dx: 0, dy: 0, now: 6000 })).toBe(zoomed)
  })
})

describe('links', () => {
  /** A story at two sizes in both themes, then HTML designs in a folder, one that grows. */
  const story = (size: string, width: number, theme: 'light' | 'dark') =>
    design(`poll--typical:${size}:${theme}`, 'stories', width, {
      url: `/__melzin/frame?file=src/Poll.stories.ts&story=Typical&theme=${theme}`,
      size,
      theme,
      row: `${size}:${theme}`,
      column: 'poll--typical',
      height: 600,
    })
  const LINKED: Board = {
    title: 'Linked',
    sections: [
      { id: 'stories', name: 'Poll', rows: ['mobile:light', 'mobile:dark', 'desktop:light', 'desktop:dark'].map((id) => ({ id })) },
      { id: 'html', name: 'Screens' },
    ],
    designs: [
      story('mobile', 390, 'light'),
      story('mobile', 390, 'dark'),
      story('desktop', 1280, 'light'),
      story('desktop', 1280, 'dark'),
      design('screens-home', 'html', 1280, { url: '/design/01-screens/home.html' }),
      design('screens-cafe', 'html', 1280, { url: encodeURI('/design/01-screens/café menu.html'), height: 800 }),
    ],
    sizes: [
      { name: 'mobile', width: 390, height: 844 },
      { name: 'desktop', width: 1280, height: 800 },
    ],
    themes: ['light', 'dark'],
  }
  const filter = (kind: 'sizes' | 'themes', name: string, shown: boolean, now: number): CanvasEvent => ({ type: 'filter', kind, name, shown, now })
  const select = (id: string, now: number): CanvasEvent => ({ type: 'select', id, fit: false, now })

  test('a link names a design by its id, a story by its id, or an HTML design by its file', () => {
    const state = opened(LINKED)
    expect(linkedDesign(state, 'poll--typical:desktop:dark')).toBe('poll--typical:desktop:dark')
    // A story: its first design, or the first the filters show
    expect(linkedDesign(state, 'poll--typical')).toBe('poll--typical:mobile:light')
    expect(linkedDesign(update(state, filter('themes', 'light', false, 1000)), 'poll--typical')).toBe('poll--typical:mobile:dark')
    // A file: from the project's folder or the end of its path, with or without .html
    for (const name of ['design/01-screens/home.html', '/design/01-screens/home', '01-screens/home', 'home.html', 'home']) {
      expect(linkedDesign(state, name)).toBe('screens-home')
    }
    expect(linkedDesign(state, 'café menu')).toBe('screens-cafe')
    // Not the end of a file's name, nor a story's frame
    expect(linkedDesign(state, 'me')).toBeNull()
    expect(linkedDesign(state, 'frame')).toBeNull()
    expect(linkedDesign(state, '')).toBeNull()
  })

  test('the address follows the design selected, and the sizes and themes shown when some are hidden', () => {
    const state = opened(LINKED)
    expect(linkOf(state)).toBe('')
    const selected = update(state, select('poll--typical:mobile:dark', 500))
    expect(linkOf(selected)).toBe('#poll--typical:mobile:dark')
    expect(linkOf(update(state, select('screens-cafe', 500)))).toBe('#screens-cafe')
    const filtered = run(selected, filter('themes', 'light', false, 1000), filter('sizes', 'desktop', false, 1100))
    expect(linkOf(filtered)).toBe('?sizes=mobile&themes=dark#poll--typical:mobile:dark')
    // Names the board doesn't have don't count
    expect(linkOf(run(initialState(SCREEN, { filters: { sizes: ['watch'], themes: [] } }), { type: 'board', board: LINKED, now: 0 }))).toBe('')
  })

  test("a link's query says which sizes and which themes show; a kind it doesn't list shows them all", () => {
    expect(linkFilters(LINKED, { sizes: 'mobile', themes: null })).toEqual({ sizes: ['desktop'], themes: [] })
    expect(linkFilters(LINKED, { sizes: 'desktop, mobile', themes: 'dark' })).toEqual({ sizes: [], themes: ['light'] })
    // None the board has: the canvas's own filters apply
    expect(linkFilters(LINKED, { sizes: 'watch', themes: '' })).toBeNull()
    expect(linkFilters(LINKED, { sizes: null, themes: null })).toBeNull()
    // What the address says, the canvas opened on it says again
    const filters = linkFilters(LINKED, { sizes: 'mobile', themes: 'dark' })!
    const state = run(initialState(SCREEN, { filters }), { type: 'board', board: LINKED, now: 0 }, { type: 'open', view: null, now: 0 })
    expect([...state.layout.designs.keys()]).toEqual(['poll--typical:mobile:dark', 'screens-home', 'screens-cafe'])
    expect(linkOf(state)).toBe('?sizes=mobile&themes=dark')
  })

  test('opened on a link, the canvas shows its design, fitted at once, and keeps fitting it; a link followed later glides there', () => {
    const start = run(
      initialState(SCREEN, { hidden: ['html'], filters: { sizes: [], themes: ['dark'] } }),
      { type: 'open', view: null, now: 0 },
      { type: 'board', board: LINKED, now: 0 },
    )
    expect(start.layout.designs.has('screens-home')).toBe(false)
    const fits = (state: CanvasState, id: string) => fitView(state.layout.designs.get(id)!, SCREEN, NAME_SPACE)
    const open = update(start, { type: 'link', name: 'home', open: true, now: 0 })
    expect(open.hidden.size).toBe(0)
    expect(open.selected).toBe('screens-home')
    expect(open.glide).toBeNull()
    expect(open.autoFit).toBe('screens-home')
    expect(open.view).toEqual(fits(open, 'screens-home'))
    // Its page measured, it's fitted again
    const measured = update(open, { type: 'measured', id: 'screens-home', width: 1280, height: 2400, fonts: true, now: 300 })
    expect(measured.layout.designs.get('screens-home')!.height).toBe(2400)
    expect(measured.view).toEqual(fits(measured, 'screens-home'))
    // A link that names nothing
    expect(update(measured, { type: 'link', name: 'nowhere', open: false, now: 1000 })).toBe(measured)
    // Followed later, to a design the filters hide
    const later = update(measured, { type: 'link', name: 'poll--typical:desktop:dark', open: false, now: 1000 })
    expect(later.filters).toEqual(NO_FILTERS)
    expect(later.selected).toBe('poll--typical:desktop:dark')
    expect(later.autoFit).toBeNull()
    expect(later.glide?.to).toEqual(fits(later, 'poll--typical:desktop:dark'))
  })

  test("back from a design's own page, the canvas stays on the view it had when the design shows in it, else fits it", () => {
    const rect = run(initialState(SCREEN), { type: 'board', board: LINKED, now: 0 }).layout.designs.get('screens-home')!
    /** The view of last time, with the design's corner at (x, y) on the screen, at half its size. */
    const backTo = (x: number, y: number) => {
      const view = { x: x - rect.x / 2, y: y - rect.y / 2, z: 0.5 }
      return { view, state: run(initialState(SCREEN), { type: 'open', view, now: 0 }, { type: 'board', board: LINKED, now: 0 }) }
    }
    const fitted = (state: CanvasState) => fitView(state.layout.designs.get('screens-home')!, SCREEN, NAME_SPACE)

    // In sight: selected where it is
    const near = backTo(100, 80)
    const back = update(near.state, { type: 'link', name: 'screens-home', open: true, kept: true, now: 0 })
    expect(back.selected).toBe('screens-home')
    expect(back.view).toEqual(near.view)
    expect(back.autoFit).toBeNull()
    expect(back.glide).toBeNull()
    // Not back from it, as a link opened anew: fitted, as ever
    expect(update(near.state, { type: 'link', name: 'screens-home', open: true, now: 0 }).view).toEqual(fitted(near.state))
    // Well off the screen: fitted
    const far = backTo(SCREEN.width * (1 + AWAY_MARGIN) + 10, 80)
    const fit = update(far.state, { type: 'link', name: 'screens-home', open: true, kept: true, now: 0 })
    expect(fit.selected).toBe('screens-home')
    expect(fit.view).toEqual(fitted(fit))
    expect(fit.autoFit).toBe('screens-home')
    // Hidden by the filters it had: shown again, which moves the designs, then fitted
    const hidden = run(initialState(SCREEN, { filters: { sizes: [], themes: ['dark'] } }), { type: 'open', view: near.view, now: 0 }, { type: 'board', board: LINKED, now: 0 })
    const shown = update(hidden, { type: 'link', name: 'poll--typical:desktop:dark', open: true, kept: true, now: 0 })
    expect(shown.filters).toEqual(NO_FILTERS)
    expect(shown.selected).toBe('poll--typical:desktop:dark')
  })
})

describe('keys', () => {
  /** Stories a and b in rows, b skipping one, then two HTML designs. */
  const story = (id: string, size: string, width: number, theme: string) =>
    design(`${id}:${size}:${theme}`, 'stories', width, { size, theme, row: `${size}:${theme}`, column: id, height: 600 })
  const KEYED: Board = {
    title: 'Keyed',
    sections: [
      { id: 'stories', name: 'Stories', rows: [{ id: 'mobile:light' }, { id: 'mobile:dark' }, { id: 'desktop:light' }] },
      { id: 'html', name: 'Screens' },
    ],
    designs: [
      story('a', 'mobile', 390, 'light'),
      story('b', 'mobile', 390, 'light'),
      story('a', 'mobile', 390, 'dark'),
      story('a', 'desktop', 1280, 'light'),
      story('b', 'desktop', 1280, 'light'),
      design('home', 'html', 1280, { height: 800 }),
      design('about', 'html', 1280, { height: 800 }),
    ],
  }
  const from = (state: CanvasState, id: string | null) => ({ ...state, selected: id })

  test("each key's command, as htmlboard has them", () => {
    const key = (key: string, code: string, shift = false) => commandOf({ key, code, shift, ctrl: false })
    expect(key('!', 'Digit1', true)).toBe('fit-all')
    expect(key('f', 'KeyF')).toBe('fit-all')
    expect(key('@', 'Digit2', true)).toBe('fit-selected')
    expect(key(')', 'Digit0', true)).toBe('actual-size')
    expect(key('0', 'Digit0')).toBe('actual-size')
    expect([key('=', 'Equal'), key('+', 'Equal', true), key('+', 'NumpadAdd')]).toEqual(['zoom-in', 'zoom-in', 'zoom-in'])
    expect([key('-', 'Minus'), key('_', 'Minus', true), key('-', 'NumpadSubtract')]).toEqual(['zoom-out', 'zoom-out', 'zoom-out'])
    expect(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].map((name) => key(name, name))).toEqual(['previous', 'next', 'up', 'down'])
    expect(key('Enter', 'Enter')).toBe('open')
    expect([key('c', 'KeyC'), key('s', 'KeyS'), key('S', 'KeyS', true)]).toEqual(['copy', 'save', 'save-elsewhere'])
    expect(key('R', 'KeyR', true)).toBe('reload')
    expect(key('/', 'Slash')).toBe('search')
    expect(key('?', 'Slash', true)).toBe('help')
    expect([key('\\', 'Backslash'), key('[', 'BracketLeft'), key(']', 'BracketRight')]).toEqual(['list', 'list', 'list'])
    expect(key('Escape', 'Escape')).toBe('escape')
    // htmlboard's categories: Melzin has its size filter instead
    expect(key('1', 'Digit1')).toBeNull()
    expect(key('x', 'KeyX')).toBeNull()
  })

  test("with Ctrl or ⌘, only C is the canvas's: it copies a reference; the others are the browser's", () => {
    const ctrl = (key: string, code: string, shift = false) => commandOf({ key, code, shift, ctrl: true })
    expect([ctrl('c', 'KeyC'), ctrl('C', 'KeyC')]).toEqual(['copy-reference', 'copy-reference'])
    // Ctrl + Shift + C is the browser's inspector, and Ctrl + F, S, R, + and 0 its own
    const others = [ctrl('C', 'KeyC', true), ctrl('f', 'KeyF'), ctrl('s', 'KeyS'), ctrl('r', 'KeyR'), ctrl('+', 'Equal', true), ctrl('0', 'Digit0'), ctrl('ArrowRight', 'ArrowRight')]
    expect(others).toEqual(others.map(() => null))
  })

  test('← and → go through the designs in the order the canvas reads, round from one end to the other', () => {
    const state = opened(KEYED)
    expect(steppedTo(state, 'next')).toBe('a:mobile:light')
    expect(steppedTo(state, 'previous')).toBe('about')
    expect(steppedTo(from(state, 'b:mobile:light'), 'next')).toBe('a:mobile:dark')
    expect(steppedTo(from(state, 'about'), 'next')).toBe('a:mobile:light')
    expect(steppedTo(from(state, 'a:mobile:light'), 'previous')).toBe('about')
    // Only what the search finds, and what's on the canvas
    const found = update(state, { type: 'search', text: 'desktop', now: 1000 })
    expect(steppedTo(found, 'next')).toBe('a:desktop:light')
    expect(steppedTo(from(found, 'b:desktop:light'), 'next')).toBe('a:desktop:light')
    const hidden = update(state, { type: 'hide', ids: ['stories'], hidden: true, now: 1000 })
    expect(steppedTo(hidden, 'next')).toBe('home')
    expect(steppedTo(update(state, { type: 'search', text: 'nothing', now: 1000 }), 'next')).toBeNull()
  })

  test('↑ and ↓ go to the row above or below: to the same story there, else the design nearest along it', () => {
    const state = opened(KEYED)
    expect(steppedTo(from(state, 'a:mobile:light'), 'down')).toBe('a:mobile:dark')
    expect(steppedTo(from(state, 'a:mobile:dark'), 'down')).toBe('a:desktop:light')
    // b has no dark design: the nearest one in that row
    expect(steppedTo(from(state, 'b:mobile:light'), 'down')).toBe('a:mobile:dark')
    expect(steppedTo(from(state, 'b:desktop:light'), 'up')).toBe('a:mobile:dark')
    // Into the next section, and back
    expect(steppedTo(from(state, 'b:desktop:light'), 'down')).toBe('about')
    expect(steppedTo(from(state, 'home'), 'up')).toBe('a:desktop:light')
    // Nothing further that way
    expect(steppedTo(from(state, 'about'), 'down')).toBeNull()
    expect(steppedTo(from(state, 'b:mobile:light'), 'up')).toBeNull()
    // None selected: the first, or the last
    expect(steppedTo(state, 'down')).toBe('a:mobile:light')
    expect(steppedTo(state, 'up')).toBe('about')
  })

  test('an arrow selects the design it goes to and fits it; with nowhere to go, nothing changes', () => {
    const state = opened(KEYED)
    const stepped = update(state, { type: 'step', direction: 'next', now: 1000 })
    expect(stepped.selected).toBe('a:mobile:light')
    expect(stepped.autoFit).toBeNull()
    expect(stepped.glide?.to).toEqual(fitView(stepped.layout.designs.get('a:mobile:light')!, SCREEN, NAME_SPACE))
    const top = run(stepped, { type: 'tick', now: 5000 })
    expect(update(top, { type: 'step', direction: 'up', now: 6000 })).toBe(top)
  })
})

describe('a design as an image', () => {
  const at = (state: CanvasState, id: string) => {
    const box = toScreen(state.view, state.layout.designs.get(id)!)
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const hover = (state: CanvasState, id: string, now: number) => update(state, { type: 'pointermove', pointer: 1, point: at(state, id), hover: true, now })

  test('its page loads at once, wherever it is, even while the canvas moves, and is drawn until the image is made', () => {
    const state = run(initialState(SCREEN), { type: 'open', view: { x: 0, y: 0, z: 1 }, now: 0 }, { type: 'board', board: BOARD, now: 0 }, { type: 'tick', now: SETTLE_MS })
    expect(overlay(state).away.has('overview')).toBe(true)
    expect([...state.pages.values()].filter((page) => !page.loaded)).toHaveLength(LOADING_AT_ONCE)
    const moving = update(state, { type: 'wheel', x: 700, y: 450, dx: 0, dy: 10, mode: 0, zoom: false, shift: false, now: 900 })
    const asked = update(moving, { type: 'export', id: 'overview', now: 1000 })
    expect(asked.exporting).toEqual({ id: 'overview', since: 1000, ready: false })
    expect(asked.pages.has('overview')).toBe(true)
    expect(overlay(asked).away.has('overview')).toBe(false)
    // Ready once it could be pictured: drawn a moment, and built
    expect(asked.pages.get('overview')!.drawnSince).toBe(1000)
    const loaded = update(asked, { type: 'page-loaded', id: 'overview', building: false, now: 1100 })
    expect(framesOf(loaded).get('overview')!.pageDrawn).toBe(true)
    expect(update(loaded, { type: 'tick', now: 1399 }).exporting!.ready).toBe(false)
    const ready = update(loaded, { type: 'tick', now: 1400 })
    expect(ready.exporting!.ready).toBe(true)
    // Made: away again
    const made = update(ready, { type: 'export', id: null, now: 1500 })
    expect(made.exporting).toBeNull()
    expect(overlay(made).away.has('overview')).toBe(true)
  })

  test(`a page that doesn't load is drawn as it is after ${EXPORT_WAIT_MS / 1000} s; a design that leaves the canvas has none`, () => {
    const state = opened()
    const waiting = update(state, { type: 'export', id: 'home', now: 1000 })
    expect(nextTick(waiting)).toBeLessThanOrEqual(1000 + EXPORT_WAIT_MS)
    expect(update(waiting, { type: 'tick', now: 1000 + EXPORT_WAIT_MS - 1 }).exporting!.ready).toBe(false)
    expect(update(waiting, { type: 'tick', now: 1000 + EXPORT_WAIT_MS }).exporting!.ready).toBe(true)
    expect(update(waiting, { type: 'hide', ids: ['screens'], hidden: true, now: 1100 }).exporting).toBeNull()
    expect(update(state, { type: 'export', id: 'nowhere', now: 1000 })).toBe(state)
  })

  test('the buttons that copy, save and open go over the top right corner of the design under the pointer, its name making room', () => {
    const state = opened()
    expect(overlay(state).actions).toBeNull()
    const hovered = hover(state, 'about', 500)
    const box = toScreen(hovered.view, hovered.layout.designs.get('about')!)
    const { actions, names } = overlay(hovered)
    expect(actions).toEqual({ id: 'about', x: box.x + box.width - ACTIONS_SIZE.width, y: box.y - ACTIONS_SIZE.height - 4, below: false, busy: false })
    const name = names.find((each) => each.id === 'about')!
    expect(name.width).toBe(actions!.x - name.x - 8)
    // No room above it: inside its top; a design too short for that too: below it
    const top = run(initialState(SCREEN), { type: 'open', view: { x: 0, y: 10, z: 0.5 }, now: 0 }, { type: 'board', board: BOARD, now: 0 })
    expect(overlay(hover(top, 'home', 500)).actions).toMatchObject({ y: 16, below: false })
    const far = run(initialState(SCREEN), { type: 'open', view: { x: 0, y: 10, z: 0.03 }, now: 0 }, { type: 'board', board: BOARD, now: 0 })
    expect(overlay(hover(far, 'home', 500)).actions).toMatchObject({ y: 10 + 820 * 0.03 + 4, below: true })
    // Busy while an image is made; gone while a drag moves the canvas
    expect(overlay(update(hovered, { type: 'export', id: 'about', now: 600 })).actions!.busy).toBe(true)
    // On a screen without hover, over the design selected
    const touch = run(initialState(SCREEN, { hoverless: true }), { type: 'board', board: BOARD, now: 0 }, { type: 'open', view: null, now: 0 })
    expect(overlay(touch).actions).toBeNull()
    expect(overlay(update(touch, { type: 'select', id: 'phone', fit: false, now: 500 })).actions!.id).toBe('phone')
  })
})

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
  TOOLBAR_SPACE,
  wheelView,
  zoomAt,
} from '../src/canvas/core/camera.ts'
import { filtersOn, isShown, keptFilters, NO_FILTERS, optionsOf, toggled } from '../src/canvas/core/filters.ts'
import { gridOf, labels, NAME_SPACE, TITLE_FONT, TITLE_MIN, TITLE_SPACE } from '../src/canvas/core/labels.ts'
import { FRAME_GAP, layout, ROW_GAP, SECTION_GAP, START_HEIGHT } from '../src/canvas/core/layout.ts'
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
  pictureKey,
  pictureParams,
  PICTURES_AT_ONCE,
  QUIET_MS,
  type Picture,
} from '../src/canvas/core/pictures.ts'
import { AWAY_MARGIN, distanceOf, isAway } from '../src/canvas/core/sight.ts'
import {
  DOUBLE_MS,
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
    const ASK = pictureAsk(false, 1)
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
  const ASK = pictureAsk(false, 1)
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

  test('a picture is kept per design, system mode and scale, sharp at the screen’s density', () => {
    expect(pictureAsk(false, 1)).toEqual({ scheme: 'light', scale: PICTURE_ZOOM })
    expect(pictureAsk(true, 2)).toEqual({ scheme: 'dark', scale: 0.5 })
    expect(pictureAsk(false, 3).scale).toBe(0.5)
    expect(pictureAsk(false, 1.5).scale).toBe(0.375)
    expect(pictureParams({ scheme: 'dark', scale: '0.5' })).toEqual({ scheme: 'dark', scale: 0.5 })
    expect(pictureParams({ scheme: 'sepia', scale: 9 })).toEqual({ scheme: 'light', scale: PICTURE_ZOOM })
    expect(designKey(home)).toBe('/home.html|1280|820')
    expect(designKey(overview)).toBe('/overview.html|780|')
    expect(pictureKey(home, { scheme: 'dark', scale: 0.5 })).toBe('/home.html|1280|820|dark|0.5')
    expect(designKeyOf(pictureKey(overview, ASK))).toBe(designKey(overview))
  })

  test('a picture shows its page as it is: at its frame’s size, in the mode and scale shown, of files unchanged since', () => {
    const picture: Picture = { url: '/a.webp', width: 1280, height: 820, ...ASK, fresh: true }
    const size = { width: 1280, height: 820 }
    expect(isFresh(picture, size, ASK, undefined)).toBe(true)
    expect(isFresh({ ...picture, fresh: false }, size, ASK, undefined)).toBe(false)
    expect(isFresh(picture, { width: 1280, height: 900 }, ASK, undefined)).toBe(false)
    expect(isFresh(picture, size, pictureAsk(true, 1), undefined)).toBe(false)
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
    const dark = update(shown, { type: 'ask', ask: pictureAsk(true, 1), now: 400 })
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
    expect(update(state, { type: 'ask', ask: pictureAsk(true, 1), now: 300 }).coming.size).toBe(0)
  })

  test('a picture sizes a design that grows with its page, until its page loads', () => {
    const state = update(zoomedOut(), { type: 'picture', ask: ASK, key: designKey(overview), picture: kept('/o.webp', 1900), now: 300 })
    expect(state.layout.designs.get('overview')!.height).toBe(1900)
    expect(wantedPictures(state)).not.toContain(designKey(overview))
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

  test(`a page that says it's building is pictured once it says it's done, or ${LOAD_MS / 1000} s after it loaded`, () => {
    let state = zoomedOut('canvas')
    state = run(state, { type: 'page-loaded', id: 'phone', building: true, now: 300 }, { type: 'page-loaded', id: 'about', building: false, now: 300 })
    state = update(state, { type: 'tick', now: 300 + QUIET_MS })
    expect([...state.picturing.keys()]).toEqual(['about'])
    expect(nextTick(state)).toBe(300 + LOAD_MS)
    expect(update(state, { type: 'tick', now: 300 + LOAD_MS }).picturing.has('phone')).toBe(true)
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
    expect(framesOf(rebuilding).get('phone')).toEqual({ picture: 'blob:phone', pictureShown: true, pageDrawn: true })
    // Still building, it's the same load; once built, it's pictured again
    const still = update(rebuilding, { type: 'page-changed', id: 'phone', building: true, now: 2100 })
    expect(still.pages.get('phone')!.load).toBe(rebuilding.pages.get('phone')!.load)
    const built = run(still, { type: 'page-changed', id: 'phone', building: false, now: 2200 }, { type: 'tick', now: 2200 + QUIET_MS })
    expect(built.picturing.get('phone')?.load).toBe(rebuilding.pages.get('phone')!.load)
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
    const ASK = pictureAsk(false, 1)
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

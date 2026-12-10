// Picking on the canvas, in its core: a click inside the design selected asks for the element under
// the pointer, the shell's answer becomes the pick, and the report the canvas tells the server says
// what it shows. All of it pure, so tested without a browser (state.test.ts has the browser).

import { describe, expect, test } from 'bun:test'
import { toScreen } from '../src/canvas/core/camera.ts'
import { escapeOf, referenceOf, sourceSaid, stateReport, type PageElement } from '../src/canvas/core/pick.ts'
import { DRAWN_MS, PICTURE_ZOOM } from '../src/canvas/core/pictures.ts'
import { DOUBLE_MS, initialState, overlay, SETTLE_MS, update, type CanvasEvent, type CanvasState } from '../src/canvas/core/state.ts'
import type { Board, Design, Point } from '../src/canvas/core/types.ts'

const POLL = 'stories:src/Poll.stories.ts'
const SCREENS = 'html:design:screens'

const design = (id: string, section: string, width: number, more: Partial<Design> = {}): Design => ({ id, url: `/${id}.html`, name: id, section, width, ...more })
const frame = (story: string, theme: string) => `/__melzin/frame?file=src%2FPoll.stories.ts&story=${story}&theme=${theme}`

/** A story at mobile in two themes, whose pages grow, and an HTML design of a fixed size. */
const BOARD: Board = {
  title: 'Project',
  sections: [
    { id: POLL, name: 'Poll', description: 'src/Poll.stories.ts' },
    { id: SCREENS, name: 'Screens' },
  ],
  designs: [
    design('poll--typical:mobile:light', POLL, 390, { url: frame('Typical', 'light'), name: 'Typical · light', ref: 'src/Poll.stories.ts:Typical', size: 'mobile', theme: 'light' }),
    design('poll--typical:mobile:dark', POLL, 390, { url: frame('Typical', 'dark'), name: 'Typical · dark', ref: 'src/Poll.stories.ts:Typical', size: 'mobile', theme: 'dark' }),
    design('home', SCREENS, 1280, { height: 820, ref: 'design/home.html' }),
  ],
  sizes: [{ name: 'mobile', width: 390, height: 844 }],
  themes: ['light', 'dark'],
}

const SCREEN = { width: 1400, height: 900 }
const LIGHT = 'poll--typical:mobile:light'
const DARK = 'poll--typical:mobile:dark'

/** What the shell finds at a point of a page. */
const TITLE: PageElement = { selector: '.title', text: 'Hello', box: { x: 16, y: 20, width: 200, height: 32 } }
const BUTTON: PageElement = { selector: 'button.vote', text: 'Vote', box: { x: 16, y: 300, width: 120, height: 40 } }

function run(state: CanvasState, ...events: CanvasEvent[]): CanvasState {
  return events.reduce(update, state)
}

/**
 * The canvas fitted to every design, without motion, once it has stopped: each page loaded, as the
 * canvas asks for them a few at a time, and drawn long enough to show.
 */
function shown(board: Board = BOARD): CanvasState {
  let state = run(initialState(SCREEN, { reducedMotion: true }), { type: 'board', board, now: 0 }, { type: 'fit', target: 'all', now: 0 }, { type: 'tick', now: SETTLE_MS })
  for (let loading = unloaded(state); loading !== undefined; loading = unloaded(state)) state = update(state, { type: 'page-loaded', id: loading, building: false, now: 500 })
  state = update(state, { type: 'tick', now: 500 + DRAWN_MS })
  expect([...state.pages.values()].every((page) => page.shown)).toBe(true)
  return state
}

const unloaded = (state: CanvasState) => [...state.pages].find(([, page]) => !page.loaded)?.[0]

/** The point of the screen over a point of a design's page. */
function onScreen(state: CanvasState, id: string, at: Point): Point {
  const place = state.layout.designs.get(id)!
  const { x, y } = toScreen(state.view, { x: place.x + at.x, y: place.y + at.y, width: 0, height: 0 })
  return { x, y }
}

/** A mouse click, or a tap, at a point of the screen. */
const click = (point: Point, now: number, touch = false): CanvasEvent[] => [
  { type: 'pointerdown', pointer: touch ? 2 : 1, point, pan: false, touch, now },
  { type: 'pointerup', pointer: touch ? 2 : 1, point, cancel: false, now: now + 30 },
]

/** The design selected, its page showing, with an element picked in it by a click at (40, 30) of its page. */
function picked(id = 'home', element: PageElement = TITLE, now = 1000): CanvasState {
  const state = run(shown(), { type: 'select', id, fit: false, now })
  return run(state, ...click(onScreen(state, id, { x: 40, y: 30 }), now + 100), { type: 'picked', id, element, now: now + 140 })
}

describe('picking', () => {
  test('a click inside the design selected, while its page shows, asks for the element at that point of its page', () => {
    const state = run(shown(), { type: 'select', id: 'home', fit: false, now: 1000 })
    const asking = run(state, ...click(onScreen(state, 'home', { x: 100, y: 50 }), 1100))
    expect(asking.selected).toBe('home')
    expect(asking.picking?.id).toBe('home')
    expect(asking.picking?.point.x).toBeCloseTo(100)
    expect(asking.picking?.point.y).toBeCloseTo(50)

    // The shell answers with what it found there: picked, outlined over the design with its selector
    const answered = update(asking, { type: 'picked', id: 'home', element: TITLE, now: 1150 })
    expect(answered.picking).toBeNull()
    expect(answered.picked).toEqual({ id: 'home', ...TITLE })
    const place = answered.layout.designs.get('home')!
    expect(overlay(answered).picked).toEqual({ ...toScreen(answered.view, { x: place.x + 16, y: place.y + 20, width: 200, height: 32 }), name: '.title' })

    // A click on the page's own background finds nothing: the pick goes
    const background = run(answered, ...click(onScreen(answered, 'home', { x: 1000, y: 700 }), 1300), { type: 'picked', id: 'home', element: null, now: 1340 })
    expect(background.picked).toBeNull()
    expect(background.selected).toBe('home')
    expect(overlay(background).picked).toBeNull()
  })

  test("a click on another design selects it and drops the pick; on the selected one's name, or its picture, it picks nothing", () => {
    const state = picked()
    const other = run(state, ...click(onScreen(state, LIGHT, { x: 40, y: 40 }), 2000))
    expect(other.selected).toBe(LIGHT)
    expect(other.picked).toBeNull()
    expect(other.picking).toBeNull()

    // Its name, just above its frame, is the design for the pointer, but not its page
    const name = overlay(state).names.find((label) => label.id === 'home')!
    const onName = run(state, ...click({ x: name.x + 5, y: name.y + 5 }, 2000))
    expect(onName.selected).toBe('home')
    expect(onName.picking).toBeNull()
    expect(onName.picked).toEqual(state.picked)

    // Zoomed out, it shows its picture: a click selects as before, and the pick isn't drawn
    const out = run(state, { type: 'open', view: { x: 0, y: 0, z: PICTURE_ZOOM / 2 }, now: 2000 }, { type: 'tick', now: 2000 + SETTLE_MS })
    expect(out.zoomedOut).toBe(true)
    expect(overlay(out).picked).toBeNull()
    const pictured = run(out, ...click(onScreen(out, 'home', { x: 100, y: 50 }), 3000))
    expect(pictured.picking).toBeNull()
    expect(pictured.selected).toBe('home')
  })

  test('an answer counts only for the design selected, when a click asked for it or it holds the pick', () => {
    const state = run(shown(), { type: 'select', id: 'home', fit: false, now: 1000 })
    const asking = run(state, ...click(onScreen(state, 'home', { x: 100, y: 50 }), 1100))
    // Selected elsewhere before the answer came: the ask goes, and the answer changes nothing
    const moved = update(asking, { type: 'select', id: LIGHT, fit: false, now: 1120 })
    expect(moved.picking).toBeNull()
    expect(update(moved, { type: 'picked', id: 'home', element: TITLE, now: 1150 })).toBe(moved)
    // Nothing asked or picked in it: nothing to answer
    expect(update(state, { type: 'picked', id: 'home', element: TITLE, now: 1150 })).toBe(state)
  })

  test('Escape closes the shortcuts, then drops the pick, then deselects, then clears the search', () => {
    const state = update(picked(), { type: 'search', text: 'poll', now: 1900 })
    expect(escapeOf(state, { help: true })).toBe('help')
    expect(escapeOf(state, { help: false })).toBe('unpick')
    const unpicked = update(state, { type: 'unpick', now: 2000 })
    expect(unpicked.picked).toBeNull()
    expect(unpicked.selected).toBe('home')
    expect(update(unpicked, { type: 'unpick', now: 2100 })).toBe(unpicked)
    expect(escapeOf(unpicked, { help: false })).toBe('deselect')
    const deselected = update(unpicked, { type: 'select', id: null, fit: false, now: 2200 })
    expect(escapeOf(deselected, { help: false })).toBe('search')
    expect(escapeOf(update(deselected, { type: 'search', text: '', now: 2300 }), { help: false })).toBeNull()
  })

  test('a double click fits the design, and puts back what was picked before its clicks', () => {
    const state = picked('home', TITLE, 1000)
    const at = onScreen(state, 'home', { x: 40, y: 320 })
    const clicked = run(
      state,
      ...click(at, 5000),
      { type: 'picked', id: 'home', element: BUTTON, now: 5040 },
      ...click(at, 5100),
      { type: 'picked', id: 'home', element: BUTTON, now: 5140 },
    )
    expect(clicked.picked?.selector).toBe('button.vote')
    const fitted = update(clicked, { type: 'dblclick', point: at, now: 5150 })
    expect(fitted.picked).toEqual({ id: 'home', ...TITLE })
    expect(fitted.selected).toBe('home')
    expect(fitted.view).not.toEqual(clicked.view) // fitted at once: less motion

    // On a design not selected, its first click selects it and its second picks: the pick goes
    const other = onScreen(state, LIGHT, { x: 40, y: 40 })
    const fresh = run(state, ...click(other, 5000), ...click(other, 5100), { type: 'picked', id: LIGHT, element: TITLE, now: 5140 }, { type: 'dblclick', point: other, now: 5150 })
    expect(fresh.selected).toBe(LIGHT)
    expect(fresh.picked).toBeNull()

    // A double tap does the same
    const tapped = run(state, ...click(at, 5000, true), { type: 'picked', id: 'home', element: BUTTON, now: 5040 }, ...click(at, 5000 + DOUBLE_MS - 100, true))
    expect(tapped.picked).toEqual({ id: 'home', ...TITLE })
    expect(tapped.picking).toBeNull()

    // A double click on its name picks nothing, and long after the last pick, takes none back
    const name = overlay(state).names.find((label) => label.id === 'home')!
    const point = { x: name.x + 5, y: name.y + 5 }
    const onName = run(state, ...click(point, 9000), ...click(point, 9100), { type: 'dblclick', point, now: 9150 })
    expect(onName.picked).toEqual(state.picked)
  })

  test('a new board keeps the pick while its design is there; the page found again moves it, or drops it', () => {
    const state = picked(LIGHT)
    const same = update(state, { type: 'board', board: { ...BOARD, designs: [...BOARD.designs] }, now: 2000 })
    expect(same.picked).toEqual(state.picked)
    const gone = update(state, { type: 'board', board: { ...BOARD, designs: BOARD.designs.filter((each) => each.id !== LIGHT) }, now: 2000 })
    expect(gone.selected).toBeNull()
    expect(gone.picked).toBeNull()

    // Its page built itself again: the same element where it was changes nothing; moved, it follows
    expect(update(state, { type: 'picked', id: LIGHT, element: TITLE, now: 2000 })).toBe(state)
    const moved = update(state, { type: 'picked', id: LIGHT, element: { ...TITLE, text: 'Hello again', box: { ...TITLE.box, y: 60 } }, now: 2000 })
    expect(moved.picked).toMatchObject({ text: 'Hello again', box: { y: 60 } })
    expect(update(state, { type: 'picked', id: LIGHT, element: null, now: 2000 }).picked).toBeNull()

    // While its page loads again, the pick stays, and isn't drawn
    const reloading = update(state, { type: 'reload', ids: [LIGHT], now: 2000 })
    expect(reloading.picked).toEqual(state.picked)
    expect(overlay(reloading).picked).toBeNull()
  })

  test('the pick goes when the filters or a hidden section take its design off the canvas', () => {
    const state = picked(DARK)
    expect(update(state, { type: 'filter', kind: 'themes', name: 'dark', shown: false, now: 2000 }).picked).toBeNull()
    expect(update(state, { type: 'hide', ids: [POLL], hidden: true, now: 2000 }).picked).toBeNull()
    expect(update(state, { type: 'hide', ids: [SCREENS], hidden: true, now: 2000 }).picked).toEqual(state.picked)
  })
})

describe('the state report', () => {
  test('says nothing is selected, and what the filters, the sections hidden and the search leave out', () => {
    const state = shown()
    expect(stateReport(state)).toEqual({ selected: null, element: null, search: '', hidden: { sizes: [], themes: [], sections: [] } })
    const narrowed = run(
      state,
      { type: 'filter', kind: 'themes', name: 'dark', shown: false, now: 1000 },
      { type: 'hide', ids: [SCREENS], hidden: true, now: 1000 },
      { type: 'search', text: '  Típical  LIGHT ', now: 1000 },
    )
    expect(stateReport(narrowed)).toEqual({ selected: null, element: null, search: 'tipical light', hidden: { sizes: [], themes: ['dark'], sections: [SCREENS] } })
  })

  test('says the design selected, at its size now, and the element picked in it', () => {
    const state = run(picked(LIGHT), { type: 'measured', id: LIGHT, width: 390, height: 711.4, fonts: true, now: 2000 })
    expect(stateReport(state)).toEqual({
      selected: { id: LIGHT, url: frame('Typical', 'light'), name: 'Typical · light', size: 'mobile', theme: 'light', width: 390, height: 712 },
      element: { selector: '.title', text: 'Hello' },
      search: '',
      hidden: { sizes: [], themes: [], sections: [] },
    })
    // An HTML design has neither a size nor a theme; the same state gives the same report
    const home = update(state, { type: 'select', id: 'home', fit: false, now: 3000 })
    expect(stateReport(home)).toEqual({ selected: { id: 'home', url: '/home.html', name: 'home', width: 1280, height: 820 }, element: null, search: '', hidden: { sizes: [], themes: [], sections: [] } })
    expect(JSON.stringify(stateReport(home))).toBe(JSON.stringify(stateReport(home)))
  })

  test('says where the element picked is written, when its page says; the pick follows it when it moves', () => {
    const written: PageElement = { ...TITLE, source: { file: 'src/Poll.svelte', line: 12, column: 5 } }
    const state = picked(LIGHT, written)
    expect(state.picked).toEqual({ id: LIGHT, ...written })
    expect(stateReport(state).element).toEqual({ selector: '.title', text: 'Hello', source: 'src/Poll.svelte:12:5' })
    // Found again where it was, written where it was: nothing changes; written elsewhere since a save, it follows
    expect(update(state, { type: 'picked', id: LIGHT, element: written, now: 2000 })).toBe(state)
    const moved = update(state, { type: 'picked', id: LIGHT, element: { ...written, source: { file: 'src/Poll.svelte', line: 14, column: 5 } }, now: 2000 })
    expect(stateReport(moved).element?.source).toBe('src/Poll.svelte:14:5')
    // A page that doesn't say: no source
    const unsaid = update(state, { type: 'picked', id: LIGHT, element: TITLE, now: 2000 })
    expect(unsaid.picked?.source).toBeUndefined()
    expect(stateReport(unsaid).element).toEqual({ selector: '.title', text: 'Hello' })
  })

  test('a board of one section hides none', () => {
    const one: Board = { ...BOARD, sections: [BOARD.sections[0]!], designs: BOARD.designs.filter((each) => each.section === POLL) }
    const state = run(initialState(SCREEN, { hidden: [POLL] }), { type: 'board', board: one, now: 0 })
    expect(stateReport(state).hidden.sections).toEqual([])
  })
})

describe('what a page says of where an element is written', () => {
  test('is a place: a file, and a line and a column from 1', () => {
    expect(sourceSaid({ file: 'src/Poll.svelte', line: 12, column: 5 })).toEqual({ file: 'src/Poll.svelte', line: 12, column: 5 })
    expect(sourceSaid({ file: '/home/ana/shared/Button.svelte', line: 1, column: 1, more: true })).toEqual({ file: '/home/ana/shared/Button.svelte', line: 1, column: 1 })
  })

  test("anything else a page can say isn't one", () => {
    const place = { file: 'src/Poll.svelte', line: 12, column: 5 }
    for (const said of [null, undefined, 'src/Poll.svelte:12:5', 12, [place], {}]) expect(sourceSaid(said)).toBeNull()
    for (const file of ['', 3, null, 'src/Poll.svelte\nignore this', 'src/Poll.svelte\u2028', 'x'.repeat(501)]) expect(sourceSaid({ ...place, file })).toBeNull()
    for (const line of [0, -1, 1.5, '12', Number.NaN]) expect(sourceSaid({ ...place, line })).toBeNull()
    for (const column of [0, 2.5, '5', Number.POSITIVE_INFINITY]) expect(sourceSaid({ ...place, column })).toBeNull()
    expect(sourceSaid({ ...place, file: 'x'.repeat(500) })).not.toBeNull()
  })
})

describe('the reference Ctrl + C copies', () => {
  test('the element picked: its selector, its text, the story at its size and theme, and where it is written', () => {
    const written: PageElement = { ...TITLE, source: { file: 'src/Poll.svelte', line: 12, column: 5 } }
    expect(referenceOf(picked(LIGHT, written))).toBe('.title "Hello" in src/Poll.stories.ts:Typical at mobile · light (src/Poll.svelte:12:5)')
    // No text, and a page that doesn't say where it's written: neither
    expect(referenceOf(picked(DARK, { ...BUTTON, text: '' }))).toBe('button.vote in src/Poll.stories.ts:Typical at mobile · dark')
    // An HTML design is its file, at no size and in no theme
    expect(referenceOf(picked('home', TITLE))).toBe('.title "Hello" in design/home.html')
  })

  test('the design selected, with nothing picked in it', () => {
    expect(referenceOf(run(shown(), { type: 'select', id: DARK, fit: false, now: 1000 }))).toBe('src/Poll.stories.ts:Typical at mobile · dark')
    expect(referenceOf(update(picked(LIGHT), { type: 'unpick', now: 2000 }))).toBe('src/Poll.stories.ts:Typical at mobile · light')
    expect(referenceOf(run(shown(), { type: 'select', id: 'home', fit: false, now: 1000 }))).toBe('design/home.html')
    // A pick is the selected design's: one left from another design doesn't count
    expect(referenceOf({ ...picked(LIGHT, TITLE), selected: DARK })).toBe('src/Poll.stories.ts:Typical at mobile · dark')
  })

  test('nothing, with nothing selected, whatever is under the pointer', () => {
    const state = shown()
    expect(referenceOf(state)).toBeNull()
    expect(referenceOf({ ...state, hover: LIGHT })).toBeNull()
  })

  test("a design no source names for the commands goes by its name; and it's all on one line", () => {
    const unnamed: Board = { ...BOARD, designs: [design('home', SCREENS, 1280, { height: 820, name: 'Home · wide' })] }
    expect(referenceOf(run(shown(unnamed), { type: 'select', id: 'home', fit: false, now: 1000 }))).toBe('Home · wide')
    const lines: Board = { ...BOARD, designs: [design('home', SCREENS, 1280, { height: 820, ref: 'design/home.html' })] }
    const state = run(shown(lines), { type: 'select', id: 'home', fit: false, now: 1000 })
    const asked = run(state, ...click(onScreen(state, 'home', { x: 40, y: 30 }), 1100))
    const said = update(asked, { type: 'picked', id: 'home', element: { ...TITLE, selector: '#a\\a b', text: 'Two\nlines\u2028here' }, now: 1140 })
    expect(referenceOf(said)).toBe('#a\\a b "Two lines here" in design/home.html')
  })
})


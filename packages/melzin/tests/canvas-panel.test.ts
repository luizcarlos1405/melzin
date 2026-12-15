// The panel and the use mode, in the canvas's core: the design in use and when its page takes clicks
// and keys, the log of what each design's frame said, its story's args and the edits to them, what
// the panel shows of it, and how what a frame says is read. All of it pure, so tested without a
// browser (panel.test.ts has the browser).

import { describe, expect, test } from 'bun:test'
import { toScreen } from '../src/canvas/core/camera.ts'
import { commandOf } from '../src/canvas/core/keys.ts'
import {
  argsSaid,
  editsJson,
  editsKept,
  eventSaid,
  eventsSaid,
  keptEdits,
  LOG_SIZE,
  logged,
  NO_LOG,
  PANEL_WIDE,
  panelShownAtStart,
  panelView,
  withEdit,
  withoutEdits,
  type FrameEvent,
  type PanelParts,
} from '../src/canvas/core/panel.ts'
import { escapeOf } from '../src/canvas/core/pick.ts'
import { DRAWN_MS, PICTURE_ZOOM } from '../src/canvas/core/pictures.ts'
import { ACTIONS_SIZE, initialState, overlay, panelOf, SETTLE_MS, update, type CanvasEvent, type CanvasState } from '../src/canvas/core/state.ts'
import type { Board, Design, Point } from '../src/canvas/core/types.ts'

const POLL = 'stories:src/Poll.stories.ts'
const SCREENS = 'html:design:screens'
const REF = 'src/Poll.stories.ts:Typical'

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
    design('poll--typical:mobile:light', POLL, 390, { url: frame('Typical', 'light'), name: 'Typical · mobile · light', ref: REF, size: 'mobile', theme: 'light' }),
    design('poll--typical:mobile:dark', POLL, 390, { url: frame('Typical', 'dark'), name: 'Typical · mobile · dark', ref: REF, size: 'mobile', theme: 'dark' }),
    design('home', SCREENS, 1280, { height: 820, ref: 'design/home.html' }),
  ],
  sizes: [{ name: 'mobile', width: 390, height: 844 }],
  themes: ['light', 'dark'],
}

const SCREEN = { width: 1400, height: 900 }
const LIGHT = 'poll--typical:mobile:light'
const DARK = 'poll--typical:mobile:dark'

function run(state: CanvasState, ...events: CanvasEvent[]): CanvasState {
  return events.reduce(update, state)
}

const unloaded = (state: CanvasState) => [...state.pages].find(([, page]) => !page.loaded)?.[0]

/** Every page loaded, as the canvas asks for them a few at a time, and drawn long enough to show. */
function loaded(state: CanvasState, now: number): CanvasState {
  let next = state
  for (let loading = unloaded(next); loading !== undefined; loading = unloaded(next)) next = update(next, { type: 'page-loaded', id: loading, building: false, now })
  return update(next, { type: 'tick', now: now + DRAWN_MS })
}

/** The canvas fitted to every design, without motion, once it has stopped, each page showing. */
function shown(): CanvasState {
  const state = run(initialState(SCREEN, { reducedMotion: true }), { type: 'board', board: BOARD, now: 0 }, { type: 'fit', target: 'all', now: 0 }, { type: 'tick', now: SETTLE_MS })
  return loaded(state, 500)
}

/** The point of the screen over a point of a design's page. */
function onScreen(state: CanvasState, id: string, at: Point): Point {
  const place = state.layout.designs.get(id)!
  const { x, y } = toScreen(state.view, { x: place.x + at.x, y: place.y + at.y, width: 0, height: 0 })
  return { x, y }
}

/** A mouse click at a point of the screen. */
const click = (point: Point, now: number): CanvasEvent[] => [
  { type: 'pointerdown', pointer: 1, point, pan: false, touch: false, now },
  { type: 'pointerup', pointer: 1, point, cancel: false, now: now + 30 },
]

/** The design selected and in use, its page showing. */
function using(id = 'home', now = 1000): CanvasState {
  return update(shown(), { type: 'use', id, now })
}

describe('the use mode', () => {
  test('using a design selects it, and its page takes clicks and keys while it shows', () => {
    const state = using()
    expect(state.selected).toBe('home')
    expect(state.using).toBe('home')
    const drawn = overlay(state)
    expect(drawn.live).toBe('home')
    expect(drawn.using).toBe(true)
    expect(drawn.names.find((name) => name.id === 'home')).toMatchObject({ mark: 'selected', using: true })
    expect(drawn.names.filter((name) => name.using === true)).toHaveLength(1)

    // Stopped: the canvas takes them again
    const stopped = update(state, { type: 'use', id: null, now: 2000 })
    expect(stopped.using).toBeNull()
    expect(stopped.selected).toBe('home')
    expect(overlay(stopped).live).toBeNull()
    expect(overlay(stopped).using).toBe(false)
    expect(update(stopped, { type: 'use', id: null, now: 2100 })).toBe(stopped)
    // A design not on the canvas can't be used
    expect(update(stopped, { type: 'use', id: 'nowhere', now: 2100 })).toBe(stopped)
  })

  test('zoomed out, using a design fits it first, and its page takes them once it shows', () => {
    const out = run(shown(), { type: 'open', view: { x: 0, y: 0, z: PICTURE_ZOOM / 2 }, now: 1000 }, { type: 'tick', now: 1000 + SETTLE_MS })
    expect(out.zoomedOut).toBe(true)
    const used = update(out, { type: 'use', id: 'home', now: 2000 })
    expect(used.using).toBe('home')
    expect(used.view.z).toBeGreaterThan(PICTURE_ZOOM) // fitted at once: less motion
    expect(overlay(used).live).toBeNull() // its picture shows until the canvas has stopped and its page is drawn
    const settled = loaded(update(used, { type: 'tick', now: 2000 + SETTLE_MS }), 3000)
    expect(overlay(settled).live).toBe('home')

    // Zoomed out again, its picture shows: it's still in use, but the canvas takes the clicks
    const again = run(settled, { type: 'zoom-to', zoom: PICTURE_ZOOM / 2, now: 4000 }, { type: 'tick', now: 4000 + SETTLE_MS })
    expect(again.using).toBe('home')
    expect(overlay(again).live).toBeNull()

    // In sight and zoomed in, it isn't moved
    const still = shown()
    expect(update(still, { type: 'use', id: LIGHT, now: 1000 }).view).toEqual(still.view)
  })

  test('a click outside the design in use stops using it and keeps it selected; on it, or a drag, keeps it', () => {
    const state = using()
    const outside = run(state, ...click(onScreen(state, LIGHT, { x: 40, y: 40 }), 2000))
    expect(outside.using).toBeNull()
    expect(outside.selected).toBe('home')
    expect(outside.picking).toBeNull()
    // The next click does what a click does
    expect(run(outside, ...click(onScreen(outside, LIGHT, { x: 40, y: 40 }), 3000)).selected).toBe(LIGHT)

    // On its name, the design in use is under the pointer: it stays in use, and nothing is picked
    const name = overlay(state).names.find((label) => label.id === 'home')!
    const onName = run(state, ...click({ x: name.x + 5, y: name.y + 5 }, 2000))
    expect(onName.using).toBe('home')
    expect(onName.picking).toBeNull()

    // A drag moves the canvas, and it stays in use
    const from = onScreen(state, LIGHT, { x: 40, y: 40 })
    const dragged = run(
      state,
      { type: 'pointerdown', pointer: 1, point: from, pan: false, touch: false, now: 2000 },
      { type: 'pointermove', pointer: 1, point: { x: from.x + 10, y: from.y }, hover: false, now: 2010 },
      { type: 'pointermove', pointer: 1, point: { x: from.x + 60, y: from.y }, hover: false, now: 2020 },
      { type: 'pointerup', pointer: 1, point: { x: from.x + 60, y: from.y }, cancel: false, now: 2030 },
    )
    expect(dragged.using).toBe('home')
    expect(dragged.view.x).toBe(state.view.x + 50)
  })

  test('selecting another design, deselecting, or the design leaving the canvas stops using it', () => {
    const state = using()
    expect(update(state, { type: 'step', direction: 'next', now: 2000 }).using).toBeNull()
    expect(update(state, { type: 'go', id: LIGHT, now: 2000 }).using).toBeNull()
    expect(update(state, { type: 'select', id: null, fit: false, now: 2000 }).using).toBeNull()
    expect(update(state, { type: 'hide', ids: [SCREENS], hidden: true, now: 2000 }).using).toBeNull()
    expect(update(state, { type: 'board', board: { ...BOARD, designs: BOARD.designs.slice(0, 2) }, now: 2000 }).using).toBeNull()
    // Selected again, it stays selected: it's in use until something else is
    expect(update(state, { type: 'select', id: 'home', fit: true, now: 2000 }).using).toBe('home')
  })

  test("while the design is used, what's picked in it isn't drawn, and Escape stops using it first", () => {
    const state = run(shown(), { type: 'select', id: 'home', fit: false, now: 1000 })
    const picked = run(state, ...click(onScreen(state, 'home', { x: 40, y: 30 }), 1100), {
      type: 'picked',
      id: 'home',
      element: { selector: '.title', text: 'Hello', box: { x: 16, y: 20, width: 200, height: 32 } },
      now: 1140,
    })
    expect(overlay(picked).picked).not.toBeNull()
    const used = update(picked, { type: 'use', id: 'home', now: 1200 })
    expect(used.picked).toEqual(picked.picked) // kept, for Ctrl + C and melzin state
    expect(overlay(used).picked).toBeNull()
    expect(escapeOf(used, { help: true })).toBe('help')
    expect(escapeOf(used, { help: false })).toBe('stop-using')
    const stopped = update(used, { type: 'use', id: null, now: 1300 })
    expect(escapeOf(stopped, { help: false })).toBe('unpick')
    expect(overlay(stopped).picked).not.toBeNull()
  })

  test('U uses the design selected, P shows or hides the panel; with Ctrl, neither', () => {
    expect(commandOf({ key: 'u', code: 'KeyU', shift: false, ctrl: false })).toBe('use')
    expect(commandOf({ key: 'U', code: 'KeyU', shift: true, ctrl: false })).toBe('use')
    expect(commandOf({ key: 'p', code: 'KeyP', shift: false, ctrl: false })).toBe('panel')
    expect(commandOf({ key: 'u', code: 'KeyU', shift: false, ctrl: true })).toBeNull()
    expect(commandOf({ key: 'p', code: 'KeyP', shift: false, ctrl: true })).toBeNull()
  })

  test('the buttons over a design make room for Use', () => {
    expect(ACTIONS_SIZE).toEqual({ width: 108, height: 30 })
  })

  test('the panel shows as it did last time, else on a wide screen', () => {
    expect(panelShownAtStart(null, PANEL_WIDE)).toBe(true)
    expect(panelShownAtStart(null, PANEL_WIDE - 1)).toBe(false)
    expect(panelShownAtStart('true', PANEL_WIDE - 1)).toBe(false) // not a choice the canvas kept
    expect(panelShownAtStart(false, PANEL_WIDE)).toBe(false)
    expect(panelShownAtStart(true, 390)).toBe(true)
  })
})

/** An event a frame logs, in its window's log at `seq`. */
const call = (seq: number, more: Partial<FrameEvent> = {}): FrameEvent => ({ type: 'call', seq, time: 1_700_000_000_000 + seq * 1000, play: false, prop: 'onvote', shown: `{ optionId: "${seq}" }`, ...more }) as FrameEvent

describe("a design's log", () => {
  test('keeps what its frame said, in order, each entry with its own number, and leaves out what it heard before', () => {
    const first = logged(NO_LOG, [call(1, { play: true }), call(2)], true, 5)
    expect(first.entries.map((entry) => [entry.n, entry.type])).toEqual([
      [1, 'call'],
      [2, 'call'],
    ]) // its first load: nothing before it to mark
    expect(first.seq).toBe(2)
    // The backlog and the event can tell the same one
    const again = logged(first, [call(2), call(3)], false, 6)
    expect(again.entries.map((entry) => entry.n)).toEqual([1, 2, 3])
    expect(logged(again, [call(3)], false, 7)).toBe(again)
  })

  test('marks when its page loads again, once, and goes on with the new window, whose log starts again', () => {
    const before = logged(NO_LOG, [call(1), call(2)], true, 5)
    const reloaded = logged(before, [call(1, { play: true })], true, 99)
    expect(reloaded.entries.map((entry) => entry.type)).toEqual(['call', 'call', 'loaded', 'call'])
    expect(reloaded.entries[2]).toEqual({ type: 'loaded', time: 99, n: 3 })
    expect(reloaded.seq).toBe(1)
    // Loaded again with nothing said since: one mark, at the last time
    const twice = logged(logged(before, [], true, 99), [], true, 120)
    expect(twice.entries.map((entry) => entry.type)).toEqual(['call', 'call', 'loaded'])
    expect(twice.entries[2]).toMatchObject({ type: 'loaded', time: 120 })
  })

  test(`keeps the last ${LOG_SIZE} entries`, () => {
    const many = logged(NO_LOG, Array.from({ length: LOG_SIZE + 20 }, (_, index) => call(index + 1)), true, 5)
    expect(many.entries).toHaveLength(LOG_SIZE)
    expect(many.entries[0]!.n).toBe(21)
    expect(many.next).toBe(LOG_SIZE + 21)
  })

  test('the canvas keeps it for each design on the board, and Clear empties it while the frame goes on', () => {
    const state = shown()
    const said = update(state, { type: 'frame-events', id: LIGHT, events: [call(1), call(2)], fresh: true, time: 5, now: 1000 })
    expect(said.logs.get(LIGHT)?.entries).toHaveLength(2)
    expect(update(state, { type: 'frame-events', id: 'nowhere', events: [call(1)], fresh: true, time: 5, now: 1000 })).toBe(state)

    const emptied = update(said, { type: 'clear-events', id: LIGHT, now: 1100 })
    expect(emptied.logs.get(LIGHT)?.entries).toEqual([])
    expect(update(emptied, { type: 'clear-events', id: LIGHT, now: 1200 })).toBe(emptied)
    expect(update(state, { type: 'clear-events', id: LIGHT, now: 1200 })).toBe(state)
    const after = update(emptied, { type: 'frame-events', id: LIGHT, events: [call(2), call(3)], fresh: false, time: 6, now: 1300 })
    expect(after.logs.get(LIGHT)?.entries.map((entry) => entry.n)).toEqual([3])

    // A design gone from the board takes its log and its args with it; its story keeps its edits
    const argued = run(after, { type: 'args', id: LIGHT, args: [{ name: 'question', json: '"Lunch?"' }], now: 1400 }, { type: 'edit', ref: REF, name: 'question', value: 'Tea?', now: 1500 })
    const gone = update(argued, { type: 'board', board: { ...BOARD, designs: BOARD.designs.slice(1) }, now: 1600 })
    expect(gone.logs.has(LIGHT)).toBe(false)
    expect(gone.args.has(LIGHT)).toBe(false)
    expect(gone.edits.get(REF)).toEqual({ question: 'Tea?' })
  })
})

describe("a story's args and their edits", () => {
  test("an edit sets an arg for the story's every frame, and a reset puts back those named, or all", () => {
    const state = shown()
    const one = update(state, { type: 'edit', ref: REF, name: 'question', value: 'Tea?', now: 1000 })
    expect(one.edits.get(REF)).toEqual({ question: 'Tea?' })
    expect(update(one, { type: 'edit', ref: REF, name: 'question', value: 'Tea?', now: 1100 })).toBe(one)
    const two = update(one, { type: 'edit', ref: REF, name: 'options', value: [{ id: 'tea' }], now: 1200 })
    expect(editsJson(two.edits)).toEqual(new Map([[REF, '{"question":"Tea?","options":[{"id":"tea"}]}']]))

    const reset = update(two, { type: 'reset-args', ref: REF, names: ['question'], now: 1300 })
    expect(reset.edits.get(REF)).toEqual({ options: [{ id: 'tea' }] })
    expect(update(reset, { type: 'reset-args', ref: REF, names: ['question'], now: 1400 })).toBe(reset)
    expect(update(two, { type: 'reset-args', ref: REF, names: null, now: 1400 }).edits.has(REF)).toBe(false)
    expect(update(state, { type: 'reset-args', ref: REF, names: null, now: 1400 })).toBe(state)
  })

  test('the edits keep an arg named as an object key would be, and nothing else', () => {
    const edits = withEdit(new Map(), REF, '__proto__', { a: 1 })
    expect(Object.keys(edits.get(REF)!)).toEqual(['__proto__'])
    expect(JSON.parse(editsJson(edits).get(REF)!)).toEqual(JSON.parse('{"__proto__":{"a":1}}'))
    expect(withoutEdits(edits, REF, ['__proto__']).has(REF)).toBe(false)
  })

  test('the tab keeps the edits as JSON, and takes back only what are edits; the canvas opens with them', () => {
    const edits = withEdit(withEdit(new Map(), REF, 'question', 'Tea?'), 'design/home.html', '__proto__', { a: 1 })
    const kept = keptEdits(JSON.parse(JSON.stringify(editsKept(edits))))
    expect(kept).toEqual(edits)
    expect(Object.keys(kept.get('design/home.html')!)).toEqual(['__proto__'])
    // Anything else: none, or the stories' that are objects of args
    for (const value of [null, 'edits', 3, [], [[REF, { question: 'Tea?' }]]]) expect(keptEdits(value).size).toBe(0)
    expect(keptEdits({ [REF]: { question: 'Tea?' }, other: 'Tea?', empty: {}, list: ['Tea?'] })).toEqual(new Map([[REF, { question: 'Tea?' }]]))
    expect(initialState(SCREEN, { edits: kept }).edits).toBe(kept)
  })

  test("the canvas keeps what each design's frame says its args are, and the same again changes nothing", () => {
    const state = shown()
    const args = [{ name: 'question', json: '"Lunch?"' }]
    const said = update(state, { type: 'args', id: LIGHT, args, now: 1000 })
    expect(said.args.get(LIGHT)).toEqual(args)
    expect(update(said, { type: 'args', id: LIGHT, args: [{ name: 'question', json: '"Lunch?"' }], now: 1100 })).toBe(said)
    expect(update(said, { type: 'args', id: 'home', args: null, now: 1100 }).args.get('home')).toBeNull()
    expect(update(state, { type: 'args', id: 'nowhere', args, now: 1100 })).toBe(state)
  })
})

describe('what the panel shows', () => {
  const at = (time: number) => `t${time}`
  const parts = (more: Partial<PanelParts> = {}): PanelParts => ({ design: BOARD.designs[0]!, section: 'Poll', using: false, log: NO_LOG, args: undefined, edits: {}, ...more })

  test("the design selected by its story's name, its section, size and theme, and its ref", () => {
    expect(panelView(parts(), at).design).toEqual({ name: 'Typical', frame: 'Poll · mobile · light', ref: REF })
    // A name without its size or theme stays whole; a design without a ref has none
    const home = panelView(parts({ design: BOARD.designs[2]!, section: 'Screens' }), at)
    expect(home.design).toEqual({ name: 'home', frame: 'Screens', ref: 'design/home.html' })
    const unnamed = design('Dashboard', 'html:root', 1280, { name: 'Dashboard · Wide', size: 'Wide' })
    expect(panelView(parts({ design: unnamed, section: '' }), at).design).toEqual({ name: 'Dashboard', frame: 'Wide', ref: null })
    // None selected
    expect(panelView(parts({ design: null }), at)).toEqual({ design: null, using: false, args: { kind: 'none' }, events: [], count: 0 })
  })

  test("its story's args, each edited or not; none for a page, and a wait until its frame says them", () => {
    expect(panelView(parts(), at).args).toEqual({ kind: 'waiting' })
    expect(panelView(parts({ args: null }), at).args).toEqual({ kind: 'none' })
    const noRef = design('Dashboard', 'html:root', 1280)
    expect(panelView(parts({ design: noRef, args: [] }), at).args).toEqual({ kind: 'none' })
    const args = [
      { name: 'question', json: '"Lunch?"' },
      { name: 'onvote', fixed: 'a function' },
    ]
    expect(panelView(parts({ args }), at).args).toEqual({
      kind: 'shown',
      list: [
        { name: 'question', json: '"Lunch?"', edited: false },
        { name: 'onvote', fixed: 'a function', edited: false },
      ],
      edited: false,
    })
    expect(panelView(parts({ args, edits: { question: 'Tea?' } }), at).args).toMatchObject({ kind: 'shown', list: [{ edited: true }, { edited: false }], edited: true })
  })

  test('its frame’s events with their times, and marks where its page loaded or its story rendered again', () => {
    const events: FrameEvent[] = [
      call(1, { play: true }),
      { type: 'link', seq: 2, time: 20, play: false, url: '/polls', label: 'All polls' },
      { type: 'form', seq: 3, time: 30, play: false, url: '/api/suggestions', method: 'POST', fields: [['option', 'Ramen'], ['note', '']], target: '_blank' },
      { type: 'navigation', seq: 4, time: 40, play: false, url: '/done' },
      { type: 'error', seq: 5, time: 50, play: false, message: 'TypeError: nope' },
      { type: 'render', seq: 6, time: 60, play: false },
    ]
    const log = logged(logged(NO_LOG, events, true, 0), [], true, 70)
    const view = panelView(parts({ log, using: true }), at)
    expect(view.using).toBe(true)
    expect(view.count).toBe(5)
    expect(view.events).toEqual([
      { key: 1, time: 't1700000001000', kind: 'call', prop: 'onvote', shown: '{ optionId: "1" }', play: true },
      { key: 2, time: 't20', kind: 'link', url: '/polls', label: 'All polls', target: null, play: false },
      { key: 3, time: 't30', kind: 'form', method: 'POST', url: '/api/suggestions', fields: 'option: "Ramen", note: ""', target: '_blank', play: false },
      { key: 4, time: 't40', kind: 'navigation', url: '/done', target: null, play: false },
      { key: 5, time: 't50', kind: 'error', message: 'TypeError: nope', play: false },
      { key: 6, time: 't60', kind: 'mark', text: 'Rendered again after a save' },
      { key: 7, time: 't70', kind: 'mark', text: 'Loaded again' },
    ])
  })

  test('the canvas shows the design selected, and whether it is in use', () => {
    const state = using('home')
    expect(panelOf(state, at)).toMatchObject({ design: { name: 'home', frame: 'Screens' }, using: true, args: { kind: 'waiting' } })
    const light = run(state, { type: 'select', id: LIGHT, fit: false, now: 2000 }, { type: 'edit', ref: REF, name: 'question', value: 'Tea?', now: 2100 }, {
      type: 'args',
      id: LIGHT,
      args: [{ name: 'question', json: '"Tea?"' }],
      now: 2200,
    })
    expect(panelOf(light, at)).toMatchObject({ design: { name: 'Typical', frame: 'Poll · mobile · light' }, using: false, args: { kind: 'shown', edited: true } })
    // Its story's other frame has the edit, and says its args once its frame does
    expect(panelOf(update(light, { type: 'select', id: DARK, fit: false, now: 2300 }), at).args).toEqual({ kind: 'waiting' })
    expect(panelOf(update(light, { type: 'select', id: null, fit: false, now: 2300 }), at).design).toBeNull()
  })
})

describe('what a frame says', () => {
  test('is read as the events the canvas knows, with what each needs, and nothing else', () => {
    const logged = { seq: 1, time: 5, play: true }
    expect(eventSaid({ type: 'call', ...logged, name: 'vote', prop: 'onvote', args: [{}], shown: '{}', render: 1 })).toEqual({ type: 'call', ...logged, prop: 'onvote', shown: '{}' })
    expect(eventSaid({ type: 'link', ...logged, url: '/a', label: 'A', target: '' })).toEqual({ type: 'link', ...logged, url: '/a', label: 'A' })
    expect(eventSaid({ type: 'link', ...logged, url: '/a' })).toEqual({ type: 'link', ...logged, url: '/a', label: '' })
    expect(eventSaid({ type: 'form', ...logged, url: '', method: 'GET', fields: [['q', 'x'], ['bad'], 'no', ['n', 1]] })).toEqual({ type: 'form', ...logged, url: '', method: 'GET', fields: [['q', 'x']] })
    expect(eventSaid({ type: 'navigation', ...logged, url: 'https://example.com/', target: '_blank' })).toEqual({ type: 'navigation', ...logged, url: 'https://example.com/', target: '_blank' })
    expect(eventSaid({ type: 'error', ...logged, message: 'Boom' })).toEqual({ type: 'error', ...logged, message: 'Boom' })
    expect(eventSaid({ type: 'render', seq: 2, time: 5 })).toEqual({ type: 'render', seq: 2, time: 5, play: false })
    expect(eventSaid({ type: 'call', ...logged, prop: 'onvote', shown: 'x'.repeat(5000) })).toMatchObject({ shown: `${'x'.repeat(1999)}…` })

    for (const bad of [null, 'call', 3, {}, { type: 'call', ...logged }, { type: 'call', seq: 0, time: 5, prop: 'a', shown: '' }, { type: 'call', seq: 1.5, time: 5, prop: 'a', shown: '' }, { type: 'call', seq: 1, time: Number.NaN, prop: 'a', shown: '' }, { type: 'form', ...logged, url: '', method: 'PUT', fields: [] }, { type: 'mystery', ...logged }]) {
      expect(eventSaid(bad)).toBeNull()
    }
    expect(eventsSaid([{ type: 'render', seq: 1, time: 5 }, 'nope', { type: 'error', seq: 2, time: 6, message: 'x' }]).map((event) => event.seq)).toEqual([1, 2])
    expect(eventsSaid(undefined)).toEqual([])
  })

  test("is read as a story's args, each named once, with JSON or why it has none", () => {
    expect(argsSaid([{ name: 'question', json: '"Lunch?"', edited: false }, { name: 'onvote', fixed: 'a function' }, { name: 'question', json: '1' }, { name: '', json: '1' }, { name: 'gone' }, null, 'x'])).toEqual([
      { name: 'question', json: '"Lunch?"' },
      { name: 'onvote', fixed: 'a function' },
    ])
    expect(argsSaid([])).toEqual([])
    expect(argsSaid(undefined)).toBeNull()
    expect(argsSaid({ question: 'Lunch?' })).toBeNull()
  })
})

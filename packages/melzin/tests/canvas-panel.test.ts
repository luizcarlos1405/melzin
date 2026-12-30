// The panel and the use mode, in the canvas's core: the design in use and when its page takes clicks
// and keys, the log of what each design's frame said, its story's args and the edits to them, what
// the panel shows of it, and how what a frame says is read. All of it pure, so tested without a
// browser (panel.test.ts has the browser).

import { describe, expect, test } from 'bun:test'
import { toScreen } from '../src/canvas/core/camera.ts'
import { commandOf } from '../src/canvas/core/keys.ts'
import {
  argsSaid,
  editsKept,
  editsWritten,
  eventSaid,
  eventsSaid,
  keptEdits,
  LOG_SIZE,
  logged,
  NO_EDITS,
  NO_LOG,
  PANEL_WIDE,
  panelShownAtStart,
  panelView,
  triesSaid,
  withEdit,
  withoutEdits,
  type Edits,
  type FrameEvent,
  type Offers,
  type PanelParts,
  type StoryArg,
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
    expect(gone.edits.get(REF)).toEqual({ args: { question: 'Tea?' } })
  })
})

describe("a story's args and their edits", () => {
  test("an edit sets an arg for the story's every frame, and a reset puts back those named, or all", () => {
    const state = shown()
    const one = update(state, { type: 'edit', ref: REF, name: 'question', value: 'Tea?', now: 1000 })
    expect(one.edits.get(REF)).toEqual({ args: { question: 'Tea?' } })
    expect(update(one, { type: 'edit', ref: REF, name: 'question', value: 'Tea?', now: 1100 })).toBe(one)
    const two = update(one, { type: 'edit', ref: REF, name: 'options', value: [{ id: 'tea' }], now: 1200 })
    expect(editsWritten(two.edits.get(REF))).toEqual({ args: '{"question":"Tea?","options":[{"id":"tea"}]}' })
    expect(editsWritten(undefined)).toEqual({})

    const reset = update(two, { type: 'reset-args', ref: REF, names: ['question'], now: 1300 })
    expect(reset.edits.get(REF)).toEqual({ args: { options: [{ id: 'tea' }] } })
    expect(update(reset, { type: 'reset-args', ref: REF, names: ['question'], now: 1400 })).toBe(reset)
    expect(update(two, { type: 'reset-args', ref: REF, names: null, now: 1400 }).edits.has(REF)).toBe(false)
    expect(update(state, { type: 'reset-args', ref: REF, names: null, now: 1400 })).toBe(state)
  })

  test('an edit goes over what the view has made of the arg since the panel showed it', () => {
    const says = (left: number, name: string): StoryArg[] => [{ name: 'timer', json: JSON.stringify({ left, name }) }]
    const state = run(shown(), { type: 'select', id: LIGHT, fit: false, now: 1000 }, { type: 'args', id: LIGHT, args: says(5, 'Tea'), now: 1000 })
    // The panel edits the name, over the time that it showed
    const edit = { type: 'edit', ref: REF, name: 'timer', value: { left: 5, name: 'Rice' }, now: 1100 } as const
    expect(update(state, edit).edits.get(REF)).toEqual({ args: { timer: { left: 5, name: 'Rice' } } })
    const open: StoryArg = { name: 'open', json: 'true' }
    const ticked = update(state, { ...edit, args: [...says(2, 'Tea'), open] })
    expect(ticked.edits.get(REF)).toEqual({ args: { timer: { left: 2, name: 'Rice' } } })
    expect(JSON.parse(ticked.args.get(LIGHT)![0]!.json!)).toEqual({ left: 2, name: 'Rice' })
    // The panel shows the others as they are then too
    expect(ticked.args.get(LIGHT)![1]).toEqual(open)
    // Another story's design selected says nothing of this one's args, nor does a page, which has none
    const other = update(state, { type: 'select', id: 'home', fit: false, now: 1050 })
    const elsewhere = update(other, { ...edit, args: says(2, 'Tea') })
    expect(elsewhere.edits.get(REF)).toEqual({ args: { timer: { left: 5, name: 'Rice' } } })
    expect(elsewhere.args).toBe(other.args)
    expect(update(state, { ...edit, args: null }).args.get(LIGHT)).toEqual([{ name: 'timer', json: JSON.stringify(edit.value, null, 2) }])
  })

  test('the same edit sets the arg again only once its view has changed it', () => {
    const says = (open: boolean): StoryArg[] => [{ name: 'open', json: String(open) }]
    const edit = { type: 'edit', ref: REF, name: 'open', value: true, now: 1100 } as const
    const state = run(shown(), { type: 'select', id: LIGHT, fit: false, now: 1000 }, { type: 'args', id: LIGHT, args: says(false), now: 1000 }, edit)
    expect(update(state, { ...edit, args: says(true) }).edits).toBe(state.edits)
    // The view closed it: the story's edits say the same, and are others, for its frames to take them again
    const again = update(state, { ...edit, args: says(false) })
    expect(again.edits.get(REF)).toEqual(state.edits.get(REF)!)
    expect(again.edits.get(REF)).not.toBe(state.edits.get(REF)!)
    expect(again.args.get(LIGHT)).toEqual(says(true))
    // As its frame said before the edit, when nothing says it as it's made
    const closed = update(state, { type: 'args', id: LIGHT, args: says(false), now: 1150 })
    expect(update(closed, edit).edits.get(REF)).not.toBe(state.edits.get(REF)!)
    // One left out is so again too
    const without = update(state, { type: 'leave-out', id: LIGHT, name: 'open', now: 1200 })
    expect(without.edits.get(REF)!.args).toEqual({ open: undefined })
    expect(update(without, { type: 'leave-out', id: LIGHT, name: 'open', now: 1300 })).toBe(without)
    const set = update(without, { type: 'args', id: LIGHT, args: says(true), now: 1400 })
    expect(update(set, { type: 'leave-out', id: LIGHT, name: 'open', now: 1500 }).edits.get(REF)).not.toBe(without.edits.get(REF)!)
  })

  test('an arg left out goes in every frame, and one that only an edit sets loses its edit', () => {
    const args: StoryArg[] = [
      { name: 'question', json: '"Tea?"' },
      { name: 'note', json: '"Bring cake"', added: true },
    ]
    const selected = run(shown(), { type: 'select', id: LIGHT, fit: false, now: 1000 }, { type: 'args', id: LIGHT, args, now: 1000 })
    const state = run(selected, { type: 'edit', ref: REF, name: 'note', value: 'Bring cake', now: 1000 }, { type: 'edit', ref: REF, name: 'question', value: 'Tea?', now: 1000 })
    const one = update(state, { type: 'leave-out', id: LIGHT, name: 'question', now: 1100 })
    expect(one.edits.get(REF)).toEqual({ args: { note: 'Bring cake', question: undefined } })
    expect(editsWritten(one.edits.get(REF))).toEqual({ args: '{"note":"Bring cake"}', without: '["question"]' })
    const both = update(one, { type: 'leave-out', id: LIGHT, name: 'note', now: 1200 })
    expect(both.edits.get(REF)).toEqual({ args: { question: undefined } })
    expect(Object.keys(both.edits.get(REF)!.args)).toEqual(['question'])
    expect(editsWritten(both.edits.get(REF))).toEqual({ without: '["question"]' })
    // Set again, and left out twice
    expect(update(both, { type: 'edit', ref: REF, name: 'question', value: 'Tea?', now: 1300 }).edits.get(REF)).toEqual({ args: { question: 'Tea?' } })
    expect(update(both, { type: 'leave-out', id: LIGHT, name: 'question', now: 1300 })).toBe(both)
    // One that its frame doesn't say, and a design that isn't there or said nothing
    expect(update(both, { type: 'leave-out', id: LIGHT, name: 'gone', now: 1300 })).toBe(both)
    expect(update(both, { type: 'leave-out', id: DARK, name: 'question', now: 1300 })).toBe(both)
    expect(update(both, { type: 'leave-out', id: 'nowhere', name: 'question', now: 1300 })).toBe(both)
  })

  test('what a story is tried with takes the place of its edits, may be edited on, and the same again puts its args back', () => {
    const offers: Offers = { takes: null, keys: [], tries: [{ label: 'Long texts', edits: { question: 'Lunch? Lunch?' } }, { label: 'Nothing optional', edits: { note: undefined } }] }
    const state = run(shown(), { type: 'offers', id: LIGHT, offers, now: 1000 }, { type: 'edit', ref: REF, name: 'options', value: [], now: 1000 })
    const tried = (from: CanvasState, label: string) => update(from, { type: 'try', id: LIGHT, label, now: 1100 })
    const long = tried(state, 'Long texts')
    expect(long.edits.get(REF)).toEqual({ args: { question: 'Lunch? Lunch?' }, tried: 'Long texts' })
    const other = tried(long, 'Nothing optional')
    expect(other.edits.get(REF)).toEqual({ args: { note: undefined }, tried: 'Nothing optional' })
    expect(tried(other, 'Nothing optional').edits.has(REF)).toBe(false)
    // Edited on, it's the same try still, until none of it is left
    const edited = update(long, { type: 'edit', ref: REF, name: 'options', value: [], now: 1200 })
    expect(edited.edits.get(REF)).toEqual({ args: { question: 'Lunch? Lunch?', options: [] }, tried: 'Long texts' })
    expect(tried(edited, 'Long texts').edits.has(REF)).toBe(false)
    expect(update(edited, { type: 'reset-args', ref: REF, names: ['options'], now: 1200 }).edits.get(REF)).toEqual(long.edits.get(REF))
    expect(update(long, { type: 'reset-args', ref: REF, names: ['question'], now: 1200 }).edits.has(REF)).toBe(false)
    // With none of its own args edited, what's left is another edit, and pressing it tries it again
    const left = update(edited, { type: 'reset-args', ref: REF, names: ['question'], now: 1200 })
    expect(left.edits.get(REF)?.args).toEqual({ options: [] })
    expect(tried(left, 'Long texts').edits.get(REF)).toEqual(long.edits.get(REF))
    // Nor is an edit to one of the args that it changes, made by hand, a try
    const byHand = update(state, { type: 'edit', ref: REF, name: 'question', value: 'Tea?', now: 1100 })
    expect(tried(byHand, 'Long texts').edits.get(REF)).toEqual(long.edits.get(REF))
    // While one of several is edited still, it is
    const both = update(state, { type: 'offers', id: LIGHT, offers: { ...offers, tries: [{ label: 'No items', edits: { options: [], voters: [] } }] }, now: 1100 })
    const one = update(tried(both, 'No items'), { type: 'reset-args', ref: REF, names: ['options'], now: 1200 })
    expect(one.edits.get(REF)).toEqual({ args: { voters: [] }, tried: 'No items' })
    expect(tried(one, 'No items').edits.has(REF)).toBe(false)
    // What isn't offered, and a frame that offers nothing
    expect(tried(state, 'Many items')).toBe(state)
    expect(update(state, { type: 'try', id: DARK, label: 'Long texts', now: 1100 })).toBe(state)
    expect(update(state, { type: 'offers', id: 'nowhere', offers, now: 1100 })).toBe(state)
    // They go with their design
    expect(update(state, { type: 'board', board: { ...BOARD, designs: BOARD.designs.slice(1) }, now: 1600 }).offers.has(LIGHT)).toBe(false)
    expect(update(state, { type: 'board', board: { ...BOARD, title: 'Renamed' }, now: 1600 }).offers.get(LIGHT)).toBe(offers)
  })

  test('the edits keep an arg named as an object key would be, and nothing else', () => {
    const edits = withEdit(new Map(), REF, '__proto__', { a: 1 })
    expect(Object.keys(edits.get(REF)!.args)).toEqual(['__proto__'])
    expect(JSON.parse(editsWritten(edits.get(REF)).args!)).toEqual(JSON.parse('{"__proto__":{"a":1}}'))
    expect(withoutEdits(edits, REF, ['__proto__']).has(REF)).toBe(false)
    // One left out is an edit too, though nothing says what it was
    expect(Object.keys(withEdit(new Map(), REF, 'note', undefined).get(REF)!.args)).toEqual(['note'])
  })

  test('the tab keeps the edits as JSON, and takes back only what are edits; the canvas opens with them', () => {
    const tried: Edits = new Map([['src/Poll.stories.ts:Closed', { args: { question: 'Lunch? Lunch?', note: undefined }, tried: 'Long texts' }]])
    const edits = withEdit(withEdit(tried, REF, 'question', 'Tea?'), 'design/home.html', '__proto__', { a: 1 })
    const kept = keptEdits(JSON.parse(JSON.stringify(editsKept(edits))))
    expect(kept).toEqual(edits)
    expect(Object.keys(kept.get('design/home.html')!.args)).toEqual(['__proto__'])
    expect(Object.keys(kept.get('src/Poll.stories.ts:Closed')!.args)).toEqual(['question', 'note'])
    // Anything else: none, or the stories' that say some
    for (const value of [null, 'edits', 3, [], [[REF, { args: { question: 'Tea?' } }]]]) expect(keptEdits(value).size).toBe(0)
    const said = { [REF]: { args: { question: 'Tea?' }, without: ['note', 3], tried: 4 }, other: 'Tea?', empty: {}, none: { args: {}, without: [] }, list: ['Tea?'], wrong: { args: 'Tea?', without: 'note' }, before: { question: 'Tea?' }, nothing: null }
    expect(keptEdits(said)).toEqual(new Map([[REF, { args: { question: 'Tea?', note: undefined } }]]))
    expect(initialState(SCREEN, { edits: kept }).edits).toBe(kept)
  })

  test('the panel shows the args as edited at once, for the next edit to go over this one', () => {
    const args: StoryArg[] = [{ name: 'question', json: '"Lunch?"' }, { name: 'note', json: '"Bring cake"', added: true }, { name: 'onvote', fixed: 'a function' }]
    const offers: Offers = { takes: null, keys: [], tries: [{ label: 'Nothing optional', edits: { question: 'Tea?', note: undefined } }] }
    const state = run(shown(), { type: 'select', id: LIGHT, fit: false, now: 1000 }, { type: 'args', id: LIGHT, args, now: 1000 }, { type: 'args', id: DARK, args, now: 1000 }, { type: 'offers', id: LIGHT, offers, now: 1000 })
    const edited = run(state, { type: 'edit', ref: REF, name: 'note', value: ['Tea'], now: 1100 }, { type: 'edit', ref: REF, name: 'more', value: null, now: 1100 })
    expect(edited.args.get(LIGHT)).toEqual([args[0]!, { name: 'note', json: '[\n  "Tea"\n]', added: true }, args[2]!, { name: 'more', json: 'null' }])
    // The other frame says its own when it's selected
    expect(edited.args.get(DARK)).toBe(args)
    expect(update(state, { type: 'leave-out', id: LIGHT, name: 'question', now: 1100 }).args.get(LIGHT)).toEqual([args[1]!, args[2]!])
    const tried = update(state, { type: 'try', id: LIGHT, label: 'Nothing optional', now: 1100 })
    expect(tried.args.get(LIGHT)).toEqual([{ name: 'question', json: '"Tea?"' }, args[2]!])
    // Put back, they're the story's again, which its frame says
    expect(update(tried, { type: 'try', id: LIGHT, label: 'Nothing optional', now: 1200 }).args.get(LIGHT)).toEqual(tried.args.get(LIGHT)!)
    expect(update(edited, { type: 'edit', ref: 'src/Other.stories.ts:Typical', name: 'note', value: 'Tea', now: 1200 }).args).toBe(edited.args)
  })

  test("the canvas keeps what each design's frame says its args are, and the same again changes nothing", () => {
    const state = shown()
    const args = [{ name: 'question', json: '"Lunch?"' }]
    const said = update(state, { type: 'args', id: LIGHT, args, now: 1000 })
    expect(said.args.get(LIGHT)).toEqual(args)
    expect(update(said, { type: 'args', id: LIGHT, args: [{ name: 'question', json: '"Lunch?"' }], now: 1100 })).toBe(said)
    // Another name, value, reason or origin, of any of them
    const two = update(state, { type: 'args', id: LIGHT, args: [...args, { name: 'onvote', fixed: 'a function' }], now: 1000 })
    const others: StoryArg[] = [{ name: 'onpick', fixed: 'a function' }, { name: 'onvote', fixed: 'a Map' }, { name: 'onvote', json: '1' }, { name: 'onvote', fixed: 'a function', added: true }]
    for (const other of others) expect(update(two, { type: 'args', id: LIGHT, args: [...args, other], now: 1100 }).args.get(LIGHT)).toEqual([...args, other])
    expect(update(said, { type: 'args', id: 'home', args: null, now: 1100 }).args.get('home')).toBeNull()
    expect(update(state, { type: 'args', id: 'nowhere', args, now: 1100 })).toBe(state)
  })
})

describe('what the panel shows', () => {
  const at = (time: number) => `t${time}`
  const parts = (more: Partial<PanelParts> = {}): PanelParts => ({ design: BOARD.designs[0]!, section: 'Poll', using: false, log: NO_LOG, args: undefined, edits: NO_EDITS, ...more })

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
      { name: 'when', fixed: 'an invalid Date' },
    ]
    // Until its frame says what its view takes, each is of any kind
    const field = { shape: { is: 'unknown' } } as const
    expect(panelView(parts({ args }), at).args).toEqual({
      kind: 'shown',
      list: [
        { name: 'question', json: '"Lunch?"', value: 'Lunch?', field, edited: false },
        { name: 'when', fixed: 'an invalid Date', value: undefined, field, edited: false },
      ],
      known: { keys: [], args: { question: 'Lunch?' }, timeZone: undefined },
      callbacks: ['onvote'],
      tries: [],
      edited: false,
    })
    expect(panelView(parts({ args, edits: { args: { question: 'Tea?' } } }), at).args).toMatchObject({ kind: 'shown', list: [{ edited: true }, { edited: false }], edited: true })
  })

  test("the args in their types' order, with those that aren't set and can be, and those that an edit leaves out", () => {
    const text = { shape: { is: 'text' } } as const
    const takes = { title: text, note: { ...text, optional: true }, onvote: { shape: { is: 'unknown' } }, icon: { shape: { is: 'unknown' }, optional: true }, question: text } as const
    const list = (more: Partial<PanelParts>) => {
      const { args } = panelView(parts(more), at)
      return args.kind === 'shown' ? args.list.map(({ name, value, edited }) => [name, value, edited]) : args.kind
    }
    const args = [{ name: 'question', json: '"Lunch?"' }, { name: 'extra', json: '3' }, { name: 'title', json: '"Hi"' }]
    const offers: Offers = { takes, keys: [], tries: [] }
    // Neither the callback, nor the one whose type says nothing to start from
    expect(list({ args, offers })).toEqual([['title', 'Hi', false], ['note', undefined, false], ['question', 'Lunch?', false], ['extra', 3, false]])
    // Left out, each stays in its place, for an arrow to put it back
    expect(list({ args: args.slice(0, 1), offers, edits: { args: { title: undefined, extra: undefined, icon: undefined } } })).toEqual([['title', undefined, true], ['note', undefined, false], ['icon', undefined, true], ['question', 'Lunch?', false], ['extra', undefined, true]])
    // One that the story sets to undefined is there, and not set
    const without = panelView(parts({ args: [{ name: 'onclose', fixed: 'undefined' }, { name: 'note', fixed: 'undefined' }], offers: { takes: { note: { ...text, optional: true } }, keys: [], tries: [] } }), at).args
    expect(without).toMatchObject({ list: [{ name: 'note', value: undefined, field: text }, { name: 'onclose', value: undefined }], callbacks: [] })
    expect(without.kind === 'shown' && without.list.some((arg) => 'fixed' in arg)).toBe(false)
    // What isn't JSON after all has no value
    expect(list({ args: [{ name: 'question', json: '{"a"' }] })).toEqual([['question', undefined, false]])
  })

  test("its view's callbacks, whether the story sets them or leaves them to its frame, which logs them", () => {
    const unknown = { shape: { is: 'unknown' } } as const
    const takes = { onvote: unknown, onclose: unknown, only: { shape: { is: 'boolean' } }, onlyOnce: { shape: { is: 'boolean' } }, onopen: unknown } as const
    const args = [{ name: 'ready', fixed: 'a function' }, { name: 'onclose', fixed: 'undefined' }, { name: 'onvote', fixed: 'a function' }]
    const shown = panelView(parts({ args, offers: { takes, keys: [], tries: [] } }), at).args
    // One that the story sets to undefined isn't there to be called, and calls of a function that isn't a callback don't show
    expect(shown).toMatchObject({ callbacks: ['onvote', 'onopen'], list: [{ name: 'onclose' }, { name: 'only' }, { name: 'onlyOnce' }, { name: 'ready', fixed: 'a function' }] })
  })

  test('what there is to try its story with, and which it is tried with', () => {
    const offers: Offers = { takes: null, keys: [], tries: [{ label: 'Long texts', edits: { question: 'Lunch? Lunch?' } }, { label: 'No items', edits: { options: [] } }] }
    expect(panelView(parts({ args: [], offers, edits: { args: { question: 'Tea?' }, tried: 'Long texts' } }), at).args).toMatchObject({ tries: [{ label: 'Long texts', tried: true }, { label: 'No items', tried: false }] })
    expect(panelView(parts({ args: [], offers }), at).args).toMatchObject({ tries: [{ label: 'Long texts', tried: false }, { label: 'No items', tried: false }] })
    // Nor once its own args are put back, though another is edited still
    expect(panelView(parts({ args: [], offers, edits: { args: { note: 'Tea' }, tried: 'Long texts' } }), at).args).toMatchObject({ tries: [{ tried: false }, { tried: false }] })
  })

  test('its frame’s events with their times, and marks where its page loaded or its story rendered again', () => {
    const events: FrameEvent[] = [
      call(1, { play: true }),
      { type: 'link', seq: 2, time: 20, play: false, url: '/polls', label: 'All polls' },
      { type: 'form', seq: 3, time: 30, play: false, url: '/api/suggestions', method: 'POST', fields: [['option', 'Ramen'], ['note', '']], target: '_blank' },
      { type: 'navigation', seq: 4, time: 40, play: false, url: '/done' },
      { type: 'error', seq: 5, time: 50, play: false, message: 'TypeError: nope' },
      { type: 'render', seq: 6, time: 60, play: false },
      { type: 'render', seq: 7, time: 65, play: false, edit: true },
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
      { key: 7, time: 't65', kind: 'mark', text: 'Rendered again after an edit' },
      { key: 8, time: 't70', kind: 'mark', text: 'Loaded again' },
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
    const offers: Offers = { takes: { question: { shape: { is: 'text' } } }, keys: [{ list: 'options', by: ['id'] }], timeZone: 'America/Sao_Paulo', tries: [{ label: 'Long texts', edits: { question: 'Tea? Tea?' } }] }
    const known = { keys: offers.keys, args: { question: 'Tea?' }, timeZone: 'America/Sao_Paulo' }
    expect(panelOf(update(light, { type: 'offers', id: LIGHT, offers, now: 2300 }), at)).toMatchObject({ args: { list: [{ field: { shape: { is: 'text' } } }], known, tries: [{ label: 'Long texts' }] } })
    expect(panelOf(update(light, { type: 'reset-args', ref: REF, names: null, now: 2300 }), at)).toMatchObject({ args: { kind: 'shown', edited: false } })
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
    expect(eventSaid({ type: 'render', seq: 2, time: 5, edit: true })).toEqual({ type: 'render', seq: 2, time: 5, play: false, edit: true })
    expect(eventSaid({ type: 'call', ...logged, prop: 'onvote', shown: 'x'.repeat(5000) })).toMatchObject({ shown: `${'x'.repeat(1999)}…` })

    for (const bad of [null, 'call', 3, {}, { type: 'call', ...logged }, { type: 'call', seq: 0, time: 5, prop: 'a', shown: '' }, { type: 'call', seq: 1.5, time: 5, prop: 'a', shown: '' }, { type: 'call', seq: 1, time: Number.NaN, prop: 'a', shown: '' }, { type: 'form', ...logged, url: '', method: 'PUT', fields: [] }, { type: 'mystery', ...logged }]) {
      expect(eventSaid(bad)).toBeNull()
    }
    expect(eventsSaid([{ type: 'render', seq: 1, time: 5 }, 'nope', { type: 'error', seq: 2, time: 6, message: 'x' }]).map((event) => event.seq)).toEqual([1, 2])
    expect(eventsSaid(undefined)).toEqual([])
  })

  test('is read as what to try its story with, each named once, with edits that JSON can hold', () => {
    const itself: Record<string, unknown> = {}
    itself.self = itself
    const said = [
      { label: ' Long texts ', edits: { question: 'Lunch? Lunch?', note: undefined, more: { at: undefined, on: [1, null] } } },
      { label: 'Long texts', edits: { question: 'Again' } },
      { label: 'x'.repeat(100), edits: { question: 'Tea?' } },
      { label: '', edits: { question: 'Tea?' } },
      { label: 'Nothing', edits: {} },
      { label: 'A list', edits: ['Tea?'] },
      { label: 'A function', edits: { question: () => 'Tea?' } },
      { label: 'Itself', edits: { itself } },
      { edits: { question: 'Tea?' } },
      null,
      'Long texts',
    ]
    const tries = triesSaid(said)
    expect(tries).toEqual([
      { label: 'Long texts', edits: { question: 'Lunch? Lunch?', note: undefined, more: { on: [1, null] } } },
      { label: `${'x'.repeat(39)}…`, edits: { question: 'Tea?' } },
    ])
    expect(Object.keys(tries[0]!.edits)).toEqual(['question', 'note', 'more'])
    expect(triesSaid(Array.from({ length: 50 }, (_, index) => ({ label: `Try ${index}`, edits: { question: 'Tea?' } })))).toHaveLength(20)
    expect(triesSaid(undefined)).toEqual([])
  })

  test("is read as a story's args, each named once, with JSON or why it has none", () => {
    expect(argsSaid([{ name: 'note', json: '"Tea"', edited: true, added: true }, { name: 'when', fixed: 'a Map', added: 'yes' }, { name: 'seen', fixed: 'a Set', added: true }])).toEqual([{ name: 'note', json: '"Tea"', added: true }, { name: 'when', fixed: 'a Map' }, { name: 'seen', fixed: 'a Set', added: true }])
    expect(argsSaid([{ name: 'question', json: '"Lunch?"', edited: false }, { name: 'onvote', fixed: 'a function' }, { name: 'question', json: '1' }, { name: '', json: '1' }, { name: 'gone' }, null, 'x'])).toEqual([
      { name: 'question', json: '"Lunch?"' },
      { name: 'onvote', fixed: 'a function' },
    ])
    expect(argsSaid([])).toEqual([])
    expect(argsSaid(undefined)).toBeNull()
    expect(argsSaid({ question: 'Lunch?' })).toBeNull()
  })
})

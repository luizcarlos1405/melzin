// The page a design opens on by itself, in its core (core/opened.ts): the design its hash names, its
// window's size, what the panel shows of it, the edits to its story, and the board changing under it.
// All of it pure, so tested without a browser (opened.test.ts has the browser).

import { describe, expect, test } from 'bun:test'
import { openedState, openedUpdate, openedView, type OpenedEvent, type OpenedState } from '../src/canvas/core/opened.ts'
import { NO_LOG, NO_PANEL, withEdit, type FrameEvent, type Offers, type StoryEdits } from '../src/canvas/core/panel.ts'
import type { Board, Design } from '../src/canvas/core/types.ts'

const POLL = 'stories:src/Poll.stories.ts'
const SCREENS = 'html:design:screens'
const REF = 'src/Poll.stories.ts:Typical'

const design = (id: string, section: string, width: number, more: Partial<Design> = {}): Design => ({ id, url: `/${id}.html`, name: id, section, width, ...more })
const frame = (story: string, theme: string) => `/__melzin/frame?file=src%2FPoll.stories.ts&story=${story}&theme=${theme}`

/** A story at mobile in two themes, as tall as it renders, and two HTML designs: one of a fixed size, one that grows. */
const BOARD: Board = {
  title: 'Project',
  sections: [
    { id: POLL, name: 'Poll' },
    { id: SCREENS, name: 'Screens' },
  ],
  designs: [
    design('poll--typical:mobile:light', POLL, 390, { url: frame('Typical', 'light'), name: 'Typical · mobile · light', ref: REF, column: 'poll--typical', size: 'mobile', theme: 'light', startHeight: 100, buildHeight: 844 }),
    design('poll--typical:mobile:dark', POLL, 390, { url: frame('Typical', 'dark'), name: 'Typical · mobile · dark', ref: REF, column: 'poll--typical', size: 'mobile', theme: 'dark', startHeight: 100, buildHeight: 844 }),
    design('home', SCREENS, 1280, { height: 820, ref: 'design/home.html' }),
    design('menu', SCREENS, 1280),
  ],
}
const LIGHT = 'poll--typical:mobile:light'
const CLOCK = (time: number) => `t${time}`

const run = (state: OpenedState, ...events: OpenedEvent[]) => events.reduce(openedUpdate, state)
const vote = (seq: number): FrameEvent => ({ type: 'call', seq, time: 100 + seq, play: false, prop: 'onvote', shown: `({ optionId: "${seq}" })` })

describe('the page a design opens on by itself', () => {
  test('shows the design its hash names, in a window of its size, with the way back to the canvas on it', () => {
    const view = openedView(openedState(BOARD, LIGHT, new Map()), CLOCK)
    // As tall as it builds in on the canvas: a screen of its size
    expect(view.design).toEqual({ name: 'Typical · mobile · light', width: 390, height: 844 })
    expect(view.canvas).toBe('/#poll--typical:mobile:light')
    expect(view.page).toBe(frame('Typical', 'light'))
    expect(view.notice).toBeNull()
    expect(view.title).toBe('Typical · mobile · light · Project · Melzin')
    expect(view.panel.design).toEqual({ name: 'Typical', frame: 'Poll · mobile · light', ref: REF })
    expect(view.panel.using).toBe(false)
    expect(view.panel.args).toEqual({ kind: 'waiting' })
    // A design of a fixed height has it; one that grows starts as tall as a frame starts
    expect(openedView(openedState(BOARD, 'home', new Map()), CLOCK).design).toEqual({ name: 'home', width: 1280, height: 820 })
    expect(openedView(openedState(BOARD, 'menu', new Map()), CLOCK).design).toEqual({ name: 'menu', width: 1280, height: 800 })
    // How tall they were on the canvas last time is nothing to it: it's a window, not a frame fitted to its page
    const last: Board = { ...BOARD, heights: { [LIGHT]: 140, menu: 2400 } }
    expect(openedView(openedState(last, LIGHT, new Map()), CLOCK).design?.height).toBe(844)
    expect(openedView(openedState(last, 'menu', new Map()), CLOCK).design?.height).toBe(800)
    // Named as the canvas's links name them: a story, by its first design
    expect(openedState(BOARD, 'poll--typical', new Map()).design?.id).toBe(LIGHT)
  })

  test("says why when its hash names no design, and the board's title is its own", () => {
    const none = openedView(openedState(BOARD, 'poll--gone:mobile:light', new Map()), CLOCK)
    expect(none).toEqual({
      design: null,
      canvas: '/',
      page: null,
      notice: 'The canvas has no design “poll--gone:mobile:light”. Its story may have been renamed or removed.',
      panel: NO_PANEL,
      title: 'Project · Melzin',
    })
    expect(openedView(openedState({ ...BOARD, title: '' }, '', new Map()), CLOCK)).toMatchObject({ notice: 'The address names no design. Open one from the canvas.', title: 'Melzin' })
  })

  test("logs what its frame says, keeps its args, and edits its story's, which are the tab's", () => {
    const opened = openedState(BOARD, LIGHT, new Map())
    const heard = run(opened, { type: 'frame-events', events: [vote(1), vote(2)], fresh: true, time: 50 }, { type: 'frame-events', events: [vote(2), vote(3)], fresh: false, time: 60 })
    expect(heard.log.entries.map((entry) => entry.n)).toEqual([1, 2, 3])
    expect(openedView(heard, CLOCK).panel.count).toBe(3)
    // Its page loads again: a mark, and its log goes on
    const again = run(heard, { type: 'frame-events', events: [], fresh: true, time: 70 })
    expect(openedView(again, CLOCK).panel.events.at(-1)).toMatchObject({ kind: 'mark', text: 'Loaded again', time: 't70' })
    expect(run(again, { type: 'clear-events' }).log.entries).toEqual([])

    const args = [{ name: 'question', json: '"Lunch?"' }]
    const said = run(opened, { type: 'args', args })
    expect(openedView(said, CLOCK).panel.args).toMatchObject({ kind: 'shown', list: [{ name: 'question', value: 'Lunch?', edited: false }], tries: [], edited: false })
    expect(run(said, { type: 'args', args: [{ name: 'question', json: '"Lunch?"' }] })).toBe(said)

    // The story's edits, by its ref, as on the canvas, and the others' stay
    const other = withEdit(new Map(), 'src/Other.stories.ts:Typical', 'title', 'Hi')
    const edited = run(openedState(BOARD, LIGHT, other), { type: 'args', args }, { type: 'edit', name: 'question', value: 'Tea?' })
    expect(edited.edits).toEqual(new Map<string, StoryEdits>([['src/Other.stories.ts:Typical', { args: { title: 'Hi' } }], [REF, { args: { question: 'Tea?' } }]]))
    expect(openedView(edited, CLOCK).panel.args).toMatchObject({ kind: 'shown', edited: true })
    expect(run(edited, { type: 'edit', name: 'question', value: 'Tea?' })).toBe(edited)
    // Over what its view has made of it since, as on the canvas, and once more when that is something else
    const ticked = run(edited, { type: 'edit', name: 'question', value: 'Tea?', args })
    expect(ticked.edits.get(REF)).toEqual(edited.edits.get(REF)!)
    expect(ticked.edits.get(REF)).not.toBe(edited.edits.get(REF)!)
    const timer = (left: number, name: string) => [{ name: 'timer', json: JSON.stringify({ left, name }) }]
    const open = { name: 'open', json: 'true' }
    const over = run(opened, { type: 'args', args: timer(5, 'Tea') }, { type: 'edit', name: 'timer', value: { left: 5, name: 'Rice' }, args: [...timer(2, 'Tea'), open] })
    expect(over.edits.get(REF)).toEqual({ args: { timer: { left: 2, name: 'Rice' } } })
    expect(over.args![1]).toEqual(open)
    // As its frame said last, when nothing says it as it's made
    const twice = run(edited, { type: 'args', args }, { type: 'edit', name: 'question', value: 'Tea?' })
    expect(twice.edits.get(REF)).not.toBe(edited.edits.get(REF)!)
    // Before its frame says its args, there are none to show the edit over
    expect(openedView(run(opened, { type: 'edit', name: 'question', value: 'Tea?' }), CLOCK).panel.args).toEqual({ kind: 'waiting' })
    expect(run(edited, { type: 'reset-args', names: ['question'] }).edits).toEqual(other)
    expect(run(edited, { type: 'reset-args', names: null }).edits).toEqual(other)
    // With no design, nothing is heard or edited
    const none = openedState(BOARD, 'nowhere', new Map())
    expect(run(none, { type: 'frame-events', events: [vote(1)], fresh: true, time: 50 }, { type: 'args', args }, { type: 'edit', name: 'question', value: 'Tea?' })).toBe(none)
  })

  test('shows what its frame offers: controls by what its view takes, an arg to leave out, and what to try it with', () => {
    const offers: Offers = { takes: { question: { shape: { is: 'text' }, optional: true }, note: { shape: { is: 'text' }, optional: true } }, keys: [], tries: [{ label: 'Long texts', edits: { question: 'Lunch? Lunch?' } }] }
    const asked = run(openedState(BOARD, LIGHT, new Map()), { type: 'args', args: [{ name: 'question', json: '"Lunch?"' }] }, { type: 'offers', offers })
    expect(openedView(asked, CLOCK).panel.args).toMatchObject({ list: [{ name: 'question', field: offers.takes!.question! }, { name: 'note', value: undefined }], tries: [{ label: 'Long texts', tried: false }] })
    const tried = run(asked, { type: 'try', label: 'Long texts' })
    expect(tried.edits).toEqual(new Map([[REF, { args: { question: 'Lunch? Lunch?' }, tried: 'Long texts' }]]))
    // Shown at once, before its frame says so
    expect(openedView(tried, CLOCK).panel.args).toMatchObject({ list: [{ name: 'question', value: 'Lunch? Lunch?', edited: true }, { name: 'note' }], tries: [{ tried: true }] })
    expect(run(tried, { type: 'try', label: 'Long texts' }).edits.size).toBe(0)
    expect(run(asked, { type: 'try', label: 'Many items' })).toBe(asked)
    const without = run(asked, { type: 'leave-out', name: 'question' })
    expect(without.edits).toEqual(new Map([[REF, { args: { question: undefined } }]]))
    expect(run(without, { type: 'leave-out', name: 'question' })).toBe(without)
    expect(run(asked, { type: 'leave-out', name: 'gone' })).toBe(asked)
    // Its page loads again at another address: it says them again. With no design, nothing is offered or tried
    const moved = run(asked, { type: 'board', board: { ...BOARD, designs: BOARD.designs.map((each) => (each.id === LIGHT ? { ...each, url: frame('Lunch', 'light') } : each)) } })
    expect(moved.offers).toBeUndefined()
    expect(run(asked, { type: 'board', board: { ...BOARD, title: 'Renamed' } }).offers).toBe(offers)
    expect(run(asked, { type: 'board', board: { ...BOARD, designs: BOARD.designs.filter((each) => each.id !== LIGHT) } }).offers).toBeUndefined()
    const none = openedState(BOARD, 'nowhere', new Map())
    expect(run(none, { type: 'offers', offers }, { type: 'try', label: 'Long texts' }, { type: 'leave-out', name: 'question' })).toBe(none)
  })

  test('follows the board: the design as it is now, its log kept, and gone when it is', () => {
    const heard = run(openedState(BOARD, LIGHT, new Map()), { type: 'frame-events', events: [vote(1)], fresh: true, time: 50 }, { type: 'args', args: [{ name: 'question', json: '"Lunch?"' }] })
    const resize = (designs: Design[]): Board => ({ ...BOARD, designs })
    // Renamed and resized, at the same address: what its frame said stands
    const renamed = run(heard, { type: 'board', board: resize(BOARD.designs.map((each) => (each.id === LIGHT ? { ...each, name: 'Lunch · mobile · light', width: 400 } : each))) })
    expect(openedView(renamed, CLOCK).design).toEqual({ name: 'Lunch · mobile · light', width: 400, height: 844 })
    expect(renamed.log).toBe(heard.log)
    expect(renamed.args).toBe(heard.args)
    // At another address: its page loads again, and says its args again
    const moved = run(heard, { type: 'board', board: resize(BOARD.designs.map((each) => (each.id === LIGHT ? { ...each, url: frame('Lunch', 'light') } : each))) })
    expect(moved.log).toBe(heard.log)
    expect(moved.args).toBeUndefined()
    // Gone: the page says so, and what its frame said goes with it
    const gone = run(heard, { type: 'board', board: resize(BOARD.designs.filter((each) => each.id !== LIGHT)) })
    expect(gone.design).toBeNull()
    expect(gone.log).toBe(NO_LOG)
    expect(openedView(gone, CLOCK).notice).toContain('“poll--typical:mobile:light”')
    // Back: shown afresh
    expect(run(gone, { type: 'board', board: BOARD }).design?.id).toBe(LIGHT)
  })

  test('a hash changed by hand names another design: its log starts afresh, and the edits stay', () => {
    const edits = withEdit(new Map(), REF, 'question', 'Tea?')
    const heard = run(openedState(BOARD, LIGHT, edits), { type: 'frame-events', events: [vote(1)], fresh: true, time: 50 })
    expect(run(heard, { type: 'name', name: LIGHT })).toBe(heard)
    const dark = run(heard, { type: 'name', name: 'poll--typical:mobile:dark' })
    expect(dark.design?.id).toBe('poll--typical:mobile:dark')
    expect(dark.log).toBe(NO_LOG)
    expect(dark.args).toBeUndefined()
    expect(dark.edits).toBe(edits)
  })
})

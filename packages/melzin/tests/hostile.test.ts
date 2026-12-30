// The hostile states of a story, made and searched with no browser: what the types and the page say can
// change, the limits a stories file declares, and the search for what breaks a view. The changes to the args
// have tests of their own (hostile-change.test.ts), and limits.test.ts runs it all on real views.

import { describe, expect, test } from 'bun:test'
import type { Field, Fields } from '../src/analyzer/shape.ts'
import type { Problem } from '../src/canvas/core/checks.ts'
import { changed, pathText, sizeOf, type Change } from '../src/hostile/change.ts'
import { heldTo, sayHowMuch, type HeldInput } from '../src/hostile/held.ts'
import { limitAt, limitsProblem, mergedLimits, type Limits } from '../src/hostile/limits.ts'
import { outlineOfArgs } from '../src/hostile/outline.ts'
import { placesIn } from '../src/hostile/places.ts'
import { pointing } from '../src/hostile/pointers.ts'
import { brokenBoxes, limitProblem, nowhereProblem, stuckProblem, untriedProblem } from '../src/hostile/problems.ts'
import { searchLimits, type Findings, type Outcome, type Render } from '../src/hostile/search.ts'
import { changesOf, hostileStates, type State, type Trial } from '../src/hostile/states.ts'

const text = { shape: { is: 'text' } } as const
const number = { shape: { is: 'number' } } as const

/** A change, in words: "options items 3", "note without", "kind is refund". */
const say = (change: Change) => `${pathText(change.at)} ${'without' in change ? 'without' : 'is' in change ? `is ${change.is}` : `${Object.keys(change)[1]} ${sizeOf(change)}`}`

describe("a story's outline", () => {
  test('has its args as data, and says of the rest only that it is there', () => {
    const args = { title: 'Lunch', at: new Date(0), never: new Date(Number.NaN), onvote() {}, note: undefined, tags: ['a', undefined], author: { name: 'Ana', born: undefined, pick() {} }, total: Number.NaN, map: new Map() }
    expect(outlineOfArgs(args)).toEqual({ title: 'Lunch', at: { $date: '1970-01-01T00:00:00.000Z' }, never: {}, onvote: {}, tags: ['a', {}], author: { name: 'Ana', pick: {} }, total: {}, map: {} })
    class Poll {
      title = 'Lunch'
    }
    expect(outlineOfArgs({ poll: new Poll() })).toEqual({ poll: {} })
  })

  test("doesn't look into what's inside itself, and looks into the same thing twice", () => {
    const group: { name: string; members: unknown[] } = { name: 'Team', members: [] }
    group.members.push({ id: 'ana', group }, { id: 'bia', group })
    expect(outlineOfArgs({ group, same: group })).toEqual({ group: { name: 'Team', members: [{ id: 'ana', group: {} }, { id: 'bia', group: {} }] }, same: { name: 'Team', members: [{ id: 'ana', group: {} }, { id: 'bia', group: {} }] } })
  })

  test('has as many items as a list has, and says what the first hundred are like', () => {
    const rows = Array.from({ length: 50_000 }, (_, id) => ({ id, name: 'Ana' }))
    const { rows: outline } = outlineOfArgs({ rows }) as { rows: unknown[] }
    expect([outline.length, outline[99], outline[100]]).toEqual([50_000, { id: 99, name: 'Ana' }, {}])
    // And of lists in lists, what 20,000 of them are like
    const deep = (depth: number): unknown => (depth === 0 ? { name: 'a' } : Array.from({ length: 30 }, () => deep(depth - 1)))
    const said = outlineOfArgs({ deep: deep(4), after: [{ name: 'b' }, { name: 'c' }] })
    expect(JSON.stringify(said).match(/"name"/g)!.length).toBeLessThan(20_000)
    expect(said.after).toEqual([{}, {}])
  })
})

describe("a stories file's limits", () => {
  const limits: Limits = { title: 25, options: [2, 8], 'options[].label': 30, author: 'fixed' }

  test('are found by path', () => {
    expect(limitAt(limits, ['title'])).toEqual({ most: 25 })
    expect(limitAt(limits, ['options'])).toEqual({ least: 2, most: 8 })
    expect(limitAt(limits, ['options', 3, 'label'])).toEqual({ most: 30 })
    expect(limitAt(limits, ['author', 'name'])).toBe('fixed')
    expect(limitAt(limits, ['note'])).toBeUndefined()
    expect(limitAt('fixed', ['note'])).toBe('fixed')
  })

  test("are the story's over its file's", () => {
    expect(mergedLimits({ title: 25, note: 9 }, { title: 40 })).toEqual({ title: 40, note: 9 })
    expect(mergedLimits({ title: 25 }, 'fixed')).toBe('fixed')
    expect(mergedLimits('fixed', { title: 40 })).toEqual({ title: 40 })
    expect(mergedLimits('fixed', undefined)).toBe('fixed')
    expect(mergedLimits(undefined, undefined)).toEqual({})
  })

  test('say what is wrong with them', () => {
    for (const fine of [undefined, 'fixed', {}, limits, { options: [0, 0] }]) expect(limitsProblem(fine)).toBeUndefined()
    expect(limitsProblem(25)).toStartWith("isn't an object of limits by arg, like limits: {")
    expect(limitsProblem({ title: 0 })).toStartWith("says title: 0, which isn't a limit. A limit is the most characters or items the app sends")
    expect(limitsProblem([25])).toStartWith("isn't an object of limits by arg")
    for (const wrong of ['free', -1, 1.5, [8, 2], [1], [1, 2, 3], null]) expect(limitsProblem({ title: wrong })).toStartWith('says title: ')
  })
})

/** A story's hostile states, as the changes in each. */
function statesOf(args: Record<string, unknown>, { takes, limits = {}, others = [], shown }: { takes?: Fields; limits?: Limits; others?: Record<string, unknown>[]; shown?: string } = {}): State[] {
  return hostileStates({ args: outlineOfArgs(args), others: others.map(outlineOfArgs), shown: shown ?? textsIn(args).join('\n'), limits }, takes)
}

function madeOf(...given: Parameters<typeof statesOf>): Change[][] {
  return statesOf(...given).map(({ trials }) => trials.flatMap(changesOf))
}

/** Every text in the args, as a page that shows them all. */
function textsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  return value !== null && typeof value === 'object' && !(value instanceof Date) ? Object.values(value).flatMap(textsIn) : []
}

describe('the hostile states', () => {
  test('are longer texts, longer words, fewer items and more', () => {
    const args = { question: 'Where do we eat today?', options: [{ id: 'a', label: 'Pizza' }, { id: 'b', label: 'Tacos' }] }
    expect(madeOf(args)).toEqual([
      [{ at: ['question'], text: 66 }, { at: ['options', 0, 'label'], text: 15 }],
      [{ at: ['question'], word: 12 }, { at: ['options', 0, 'label'], word: 12 }],
      [{ at: ['options'], items: 0 }],
      [{ at: ['options'], items: 1 }],
      [{ at: ['options'], items: 12 }],
    ])
    expect(statesOf(args).map(({ throws }) => throws)).toEqual(['key', 'key', 'limit', 'limit', 'key'])
    expect(statesOf(args)[0]!.trials[0]).toEqual({ change: { at: ['question'], text: 66 }, own: 22 })
  })

  test('grow to three times what they are, or by 120 characters, 60 items, and a word of 24 letters at most', () => {
    const states = madeOf({ title: 'a'.repeat(20), note: 'It has some words. '.repeat(10), rows: Array.from({ length: 40 }, () => 1) })
    expect(states).toEqual([
      [{ at: ['title'], text: 60 }, { at: ['note'], text: 309 }],
      [{ at: ['title'], word: 24 }, { at: ['note'], word: 12 }],
      [{ at: ['rows'], items: 0 }],
      [{ at: ['rows'], items: 1 }],
      [{ at: ['rows'], items: 100 }],
    ])
  })

  test("are of a list's first item with the text, and the first list with items", () => {
    const rows = [{ note: '', cells: [] }, { note: 'Bring drinks', cells: ['a', 'b'] }, { note: 'Bring food', cells: ['a'] }]
    const [longer, word, none, one, many] = madeOf({ rows }, { shown: 'Bring drinks\nBring food' })
    expect(longer).toEqual([{ at: ['rows', 1, 'note'], text: 36 }])
    expect(word).toEqual([{ at: ['rows', 1, 'note'], word: 12 }])
    // A list in a list can be longer, and isn't emptied: a table's row has its cells
    expect([none, one, many]).toEqual([[{ at: ['rows'], items: 0 }], [{ at: ['rows'], items: 1 }], [{ at: ['rows'], items: 12 }, { at: ['rows', 1, 'cells'], items: 12 }]])
    // With a limit, whatever the page shows, and never an empty one
    expect(madeOf({ rows }, { limits: { 'rows[].note': 40, 'rows[].cells': 'fixed' }, shown: '' })[0]).toEqual([{ at: ['rows', 1, 'note'], text: 40 }])
  })

  test('change the texts the page shows, whole, and not ids, codes, dates, addresses or amounts', () => {
    const args = {
      title: 'Lunch', id: 'poll-1', code: 'USD', day: '2026-01-15', time: '12:30', price: 'R$ 12,90', since: '2 h ago', color: '#ff8800', link: 'https://example.com/a', page: '/polls', photo: 'ana.jpg',
      when: 'Thu, Jan 15, 2026, 12:00 PM', done: '3 of 12 tasks are done', none: '',
      note: 'Bring 2 friends and your own drinks', month: 'December 2025', hidden: 'secret', part: 'unch',
    }
    const shown = textsIn(args).filter((each) => each !== 'secret' && each !== 'unch').join('\n')
    expect(madeOf(args, { shown })[0]!.map(({ at }) => pathText(at))).toEqual(['title', 'note'])
    // As words in another text too
    expect(madeOf({ name: 'Ana' }, { shown: 'Hello, Ana!' })[0]).toEqual([{ at: ['name'], text: 12 }])
    expect(madeOf({ name: 'Ana' }, { shown: 'Hello, Anabel!' })).toEqual([])
    expect(madeOf({ name: 'Ana' }, { shown: 'Hello, Anabel and Ana!' })[0]).toEqual([{ at: ['name'], text: 12 }])
  })

  test("leave a text alone when its type names what it can be, and a list its type closes", () => {
    const takes: Fields = {
      kind: { shape: { is: 'choice', of: ['Sale', 'Refund'] } },
      columns: { shape: { is: 'list', of: { is: 'choice', of: ['left', 'right'] } } },
      steps: { shape: { is: 'list', of: { is: 'object', has: { id: { shape: { is: 'choice', of: ['one', 'two', 'three'] } }, label: text } } } },
    }
    const states = madeOf({ kind: 'Sale', columns: ['left', 'right'], steps: [{ id: 'one', label: 'Start' }, { id: 'two', label: 'End' }] }, { takes, others: [{ kind: 'Refund' }] })
    expect(states).toEqual([
      [{ at: ['steps', 0, 'label'], text: 15 }],
      [{ at: ['steps', 0, 'label'], word: 12 }],
      [{ at: ['columns'], items: 0 }, { at: ['steps'], items: 0 }],
      [{ at: ['columns'], items: 1 }, { at: ['steps'], items: 1 }],
      [{ at: ['steps', 0, 'id'], is: 'three' }],
    ])
    // As it is when its type names it among what else it can be
    const price: Fields = { price: { shape: { is: 'either', of: [{ is: 'choice', of: ['Free'] }, { is: 'number' }, { is: 'either', of: [{ is: 'choice', of: ['Ask us'] }, { is: 'text' }] }] } } }
    for (const named of ['Free', 'Ask us']) expect(madeOf({ price: named }, { takes: price })).toEqual([])
    expect(madeOf({ price: 'Sold out' }, { takes: price })).toHaveLength(2)
    // One whose items only say one of a few things of themselves can have more
    const rows: Fields = { rows: { shape: { is: 'list', of: { is: 'object', has: { state: { shape: { is: 'choice', of: ['ok', 'late'] } } } } } } }
    expect(madeOf({ rows: [{ state: 'ok' }, { state: 'late' }] }, { takes: rows })[2]).toEqual([{ at: ['rows'], items: 12 }])
    // And a closed one, as many as its limit says
    expect(madeOf({ columns: ['left', 'right'] }, { takes: { columns: takes.columns! }, limits: { columns: [2, 4] } })).toEqual([[{ at: ['columns'], items: 4 }]])
  })

  test("leave an icon's paths alone", () => {
    const paths = [{ d: 'M12 4.5v15m7.5-7.5h-15' }, { d: 'm2.25 12 8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12z' }]
    expect(madeOf({ icon: { box: '0 0 24 24', paths } })).toEqual([])
    expect(madeOf({ lines: ['M 3,3 L 9,9'] })).toEqual([])
    expect(madeOf({ icons: [{ d: 'M5 12h14' }] })).toEqual([])
    // Though it's only one of what it's drawn with
    expect(madeOf({ shapes: [{ cx: 4, r: 2 }, { fill: 'none', 'stroke-width': 2, d: 'M5 12h14' }] }, { shown: '' })).toEqual([])
    expect(madeOf({ shapes: [{ tag: 'circle', cx: 4, r: 2 }, { tag: 'path', d: 'M5 12h14' }] }, { shown: '' })).toEqual([])
    // Shapes with no path can be a chart's points
    expect(madeOf({ points: [{ x: 4, y: 2 }, { x: 5, y: 3 }] })).toHaveLength(3)
    // Three numbers don't make one
    for (const list of [['2026-01-02', '2026-01-03'], [null, 3]]) expect(madeOf({ list }, { shown: '' })).toHaveLength(3)
    // Nor is one of a list's texts that reads as one
    expect(madeOf({ list: ['M5 12h14', 'Home'] }, { shown: '' })).toHaveLength(3)
    // A unit and a size begin as one does, and the shortest line has three numbers
    for (const unit of ['m2', 'M4', 'M 2.5', 'm3 2']) expect(madeOf({ units: [unit] }, { shown: '' })).toHaveLength(2)
    // And so do words
    expect(madeOf({ sizes: ['M', 'L'] }, { shown: '' })).toHaveLength(3)
    expect(madeOf({ rows: [{ d: 'Monday 12' }] }, { shown: '' })).toHaveLength(2)
  })

  test("are of a list whose items have an icon's path beside their data, and of a drawing's when the limits say how much of it there is", () => {
    const icon = 'M3 12l9-9 9 9M5 10v10h14V10'
    const items = [{ label: 'Home', icon }, { label: 'Polls', icon }]
    expect(madeOf({ items }, { shown: '' })).toEqual([[{ at: ['items'], items: 0 }], [{ at: ['items'], items: 1 }], [{ at: ['items'], items: 12 }]])
    // A map's places, and a menu of the paths by their names
    expect(madeOf({ places: [{ name: 'SP', d: icon }] }, { shown: '' })).toHaveLength(2)
    expect(madeOf({ items: [{ label: 'Home', icon: { paths: [icon, icon] } }] }, { shown: '' })).toEqual([[{ at: ['items'], items: 0 }], [{ at: ['items'], items: 12 }]])
    expect(madeOf({ strokes: [icon, icon] }, { limits: { strokes: [1, 6] } })).toEqual([[{ at: ['strokes'], items: 1 }], [{ at: ['strokes'], items: 6 }]])
  })

  test('make an email longer as the one word it is', () => {
    expect(madeOf({ email: 'ana2@example.com' })).toEqual([[{ at: ['email'], text: 36 }]])
    expect(statesOf({ email: 'ana2@example.com' }, { limits: { email: 60 } }).map(({ trials }) => trials)).toEqual([[{ change: { at: ['email'], text: 60 }, own: 16, declared: true }]])
  })

  test('leave out all that can be missing, at once, and what is in it goes with it', () => {
    const takes: Fields = {
      title: text,
      note: { ...text, optional: true },
      paidAt: { shape: { is: 'date' }, null: true },
      author: { shape: { is: 'object', has: { name: text, photo: { ...text, optional: true } } }, optional: true },
      rows: { shape: { is: 'list', of: { is: 'object', has: { hint: { ...text, optional: true, null: true }, count: number } } } },
    }
    const args = { title: '', note: '', paidAt: new Date(), author: { name: '', photo: '' }, rows: [{ count: 1 }, { hint: '', count: 2 }] }
    expect(madeOf(args, { takes })).toEqual([
      [{ at: ['rows'], items: 0 }],
      [{ at: ['rows'], items: 1 }],
      [{ at: ['rows'], items: 12 }],
      [{ at: ['note'], without: true }, { at: ['paidAt'], is: null }, { at: ['author'], without: true }, { at: ['rows', null, 'hint'], without: true }],
    ])
    // One the story leaves out is missing already, or says that it is
    expect(madeOf({ title: '' }, { takes })).toEqual([])
    expect(madeOf({ title: '', rows: [{ hint: null, count: 1 }] }, { takes }).slice(1)).toEqual([[{ at: ['rows'], items: 12 }]])
    // A limit says how long it can be, and not that it's always there: 'fixed' does
    expect(madeOf({ note: 'Bring it' }, { takes, limits: { note: 8 } }).at(-1)).toEqual([{ at: ['note'], without: true }])
    expect(madeOf({ note: 'Bring it' }, { takes, limits: { note: 'fixed' } })).toEqual([])
  })

  test("leave out what one of a union's objects can miss only where it can be missing", () => {
    const at = { shape: { is: 'text' }, optional: true } as const
    const kind = (name: string): Fields[string] => ({ shape: { is: 'choice', of: [name] } })
    const takes = (note: Fields, meeting: Fields): Fields => ({ entries: { shape: { is: 'list', of: { is: 'either', of: [{ is: 'object', has: { kind: kind('note'), ...note } }, { is: 'object', has: { kind: kind('meeting'), ...meeting } }] } } } })
    const [note, meeting] = [{ kind: 'note', at: '9:00' }, { kind: 'meeting', at: '10:00' }]
    const missingOf = (entries: object[], ofNote: Fields = { at }, ofMeeting: Fields = { at: text }) => statesOf({ entries }, { takes: takes(ofNote, ofMeeting), limits: { entries: [entries.length, entries.length] } }).flatMap(({ trials }) => trials)
    expect(missingOf([note, meeting])).toEqual([{ change: { at: ['entries', 0, 'at'], without: true } }])
    expect(missingOf([note, meeting, note])).toEqual([{ change: { at: ['entries', 0, 'at'], without: true }, along: [['entries', 2, 'at']] }])
    expect(missingOf([meeting])).toEqual([])
    // Every one can, or has it left out already
    expect(missingOf([note, note, { kind: 'note' }])).toEqual([{ change: { at: ['entries', null, 'at'], without: true } }])
    // One that only can be null is
    const canBeNull = { at: { ...text, null: true } } as const
    expect(missingOf([note, meeting], canBeNull)).toEqual([{ change: { at: ['entries', 0, 'at'], is: null } }])
    // And one that's null already stays there, when it can't be left out
    const unknownYet = { kind: 'meeting', at: null }
    expect(missingOf([note, unknownYet], { at }, canBeNull)).toEqual([{ change: { at: ['entries', 0, 'at'], without: true } }])
    expect(missingOf([note, unknownYet], canBeNull, canBeNull)).toEqual([{ change: { at: ['entries', null, 'at'], is: null } }])
    expect(missingOf([note, unknownYet], { at }, { at: { ...at, null: true } })).toEqual([{ change: { at: ['entries', null, 'at'], without: true } }])
    // Each as its own kind can
    const kinds: Field = { shape: { is: 'list', of: { is: 'either', of: [['a', at], ['b', canBeNull.at], ['c', text]].map(([name, own]) => ({ is: 'object', has: { kind: kind(name as string), at: own as Field } })) } } }
    const each = ['a', 'b', 'c'].map((kind) => ({ kind, at: '9:00' }))
    const missingEach = (entries: object[]) => statesOf({ entries }, { takes: { entries: kinds }, limits: { entries: [entries.length, entries.length] } }).flatMap(({ trials }) => trials.map(({ change }) => change))
    expect(missingEach(each)).toEqual([{ at: ['entries', 0, 'at'], without: true }, { at: ['entries', 1, 'at'], is: null }])
    expect(missingEach([each[0]!, each[1]!, { kind: 'b', at: null }])).toEqual([{ at: ['entries', 0, 'at'], without: true }, { at: ['entries', 1, 'at'], is: null }])
  })

  test('are each value of a type that no story of the file shows, alone', () => {
    const takes: Fields = {
      kind: { shape: { is: 'choice', of: ['sale', 'refund', 'fee', 3] } },
      open: { shape: { is: 'boolean' } },
      compact: { shape: { is: 'boolean' }, optional: true },
      rows: { shape: { is: 'list', of: { is: 'object', has: { state: { shape: { is: 'choice', of: ['ok', 'late'] } } } } } },
      currency: { shape: { is: 'choice', of: Array.from({ length: 13 }, (_, index) => `C${index}`) } },
    }
    const args = { kind: 'sale', open: true, rows: [{ state: 'ok' }, { state: 'ok' }], currency: 'C1' }
    const given = { takes, others: [{ kind: 'fee', open: true }], limits: { rows: 2 } }
    const states = madeOf(args, given)
    // One that throws can't be shown
    expect(statesOf(args, given).map(({ throws }) => throws)).toEqual(Array.from({ length: 7 }, () => 'limit'))
    expect(states.slice(2)).toEqual([[{ at: ['kind'], is: 'refund' }], [{ at: ['kind'], is: 3 }], [{ at: ['open'], is: false }], [{ at: ['rows', 0, 'state'], is: 'late' }], [{ at: ['compact'], is: true }]])
    expect(states.slice(0, 2)).toEqual([[{ at: ['rows'], items: 0 }], [{ at: ['rows'], items: 1 }]])
    // Not one that's always the same; and the one value of a prop that the stories leave out
    expect(madeOf(args, { ...given, limits: 'fixed' })).toEqual([])
    expect(madeOf({ kind: 'sale' }, { takes: { kind: takes.kind! }, limits: { kind: 'fixed' } })).toEqual([])
    expect(madeOf({ size: 'small' }, { takes: { size: { shape: { is: 'choice', of: ['small'] } }, tone: { shape: { is: 'choice', of: ['quiet'] }, optional: true } } })).toEqual([[{ at: ['tone'], is: 'quiet' }]])
    // One left out shows its default already, where the view's code says it
    const defaults: Fields = { closable: { shape: { is: 'boolean' }, optional: true, default: true }, tone: { shape: { is: 'choice', of: ['quiet', 'loud'] }, optional: true, default: 'quiet' } }
    expect(madeOf({}, { takes: defaults })).toEqual([[{ at: ['closable'], is: false }], [{ at: ['tone'], is: 'loud' }]])
    // One that the story sets shows that
    expect(madeOf({ closable: false }, { takes: { closable: defaults.closable! } })).toEqual([[{ at: ['closable'], without: true }], [{ at: ['closable'], is: true }]])
  })

  test("don't change a member that tells a union's objects apart by itself", () => {
    const takes: Fields = {
      payment: {
        shape: {
          is: 'either',
          of: [
            { is: 'object', has: { kind: { shape: { is: 'choice', of: ['cash'] } } } },
            {
              is: 'object',
              has: {
                kind: { shape: { is: 'choice', of: ['card', 'debit'] } },
                last4: text,
                holder: { ...text, optional: true },
                // What's in it can depend on which one it is, too
                bank: { shape: { is: 'object', has: { country: { shape: { is: 'choice', of: ['BR', 'US'] } } } } },
                charges: { shape: { is: 'list', of: { is: 'object', has: { state: { shape: { is: 'choice', of: ['ok', 'late'] } } } } } },
              },
            },
          ],
        },
      },
    }
    const payment = { kind: 'card', last4: '4242', holder: '', bank: { country: 'BR' }, charges: [{ state: 'ok' }] }
    expect(madeOf({ payment }, { takes, limits: { 'payment.charges': 1 } }).slice(1)).toEqual([[{ at: ['payment', 'holder'], without: true }]])
  })

  test('go as far as the limits say, and leave alone what they fix', () => {
    const args = { title: 'Lunch', options: [{ label: 'Pizza' }, { label: 'Tacos' }, { label: 'Sushi' }], days: ['Monday', 'Tuesday'] }
    const states = statesOf(args, { limits: { title: 25, options: [2, 8], 'options[].label': 9, days: 'fixed' } })
    expect(states.map(({ trials }) => trials)).toEqual([
      // What the file says is tried first, apart from the rest
      [{ change: { at: ['title'], text: 25 }, own: 5, declared: true }, { change: { at: ['options', 0, 'label'], text: 9 }, own: 5, declared: true }],
      [{ change: { at: ['options'], items: 2 }, own: 3, declared: true }],
      [{ change: { at: ['options'], items: 8 }, own: 3, declared: true }],
      [{ change: { at: ['title'], word: 12 }, own: 5 }, { change: { at: ['options', 0, 'label'], word: 9 }, own: 5 }],
    ])
    // How few a list in a list can have, too
    expect(statesOf({ rows: [{ cells: [1, 2, 3] }] }, { limits: { rows: 'fixed' } })).toEqual([])
    expect(statesOf({ rows: [{ cells: [1, 2, 3] }] }, { limits: { 'rows[].cells': [1, 3], rows: [1, 1] } }).map(({ trials }) => trials)).toEqual([[{ change: { at: ['rows', 0, 'cells'], items: 1 }, own: 3, declared: true }]])
    // None, when the file says that there can be, and one
    expect(statesOf({ options: [1, 2, 3] }, { limits: { options: [0, 3] } }).map(({ trials }) => trials)).toEqual([0, 1].map((items) => [{ change: { at: ['options'], items }, own: 3, declared: true }]))
    expect(statesOf(args, { limits: 'fixed' })).toEqual([])
    // The story goes that far itself
    expect(statesOf({ title: 'Lunch' }, { limits: { title: 5 } })).toEqual([])
    expect(statesOf({ options: [1, 2, 3] }, { limits: { options: [3, 3] } })).toEqual([])
  })

  test('change lists as long as each other together', () => {
    const args = { labels: ['Mon', 'Tue', 'Wed'], values: [3, 9, 1], tabs: ['Day', 'Week'], rows: [{ cells: ['a', 'b', 'c'] }] }
    const [, , none, , many] = statesOf(args, { limits: { 'rows[].cells': 'fixed' } })
    expect(none!.trials).toEqual([
      { change: { at: ['labels'], items: 0 }, along: [['values']], own: 3 },
      { change: { at: ['tabs'], items: 0 }, own: 2 },
      { change: { at: ['rows'], items: 0 }, own: 1 },
    ])
    expect(many!.trials.map(({ along }) => along)).toEqual([[['values']], undefined, undefined])
    // Unless their limits aren't the same, or only one has one: only that one has to hold it
    const rest: Limits = { tabs: 'fixed', rows: 'fixed' }
    expect(statesOf(args, { limits: { ...rest, labels: 7, values: 9 } })[0]!.trials).toEqual([{ change: { at: ['labels'], items: 7 }, own: 3, declared: true }, { change: { at: ['values'], items: 9 }, own: 3, declared: true }])
    const limited = statesOf(args, { limits: { ...rest, labels: [2, 12] } }).map(({ trials }) => trials)
    expect(limited.filter(([trial]) => 'items' in trial!.change)).toEqual([
      // Fewer of one go with fewer of the other in an app's data all the same
      [{ change: { at: ['labels'], items: 2 }, own: 3, declared: true, ways: [[{ at: ['values'], items: 2 }]] }],
      [{ change: { at: ['labels'], items: 12 }, own: 3, declared: true }],
      [{ change: { at: ['values'], items: 0 }, own: 3, ways: [[{ at: ['labels'], items: 0 }]] }],
      [{ change: { at: ['values'], items: 1 }, own: 3, ways: [[{ at: ['labels'], items: 1 }]] }],
      [{ change: { at: ['values'], items: 12 }, own: 3 }],
    ])
  })

  test('have what points to either of two lists point to what is left of them', () => {
    const args = { labels: ['Mon', 'Tue', 'Wed'], ids: ['a', 'b', 'c'], day: 'Tue', chosen: 'c' }
    const [said] = statesOf(args, { limits: { labels: [1, 3] }, shown: '' })
    expect(said!.trials[0]!.ways!.map((changes) => changes.map(say))).toEqual([['ids items 1', 'day is Mon', 'chosen is a']])
  })

  test('have as many items as a list can have by its type', () => {
    const list = (least?: number, most?: number): Fields => ({ days: { shape: { is: 'list', of: { is: 'text' }, ...(least === undefined ? {} : { least }), ...(most === undefined ? {} : { most }) } } })
    const counts = (takes: Fields, limits: Limits = {}) => statesOf({ days: ['', '', ''] }, { takes, limits }).flatMap(({ trials }) => trials.map(({ change, declared }) => `${sizeOf(change)}${declared ? ' said' : ''}`))
    expect(counts(list())).toEqual(['0', '1', '12'])
    // [Day, Day, Day], [Day, ...Day[]] and [Day, Day?, …]
    expect(counts(list(3, 3))).toEqual([])
    expect(counts(list(1))).toEqual(['1', '12'])
    expect(counts(list(2, 5))).toEqual(['2', '5'])
    expect(counts(list(1, 7), { days: [2, 9] })).toEqual(['2 said', '9 said'])
    expect(counts(list(1, 7), { days: 4 })).toEqual(['4 said', '1'])
  })

  test('with fewer items, have the rest point at what is left', () => {
    const args = { tabs: [{ id: 'home', label: 'Home' }, { id: 'team', label: 'Team' }], active: 'team' }
    const [none, one] = statesOf(args, { shown: '' })
    expect(none!.trials).toEqual([{ change: { at: ['tabs'], items: 0 }, own: 2, ways: [[{ at: ['active'], is: '' }]] }])
    expect(one!.trials).toEqual([{ change: { at: ['tabs'], items: 1 }, own: 2, ways: [[{ at: ['active'], is: 'home' }]] }])
  })

  test('are of the values the limits name even when the page shows them another way', () => {
    expect(madeOf({ price: 'R$ 12,90' }, { limits: { price: 12 }, shown: '' })[0]).toEqual([{ at: ['price'], text: 12 }])
  })
})

describe('what a type says of a value', () => {
  const choice = (...of: string[]) => ({ shape: { is: 'choice', of } }) as const
  /** What a value's members are, by the type of an arg that holds it: each with whether it can be missing. */
  const known = (value: Record<string, unknown>, ...of: Fields[]) =>
    Object.fromEntries([...placesIn(outlineOfArgs({ value }), { value: { shape: { is: 'either', of: of.map((has) => ({ is: 'object', has })) } } })].flatMap(({ at, field, inUnion }) => (at.length === 1 ? [] : [[at[1], field === undefined ? 'unknown' : `${field.optional ? 'optional ' : ''}${field.shape.is}${inUnion ? '' : ' alone'}`]])))
  const optional = { ...text, optional: true } as const

  test('is of the one of several that it can be, by the members that are there', () => {
    // interface Face = { image: string; name?: string } | { initials: string; name: string }
    const faces: Fields[] = [{ image: text, name: optional }, { initials: text, name: text }]
    expect(known({ image: '/a.png', name: 'Ana' }, ...faces)).toEqual({ image: 'text', name: 'optional text' })
    expect(known({ initials: 'A', name: 'Ana' }, ...faces)).toEqual({ initials: 'text', name: 'text' })
    expect(known({ image: null, name: 'Ana' }, ...faces)).toEqual({ image: 'unknown', name: 'unknown' })
    expect(known({ image: null }, { image: { ...text, null: true } }, { name: text })).toEqual({ image: 'text' })
  })

  test('is of the one whose values it has', () => {
    const payments: Fields[] = [{ kind: choice('cash') }, { kind: choice('card', 'debit'), last4: optional }]
    expect(known({ kind: 'card', last4: '4242' }, ...payments)).toEqual({ kind: 'choice', last4: 'optional text' })
    expect(known({ kind: 'cash', last4: '4242' }, ...payments)).toEqual({ kind: 'choice', last4: 'unknown' })
  })

  test('is unknown when it can be more than one, but for one that names more of it', () => {
    expect(known({ id: 'a' }, { id: text, note: optional }, { id: text, count: { ...number, optional: true } })).toEqual({ id: 'unknown' })
    expect(known({ id: 'a', note: 'b' }, { id: text }, { id: text, note: optional })).toEqual({ id: 'text', note: 'optional text' })
  })
})

describe('what points to the items that go', () => {
  /** The ways that some args can go with fewer items, each as its changes read: "active is home". */
  const ways = (args: Record<string, unknown>, lists: string[], items: number, takes?: Fields) =>
    pointing([...placesIn(outlineOfArgs(args), takes)], lists.map((list) => list.split('.')), items).map((changes) => changes.map(say))
  const tabs = [{ id: 'home', label: 'Home' }, { id: 'team', label: 'Team' }, { id: 'plan', label: 'Plan' }]

  test('points to the first of those that stay', () => {
    expect(ways({ tabs, active: 'team', title: 'Lunch' }, ['tabs'], 1)).toEqual([['active is home']])
    // By any member, or as the item itself
    expect(ways({ tabs, open: 'Plan' }, ['tabs'], 1)).toEqual([['open is Home']])
    expect(ways({ sizes: ['S', 'M'], size: 'M' }, ['sizes'], 1)).toEqual([['size is S']])
    // And is left alone when it points to one that stays, or to nothing here
    expect(ways({ tabs, active: 'home', title: 'Lunch' }, ['tabs'], 1)).toEqual([])
    expect(ways({ tabs: [{ id: 'a', kind: 'open' }, { id: 'b', kind: 'open' }], kind: 'open' }, ['tabs'], 1)).toEqual([])
    expect(ways({ tabs: [{ id: 'a', note: 'Hi' }, { id: 'b', note: '' }], title: '' }, ['tabs'], 1)).toEqual([])
    expect(ways({ rows: [{ id: 7, votes: 9 }, { id: 8, votes: 20 }], rowId: 20 }, ['rows'], 1)).toEqual([])
    // At any depth
    expect(ways({ board: { columns: tabs, view: { column: 'team' } } }, ['board.columns'], 1)).toEqual([['board.view.column is home']])
  })

  test('points to nothing when none stays, as its type allows', () => {
    expect(ways({ tabs, active: 'team' }, ['tabs'], 0)).toEqual([['active is ']])
    expect(ways({ tabs, active: 'team' }, ['tabs'], 0, { active: { ...text, optional: true } })).toEqual([['active without']])
    expect(ways({ tabs, active: 'team' }, ['tabs'], 0, { active: { ...text, null: true } })).toEqual([['active is null']])
  })

  test('is a place, or how many there are, for a number that can be', () => {
    expect(ways({ steps: tabs, current: 1 }, ['steps'], 1)).toEqual([['current is 0'], ['current is 1']])
    expect(ways({ steps: tabs, current: 3 }, ['steps'], 2)).toEqual([['current is 1'], ['current is 2']])
    expect(ways({ steps: tabs, current: 1 }, ['steps'], 0)).toEqual([['current is 0']])
    // Not one that's as good, nor one past them
    for (const current of [0, 1, 4, 2.5, -2]) expect(ways({ steps: tabs, current }, ['steps'], 2)).toEqual([])
    // An id's comes first
    expect(ways({ rows: [{ id: 7 }, { id: 2 }], rowId: 2, count: 2 }, ['rows'], 1)).toEqual([['rowId is 7', 'count is 0'], ['rowId is 0', 'count is 1'], ['rowId is 1', 'count is 1']])
    expect(ways({ rows: [{ id: 70 }, { id: 20 }], rowId: 20, total: 20 }, ['rows'], 1)).toEqual([['rowId is 70']])
  })

  test('in every item of another list, points there, or goes with it', () => {
    const cards = [{ title: 'Buy', columnId: 'home' }, { title: 'Sell', columnId: 'team' }]
    expect(pointing([...placesIn(outlineOfArgs({ columns: tabs, cards }), undefined)], [['columns']], 1)).toEqual([[{ at: ['cards', null, 'columnId'], is: 'home' }]])
    expect(ways({ columns: tabs, cards }, ['columns'], 0)).toEqual([['cards items 0']])
    // A list of what's chosen has the one
    expect(ways({ rows: tabs, chosen: ['home', 'plan'] }, ['rows'], 1)).toEqual([['chosen items 1', 'chosen[] is home']])
    expect(ways({ rows: tabs, chosen: ['home', 'plan'] }, ['rows'], 0)).toEqual([['chosen items 0']])
    // By numbers too, where its name says that those are ids
    const numbered = [{ id: 101 }, { id: 102 }]
    expect(ways({ rows: numbered, selectedIds: [102] }, ['rows'], 1)).toEqual([['selectedIds items 1', 'selectedIds[] is 101']])
    expect(ways({ rows: numbered, sizes: [102] }, ['rows'], 1)).toEqual([])
    // By their places, like a graph's links
    expect(ways({ nodes: tabs, links: [{ from: 0, to: 2 }] }, ['nodes'], 1)).toEqual([['links[].to is 0'], ['links[].to is 1']])
    expect(ways({ nodes: tabs, links: [{ from: 0, to: 2 }] }, ['nodes'], 0)).toEqual([['links items 0'], ['links[].to is 0']])
    // Counted from 1 too, but not when one is past them all, like votes
    expect(ways({ nodes: tabs, links: [{ to: 1 }, { to: 3 }] }, ['nodes'], 1)).toEqual([['links[].to is 0'], ['links[].to is 1']])
    expect(ways({ nodes: tabs, options: [{ votes: 2 }, { votes: 4 }] }, ['nodes'], 1)).toEqual([])
  })

  test('in one that stays, stops pointing when it can', () => {
    const steps = [{ id: 'a', next: 'b' }, { id: 'b', next: 'c' }, { id: 'c' }]
    const step = (next: object): Fields => ({ steps: { shape: { is: 'list', of: { is: 'object', has: { id: text, next: { ...text, ...next } } } } } })
    expect(ways({ steps }, ['steps'], 1, step({ optional: true }))).toEqual([['steps[].next without']])
    expect(ways({ steps }, ['steps'], 2, step({ null: true }))).toEqual([['steps[].next is null']])
    // Not the one that's as good, as only the second is said here
    expect(pointing([...placesIn(outlineOfArgs({ steps }), step({ null: true }))], [['steps']], 2)).toEqual([[{ at: ['steps', 1, 'next'], is: null }]])
    // It would point to itself, and a view that follows it would never end
    expect(ways({ steps }, ['steps'], 1)).toEqual([])
  })

  test('is of all the lists that change', () => {
    expect(ways({ labels: ['Mon', 'Tue'], values: [3, 9], day: 'Tue', index: 1 }, ['labels', 'values'], 1)).toEqual([['day is Mon', 'index is 0'], ['day is Mon', 'index is 1']])
  })
})

describe("what a story is held to", () => {
  const outlines = { designed: { title: 'Lunch', note: '', count: 3, rows: [], options: [{ label: 'Pizza', hint: '' }, { label: 'Tacos', hint: 'Mild' }, { label: 'Sushi', hint: '' }], author: { name: 'Ana' } }, failed: { title: 'Lunch', error: "It wasn't saved", rows: [1, 2] } }
  const held = (args: Record<string, unknown>, input: Partial<Omit<HeldInput, 'args' | 'main' | 'others'>>, { main, others = [] }: { main?: object; others?: object[] } = {}) =>
    heldTo({ args: outlineOfArgs(args), others: others.map((each) => outlineOfArgs({ ...each })), ...(main === undefined ? {} : { main: outlineOfArgs({ ...main }) }), file: undefined, own: undefined, ...input })
  const inFile = (path: string) => ({ path, in: 'file' as const })

  test("is what its file says and what it says itself, for the one that shows the view as designed", () => {
    expect(held(outlines.designed, { file: { title: 25, options: [2, 8] }, own: { title: 40, 'options[].label': 9 } })).toEqual({ limits: { title: 40, options: [2, 8], 'options[].label': 9 }, nowhere: [] })
    expect(held(outlines.designed, { file: { title: 25 }, own: 'fixed' }).limits).toBe('fixed')
    expect(held(outlines.designed, {})).toEqual({ limits: {}, nowhere: [] })
  })

  test('says which limits can be tried in no story of the file', () => {
    expect(held(outlines.designed, { file: { titel: 25, 'options.label': 9, count: 3, author: 9, title: 25, 'options[].hint': 9 } }).nowhere).toEqual(['titel', 'options.label', 'count', 'author'].map(inFile))
    // Nothing in it to make more of, but in another story
    expect(held(outlines.designed, { file: { note: 25, rows: 9 } }).nowhere).toEqual(['note', 'rows'].map(inFile))
    expect(held(outlines.designed, { file: { note: 25, rows: 9, error: 80 } }, { others: [outlines.failed, { note: 'Bring drinks' }] }).nowhere).toEqual([])
    // One that's always the same can be of anything, and one that never has any items has none
    expect(held(outlines.designed, { file: { count: 'fixed', author: 'fixed', other: 'fixed', note: 'fixed', rows: [0, 0] } }).nowhere).toEqual([inFile('other')])
    // Its own are of what it has itself
    expect(held(outlines.designed, { own: { error: 80, title: 9 } }, { others: [outlines.failed] }).nowhere).toEqual([{ path: 'error', in: 'story' }])
  })

  test("is what it says itself, for another, and what its file says of what the designed one has nothing of", () => {
    const file: Limits = { title: 25, error: 80, rows: 9, note: 30, titel: 3, options: 'fixed' }
    expect(held(outlines.failed, { file }, { main: outlines.designed })).toEqual({ limits: { error: 80, rows: 9 }, nowhere: [] })
    expect(held(outlines.failed, { file, own: { error: 200, title: 60, nme: 4 } }, { main: outlines.designed })).toEqual({ limits: { error: 200, title: 60, nme: 4, rows: 9 }, nowhere: [{ path: 'nme', in: 'story' }] })
    expect(held(outlines.failed, { file, own: 'fixed' }, { main: outlines.designed }).limits).toBe('fixed')
    expect(held(outlines.failed, { file: 'fixed' }, { main: outlines.designed })).toEqual({ limits: {}, nowhere: [] })
  })

  test('says how much the app sends, or only what is always the same', () => {
    expect(([{ title: 25 }, { rows: [0, 3], icon: 'fixed' }] as Limits[]).map(sayHowMuch)).toEqual([true, true])
    expect(([{}, 'fixed', { icon: 'fixed' }] as Limits[]).map(sayHowMuch)).toEqual([false, false, false])
  })
})

/** What a view does with some changes: what breaks in it, why it threw, or why its play was lost. */
interface Answer {
  breaks?: string[]
  threw?: string
  lost?: string
}

const outcomeOf = ({ breaks = [], threw, lost }: Answer): Outcome<string> => {
  const stopped = threw !== undefined ? 'threw' : lost !== undefined ? 'lost' : undefined
  return { ...(stopped === undefined ? {} : { stopped }), wrong: new Map((stopped === undefined ? breaks : [threw ?? lost!]).map((each) => [each, each])) }
}

/** Searches with a view that answers each render, and says in words what it found, what it couldn't try, and what it rendered. */
function search(states: State[], view: (changes: readonly Change[], atRest: boolean) => Answer) {
  const findings: Findings<string> = { limits: [], untried: [] }
  const renders: string[] = []
  const steps = searchLimits(states, findings)
  let step = steps.next()
  while (!step.done) {
    const { changes, atRest }: Render = step.value
    renders.push(`${changes.map(say).join(' + ') || 'as it is'}${atRest ? ', at rest' : ''}`)
    step = steps.next(outcomeOf(view(changes, atRest)))
  }
  const words = ({ trials, wrong }: Findings<string>['limits'][number]) => `${trials.flatMap(changesOf).map(say).join(' + ')}: ${[...wrong.values()].join(', ')}`
  const { value: unsteady } = step
  return {
    found: findings.limits.map(words),
    untried: findings.untried.map(words),
    renders,
    unsteady: unsteady && { why: [...unsteady.why.values()].join(), left: unsteady.left.length },
  }
}

/** A state of long texts, each from 5 characters to a size. */
function longTexts(sizes: Record<string, number>, more: Partial<Trial> = {}): State {
  return { throws: 'key', trials: Object.entries(sizes).map(([name, size]) => ({ change: { at: [name], text: size }, own: 5, ...more })) }
}

const sizeAt = (changes: readonly Change[], name: string) => sizeOf(changes.find(({ at }) => at[0] === name) ?? { at: [], text: 0 }) ?? 0

describe('the search for what breaks a view', () => {
  test('renders a state once when the view holds it, after the story as it is', () => {
    expect(search([longTexts({ a: 60, b: 60, c: 60, d: 60 })], () => ({}))).toEqual({ found: [], untried: [], renders: ['as it is', 'a text 60 + b text 60 + c text 60 + d text 60'], unsteady: undefined })
  })

  test('finds which change breaks it, and how far it can go', () => {
    const { found, renders } = search([longTexts({ a: 60, b: 60, c: 60, d: 60 })], (changes) => (sizeAt(changes, 'c') > 25 ? { breaks: ['c spills'] } : {}))
    expect(found).toEqual(['c text 26: c spills'])
    expect(renders).toEqual([
      'as it is',
      // All of them, and their halves
      'a text 60 + b text 60 + c text 60 + d text 60', 'a text 60 + b text 60', 'c text 60 + d text 60', 'c text 60', 'd text 60',
      // From 5 to 60 by halves
      'c text 32', 'c text 18', 'c text 25', 'c text 28', 'c text 26',
      // Then once its page is at rest, and the story as it is
      'c text 26, at rest', 'as it is, at rest',
    ])
  })

  test('finds each one that breaks it', () => {
    const view = (changes: readonly Change[]) => ({ breaks: [...(sizeAt(changes, 'a') > 30 ? ['a spills'] : []), ...(sizeAt(changes, 'd') > 9 ? ['d is cut'] : [])] })
    expect(search([longTexts({ a: 60, b: 60, c: 60, d: 60 })], view).found).toEqual(['a text 31: a spills', 'd text 10: d is cut'])
  })

  test('says of several that only break it together that they do', () => {
    const view = (changes: readonly Change[]) => (sizeAt(changes, 'a') > 30 && sizeAt(changes, 'b') > 30 ? { breaks: ['they meet'] } : {})
    expect(search([longTexts({ a: 60, b: 60, c: 60 })], view).found).toEqual(['a text 60 + b text 60: they meet'])
  })

  test('leaves alone what throws when a text or a list grows, and tries the rest', () => {
    const view = (changes: readonly Change[]) => (sizeAt(changes, 'b') > 0 ? { threw: 'no icon named that' } : sizeAt(changes, 'c') > 12 ? { breaks: ['c spills'] } : {})
    expect(search([longTexts({ a: 60, b: 60, c: 60, d: 60 })], view)).toMatchObject({ found: ['c text 13: c spills'], untried: [] })
  })

  test('says what throws with no items, with nothing there, or with a value', () => {
    const states: State[] = [
      { throws: 'limit', trials: [{ change: { at: ['a'], items: 0 }, own: 3 }, { change: { at: ['b'], items: 0 }, own: 3 }] },
      { throws: 'limit', trials: [{ change: { at: ['c'], without: true } }, { change: { at: ['d'], without: true } }] },
      { throws: 'limit', trials: [{ change: { at: ['e'], is: 'refund' } }] },
    ]
    const view = (changes: readonly Change[]) => {
      const broken = changes.find(({ at }) => at[0] === 'a' || at[0] === 'd' || at[0] === 'e')
      return broken === undefined ? {} : { threw: `no ${broken.at[0]}` }
    }
    expect(search(states, view).found).toEqual(['a items 0: no a', 'd without: no d', 'e is refund: no e'])
  })

  test('names, of the lists it changes together, the one that breaks it the same way alone', () => {
    const lists = (items: number): State => ({ throws: items === 0 ? 'limit' : 'key', trials: [{ change: { at: ['labels'], items }, along: [['values']], own: 3 }] })
    // With no values, a chart with labels is broken in a way that no app's data has it
    const none = (changes: readonly Change[]) => (changes.length === 0 ? {} : changes.some(({ at }) => at[0] === 'labels') ? { threw: 'no first label' } : { breaks: ['a label is cut'] })
    expect(search([lists(0)], none).found).toEqual(['labels items 0: no first label'])
    const sized = (test: (labels: number, values: number) => boolean) => (changes: readonly Change[]) => (test(sizeAt(changes, 'labels'), sizeAt(changes, 'values')) ? { breaks: ['it spills'] } : {})
    expect(search([lists(12)], sized((labels, values) => labels > 7 || values > 7)).found).toEqual(['labels items 8 + values items 8: it spills'])
    expect(search([lists(12)], sized((labels) => labels > 7)).found).toEqual(['labels items 8: it spills'])
    expect(search([lists(12)], sized((labels, values) => labels > 7 && values > 7)).found).toEqual(['labels items 8 + values items 8: it spills'])
  })

  test('changes the same member of several items at once, which its path says nothing of', () => {
    const states: State[] = [{ throws: 'limit', trials: [{ change: { at: ['rows', 0, 'at'], without: true }, along: [['rows', 2, 'at']] }] }]
    const { found, renders } = search(states, (changes) => (changes.length === 0 ? {} : { threw: 'no time' }))
    expect(found).toEqual(['rows[].at without + rows[].at without: no time'])
    expect(renders.every((each) => each.startsWith('as it is') || each.startsWith('rows[].at without + rows[].at without'))).toBe(true)
  })

  test("says nothing of a story whose play couldn't be done, and looks at the rest without what it looks for", () => {
    const states: State[] = [longTexts({ a: 60, b: 60 }), { throws: 'limit', trials: [{ change: { at: ['a'], without: true } }] }]
    const view = (changes: readonly Change[]): Answer => (changes.some(({ at }) => at[0] === 'a') ? { lost: 'no button' } : sizeAt(changes, 'b') > 7 ? { breaks: ['b spills'] } : {})
    expect(search(states, view)).toMatchObject({ found: ['b text 8: b spills'], untried: [] })
  })

  test("says what it couldn't try of what the stories file says, and why", () => {
    const states = [longTexts({ a: 60, b: 60, c: 60 }, { declared: true })]
    const view = (changes: readonly Change[]): Answer => (sizeAt(changes, 'a') > 0 ? { lost: 'no button' } : sizeAt(changes, 'b') > 0 ? { threw: 'no icon' } : {})
    expect(search(states, view)).toMatchObject({ found: [], untried: ['a text 60: no button', 'b text 60: no icon'] })
    // One that only stopped as it was still moving can
    expect(search(states, (changes, atRest) => (atRest ? {} : view(changes)))).toMatchObject({ found: [], untried: [] })
  })

  test('says of a long word only what the longest text does not', () => {
    const words = (size: number): State => ({ throws: 'key', trials: [{ change: { at: ['a'], word: size }, own: 5 }] })
    const view = (text: number, word: number) => (changes: readonly Change[]) => ({ breaks: changes.some((change) => ('text' in change && change.text > text) || ('word' in change && change.word > word)) ? ['a spills'] : [] })
    expect(search([longTexts({ a: 60 }), words(24)], view(25, 17)).found).toEqual(['a text 26: a spills', 'a word 18: a spills'])
    expect(search([longTexts({ a: 60 }), words(24)], view(12, 12)).found).toEqual(['a text 13: a spills'])
    expect(search([longTexts({ a: 60 }), words(24)], view(5, 5)).found).toEqual(['a text 6: a spills'])
    expect(search([words(24)], view(12, 12)).found).toEqual(['a word 13: a spills'])
    // Another text's size says nothing of this one, nor that of two that break it only together
    const b = (changes: readonly Change[]) => (sizeAt(changes, 'b') > 9 ? ['b spills'] : [])
    expect(search([longTexts({ b: 60 }), words(24)], (changes) => ({ breaks: [...b(changes), ...view(60, 17)(changes).breaks] })).found).toEqual(['b text 10: b spills', 'a word 18: a spills'])
    const both = (changes: readonly Change[]) => (changes.length === 2 ? ['they meet'] : [])
    expect(search([longTexts({ a: 9, b: 9 }), words(24)], (changes) => ({ breaks: [...both(changes), ...view(60, 17)(changes).breaks] })).found).toEqual(['a text 9 + b text 9: they meet', 'a word 18: a spills'])
  })

  test('has what it found when it stops half way', () => {
    const findings: Findings<string> = { limits: [], untried: [] }
    const steps = searchLimits([longTexts({ a: 7 }), longTexts({ b: 60 })], findings)
    let step = steps.next()
    while (!step.done && sizeAt(step.value.changes, 'b') === 0) step = steps.next(outcomeOf(step.value.changes.length === 0 ? {} : { breaks: ['spills'] }))
    steps.return(undefined)
    expect(findings.limits.map(({ trials }) => trials[0]!.change)).toEqual([{ at: ['a'], text: 6 }])
  })
})

describe('a view that changes after it has rendered', () => {
  const spills = (changes: readonly Change[], name: string, most: number) => (sizeAt(changes, name) > most ? [`${name} spills`] : [])

  test("isn't broken when it holds its data at rest", () => {
    const { found, renders } = search([longTexts({ a: 60, b: 60 })], (changes, atRest) => ({ breaks: atRest ? [] : spills(changes, 'a', 8) }))
    expect(found).toEqual([])
    expect(renders.slice(-2)).toEqual(['a text 9, at rest', 'a text 60, at rest'])
  })

  test('is looked at again at rest for what else breaks it, and from how far on', () => {
    // It moves what doesn't fit away, up to a size
    const { found } = search([longTexts({ a: 60, b: 60 })], (changes, atRest) => ({ breaks: [...spills(changes, 'a', atRest ? 40 : 8), ...spills(changes, 'b', 20)] }))
    expect(found).toEqual(['b text 21: b spills', 'a text 41: a spills'])
  })

  test('is always looked at at rest when the story as it is does too', () => {
    const { found, renders } = search([longTexts({ a: 60 })], (changes, atRest) => ({ breaks: atRest ? spills(changes, 'a', 57) : ['a spills'] }))
    expect(found).toEqual(['a text 58: a spills'])
    expect(renders.filter((each) => !each.endsWith(', at rest'))).toEqual(['as it is'])
    // Less wrong with it at rest, or something else, is as slow
    for (const own of [{ breaks: ['b is cut'] }, { breaks: ['b is cut', 'a spills'] }, { threw: 'no room yet' }]) {
      const { renders } = search([longTexts({ a: 60 })], (_, atRest) => (atRest ? { breaks: ['c is cut'] } : own))
      expect(renders).toEqual(['as it is', 'as it is, at rest', 'a text 60, at rest'])
    }
    // What's wrong with it at rest too is nobody's news, and doesn't make it slow
    const broken = search([longTexts({ a: 60 })], (changes) => ({ breaks: ['b is cut', ...spills(changes, 'a', 57)] }))
    expect(broken.found).toEqual(['a text 58: a spills'])
    expect(broken.renders.slice(0, 3)).toEqual(['as it is', 'as it is, at rest', 'a text 60'])
  })
})

describe('a story that keeps what its play does', () => {
  test('is told as broken by a change only when it is well without it', () => {
    // Its play types into a draft that it has in its args, each time it renders
    let typed = 0
    const states = [longTexts({ a: 60 }), longTexts({ b: 60 }), longTexts({ c: 60 })]
    const { found, renders } = search(states, (changes) => ({ breaks: [...(++typed > 3 ? ['the draft spills'] : []), ...(sizeAt(changes, 'c') > 20 ? ['c spills'] : [])] }))
    expect(found).toEqual(['c text 21: c spills'])
    // From then on that's how it is
    expect(renders.filter((each) => each === 'as it is, at rest')).toHaveLength(2)
  })

  test("is left alone when it doesn't render again, and says what wasn't looked into", () => {
    const states = [longTexts({ a: 60 }), longTexts({ b: 60 }), longTexts({ c: 60 })]
    expect(search(states, () => ({ lost: 'two toasts' }))).toMatchObject({ found: [], renders: ['as it is', 'as it is, at rest'], unsteady: { why: 'two toasts', left: 3 } })
    let rendered = 0
    const until = (most: number) => (changes: readonly Change[]): Answer => (++rendered > most ? { threw: 'no room' } : { breaks: sizeAt(changes, 'b') > 7 ? ['b spills'] : [] })
    // What's found right before is dropped, as it may be its doing
    expect(search(states, until(10))).toMatchObject({ found: [], unsteady: { why: 'no room', left: 1 } })
  })
})

describe('a view with fewer items', () => {
  const ways = [[{ at: ['active'], is: 'home' }], [{ at: ['current'], is: 0 }]] as const
  const states: State[] = [{ throws: 'limit', trials: [{ change: { at: ['tabs'], items: 1 }, own: 3, ways }, { change: { at: ['rows'], items: 1 }, own: 2 }] }]
  const has = (changes: readonly Change[], name: string) => changes.some(({ at }) => at[0] === name)

  test("holds them when it does with the rest as an app's data would have it", () => {
    const points = (name: string) => (changes: readonly Change[]): Answer => (has(changes, 'tabs') && !has(changes, name) ? { threw: 'no open tab' } : {})
    const { found, renders } = search(states, points('active'))
    expect(found).toEqual([])
    // It's not looked for any further
    expect(renders).toEqual(['as it is', 'tabs items 1 + rows items 1', 'tabs items 1', 'rows items 1', 'tabs items 1, at rest', 'tabs items 1 + active is home, at rest'])
    expect(search(states, points('current')).found).toEqual([])
  })

  test("can't when it breaks each way", () => {
    expect(search(states, (changes) => (has(changes, 'tabs') ? { threw: has(changes, 'current') ? 'no second tab' : 'no open tab' } : {})).found).toEqual(['tabs items 1: no second tab'])
    // Several that break it only together go each with its own
    const pair: State[] = [{ throws: 'limit', trials: states[0]!.trials.map((trial, index) => (index === 0 ? trial : { ...trial, ways: [[{ at: ['row'], is: 'a' }]] })) }]
    const { found, renders } = search(pair, (changes) => (has(changes, 'tabs') && has(changes, 'rows') ? { threw: 'nothing' } : {}))
    expect(found).toEqual(['tabs items 1 + rows items 1: nothing'])
    expect(renders.slice(-3, -1)).toEqual(['tabs items 1 + rows items 1 + active is home + row is a, at rest', 'tabs items 1 + rows items 1 + current is 0 + row is a, at rest'])
  })
})

describe('the boxes broken in a page', () => {
  test('are told apart by what is wrong and where, whichever item of a list they are in', () => {
    const boxes = brokenBoxes([
      { level: 'error', kind: 'blank' },
      { level: 'layout', kind: 'beyond', frame: 390, elements: [{ selector: 'li:nth-child(4)', right: 400 }, { selector: 'li:nth-child(5)', right: 500 }, { selector: '.head', right: 420 }], more: 2 },
      { level: 'layout', kind: 'cut', selector: '.head', overflow: 'hidden', text: 'a' },
      { level: 'layout', kind: 'spill', selector: 'li:nth-child(4) .name', text: 'b' },
      { level: 'layout', kind: 'spill', selector: 'li:nth-child(5) .name', text: 'c' },
      { level: 'layout', kind: 'spill', more: 3 },
    ])
    expect([...boxes.keys()]).toEqual(['beyond li', 'beyond .head', 'cut .head', 'spill li .name'])
    expect(boxes.get('beyond li')).toEqual({ level: 'layout', kind: 'beyond', frame: 390, elements: [{ selector: 'li:nth-child(4)', right: 400 }] })
    expect(boxes.get('spill li .name')).toMatchObject({ text: 'b' })
  })

  test('are the same with other numbers in their ids, as $props.id() gives', () => {
    const spill = (selector: string): Problem => ({ level: 'layout', kind: 'spill', selector, text: 'a' })
    expect([...brokenBoxes(['p#c3-hint', 'p#c12-hint', '#s4 > .h2', '#s5 > .h2:nth-child(2)', '.h2', 'h3'].map(spill)).keys()]).toEqual(['spill p#c-hint', 'spill #s > .h2', 'spill .h2', 'spill h3'])
  })
})

describe('a limit found, as a problem', () => {
  const spill: Problem = { level: 'layout', kind: 'spill', selector: '.head', text: 'a' }
  const of = (trials: Trial[], limits: Limits = {}, problem: Problem = spill) => {
    const { problem: _, ...said } = limitProblem({ trials, wrong: new Map([['spill .head', problem]]) }, limits) as Extract<Problem, { args: string[] }>
    return said
  }

  test('says the most the view holds, or what it breaks with', () => {
    expect(of([{ change: { at: ['title'], text: 26 }, own: 9 }])).toEqual({ level: 'note', kind: 'limit', args: ['title'], change: 'text', holds: 25 })
    expect(of([{ change: { at: ['rows', 0, 'name'], word: 18 }, own: 9 }])).toEqual({ level: 'note', kind: 'limit', args: ['rows[].name'], change: 'word', holds: 17 })
    expect(of([{ change: { at: ['a'], items: 6 }, along: [['b']], own: 3 }])).toEqual({ level: 'note', kind: 'limit', args: ['a', 'b'], change: 'items', holds: 5 })
    expect(of([{ change: { at: ['a'], items: 0 }, own: 3 }])).toEqual({ level: 'note', kind: 'limit', args: ['a'], change: 'items', items: 0 })
    expect(of([{ change: { at: ['note'], without: true } }])).toEqual({ level: 'note', kind: 'limit', args: ['note'], change: 'without' })
    expect(of([{ change: { at: ['kind'], is: 'refund' } }])).toEqual({ level: 'note', kind: 'limit', args: ['kind'], change: 'value', value: 'refund' })
  })

  test('says a member that several items miss once', () => {
    expect(of([{ change: { at: ['rows', 0, 'at'], without: true }, along: [['rows', 2, 'at']] }])).toEqual({ level: 'note', kind: 'limit', args: ['rows[].at'], change: 'without' })
  })

  test('says of several only which they are', () => {
    expect(of([{ change: { at: ['a'], text: 60 }, own: 9 }, { change: { at: ['b'], text: 40 }, own: 9 }])).toEqual({ level: 'note', kind: 'limit', args: ['a', 'b'], change: 'text' })
  })

  test('is what it breaks when the stories file says the app sends as much', () => {
    const limits: Limits = { title: 25, options: [2, 8], tags: [0, 5] }
    expect(of([{ change: { at: ['title'], text: 19 }, own: 9, declared: true }], limits)).toEqual({ level: 'layout', kind: 'limit', args: ['title'], change: 'text', holds: 18, declared: [25] })
    const threw: Problem = { level: 'error', kind: 'story', while: 'rendering', message: 'no options' }
    expect(of([{ change: { at: ['options'], items: 2 }, own: 3, declared: true }], limits, threw)).toEqual({ level: 'error', kind: 'limit', args: ['options'], change: 'items', items: 2, declared: [2] })
    expect(of([{ change: { at: ['tags'], items: 1 }, own: 3, declared: true }], limits, threw)).toMatchObject({ level: 'error', items: 1, declared: [0] })
    // Several say each one's
    expect(of([{ change: { at: ['title'], text: 25 }, own: 9, declared: true }, { change: { at: ['note'], text: 60 }, own: 9, declared: true }], { ...limits, note: 60 })).toEqual({ level: 'layout', kind: 'limit', args: ['title', 'note'], change: 'text', declared: [25, 60] })
    // A word's isn't said
    expect(of([{ change: { at: ['title'], word: 19 }, own: 9 }], limits).level).toBe('note')
  })

  test("says what couldn't be tried, and why, which is nothing the view can be blamed for", () => {
    const lost: Problem = { level: 'error', kind: 'story', while: 'playing', message: 'no button' }
    const trials: Trial[] = [{ change: { at: ['action'], text: 40 }, own: 7, declared: true }]
    expect(untriedProblem({ trials, wrong: new Map([['lost', lost]]) }, { action: 40 })).toEqual({ level: 'note', kind: 'limit', args: ['action'], change: 'text', declared: [40], untried: true, problem: lost })
    expect(nowhereProblem({ path: 'titel', in: 'file' })).toEqual({ level: 'error', kind: 'limit', message: 'limits says "titel", and no story of the file has a text or a list there, with something in it' })
    expect(nowhereProblem({ path: 'titel', in: 'story' })).toMatchObject({ message: 'limits says "titel", and the story doesn\'t have a text or a list there, with something in it' })
  })

  test('says what a page that stopped answering was tried with, but not how much of it', () => {
    const problem: Problem = { level: 'error', kind: 'check', message: "the page didn't answer" }
    const trials: Trial[] = [{ change: { at: ['a'], text: 60 }, own: 9 }]
    expect(stuckProblem(trials, "the page didn't answer", {})).toEqual({ level: 'note', kind: 'limit', args: ['a'], change: 'text', problem })
    expect(stuckProblem([{ change: { at: ['marks'], items: 0 }, own: 3, declared: true }], "the page didn't answer", { marks: [0, 9] })).toEqual({ level: 'error', kind: 'limit', args: ['marks'], change: 'items', items: 0, declared: [0], problem })
  })
})

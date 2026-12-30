// The controls of a story's args in the panel, in the canvas's core (core/args.ts): the control for each value, and
// what the controls make of a value. All of it pure, so tested without a browser (arg-controls.test.ts has the
// browser). canvas-shapes.test.ts has which of its type a value is, canvas-another.test.ts what a list's new item has of
// its own, and canvas-local-time.test.ts a date's field.

import { describe, expect, test } from 'bun:test'
import type { List } from '../src/canvas/core/another.ts'
import { canGrow, cleared, controlFor, itemName, moved, ofLength, startOf, withMember } from '../src/canvas/core/args.ts'
import type { Json } from '../src/canvas/core/json.ts'
import type { ArgField, ArgShape } from '../src/canvas/core/shapes.ts'

const NOW = '2026-02-01T00:00:00.000Z'
const text = { is: 'text' } as const
const number = { is: 'number' } as const
const unknown = { is: 'unknown' } as const
const choice = (...of: (string | number | boolean)[]): ArgShape => ({ is: 'choice', of })
const list = (of: ArgShape): ArgShape => ({ is: 'list', of })
const object = (has: Record<string, ArgField>): ArgShape => ({ is: 'object', has })
const either = (...of: ArgShape[]): ArgShape => ({ is: 'either', of })

/** Paid with a card or in cash: a union that `kind` tells apart. */
const PAYMENT = either(object({ kind: { shape: choice('card') }, last4: { shape: text }, note: { shape: text, optional: true } }), object({ kind: { shape: choice('cash') }, change: { shape: number }, note: { shape: text, optional: true } }))

describe('the control for a value', () => {
  test('goes by its type', () => {
    expect(controlFor('Lunch', text)).toEqual({ kind: 'text' })
    expect(controlFor(3, number)).toEqual({ kind: 'number' })
    expect(controlFor(false, { is: 'boolean' })).toEqual({ kind: 'switch' })
    expect(controlFor({ $date: NOW }, { is: 'date' })).toEqual({ kind: 'date' })
    expect(controlFor([1], list(number))).toEqual({ kind: 'list', items: [1], of: number, least: 0, most: 500 })
    expect(controlFor({ name: 'Ana' }, object({ name: { shape: text } }))).toEqual({ kind: 'object', members: [{ name: 'name', field: { shape: text }, value: 'Ana' }] })
  })

  test('has as many items as its type says, and as the story gives it', () => {
    // [number, number], and [Item, ...Item[]]
    expect(controlFor([1, 2], { is: 'list', of: number, least: 2, most: 2 })).toMatchObject({ least: 2, most: 2 })
    expect(controlFor(['a'], { is: 'list', of: text, least: 1, most: 1e6 })).toMatchObject({ least: 1, most: 500 })
    expect(controlFor(Array(1000).fill('a'), list(text))).toMatchObject({ least: 0, most: 1000 })
  })

  test('is there for a list or an object that isn’t set, with nothing in it', () => {
    expect(controlFor(undefined, list(text))).toEqual({ kind: 'list', items: [], of: text, least: 0, most: 500 })
    expect(controlFor(undefined, object({ name: { shape: text } }))).toEqual({ kind: 'object', members: [{ name: 'name', field: { shape: text }, value: undefined }] })
  })

  test("goes by what the value is when its type doesn't say, or says another", () => {
    for (const shape of [unknown, object({}), list(text)]) {
      expect(controlFor('Lunch', shape)).toEqual({ kind: 'text' })
      expect(controlFor(3, shape)).toEqual({ kind: 'number' })
      expect(controlFor(true, shape)).toEqual({ kind: 'switch' })
    }
    expect(controlFor(['a'], text)).toMatchObject({ kind: 'list', items: ['a'], of: unknown })
    // Nothing says that any of its members can go
    expect(controlFor({ a: 1 }, text)).toEqual({ kind: 'object', members: [{ name: 'a', field: { shape: unknown }, value: 1 }] })
    // The frame says which are Dates, so a text isn't one, whatever its type says or it reads as
    expect([controlFor('2026-02-01', { is: 'date' }), controlFor(NOW, unknown), controlFor('Room 2', either({ is: 'date' }, text))]).toEqual([{ kind: 'text' }, { kind: 'text' }, { kind: 'text' }])
    expect([controlFor({ $date: NOW }, unknown), controlFor({ $date: NOW }, text)]).toEqual([{ kind: 'date' }, { kind: 'date' }])
  })

  test("isn't there for what isn't set and has no type to say what it can be", () => {
    for (const value of [undefined, null]) {
      expect(controlFor(value, text)).toEqual({ kind: 'text' })
      expect(controlFor(value, unknown)).toEqual({ kind: 'json' })
      expect(controlFor(value, either(unknown, number))).toEqual({ kind: 'number' })
      expect(controlFor(value, either(unknown))).toEqual({ kind: 'json' })
    }
  })

  test('of one of a few values is in a row while they fit in it, and in a menu when they don’t', () => {
    expect(controlFor('low', choice('low', 'normal', 'high'))).toEqual({ kind: 'choice', of: ['low', 'normal', 'high'], inRow: true })
    expect(controlFor('never', choice('never', 'every day', 'every week', 'every month'))).toMatchObject({ kind: 'choice', inRow: false })
    // What just fits, and one character more
    expect([controlFor('evening', choice('every morning', 'evening')), controlFor('evenings', choice('every morning', 'evenings'))]).toMatchObject([{ inRow: true }, { inRow: false }])
    // One the type doesn't name is there still, for its field to say what the story sets
    expect(controlFor('urgent', choice('low', 'high'))).toMatchObject({ of: ['low', 'high', 'urgent'] })
    expect(controlFor(undefined, choice('low', 'high'))).toMatchObject({ of: ['low', 'high'] })
  })

  test('of a type that is either of two goes by the one the value is', () => {
    const shape = either(text, list(text), { is: 'boolean' })
    expect(controlFor('a', shape)).toEqual({ kind: 'text' })
    expect(controlFor(['a'], shape)).toMatchObject({ kind: 'list', items: ['a'], of: text })
    expect(controlFor(true, shape)).toEqual({ kind: 'switch' })
    expect(controlFor(3, shape)).toEqual({ kind: 'number' })
    expect(controlFor(undefined, shape)).toEqual({ kind: 'text' })
  })
})

describe('what the controls make of a value', () => {
  test('a member set, or left out', () => {
    const shape = object({ name: { shape: text }, photo: { shape: text, optional: true } })
    expect(withMember({ name: 'Ana' }, 'photo', 'ana.png', shape, NOW)).toEqual({ name: 'Ana', photo: 'ana.png' })
    const without = withMember({ name: 'Ana', photo: 'ana.png' }, 'photo', undefined, shape, NOW)
    expect(without).toEqual({ name: 'Ana' })
    expect(Object.keys(without as object)).toEqual(['name'])
    expect(withMember(undefined, 'name', 'Ana', shape, NOW)).toEqual({ name: 'Ana' })
    // In the place it has
    expect(Object.keys(withMember({ name: 'Ana', photo: 'a' }, 'name', 'Bia', shape, NOW) as object)).toEqual(['name', 'photo'])
    // Named as an object key would be
    expect(JSON.stringify(withMember({}, '__proto__', 1, shape, NOW))).toBe('{"__proto__":1}')
  })

  test('an object made another of its type’s, with what they share and a start for the rest', () => {
    const card = { kind: 'card', last4: '1234', note: 'Tip' }
    expect(withMember(card, 'kind', 'cash', PAYMENT, NOW)).toEqual({ kind: 'cash', change: 0, note: 'Tip' })
    expect(withMember({ kind: 'cash', change: 5 }, 'kind', 'card', PAYMENT, NOW)).toEqual({ kind: 'card', last4: 'Last4' })
    // Any other member stays its own
    expect(withMember(card, 'last4', '99', PAYMENT, NOW)).toEqual({ ...card, last4: '99' })
    expect(withMember(card, 'note', undefined, PAYMENT, NOW)).toEqual({ kind: 'card', last4: '1234' })
    // Though it's as good for another then, when nothing but what they have tells them apart
    const noted = either(object({ name: { shape: text }, note: { shape: text } }), object({ name: { shape: text }, note: { shape: text, optional: true } }))
    expect(withMember({ name: 'Ana', extra: 1 }, 'note', 'Tip', noted, NOW)).toEqual({ name: 'Ana', extra: 1, note: 'Tip' })
    // One of the same kind, by another of its names, stays as it is
    const cards = either(object({ kind: { shape: choice('card', 'debit') }, last4: { shape: text } }), object({ kind: { shape: choice('cash') } }))
    expect(withMember({ kind: 'card', last4: '1234', extra: 1 }, 'kind', 'debit', cards, NOW)).toEqual({ kind: 'debit', last4: '1234', extra: 1 })
  })

  test('an object that two members tell apart is what the one that’s set says', () => {
    const entry = either(object({ kind: { shape: choice('todo') }, state: { shape: choice('open', 'done') } }), object({ kind: { shape: choice('note') }, state: { shape: choice('pinned'), optional: true } }))
    const todo = { kind: 'todo', state: 'done' }
    expect(withMember(todo, 'state', 'open', entry, NOW)).toEqual({ kind: 'todo', state: 'open' })
    // The other is at odds with it then, and goes or starts anew, or is what it was
    expect(withMember(todo, 'kind', 'note', entry, NOW)).toStrictEqual({ kind: 'note' })
    expect(withMember(todo, 'kind', 'note', entry, NOW, { kind: 'note', state: 'pinned' })).toEqual({ kind: 'note', state: 'pinned' })
    expect(withMember(todo, 'state', 'pinned', entry, NOW)).toEqual({ kind: 'note', state: 'pinned' })
    expect(withMember({ kind: 'note', state: 'pinned' }, 'kind', 'todo', entry, NOW)).toEqual({ kind: 'todo', state: 'open' })
    // Together they say more than the one that's set does
    const state = (...of: string[]): ArgField => ({ shape: choice(...of) })
    const order = either(object({ by: state('cash'), state: state('open') }), object({ by: state('card'), state: state('paid'), at: { shape: number } }), object({ by: state('card'), state: state('open') }))
    expect(withMember({ by: 'card', state: 'paid', at: 5 }, 'state', 'open', order, NOW)).toEqual({ by: 'card', state: 'open' })
  })

  test('an object made another and back has what it had, but for what changed meanwhile', () => {
    const card = { kind: 'card', last4: '1234', note: 'Tip' }
    const cash = withMember(card, 'kind', 'cash', PAYMENT, NOW)
    expect(withMember(cash, 'kind', 'card', PAYMENT, NOW, card)).toEqual(card)
    expect(withMember({ kind: 'cash', change: 0, note: 'For Ana' }, 'kind', 'card', PAYMENT, NOW, card)).toEqual({ ...card, note: 'For Ana' })
    // What both can have, taken out in between, stays out
    expect(withMember({ kind: 'cash', change: 0 }, 'kind', 'card', PAYMENT, NOW, card)).toEqual({ kind: 'card', last4: '1234' })
    // What it had that its type can't have there says nothing
    expect(withMember({ kind: 'cash', change: 0 }, 'kind', 'card', PAYMENT, NOW, { last4: 5 })).toEqual({ kind: 'card', last4: 'Last4' })
  })

  test('an object made another keeps what it shares when it is null, or a Date, and starts from null what can be', () => {
    const holder = { shape: text, null: true } as const
    const paid = either(object({ kind: { shape: choice('card') }, holder }), object({ kind: { shape: choice('transfer') }, holder, at: { shape: { is: 'date' } }, code: { shape: text, null: true } }))
    const made = withMember({ kind: 'card', holder: null }, 'kind', 'transfer', paid, NOW)
    expect(made).toEqual({ kind: 'transfer', holder: null, at: { $date: NOW }, code: null })
    expect(withMember({ ...(made as object), at: { $date: '2027-01-01' } }, 'holder', 'Ana', paid, NOW)).toEqual({ kind: 'transfer', holder: 'Ana', at: { $date: '2027-01-01' }, code: null })
    // Null, where it could be left out too
    const maybe = { ...holder, optional: true } as const
    expect(withMember({ kind: 'card', holder: null }, 'kind', 'cash', either(object({ kind: { shape: choice('card') }, holder: maybe }), object({ kind: { shape: choice('cash') }, holder: maybe })), NOW)).toEqual({ kind: 'cash', holder: null })
    // Where the other can't be null, it starts anew
    const strict = either(object({ kind: { shape: choice('card') }, holder }), object({ kind: { shape: choice('cash') }, holder: { shape: text } }))
    expect(withMember({ kind: 'card', holder: null }, 'kind', 'cash', strict, NOW)).toEqual({ kind: 'cash', holder: 'Holder' })
  })

  test('an object made another keeps, inside too, only what fits what it is then', () => {
    const data = (has: Record<string, ArgField>): ArgField => ({ shape: object(has) })
    const id: ArgField = { shape: text, optional: true }
    const heading = object({ type: { shape: choice('heading') }, data: data({ text: { shape: text }, level: { shape: choice(1, 2) }, id, mark: { ...id, null: true } }) })
    const paragraph = object({ type: { shape: choice('paragraph') }, data: data({ text: { shape: text }, align: { shape: choice('left', 'right'), optional: true }, id, meta: { shape: object({}), optional: true } }) })
    const bullets = object({ type: { shape: choice('list') }, data: data({ items: { shape: list(object({ text: { shape: text }, done: { shape: { is: 'boolean' }, optional: true } })) }, tight: { shape: { is: 'boolean' } } }) })
    const numbered = object({ type: { shape: choice('numbered') }, data: data({ items: { shape: list(object({ text: { shape: text } })) }, from: { shape: number } }) })
    const lines = object({ type: { shape: choice('lines') }, data: data({ items: { shape: list(text) } }) })
    const quote = object({ type: { shape: choice('quote') }, data: data({ text: { shape: text } }) })
    const rule = object({ type: { shape: choice('rule') } })
    const block = either(heading, paragraph, bullets, numbered, lines, quote, rule)
    const become = (from: Json, type: string, had?: Json) => withMember(from, 'type', type, block, NOW, had)

    const title = { type: 'heading', data: { text: 'Hello', level: 2 } }
    expect(become(title, 'list')).toEqual({ type: 'list', data: { items: [], tight: false } })
    for (const type of ['paragraph', 'quote']) expect(become(title, type)).toEqual({ type, data: { text: 'Hello' } })
    expect(become(title, 'rule')).toEqual({ type: 'rule' })
    // What the story gives it that its type doesn't name fits another's too
    expect(become({ type: 'rule', data: { text: 'Hello', level: 1 } }, 'quote')).toEqual({ type: 'quote', data: { text: 'Hello' } })
    // And back, with what only it has as it was, and what they share as it is now
    expect(become({ type: 'paragraph', data: { text: 'Bye', align: 'left' } }, 'heading', title)).toEqual({ type: 'heading', data: { text: 'Bye', level: 2 } })
    // Which one of them left out, or null
    expect(become({ type: 'paragraph', data: { text: 'Bye' } }, 'heading', { type: 'heading', data: { text: 'Hello', level: 2, id: 'top', mark: null } })).toEqual({ type: 'heading', data: { text: 'Bye', level: 2, mark: null } })
    // What its type says nothing of is kept as it is
    const meta = { type: 'paragraph', data: { text: 'Bye', meta: { by: 'Ana' } } }
    expect(become({ type: 'heading', data: { text: 'Bye', level: 1, meta: { by: 'Ana' } } }, 'paragraph')).toEqual(meta)
    expect(become(title, 'paragraph', meta)).toEqual({ ...meta, data: { ...meta.data, text: 'Hello' } })
    // A list whose items all fit stays, and one that has one that doesn't starts anew, or is as it was
    const items: Json = [{ text: 'Eat', done: true }, { text: 'Rest' }]
    const tasks = { type: 'list', data: { items, tight: true } }
    expect(become(tasks, 'numbered')).toEqual({ type: 'numbered', data: { items, from: 0 } })
    expect(become(tasks, 'lines')).toEqual({ type: 'lines', data: { items: [] } })
    expect(become({ type: 'lines', data: { items: ['Tea'] } }, 'list', tasks)).toEqual(tasks)
    // Nothing of it is there to keep
    expect(become({ type: 'heading' }, 'lines')).toEqual({ type: 'lines', data: { items: [] } })
  })

  test('a start for what isn’t set, which shows, where its type says enough', () => {
    expect(startOf(text, NOW, 'fullName')).toBe('Full name')
    expect(startOf(text, NOW, 'due_date-text')).toBe('Due date text')
    expect(startOf(text, NOW)).toBe('Text')
    expect(startOf(text, NOW, '_')).toBe('Text')
    expect(startOf(number, NOW)).toBe(0)
    expect(startOf({ is: 'boolean' }, NOW)).toBe(false)
    expect(startOf({ is: 'date' }, NOW)).toEqual({ $date: NOW })
    expect(startOf(choice('low', 'high'), NOW)).toBe('low')
    expect(startOf(list(text), NOW)).toEqual([])
    expect(startOf({ is: 'list', of: number, least: 2, most: 2 }, NOW)).toEqual([0, 0])
    // One whose items its type doesn't say, or says in turn: [label: string, value: number]
    expect(startOf({ is: 'list', of: unknown, least: 1 }, NOW)).toBeUndefined()
    const owner = object({ name: { shape: text }, photo: { shape: text, optional: true }, left: { shape: unknown, null: true } })
    expect(startOf(owner, NOW, 'owner')).toEqual({ name: 'Name', left: null })
    expect(startOf(either(unknown, number), NOW)).toBe(0)
    expect(startOf(unknown, NOW)).toBeUndefined()
    expect(startOf(object({ render: { shape: unknown } }), NOW)).toBeUndefined()
  })

  test('what can be left out goes, and what can only be null is', () => {
    expect(cleared({ shape: text, optional: true })).toEqual({ can: true, to: undefined })
    expect(cleared({ shape: text, optional: true, null: true })).toEqual({ can: true, to: undefined })
    expect(cleared({ shape: text, null: true })).toEqual({ can: true, to: null })
    expect(cleared({ shape: text })).toEqual({ can: false, to: undefined })
  })
})

describe('a list of another length', () => {
  const steps = [{ id: 'fill', label: 'Fill the can', done: true }, { id: 'balcony', label: 'Balcony first', done: false }]
  const step = object({ id: { shape: text }, label: { shape: text }, done: { shape: { is: 'boolean' } } })
  const listOf = (items: readonly Json[], of: ArgShape, name?: string): List => ({ items, of, name })

  test('has its first items, or more like the last, each with a name of its own', () => {
    expect(ofLength(listOf(steps, step), 1, NOW)).toEqual([steps[0]!])
    expect(ofLength(listOf(steps, step), 4, NOW).slice(2)).toEqual([
      { id: 'balcony 2', label: 'Balcony first 2', done: false },
      { id: 'balcony 3', label: 'Balcony first 3', done: false },
    ])
    expect(ofLength(listOf(steps, step), 0, NOW)).toEqual([])
  })

  test('starts from its type when there was nothing in it', () => {
    expect(ofLength(listOf([], step), 2, NOW)).toEqual([{ id: 'Id', label: 'Label', done: false }, { id: 'Id 2', label: 'Label 2', done: false }])
    expect(ofLength(listOf([], step), 1, NOW)).toHaveLength(1)
    expect(ofLength(listOf([], unknown), 2, NOW)).toEqual([])
    expect(ofLength(listOf([], number), 2, NOW)).toEqual([0, 0])
  })

  test('has 500 at most, or as many as the story gives it', () => {
    expect(ofLength(listOf([1], number), 1e9, NOW)).toHaveLength(500)
    const many = Array.from({ length: 1000 }, (_, index) => index)
    expect([999, 1000, 1001, 400].map((count) => ofLength(listOf(many, number), count, NOW).length)).toEqual([999, 1000, 1000, 400])
  })

  test('has more with their own of what its view keys it by, while there can be', () => {
    const rows = [{ page: '/ana', size: 'S' }, { page: '/bia', size: 'S' }]
    const row = object({ page: { shape: text }, size: { shape: choice('S', 'M') } })
    expect(ofLength(listOf(rows, row, 'rows'), 3, NOW, [{ list: 'rows', by: ['page'] }])[2]).toEqual({ page: '/bia#2', size: 'S' })
    expect(ofLength(listOf(rows, row, 'rows'), 3, NOW, [{ list: 'pages', by: ['size'] }, { list: 'rows', by: [] }])[2]).toEqual(rows[1]!)
    expect(ofLength(listOf(['open'], choice('open', 'late', 'paid')), 4, NOW)).toEqual(['open', 'late', 'paid', 'paid'])
    // And which point to those of another arg, while there are
    const picked: List = { ...listOf(['r2'], text, 'picked'), among: { rows: [{ id: 'r1' }, { id: 'r2' }] } }
    expect([ofLength(picked, 9, NOW), canGrow(picked, []), canGrow({ ...picked, items: ['r2', 'r1'] }, [])]).toEqual([['r2', 'r1'], true, false])
    const states = listOf(['open'], choice('open', 'late', 'paid'), 'states')
    const all = { ...states, items: ['open', 'late', 'paid'] }
    const keys = [{ list: 'states', by: [''] }]
    expect(ofLength(states, 4, NOW, keys)).toStrictEqual(all.items)
    expect([canGrow(states, keys), canGrow(all, keys), canGrow(all, [])]).toEqual([true, false, true])
    // One that's empty can when its type says what to start from
    expect([canGrow(listOf([], step), []), canGrow(listOf([], unknown), []), canGrow(listOf(['a'], unknown), [])]).toEqual([true, false, true])
    expect(ofLength(listOf([null], row), 2, NOW)).toEqual([null, null])
    expect(ofLength(listOf([['a']], list(text)), 2, NOW, [{ by: [''] }])).toEqual([['a'], ['a']])
  })

  test('has an item at another place, with the others moved by one', () => {
    expect(moved(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
    expect(moved(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c'])
    for (const [from, to] of [[0, 3], [0, -1], [3, 0], [-1, 0]] as const) expect(moved(['a', 'b', 'c'], from, to)).toEqual(['a', 'b', 'c'])
  })
})

test('an item is called by its first text, but for an id when it has another', () => {
  expect(itemName({ id: 'a1', done: true, label: 'Balcony first' }, 0)).toBe('Balcony first')
  expect(itemName({ id: 'a1', at: '12:30' }, 0)).toBe('a1')
  expect(itemName({ label: ' ', count: 3 }, 1)).toBe('Item 2')
  expect(itemName('Pizza', 0)).toBe('Pizza')
  expect(itemName(3, 0)).toBe('3')
  expect(itemName('', 0)).toBe('Item 1')
  expect(itemName(null, 0)).toBe('Item 1')
  expect(itemName([1], 0)).toBe('Item 1, 1 item')
  expect(itemName([1, 2], 0)).toBe('Item 1, 2 items')
  // Not by its day, which says less than its title
  expect(itemName({ at: { $date: NOW }, title: 'Water the plants' }, 0)).toBe('Water the plants')
  expect([itemName({ $date: NOW }, 1), itemName({ at: { $date: NOW } }, 1)]).toEqual(['Item 2', 'Item 2'])
})

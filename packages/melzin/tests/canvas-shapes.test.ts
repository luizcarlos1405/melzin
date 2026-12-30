// What an arg of a story can be, in the canvas's core (core/shapes.ts): how what a frame says of its view's types
// is read, and which of it a value is. canvas-args.test.ts has the control that each gets.

import { describe, expect, test } from 'bun:test'
import type { Json } from '../src/canvas/core/json.ts'
import { canStart, fieldsSaid, isOf, isWhole, membersOf, ownShape, partOf, type ArgField, type ArgShape } from '../src/canvas/core/shapes.ts'

const text = { is: 'text' } as const
const number = { is: 'number' } as const
const date = { is: 'date' } as const
const unknown = { is: 'unknown' } as const
const choice = (...of: (string | number | boolean)[]): ArgShape => ({ is: 'choice', of })
const list = (of: ArgShape): ArgShape => ({ is: 'list', of })
const object = (has: Record<string, ArgField>): ArgShape => ({ is: 'object', has })
const either = (...of: ArgShape[]): ArgShape => ({ is: 'either', of })

/** Paid with a card or in cash: a union that `kind` tells apart. */
const CARD = object({ kind: { shape: choice('card') }, last4: { shape: text }, note: { shape: text, optional: true } })
const CASH = object({ kind: { shape: choice('cash') }, change: { shape: number }, note: { shape: text, optional: true } })
const PAYMENT = either(CARD, CASH)

describe('what a frame says its view takes', () => {
  test('is read as the shapes the canvas knows, and what it doesn’t know as of any kind', () => {
    const fields: Record<string, ArgField> = {
      title: { shape: text },
      note: { shape: text, optional: true, null: true },
      state: { shape: choice('open', 3, true) },
      isOpen: { shape: { is: 'boolean' }, optional: true, default: true },
      span: { shape: { is: 'list', of: number, least: 2, most: 2 } },
      steps: { shape: list(object({ done: { shape: { is: 'boolean' } }, due: { shape: date, optional: true } })) },
      paid: { shape: PAYMENT },
    }
    expect(fieldsSaid(JSON.parse(JSON.stringify(fields)))).toEqual(fields)
    expect(
      fieldsSaid({
        a: { shape: { is: 'map' } },
        b: { shape: null, optional: 'yes', null: 1, default: {} },
        c: { shape: choice() },
        d: { shape: { is: 'choice', of: [{}, 'open'] } },
        e: { shape: { is: 'choice', of: 'open' } },
        f: { shape: either() },
        g: { shape: { is: 'list', least: -1, most: 'many' } },
        h: { shape: { is: 'object', has: 'no' } },
        i: 'text',
        j: { shape: { is: 'list', least: 1.5, most: '2' } },
      }),
    ).toEqual({ a: { shape: unknown }, b: { shape: unknown }, c: { shape: unknown }, d: { shape: choice('open') }, e: { shape: unknown }, f: { shape: unknown }, g: { shape: list(unknown) }, h: { shape: object({}) }, j: { shape: list(unknown) } })
    for (const nothing of [undefined, null, 'title', ['title']]) expect(fieldsSaid(nothing)).toBeNull()
  })

  test('has every value of a long list of them, like the countries, though not without end', () => {
    const codes = Array.from({ length: 249 }, (_, index) => `C${index}`)
    expect(fieldsSaid({ country: { shape: choice(...codes) } })).toEqual({ country: { shape: choice(...codes) } })
    const many = Array.from({ length: 5000 }, (_, index) => index)
    expect((fieldsSaid({ n: { shape: choice(...many) } })!.n!.shape as { of: readonly unknown[] }).of).toHaveLength(1000)
    expect(Object.keys(fieldsSaid(Object.fromEntries(many.map((name) => [`p${name}`, { shape: text }])))!)).toHaveLength(1000)
  })

  test('is read so deep and no deeper, as a page can say a shape that has itself', () => {
    const depthOf = (shape: ArgShape): number => (shape.is === 'object' ? 1 + depthOf(shape.has.child!.shape) : shape.is === 'list' ? 1 + depthOf(shape.of) : shape.is === 'either' ? 1 + depthOf(shape.of[0]!) : 0)
    // An object, a list and a union of itself
    const trees: ((itself: unknown) => object)[] = [(itself) => ({ has: { child: { shape: itself } } }), (itself) => ({ of: itself }), (itself) => ({ of: [itself] })]
    for (const [index, is] of ['object', 'list', 'either'].entries()) {
      const tree: Record<string, unknown> = { is }
      Object.assign(tree, trees[index]!(tree))
      const depth = depthOf(fieldsSaid({ tree: { shape: tree } })!.tree!.shape)
      expect(depth).toBeGreaterThan(5)
      expect(depth).toBeLessThan(20)
    }
  })
})

test('a value is of a shape by its kind, whatever is in it', () => {
  const free = either(choice('Free'), number)
  expect([isOf('Free', free), isOf(3, free), isOf('Sold out', free), isOf(true, free)]).toEqual([true, true, false, false])
  expect([isOf([1], list(text)), isOf({ a: 1 }, CARD), isOf('a', unknown), isOf({ $date: '2026-02-01' }, CARD), isOf({}, list(text))]).toEqual([true, true, true, false, false])
})

test('a value is wholly of a shape when all that is in it is too', () => {
  const eat = { label: 'Eat', note: null }
  const step = object({ label: { shape: text }, done: { shape: { is: 'boolean' }, optional: true }, note: { shape: text, null: true } })
  expect([isWhole(eat, step), isWhole({ label: 'Eat', done: true, note: 'Rice', extra: 1 }, step)]).toEqual([true, true])
  expect([isWhole({}, object({ label: { shape: text, optional: true } })), isWhole('Eat', object({ label: { shape: text, optional: true } }))]).toEqual([true, false])
  // A member that has to be there and isn't, one that's null, and one of another kind
  for (const other of [{ note: null }, { label: 'Eat' }, { ...eat, label: null }, { ...eat, done: null }, { ...eat, done: 'yes' }] as Json[]) expect([other, isWhole(other, step)]).toEqual([other, false])
  // Its type doesn't say whether an item of a list can be null
  expect([[], [eat], [eat, null], [eat, {}], {}].map((value) => isWhole(value as Json, list(step)))).toEqual([true, true, true, false, false])
  expect([isWhole([['a']], list(list(text))), isWhole([[1]], list(list(text)))]).toEqual([true, false])
  // Of a union, wholly of one of its types
  expect([isWhole({ kind: 'cash', change: 5 }, PAYMENT), isWhole({ kind: 'cash', last4: '4242' }, PAYMENT), isWhole(['a', 1], list(either(text, number))), isWhole(['a', true], list(either(text, number)))]).toEqual([true, false, true, false])
  expect(isWhole({ any: 1 }, unknown)).toBe(true)
})

describe('the shape a value has', () => {
  test('is its type’s, or its own when it isn’t what that says', () => {
    for (const [value, shape] of [['Lunch', text], [3, number], [{ $date: '2026-02-01' }, date], ['open', choice('open', 'late')], [['a'], list(text)], [{ kind: 'x' }, CARD]] as [Json, ArgShape][]) expect(ownShape(value, shape)).toEqual(shape)
    expect([ownShape(3, text), ownShape('Lunch', number), ownShape(true, text), ownShape(['a'], text), ownShape({ a: 1 }, text)]).toEqual([number, text, { is: 'boolean' }, list(unknown), object({})])
    // A text isn't a Date, whatever it says, nor a Date a text
    expect([ownShape('2026-02-01T18:30:00.000Z', date), ownShape({ $date: '2026-02-01' }, text)]).toEqual([text, date])
    // One that a type names a few values for can have another in the story still
    expect(ownShape('urgent', choice('low', 'high'))).toEqual(choice('low', 'high'))
    expect(ownShape(3, choice('low', 'high'))).toEqual(number)
  })

  test('is, of a type that is one thing or another, the one that it is, and the first that can start when it isn’t set', () => {
    const price = either(choice('Free'), number, unknown)
    expect([ownShape('Free', price), ownShape(3, price), ownShape('Sold out', price), ownShape(null, price), ownShape(undefined, either(unknown, number))]).toEqual([choice('Free'), number, text, choice('Free'), number])
    expect([ownShape(null, either(unknown)), ownShape(null, text)]).toEqual([unknown, text])
    expect(ownShape({ a: 1 }, either(CARD, unknown))).toEqual(object({}))
    // Whatever order they're in, a Date or a text
    for (const when of [either(text, date), either(date, text)]) expect([ownShape({ $date: '2026-02-01' }, when), ownShape('Room 2', when)]).toEqual([date, text])
  })

  test('is, of a union’s objects, the one that what tells them apart says, whatever else is missing or null', () => {
    expect(partOf({ kind: 'cash' }, [CARD, CASH])).toBe(CASH)
    expect(partOf({ kind: 'cash', last4: '1234', note: null }, [CARD, CASH])).toBe(CASH)
    // Null, or a kind that no type names, says nothing: the members do
    expect(partOf({ kind: null, change: 5 }, [CARD, CASH])).toBe(CASH)
    expect(partOf({ change: 5 }, [CARD, CASH])).toBe(CASH)
    expect(partOf({ kind: 'coins', change: 5 }, [CARD, CASH])).toBeUndefined()
    // A union can have what isn't an object too
    expect([ownShape('Later', either(CARD, CASH, text)), ownShape({ kind: 'cash' }, either(text, CARD, CASH))]).toEqual([text, CASH])
    // An object that has a null where its type names a few values is of its type still
    const task = object({ status: { shape: choice('open', 'done') }, due: { shape: date } })
    expect(ownShape({ status: null, due: { $date: '2026-02-01' } }, task)).toBe(task)
  })

  test('is, of objects that nothing tells apart, the one whose members it has', () => {
    const face = object({ image: { shape: text }, name: { shape: text, optional: true } })
    const initials = object({ initials: { shape: text }, name: { shape: text } })
    expect([partOf({ image: '/a.png' }, [face, initials]), partOf({ initials: 'A', name: 'Ana' }, [face, initials]), partOf({ initials: 'A', name: 'Ana' }, [initials, face])]).toEqual([face, initials, initials])
    // As much of one as of the other: the first
    expect(partOf({ name: 'Ana' }, [face, initials])).toBe(face)
    // One with a value that a member can't have is further from it
    const small = object({ size: { shape: choice('s', 'm') } })
    const large = object({ size: { shape: choice('m', 'l') } })
    expect([partOf({ size: 'l' }, [small, large]), partOf({ size: 's' }, [large, small])]).toEqual([large, small])
    const counted = object({ total: { shape: number } })
    const said = object({ total: { shape: text } })
    expect([partOf({ total: 'Free' }, [counted, said]), partOf({ total: 3 }, [said, counted])]).toEqual([said, counted])
    // One that lacks what can be left out isn't, and one that lacks another member, or has one more, is
    const optional = { shape: text, optional: true } as const
    const person = object({ name: { shape: text }, note: optional, team: optional, role: optional })
    const pictured = object({ name: { shape: text }, photo: { shape: text } })
    expect(partOf({ name: 'Ana' }, [pictured, person])).toBe(person)
    expect(partOf({ name: 'Ana', photo: '/a.png' }, [person, pictured])).toBe(pictured)
    expect(partOf({ name: 'Ana', role: 'Cook' }, [object({ name: { shape: text } }), person])).toBe(person)
  })
})

describe('the members of an object', () => {
  const named = (value: { [name: string]: Json }, shape: ArgShape) => membersOf(value, shape).map(({ name }) => name)

  test('are those its type names, set or not, then what else it has, which can go', () => {
    const shape = object({ id: { shape: text }, photo: { shape: text, optional: true } })
    expect(membersOf({ more: 1, id: 'a' }, shape)).toEqual([
      { name: 'id', field: { shape: text }, value: 'a' },
      { name: 'photo', field: { shape: text, optional: true }, value: undefined },
      { name: 'more', field: { shape: unknown, optional: true }, value: 1 },
    ])
    // With no type to say, nothing says that any can go
    expect(membersOf({ a: 1 }, unknown)).toEqual([{ name: 'a', field: { shape: unknown }, value: 1 }])
    expect(membersOf({ name: 'Ana', more: 1 }, object({ name: { shape: text } }))[1]!.field).toEqual({ shape: unknown, optional: true })
    // What every object has isn't a member
    const named: ArgField = { shape: text, optional: true }
    expect(membersOf({ a: 1 }, object({ toString: named }))[0]).toEqual({ name: 'toString', field: named, value: undefined })
  })

  test('are, in a union, those of the one it is, with every value that tells them apart', () => {
    const [kind, ...others] = membersOf({ kind: 'cash', change: 5 }, PAYMENT)
    expect(kind).toEqual({ name: 'kind', field: { shape: choice('card', 'cash') }, value: 'cash', tells: true })
    expect(others.map(({ name, tells }) => [name, tells])).toEqual([['change', undefined], ['note', undefined]])
    expect(named({ kind: 'card' }, PAYMENT)).toEqual(['kind', 'last4', 'note'])
  })

  test('tell the objects apart only when each names its own values for them', () => {
    const tells = (...objects: ArgShape[]) => membersOf({ kind: 'b', size: 's' }, either(...objects)).filter((member) => member.tells === true).map(({ name, field }) => [name, field.shape])
    const size = { shape: choice('s', 'm') }
    // A size that each can have any of tells nothing
    expect(tells(object({ kind: { shape: choice('a') }, size }), object({ kind: { shape: choice('b') }, size }))).toEqual([['kind', choice('a', 'b')]])
    // A union can have a list or a text too, and one of its objects can have a few kinds
    expect(tells(text, object({ kind: { shape: choice('a') }, size }), object({ kind: { shape: choice('b', 'c') }, size }))).toEqual([['kind', choice('a', 'b', 'c')]])
    // One that not all of them name, or that one has any text for
    expect(tells(object({ kind: { shape: choice('a') } }), object({ size }))).toEqual([])
    expect(tells(object({ kind: { shape: choice('b') }, size }), object({ kind: { shape: choice('a') } }), object({ size }))).toEqual([])
    expect(tells(object({ kind: { shape: choice('a') } }), object({ kind: { shape: text }, size }))).toEqual([])
    expect(tells(object({ kind: { shape: choice('a', 'b') } }))).toEqual([])
    // One of them can have every kind, as long as another can't
    expect(tells(object({ kind: { shape: choice('a', 'b') }, size }), object({ kind: { shape: choice('b') } }))).toEqual([['kind', choice('a', 'b')]])
  })
})

test('a value can start where its type says enough', () => {
  const owner = object({ name: { shape: text }, photo: { shape: unknown, optional: true }, left: { shape: unknown, null: true } })
  expect([text, owner, list(unknown), date, choice('a'), either(unknown, number), { is: 'list', of: text, least: 2 } as const].every(canStart)).toBe(true)
  // [label: string, value: number]: which of its items is which isn't known
  expect([unknown, either(unknown), object({ render: { shape: unknown } }), object({ name: { shape: text }, render: { shape: unknown } }), { is: 'list', of: unknown, least: 2, most: 2 } as const].some(canStart)).toBe(false)
})

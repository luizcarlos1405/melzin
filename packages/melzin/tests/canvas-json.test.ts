// A story's args as data (core/json.ts): a Date told from a text and from an object, and an edit made to what a
// value was, over what the view has made of it since.

import { describe, expect, test } from 'bun:test'
import { editOver, isDate, isObject, isSame, type Json } from '../src/canvas/core/json.ts'

const NOON = '2026-02-01T12:00:00.000Z'

test('a Date is an object that says its instant and nothing else', () => {
  expect([{ $date: NOON }, { $date: '2026-02-01' }].every(isDate)).toBe(true)
  const others = [NOON, null, undefined, [NOON], {}, { $date: 'soon' }, { $date: 5 }, { $date: NOON, zone: 'UTC' }, { date: NOON }]
  expect(others.filter(isDate)).toEqual([])
  expect([{}, { $date: 'soon' }, { a: 1 }].every(isObject)).toBe(true)
  expect([{ $date: NOON }, [], null, undefined, NOON, 3].filter(isObject)).toEqual([])
})

test('two values are the same when they say the same', () => {
  expect([isSame({ a: [1, null] }, { a: [1, null] }), isSame('a', 'a'), isSame(undefined, undefined), isSame({ $date: NOON }, { $date: NOON })]).toEqual([true, true, true, true])
  expect([isSame({ a: 1 }, { a: 2 }), isSame(null, undefined), isSame('1', 1), isSame({ $date: NOON }, NOON)]).toEqual([false, false, false, false])
})

describe('an edit over what the value is now', () => {
  test('is as it was made, when nothing else changed', () => {
    expect(editOver('Dinner', 'Lunch', 'Lunch')).toBe('Dinner')
    expect(editOver({ a: 2, b: 1 }, { a: 1, b: 1 }, { a: 1, b: 1 })).toEqual({ a: 2, b: 1 })
    // Nothing was there, or is
    expect(editOver({ a: 2 }, undefined, { a: 1, b: 3 })).toEqual({ a: 2 })
    expect(editOver({ a: 2 }, { a: 1 }, undefined)).toEqual({ a: 2 })
    // To the order of its members, as JSON typed by hand has them
    expect(Object.keys(editOver({ b: 1, a: 1 }, { a: 1, b: 1 }, { a: 1, b: 1 }) as object)).toEqual(['b', 'a'])
  })

  test('leaves what it did not change as the view has it now', () => {
    // A clock ticked while its label was typed
    expect(editOver({ time: 1, label: 'Kitchen' }, { time: 1, label: 'Office' }, { time: 9, label: 'Office' })).toEqual({ time: 9, label: 'Kitchen' })
    const was = { timer: { left: 5, name: 'Tea' }, rows: [{ n: 1 }] }
    const now = { timer: { left: 2, name: 'Tea' }, rows: [{ n: 1 }, { n: 2 }] }
    expect(editOver({ ...was, timer: { left: 5, name: 'Rice' } }, was, now)).toEqual({ timer: { left: 2, name: 'Rice' }, rows: now.rows })
  })

  test('adds and takes out members, and keeps what the view added, but not what it took out', () => {
    const was = { a: 1, b: 2, c: 3 }
    const now = { a: 1, c: 3, d: 4 }
    // The edit takes `c` out and puts `e` in, and the view took `b` out and put `d` in
    const next = editOver({ a: 1, b: 2, e: 5 }, was, now) as object
    expect(next).toStrictEqual({ a: 1, d: 4, e: 5 })
    // One it left out itself is there again when the edit changes it
    expect(editOver({ ...was, b: 9 }, was, now)).toEqual({ a: 1, c: 3, d: 4, b: 9 })
    // One with a name that every object has something by
    expect(editOver({ a: 1 }, { a: 1, constructor: 'Ford' }, { a: 2, constructor: 'Ford' })).toStrictEqual({ a: 2 })
  })

  test("goes by an item's place in a list, when it changes one and there are as many", () => {
    const was: Json = [{ name: 'Tea', left: 5 }, { name: 'Rice', left: 9 }]
    const now: Json = [{ name: 'Tea', left: 4 }, { name: 'Rice', left: 8 }]
    expect(editOver([{ name: 'Tea', left: 5 }, { name: 'Beans', left: 9 }], was, now)).toEqual([{ name: 'Tea', left: 4 }, { name: 'Beans', left: 8 }])
    // Two that changed places, or one more, are what the edit says
    const swapped: Json = [was[1]!, was[0]!]
    expect(editOver(swapped, was, now)).toEqual(swapped)
    expect(editOver([...was, { name: 'Soup', left: 1 }], was, now)).toHaveLength(3)
    // As is one to a list that the view has made longer
    expect(editOver(['a', 'c'], ['a', 'b'], ['a', 'b', 'z'])).toEqual(['a', 'c'])
    // And one that changes none of them
    expect(editOver(['a', 'b'], ['a', 'b'], ['a', 'z'])).toEqual(['a', 'b'])
  })

  test('is what it says for what is another kind of thing now', () => {
    expect(editOver({ a: 2 }, { a: 1 }, 'none')).toEqual({ a: 2 })
    expect(editOver({ a: 2 }, { a: 1 }, null)).toEqual({ a: 2 })
    expect(editOver({ a: 2 }, 'none', { a: 1, b: 3 })).toEqual({ a: 2 })
    expect(editOver('Lunch', { a: 1 }, { a: 2 })).toBe('Lunch')
    // A Date is one value, not an object of members
    expect(editOver({ $date: NOON }, { $date: '2026-01-01' }, { $date: '2026-01-02' })).toEqual({ $date: NOON })
  })
})

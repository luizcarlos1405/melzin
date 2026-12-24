// The story's values as a panel shows and edits them (src/client/values.ts): a callback's arguments
// in one line, an arg as JSON or why it can't be, and an edit made from JSON with the story's Dates.

import { describe, expect, test } from 'bun:test'
import { runInNewContext } from 'node:vm'
import { describeArg, revive, showArgs, showValue } from '../src/client/values.ts'
import { isPlainObject } from '../src/plain.ts'

describe('showArgs and showValue', () => {
  test('write a value as JavaScript would, in one line', () => {
    expect(showArgs([{ optionId: 'pizza' }])).toBe('{ optionId: "pizza" }')
    expect(showArgs([3, 'x', true, null, undefined])).toBe('3, "x", true, null, undefined')
    expect(showArgs([])).toBe('')
    expect(showValue({ 'data-id': 1, list: [1, 2], nested: {} })).toBe('{ "data-id": 1, list: [1, 2], nested: {} }')
    expect(showValue(-0)).toBe('-0')
    expect(showValue(12n)).toBe('12n')
    expect(showValue(Symbol('key'))).toBe('Symbol(key)')
  })

  test('name what JSON has no words for', () => {
    function onpick() {}
    class Poll {}
    expect(showValue(onpick)).toBe('ƒ onpick()')
    expect(showValue(() => {})).toBe('ƒ ()')
    expect(showValue(new Date('2026-01-15T12:00:00Z'))).toBe('Date(2026-01-15T12:00:00.000Z)')
    expect(showValue(new Date(Number.NaN))).toBe('Invalid Date')
    expect(showValue(new TypeError('nope'))).toBe('TypeError: nope')
    expect(showValue(new Map([['a', 1]]))).toBe('Map(1)')
    expect(showValue(new Set())).toBe('Set(0)')
    expect(showValue(/a+/g)).toBe('/a+/g')
    expect(showValue(new Poll())).toBe('Poll {…}')
  })

  test('cut it short: deep objects, long lists, long text, and the whole line', () => {
    expect(showValue({ a: { b: { c: { d: 1 } } } })).toBe('{ a: { b: { c: {…} } } }')
    expect(showValue(Array.from({ length: 10 }, (_, index) => index))).toBe('[0, 1, 2, 3, 4, 5, 6, 7, … 2 more]')
    expect(showValue('x'.repeat(100))).toBe(`"${'x'.repeat(79)}…"`)
    const line = showArgs([{ text: 'y'.repeat(70), more: 'z'.repeat(70), last: 'w'.repeat(70) }])
    expect(line).toHaveLength(160)
    expect(line.endsWith('…')).toBe(true)
  })

  test('a value that holds itself shows where it does', () => {
    const poll: Record<string, unknown> = { question: 'Lunch?' }
    poll.self = poll
    expect(showValue(poll)).toBe('{ question: "Lunch?", self: [Circular] }')
    // Twice in one value isn't a circle
    const option = { id: 'a' }
    expect(showValue([option, option])).toBe('[{ id: "a" }, { id: "a" }]')
  })
})

describe('describeArg', () => {
  test('gives JSON, two spaces deep, with a Date as its ISO text', () => {
    expect(describeArg('question', 'Lunch?', false)).toEqual({ name: 'question', json: '"Lunch?"', edited: false })
    expect(describeArg('options', [{ id: 'a', votes: 3 }], true)).toEqual({ name: 'options', json: '[\n  {\n    "id": "a",\n    "votes": 3\n  }\n]', edited: true })
    expect(describeArg('closes', new Date('2026-02-01T00:00:00Z'), false).json).toBe('"2026-02-01T00:00:00.000Z"')
    expect(describeArg('empty', null, false).json).toBe('null')
    // A key set to undefined is no key, as JSON has it
    expect(describeArg('poll', { question: 'Lunch?', note: undefined }, false).json).toBe('{\n  "question": "Lunch?"\n}')
  })

  test("says why JSON can't hold the rest, and where", () => {
    class Poll {}
    expect(describeArg('onvote', () => {}, false).fixed).toBe('a function')
    expect(describeArg('poll', new Poll(), false).fixed).toBe('a Poll')
    expect(describeArg('seen', new Set(), false).fixed).toBe('a Set')
    expect(describeArg('ratio', Number.NaN, false).fixed).toBe('NaN')
    expect(describeArg('hint', undefined, false).fixed).toBe('undefined')
    expect(describeArg('options', [{ id: 'a' }, { id: 'b', icon: () => {} }], false).fixed).toBe('holds a function at [1].icon')
    expect(describeArg('labels', { 'data-id': Symbol('x') }, false).fixed).toBe('holds a symbol at ["data-id"]')
    expect(describeArg('list', [1, undefined], false).fixed).toBe('holds undefined at [1]')
    expect(describeArg('when', new Date(Number.NaN), false).fixed).toBe('an invalid Date')
    const poll: Record<string, unknown> = {}
    poll.self = poll
    expect(describeArg('poll', poll, false).fixed).toBe('holds itself at self')
    expect(describeArg('poll', poll, false).json).toBeUndefined()
  })
})

describe('revive', () => {
  test('makes a Date where the story had one, deep in objects and lists', () => {
    const like = { closes: new Date('2026-02-01T00:00:00Z'), rounds: [{ at: new Date('2026-01-01T00:00:00Z'), name: 'first' }] }
    const edit = { closes: '2030-05-01T08:00:00.000Z', rounds: [{ at: '2030-01-01T00:00:00.000Z', name: 'one' }, { at: '2031-01-01T00:00:00.000Z', name: 'two' }] }
    const revived = revive(edit, like) as typeof like
    expect(revived.closes).toBeInstanceOf(Date)
    expect(revived.closes.toISOString()).toBe('2030-05-01T08:00:00.000Z')
    // A new item takes the shape of the list's last one
    expect(revived.rounds.map((round) => [round.at instanceof Date, round.name])).toEqual([
      [true, 'one'],
      [true, 'two'],
    ])
  })

  test("leaves what isn't a date's text as written", () => {
    const when = new Date('2026-02-01T00:00:00Z')
    expect(revive('soon', when)).toBe('soon')
    expect(revive(3, when)).toBe(3)
    expect(revive({ a: 1 }, 'text')).toEqual({ a: 1 })
    expect(revive(['a'], [])).toEqual(['a'])
    expect(revive(null, { when })).toBeNull()
  })
})

test('isPlainObject takes objects of keys and values, from any window', () => {
  expect(isPlainObject({})).toBe(true)
  expect(isPlainObject(Object.create(null))).toBe(true)
  expect(isPlainObject(new Proxy({ a: 1 }, {}))).toBe(true)
  expect(isPlainObject([])).toBe(false)
  expect(isPlainObject(new Date())).toBe(false)
  expect(isPlainObject(new (class Poll {})())).toBe(false)
  expect(isPlainObject(null)).toBe(false)
  // Another window's, as a view's values can be
  expect(isPlainObject(runInNewContext('({ a: 1 })'))).toBe(true)
  expect(isPlainObject(runInNewContext('[]'))).toBe(false)
  expect(describeArg('when', runInNewContext('new Date(0)'), false).json).toBe('"1970-01-01T00:00:00.000Z"')
  expect(revive('2030-05-01T08:00:00.000Z', runInNewContext('new Date(0)'))).toBeInstanceOf(Date)
})

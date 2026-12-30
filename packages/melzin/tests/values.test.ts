// The story's values as a panel shows and edits them (src/client/values.ts): a callback's arguments
// in one line, an arg as JSON or why it can't be, and an edit made from JSON with the story's Dates.

import { describe, expect, test } from 'bun:test'
import { runInNewContext } from 'node:vm'
import { describeArg, revive, showArgs, showValue } from '../src/client/values.ts'
import { isPlainObject, isValidDate } from '../src/plain.ts'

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
  test('gives JSON, two spaces deep, with a Date as an object that says it is one', () => {
    expect(describeArg('question', 'Lunch?', false)).toEqual({ name: 'question', json: '"Lunch?"', edited: false })
    expect(describeArg('question', 'Lunch?', true, true)).toEqual({ name: 'question', json: '"Lunch?"', edited: true, added: true })
    expect(describeArg('options', [{ id: 'a', votes: 3 }], true)).toEqual({ name: 'options', json: '[\n  {\n    "id": "a",\n    "votes": 3\n  }\n]', edited: true })
    expect(describeArg('closes', new Date('2026-02-01T00:00:00Z'), false).json).toBe('{\n  "$date": "2026-02-01T00:00:00.000Z"\n}')
    expect(JSON.parse(describeArg('poll', { days: [new Date(0), '1970-01-01'], at: { closes: new Date(0) } }, false).json!)).toEqual({ days: [{ $date: '1970-01-01T00:00:00.000Z' }, '1970-01-01'], at: { closes: { $date: '1970-01-01T00:00:00.000Z' } } })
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
  const ISO = '2030-05-01T08:00:00.000Z'
  const DATE = { $date: ISO }

  test('makes a Date of what says it is one, wherever it is, whatever the story has there', () => {
    const task = { title: 'Milk', due: DATE, days: [DATE], none: null }
    for (const like of [undefined, null, 'a text', { title: ISO }, [], { due: new Date(0) }]) expect(revive(task, like)).toEqual({ title: 'Milk', due: new Date(ISO), days: [new Date(ISO)], none: null })
    expect(revive([DATE, 'Milk'], ['Milk', new Date(0)])).toEqual([new Date(ISO), 'Milk'])
    // What it wrote comes back as it was
    const poll = { closes: new Date(ISO), rounds: [{ at: new Date(0), name: 'first' }], note: undefined }
    expect(revive(JSON.parse(describeArg('poll', poll, false).json!), undefined)).toEqual({ closes: poll.closes, rounds: poll.rounds })
  })

  test('makes one of a day or an instant as text where the story has a Date, as whoever writes an edit by hand has it', () => {
    const like = { closes: new Date(0), rounds: [{ at: new Date(0), name: 'first' }] }
    const edit = { closes: ISO, rounds: [{ at: '2030-01-01', name: '2030-01-01' }, { at: ISO, name: 'two' }] }
    // A new item takes the shape of the list's last one
    expect(revive(edit, like)).toEqual({ closes: new Date(ISO), rounds: [{ at: new Date('2030-01-01'), name: '2030-01-01' }, { at: new Date(ISO), name: 'two' }] })
    // Any other text stays one, though JavaScript would read a year in it
    for (const text of ['soon', 'Room 2', '2030', '', '2030-13-45']) expect(revive(text, new Date(0))).toBe(text)
    // As does an instant where the story has a text, or nothing
    for (const like of [undefined, null, 'a text', new Date(Number.NaN)]) expect(revive(ISO, like)).toBe(ISO)
  })

  test('leaves the rest as written', () => {
    const when = new Date(0)
    expect(revive(3, when)).toBe(3)
    expect(revive({ a: 1 }, 'text')).toEqual({ a: 1 })
    expect(revive(['a'], [])).toEqual(['a'])
    expect(revive(null, { when })).toBeNull()
    // The story's own data can have a `$date`, or something like one
    expect(revive([DATE], [{ $date: 'x' }])).toEqual([DATE])
    expect(revive([DATE], [{ at: 'x' }])).toEqual([new Date(ISO)])
    for (const own of [{ $date: 'soon' }, { ...DATE, zone: 'UTC' }]) expect(revive(own, undefined)).toEqual(own)
  })
})

test('a plain object and a Date are told apart from any window’s', () => {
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
  expect([new Date(0), runInNewContext('new Date(0)')].every(isValidDate)).toBe(true)
  expect([new Date(Number.NaN), runInNewContext('new Date(NaN)'), '1970-01-01', 0, null, undefined].some(isValidDate)).toBe(false)
  expect(JSON.parse(describeArg('when', runInNewContext('new Date(0)'), false).json!)).toEqual({ $date: '1970-01-01T00:00:00.000Z' })
  expect(revive('2030-05-01T08:00:00.000Z', runInNewContext('new Date(0)'))).toBeInstanceOf(Date)
})

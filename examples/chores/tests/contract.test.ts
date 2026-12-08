// The contract between the backend and the chores view, both ways (decision 4): the stories show weeks
// the server can have, and it takes what the view sends. All of it pure, so tested without a server or
// a browser.

import { describe, expect, mock, test } from 'bun:test'
import { addChore, changeChore, readChange, readNewChore, STARTING_CHORES, type Read } from '../chores.ts'
import type { Chore, ChoresData } from '../src/contract.ts'

// A stories file imports its component, which bun test can't compile. The stories' args are all this
// test reads, so the component is a stand-in.
mock.module('../src/Chores.svelte', () => ({ default: {} }))
const { default: _meta, ...stories } = await import('../src/Chores.stories.ts')

const JSON_TYPE = 'application/json'

/** What a request asks for, or its error thrown. */
function asked<T>(read: Read<T>): T {
  if (!read.ok) throw new Error(read.error)
  return read.asked
}

describe('the stories', () => {
  test('show weeks the server can have: each chore added in turn, then the done ones ticked off', () => {
    for (const [name, story] of Object.entries(stories)) {
      const { chores } = story.args as ChoresData
      let week: readonly Chore[] = []
      for (const { id, title, priority } of chores) week = addChore(week, asked(readNewChore(JSON_TYPE, JSON.stringify({ title, priority }))), id)
      for (const { id, done } of chores) week = changeChore(week, asked(readChange(week, JSON_TYPE, JSON.stringify({ choreId: id, done }))))
      expect({ name, chores: week }).toEqual({ name, chores })
      expect({ name, ids: new Set(chores.map((chore) => chore.id)).size }).toEqual({ name, ids: chores.length })
    }
  })

  test('AsDesigned shows the week the server starts with', () => {
    expect((stories.AsDesigned.args as ChoresData).chores).toEqual(STARTING_CHORES)
  })
})

describe('changing the chores', () => {
  test('a change keeps every chore in its place, and leaves the chores it got as they were', () => {
    const changed = changeChore(STARTING_CHORES, { choreId: 'bins', done: true })
    expect(changed.map((chore) => [chore.id, chore.done])).toEqual([['plants', true], ['bins', true], ['laundry', true], ['bathroom', false], ['groceries', false]])
    expect(changeChore(changed, { choreId: 'bins', done: false })).toEqual(STARTING_CHORES)
    expect(STARTING_CHORES[1]?.done).toBe(false)
  })

  test('a new chore comes last, not done yet', () => {
    expect(addChore(STARTING_CHORES, { title: 'Mop the kitchen', priority: 'high' }, 'mop')).toEqual([
      ...STARTING_CHORES,
      { id: 'mop', title: 'Mop the kitchen', done: false, priority: 'high' },
    ])
  })
})

describe('reading requests', () => {
  const change = (body: unknown) => readChange(STARTING_CHORES, JSON_TYPE, JSON.stringify(body))
  const added = (body: unknown) => readNewChore(JSON_TYPE, JSON.stringify(body))

  test('takes what a row sends, and what the form sends', () => {
    expect(asked(change({ choreId: 'bins', done: true }))).toEqual({ choreId: 'bins', done: true })
    expect(asked(added({ title: 'Mop the kitchen', priority: 'low' }))).toEqual({ title: 'Mop the kitchen', priority: 'low' })
    expect(asked(added({ title: '  Mop the kitchen ', priority: 'low' })).title).toBe('Mop the kitchen')
    expect(readNewChore('Application/JSON; charset=utf-8', '{"title":"Mop","priority":"low"}').ok).toBe(true)
  })

  test('refuses a chore it lacks, whatever its id looks like, and a change that says no done', () => {
    for (const choreId of ['nope', 'Bins', '__proto__', 'toString', 1, null, undefined, ['bins']]) {
      expect({ choreId, read: change({ choreId, done: true }) }).toEqual({ choreId, read: { ok: false, status: 400, error: "choreId must be a chore's id" } })
    }
    for (const done of ['true', 1, null, undefined]) {
      expect({ done, read: change({ choreId: 'bins', done }) }).toEqual({ done, read: { ok: false, status: 400, error: 'done must be true or false' } })
    }
  })

  test('refuses a chore with no title, or with a priority the form lacks', () => {
    for (const title of ['', '  \n', 7, null, undefined]) {
      expect({ title, read: added({ title, priority: 'low' }) }).toEqual({ title, read: { ok: false, status: 400, error: 'title must say what needs doing' } })
    }
    for (const priority of ['urgent', 'High', 'toString', 0, null, undefined, ['low']]) {
      expect({ priority, read: added({ title: 'Mop', priority }) }).toEqual({ priority, read: { ok: false, status: 400, error: 'priority must be one of high, normal, low' } })
    }
  })

  test('only JSON objects: a cross-site form or a no-cors fetch would be text/plain or a form', () => {
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', 'application/jsonp', '', null]) {
      expect({ type, read: readNewChore(type, '{"title":"Mop","priority":"low"}') }).toEqual({ type, read: { ok: false, status: 415, error: 'send JSON with Content-Type: application/json' } })
    }
    for (const body of ['', 'not json', '{"title":', 'null', '"Mop"', '3']) {
      expect({ body, read: readNewChore(JSON_TYPE, body) }).toEqual({ body, read: { ok: false, status: 400, error: 'the body must be a JSON object' } })
    }
  })
})

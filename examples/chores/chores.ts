// The chores' data and rules: the week it starts with, how a chore is changed or added, and what a
// request asks for. Plain functions on plain data, with no Bun and no I/O (decision 12): server.ts
// keeps the chores, and asks these what to answer.

import type { Change, Chore, NewChore } from './src/contract.ts'
import { PRIORITIES, type Priority } from './src/priorities.ts'

export const STARTING_CHORES: readonly Chore[] = [
  { id: 'plants', title: 'Water the plants', done: true, priority: 'normal' },
  { id: 'bins', title: 'Take the bins out', done: false, priority: 'high' },
  { id: 'laundry', title: 'Do the laundry', done: true, priority: 'normal' },
  { id: 'bathroom', title: 'Clean the bathroom', done: false, priority: 'normal' },
  { id: 'groceries', title: 'Buy groceries', done: false, priority: 'low' },
]

/** The chores after a change, each in its place. */
export function changeChore(chores: readonly Chore[], { choreId, done }: Change): readonly Chore[] {
  return chores.map((chore) => (chore.id === choreId ? { ...chore, done } : chore))
}

/** The chores with a new one at the end, not done yet. No other chore has its `id`. */
export function addChore(chores: readonly Chore[], { title, priority }: NewChore, id: string): readonly Chore[] {
  return [...chores, { id, title, done: false, priority }]
}

/** What a request asks for, or the error to answer with. */
export type Read<T> = { ok: true; asked: T } | { ok: false; status: 400 | 415; error: string }

/** What a POST to /api/chores/toggle asks for, from its Content-Type and its body: what a row sends. */
export function readChange(chores: readonly Chore[], contentType: string | null, body: string): Read<Change> {
  const read = readJson(contentType, body)
  if (!read.ok) return read
  const { choreId, done } = read.asked
  const chore = chores.find((known) => known.id === choreId)
  if (chore === undefined) return refuse("choreId must be a chore's id")
  if (typeof done !== 'boolean') return refuse('done must be true or false')
  return { ok: true, asked: { choreId: chore.id, done } }
}

/** What a POST to /api/chores asks for, from its Content-Type and its body: what the form sends. */
export function readNewChore(contentType: string | null, body: string): Read<NewChore> {
  const read = readJson(contentType, body)
  if (!read.ok) return read
  const { title, priority } = read.asked
  if (typeof title !== 'string' || title.trim() === '') return refuse('title must say what needs doing')
  if (!isPriority(priority)) return refuse(`priority must be one of ${Object.keys(PRIORITIES).join(', ')}`)
  return { ok: true, asked: { title: title.trim(), priority } }
}

function isPriority(value: unknown): value is Priority {
  return typeof value === 'string' && Object.hasOwn(PRIORITIES, value)
}

/** The body's fields. Only JSON: a cross-site form or a no-cors fetch can't send it without a preflight. */
function readJson(contentType: string | null, body: string): Read<Record<string, unknown>> {
  if (!/^application\/json\s*(;|$)/i.test(contentType ?? '')) {
    return { ok: false, status: 415, error: 'send JSON with Content-Type: application/json' }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    // Refused below, as any other body that isn't an object
  }
  return typeof parsed === 'object' && parsed !== null ? { ok: true, asked: { ...parsed } } : refuse('the body must be a JSON object')
}

function refuse(error: string): { ok: false; status: 400; error: string } {
  return { ok: false, status: 400, error }
}

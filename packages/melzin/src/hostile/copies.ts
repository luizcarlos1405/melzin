// Copies of a list's items, for a view to be tried with more of them than its story has. A copy is its item
// again, but for what tells an item from the others: its own id, and whatever the view was found to tell its
// items apart by. Those are new ones, as long as the item's, since a view can show them. What's in the item
// and points to it, like a comment's `postId` in its post, points to the copy then, and any other id, like
// the item's `authorId`, stays: another one would point to nothing.
//
// Pure.

import { isPlainObject } from '../plain.ts'
import { emailParts, isAddress } from './texts.ts'

/** The name that a list's items have when they are texts or numbers themselves. */
export const SELF = ''

const NO_KEYS: ReadonlySet<string> = new Set()

/** Names of members that hold an id, an item's own or another's: 'id', '_id', 'optionId', 'slug'. */
const ID = /^_?id$|Id$|ID$|^(?:key|uuid|slug)$/
/** Those that hold an item's own. */
const OWN_ID = /^_?id$|^ID$|^(?:key|uuid|slug)$/

/** Whether a member's name says that it holds an id. */
export function isId(name: string): boolean {
  return ID.test(name)
}

/** How deep a value is looked into: past it, it stays as it is. */
export const MOST_DEEP = 8

/** A day, as data has it: 2026-01-15, with its time or without. */
const DAY = /^\d{4}-\d\d-\d\d(?=T|\s|$)/
const DAY_MS = 86_400_000

/** Gives each copy ids that nothing in the args has, nor another copy: one of these for all that a change of them adds. */
export class NewIds {
  readonly #used = new Set<string>()
  /** The last number that made one, by what it was made from, so the next goes on from there. */
  readonly #last = new Map<string, number>()

  /** `args`: all that's there. `keys`: the names of the members that views tell items apart by, besides ids. */
  constructor(args: unknown, keys: ReadonlySet<string> = NO_KEYS) {
    eachIn(args, (value, { name, isItem }) => {
      if (isItem || OWN_ID.test(name) || keys.has(name)) this.#used.add(String(value))
    })
  }

  /** Another value like this one. Numbers go on by `span`. */
  next(value: string | number, span: number): string | number {
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return value
      // Past 2 ** 53 a number has no whole one right after it: it goes on by those it has
      const step = Math.max(span, Math.ceil(Math.abs(value) * 2 ** -50))
      return this.#unused(String(value), 0, (nth) => value + nth * step)
    }
    // The same place again, or the same picture
    if (isAddress(value)) return this.#unused(value, 1, (nth) => `${value}#${nth}`)
    const day = Date.parse(DAY.exec(value)?.[0] ?? '')
    if (!Number.isNaN(day)) return this.#unused(value, 0, (nth) => new Date(day + nth * DAY_MS).toISOString().slice(0, 10) + value.slice(10))
    // INV-0043 after INV-0042, and Mo2 after Mon: it ends in a number, in as many characters while there's room
    const [own, rest] = emailParts(value)
    const digits = /\d{0,15}$/.exec(own)![0]
    const letters = Array.from(own)
    const stem = own.slice(0, own.length - digits.length)
    return this.#unused(`${stem} ${letters.length}`, digits === '' ? 1 : Number(digits), (nth) => {
      const number = String(nth)
      return letters.slice(0, Math.max(0, letters.length - number.length)).join('') + number + rest
    })
  }

  /** What `make` makes of the first number past `from`, and past the last one that made one of these, that isn't there yet. */
  #unused<Value extends string | number>(these: string, from: number, make: (nth: number) => Value): Value {
    for (let nth = Math.max(from, this.#last.get(these) ?? 0) + 1; ; nth++) {
      const value = make(nth)
      if (this.#used.has(String(value))) continue
      this.#used.add(String(value))
      this.#last.set(these, nth)
      return value
    }
  }
}

/**
 * A list of this many items: its first ones, or its own and then copies of them, one after the other.
 * `keys`: the names of the members a view tells the items apart by, wherever they are in an item. `around`: what
 * the list is in, which an item that leads back to it shares with its copies.
 */
export function itemsOf(list: readonly unknown[], count: number, keys: ReadonlySet<string> = NO_KEYS, ids: NewIds = new NewIds(list, keys), around: readonly object[] = []): unknown[] {
  if (count <= list.length || list.length === 0) return list.slice(0, count)
  const spans = spansIn(list)
  const shared = new Set<unknown>([...around, list, ...list])
  const copy = (index: number) => copyOf(list[index % list.length], keys, (value, name) => ids.next(value, spans.get(name) ?? 1), shared)
  return [...list, ...Array.from({ length: count - list.length }, (_, index) => copy(list.length + index))]
}

function copyOf(item: unknown, keys: ReadonlySet<string>, another: (value: string | number, name: string) => string | number, shared: ReadonlySet<unknown>): unknown {
  // A list of texts, like tags: each is its own id. One of numbers can have the same twice
  if (typeof item === 'string' || (typeof item === 'number' && keys.has(SELF))) return another(item, SELF)
  if (item === null || typeof item !== 'object') return item
  // What the copy has of its own, by what the item has
  const own = new Map<string | number, string | number>()
  const isOwn = (name: string, depth: number) => keys.has(name) || (depth === 1 && OWN_ID.test(name))
  const find = (value: string | number, { name, depth }: Place) => {
    if (isOwn(name, depth) && !own.has(value)) own.set(value, another(value, name))
  }
  eachIn(item, find, shared)

  // One that leads back to itself has a copy that does
  const copies = new Map<object, unknown>()
  const copy = (value: unknown, name: string, depth: number): unknown => {
    // Another's id can be the same number by chance, and is as good as it is
    if (typeof value === 'string' || typeof value === 'number') return isOwn(name, depth) || (isId(name) && typeof value === 'string') ? (own.get(value) ?? value) : value
    if (value === null || typeof value !== 'object' || depth > MOST_DEEP || (value !== item && shared.has(value))) return value
    if (copies.has(value)) return copies.get(value)
    if (Array.isArray(value)) {
      const items: unknown[] = []
      copies.set(value, items)
      for (const each of value) items.push(copy(each, name, depth + 1))
      return items
    }
    if (!isPlainObject(value)) return value
    const members: Record<string, unknown> = {}
    copies.set(value, members)
    for (const [member, each] of Object.entries(value)) members[member] = copy(each, member, depth + 1)
    return members
  }
  return copy(item, SELF, 0)
}

/** How far apart the numbers under each name in a list are, from the least to past the most: so the copies' go on from them, 4, 5 and 6 after 1, 2 and 3. */
function spansIn(list: readonly unknown[]): Map<string, number> {
  const ends = new Map<string, [least: number, most: number]>()
  eachIn(list, (value, { name }) => {
    if (typeof value !== 'number') return
    const [least, most] = ends.get(name) ?? [value, value]
    ends.set(name, [Math.min(least, value), Math.max(most, value)])
  })
  return new Map([...ends].map(([name, [least, most]]) => [name, Math.floor(most - least) + 1]))
}

/** Where a text or a number is in a value. */
interface Place {
  /** The name of the member it's under, which a list's items have too: SELF outside any. */
  name: string
  /** How many lists and objects it's in. */
  depth: number
  /** It's an item of a list, itself. */
  isItem: boolean
}

/** Looks at the texts and numbers in a value, at any depth, those in one object once. What's `shared` isn't looked into. */
function eachIn(from: unknown, look: (value: string | number, place: Place) => void, shared: ReadonlySet<unknown> = new Set()): void {
  const seen = new Set<object>()
  const walk = (value: unknown, name: string, depth: number, isItem: boolean): void => {
    if (typeof value === 'string' || typeof value === 'number') return look(value, { name, depth, isItem })
    if (value === null || typeof value !== 'object' || depth > MOST_DEEP || seen.has(value) || (value !== from && shared.has(value))) return
    seen.add(value)
    if (Array.isArray(value)) for (const each of value) walk(each, name, depth + 1, true)
    else if (isPlainObject(value)) for (const [member, each] of Object.entries(value)) walk(each, member, depth + 1, false)
  }
  walk(from, SELF, 0, false)
}

/**
 * The names of the members of a list's items that hold this key, at any depth: what the view tells them
 * apart by, for a copy to have its own. A key can be made of several: `${group.name}-${row.name}`.
 */
export function namesOfKey(list: readonly unknown[], key: string): Set<string> {
  const exact = new Set<string>()
  const partly = new Set<string>()
  eachIn(list, (value, { name }) => {
    if (String(value) === key) exact.add(name)
    else if (String(value) !== '' && key.includes(String(value))) partly.add(name)
  })
  return exact.size > 0 ? exact : partly
}

// Copies of a list's items, for a view to be tried with more of them than its story has. A copy is its item
// again, but for what tells an item from the others: its own id, and whatever the view was found to tell its
// items apart by, a Date too. Those are new ones, as long as the item's, since a view can show them. What's in
// the item and points to it, like a comment's `postId` in its post, points to the copy then, and any other id,
// like the item's `authorId`, stays: another one would point to nothing.
//
// Pure.

import { anotherText, dayAfter, isAddress, isId, isOwnId } from '../canvas/core/another.ts'
import { isPlainObject, isValidDate } from '../plain.ts'
import { emailParts } from './texts.ts'

/** The name that a list's items have when they are texts, numbers or Dates themselves. */
export const SELF = ''

const NO_KEYS: ReadonlySet<string> = new Set()

/** What can tell an item from another. */
type Telling = string | number | Date

const isTelling = (value: unknown): value is Telling => typeof value === 'string' || typeof value === 'number' || isValidDate(value)

const textOf = (value: Telling) => (typeof value === 'object' ? value.toISOString() : String(value))

/** What a value is told from others by: a Date by its instant, as each is an object of its own. */
const keyOf = (value: Telling) => (typeof value === 'object' ? `Date ${textOf(value)}` : value)

/** How deep a value is looked into: past it, it stays as it is. */
export const MOST_DEEP = 8

/** Gives each copy ids that nothing in the args has, nor another copy: one of these for all that a change of them adds. */
export class NewIds {
  readonly #used = new Set<string>()
  /** The last number that made one, by what it was made from, so the next goes on from there. */
  readonly #last = new Map<string, number>()
  /** Those made, by what each was made from, and for which copy of it. */
  readonly #made = new Map<string, Telling>()
  readonly isRead: boolean

  /**
   * `args`: all that's there. `keys`: the names of the members that views tell items apart by, besides ids. `isRead`: for
   * someone who reads the copies, whose texts then say so, like "Pizza 2", rather than be as long as their items'. All that
   * tells items apart is known then (tries.ts).
   */
  constructor(args: unknown, keys: ReadonlySet<string> = NO_KEYS, isRead = false) {
    this.isRead = isRead
    eachIn(args, (value, { name, isItem }) => {
      // A number says what it's of, and one that isn't there to tell anything apart can be the same
      if (typeof value !== 'number' || isItem || isOwnId(name) || keys.has(name)) this.#used.add(textOf(value))
    })
  }

  /**
   * Another value like this one, for a list's copy of it: `copy` says which, and lists that say the same have the same, as
   * an option and its result, by its `optionId`. Numbers go on by `span`, and Dates by a day.
   */
  next(value: Telling, span: number, copy: string): Telling {
    const key = `${copy} ${typeof value} ${keyOf(value)}`
    const made = this.#made.get(key) ?? this.#another(value, span)
    this.#made.set(key, made)
    return made
  }

  #another(value: Telling, span: number): Telling {
    if (typeof value === 'object') {
      const instant = textOf(value)
      return dayAfter(instant, 0) === undefined ? value : new Date(this.#unused(instant, 0, (nth) => dayAfter(instant, nth)!))
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return value
      // Past 2 ** 53 a number has no whole one right after it: it goes on by those it has
      const step = Math.max(span, Math.ceil(Math.abs(value) * 2 ** -50))
      return this.#unused(`${value} ${step}`, 0, (nth) => value + nth * step)
    }
    if (this.isRead) {
      const another = anotherText(value, (text) => this.#used.has(text))
      this.#used.add(another)
      return another
    }
    // The same place again, or the same picture
    if (isAddress(value)) return this.#unused(value, 1, (nth) => `${value}#${nth}`)
    if (dayAfter(value, 0) !== undefined) return this.#unused(value, 0, (nth) => dayAfter(value, nth)!)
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
  // The items of a list in another's are copied with theirs too, which are others
  const level = around.filter(Array.isArray).length
  const times = new Map<string | number, number>()
  const another = (value: Telling, name: string) => {
    const nth = (times.get(keyOf(value)) ?? 0) + 1
    times.set(keyOf(value), nth)
    return ids.next(value, spans.get(name) ?? 1, `${level} ${nth}`)
  }
  const copy = (index: number) => {
    const item = list[index % list.length]
    // In a list of texts, like tags, each is its own id, unless `keys` is all there is to know. One of numbers can have the same twice
    if (isTelling(item)) return keys.has(SELF) || (typeof item === 'string' && !ids.isRead) ? another(item, SELF) : item
    return copyOf(item, keys, another, shared)
  }
  return [...list, ...Array.from({ length: count - list.length }, (_, index) => copy(list.length + index))]
}

function copyOf(item: unknown, keys: ReadonlySet<string>, another: (value: Telling, name: string) => Telling, shared: ReadonlySet<unknown>): unknown {
  if (item === null || typeof item !== 'object') return item
  // What the copy has of its own, by what the item has
  const own = new Map<string | number, Telling>()
  const isOwn = (name: string, path: string) => keys.has(name) || keys.has(path) || (path === `.${name}` && isOwnId(name))
  const find = (value: Telling, { name, path }: Place) => {
    if (isOwn(name, path) && !own.has(keyOf(value))) own.set(keyOf(value), another(value, name))
  }
  eachIn(item, find, shared)

  // One that leads back to itself has a copy that does
  const copies = new Map<object, unknown>()
  const copy = (value: unknown, name: string, path: string, depth: number): unknown => {
    // Another's id can be the same number by chance, and is as good as it is
    if (isTelling(value)) return isOwn(name, path) || (isId(name) && typeof value === 'string') ? (own.get(keyOf(value)) ?? value) : value
    if (value === null || typeof value !== 'object' || depth > MOST_DEEP || (value !== item && shared.has(value))) return value
    if (copies.has(value)) return copies.get(value)
    if (Array.isArray(value)) {
      const items: unknown[] = []
      copies.set(value, items)
      for (const each of value) items.push(copy(each, name, `${path}[]`, depth + 1))
      return items
    }
    if (!isPlainObject(value)) return value
    const members: Record<string, unknown> = {}
    copies.set(value, members)
    for (const [member, each] of Object.entries(value)) members[member] = copy(each, member, `${path}.${member}`, depth + 1)
    return members
  }
  return copy(item, SELF, '', 0)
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

/** Where a text, a number or a Date is in a value. */
interface Place {
  /** The name of the member it's under, which a list's items have too: SELF outside any. */
  name: string
  /** The way to it from where it's looked for: '.item.id', '.lines[].id'. */
  path: string
  /** It's an item of a list, itself. */
  isItem: boolean
}

/** Looks at the texts, numbers and Dates in a value, at any depth, those in one object once. What's `shared` isn't looked into. */
function eachIn(from: unknown, look: (value: Telling, place: Place) => void, shared: ReadonlySet<unknown> = new Set()): void {
  const seen = new Set<object>()
  const walk = (value: unknown, name: string, path: string, depth: number, isItem: boolean): void => {
    if (isTelling(value)) return look(value, { name, path, isItem })
    if (value === null || typeof value !== 'object' || depth > MOST_DEEP || seen.has(value) || (value !== from && shared.has(value))) return
    seen.add(value)
    if (Array.isArray(value)) for (const each of value) walk(each, name, `${path}[]`, depth + 1, true)
    else if (isPlainObject(value)) for (const [member, each] of Object.entries(value)) walk(each, member, `${path}.${member}`, depth + 1, false)
  }
  walk(from, SELF, '', 0, false)
}

/**
 * The names of the members of a list's items that hold this key, at any depth: what the view tells them
 * apart by, for a copy to have its own. A key can be made of several: `${group.name}-${row.name}`. A Date is
 * one as it is, or by its getTime() or its ISO text.
 */
export function namesOfKey(list: readonly unknown[], key: string): Set<string> {
  const exact = new Set<string>()
  const partly = new Set<string>()
  eachIn(list, (value, { name }) => {
    const texts = typeof value === 'object' ? [String(value), String(value.getTime()), textOf(value)] : [String(value)]
    if (texts.includes(key)) exact.add(name)
    else if (texts.some((text) => text !== '' && key.includes(text))) partly.add(name)
  })
  return exact.size > 0 ? exact : partly
}

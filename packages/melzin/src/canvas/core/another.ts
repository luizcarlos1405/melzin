// What a new item of a list has of its own (#16). The panel adds one like the last, and tries a view with many:
// two with the same key are an error in the view, and whoever reads the list tells its items apart by their
// names. So a new one has an id and a name of its own, and its own of what the view keys the list by, as its
// frame says it. The rest stays as it is: a state, a tag or another's id can be what the view looks
// something up by, which only knows the ones there are. For the same reason, what a type names a few values
// for only becomes another of those, and an id of what's in another list, like the product of a cart's line,
// another that's there.
//
// A path here goes from an item to what's in it: 'id', 'item.id', 'lines[].id', and '' for the item itself.

import { isDate, isObject, type Json } from './json.ts'
import { isLiteral, membersOf, ownShape, UNKNOWN, type ArgShape, type Literal } from './shapes.ts'

/** What a view tells the items of a list apart by, as its frame says it: what the key of one of its {#each} blocks reads. */
export interface ListKey {
  /** The list, by the name that the view reads it by: 'options', of `poll.options` too. */
  list?: string
  /** The paths from an item to what the key reads: several, for one made of them, and none for a block with no key. */
  by: readonly string[]
}

/** The most keys that are read, and paths in each. */
const MOST_KEYS = 200

/** What a frame says its view keys its lists by. */
export function keysSaid(value: unknown): ListKey[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, MOST_KEYS).flatMap((key: unknown): ListKey[] => {
    if (!isObject(key) || !Array.isArray(key.by)) return []
    const by = key.by.slice(0, MOST_KEYS).filter((path): path is string => typeof path === 'string')
    return [{ ...(typeof key.list === 'string' ? { list: key.list } : {}), by }]
  })
}

/** Whether a member's name says that it holds an id, an item's own or another's: 'id', '_id', 'optionId', 'slug'. */
export function isId(name: string): boolean {
  return /^_?id$|Id$|ID$|^(?:key|uuid|slug)$/.test(name)
}

/** Whether it holds an item's own. */
export function isOwnId(name: string): boolean {
  return /^_?id$|^ID$|^(?:key|uuid|slug)$/.test(name)
}

/** Whether a list's name says that it's of ids: 'ids', 'selectedIds'. */
export function areIds(name: string): boolean {
  return /s$/i.test(name) && isId(name.slice(0, -1))
}

/** A list among a story's args. */
export interface List {
  items: readonly Json[]
  /** What each item can be, by its type. */
  of: ArgShape
  /** What it's called where it is: 'options'. None for a list in another. */
  name?: string | undefined
  /** All of the story's args: what its ids point to is in another list, and a view can show two in one. */
  among?: Readonly<Record<string, Json>>
}

/** What tells a list's items apart. */
export interface Telling {
  /** The paths to what a new item has another of, any that isn't there: another id, name, number or day. */
  own: ReadonlySet<string>
  /** The keys made only of what there are a few values for, like the days of a week, which its type names, or the ids of another list: a new item has one that no other has, while there is one. */
  few: readonly FewKey[]
  /** The paths to what's in another list, by its id there, when no two of the items point to the same. */
  points: readonly string[]
}

interface FewKey {
  by: readonly string[]
  /** Whether the view keys the list by it, so there can't be two items with one. */
  isKey: boolean
}

/** What a new item of a list has of its own: an id and a name, if the items have them, and what the view keys them by. */
export function tellingOf(list: List, keys: readonly ListKey[], places: Places = placesIn(list)): Telling {
  const { items, name } = list
  const isOpen = (path: string) => places.get(path)?.few === null
  const own = new Set([...places.keys()].filter((path) => isOpen(path) && isOwn(path, places.get(path)!.values)))
  const isTold = (by: readonly string[]) => by.some((path) => own.has(path))

  // The keys of the lists with this name, but for another list's with the same. With none, the view was given the list by
  // another name, or makes another out of it, so any key that all of its items have can be its
  const endOf = (path: string) => endsOf(path).find((end) => places.has(end))
  const named = keys.filter(({ list, by }) => list !== undefined && list === name && (by.length === 0 || by.some((path) => endOf(path) !== undefined)))
  const canBe = named.length > 0 ? named : keys.filter(({ by }) => by.every((path) => endOf(path) !== undefined))
  // A key that two of the items have the same of isn't theirs
  const theirs = canBe.map(({ by }) => by.flatMap((path) => endOf(path) ?? [])).filter((by) => by.length > 0 && isDistinct(items.map((item) => keyOf(item, by))))

  // One part of a key makes it another. The view may key another list by the rest, so only a list's own need theirs
  const isKnown = theirs.some(isTold)
  for (const by of isKnown && named.length === 0 ? [] : theirs) {
    const open = by.filter(isOpen)
    // Another's id may point to nothing
    const part = open.find((path) => !isId(lastName(path))) ?? open[0]
    if (!isTold(by) && part !== undefined) own.add(part)
  }

  const isFew = (path: string) => places.get(path)?.few?.length !== undefined
  const points = [...places].flatMap(([path, place]) => (place.points === true && !path.includes('[]') && place.values.length === items.length && isDistinct(place.values) ? [path] : []))
  const ids = [...places.keys()].filter((path) => isOwnId(path) && isFew(path)).map((path) => ({ by: [path], isKey: true }))
  // No two rows picked are the same one, whether the view keys them by it or not
  const self = isFew('') ? [{ by: [''], isKey: theirs.some(([first]) => first === '') || points.includes('') }] : []
  // One that may be another list's key doesn't end this one, unless it points to what's in a third, which no two of these do
  const isKey = (by: readonly string[]) => named.length > 0 || by.some((path) => points.includes(path))
  const others = named.length === 0 && theirs.some(isTold) ? [] : theirs.filter((by) => !by.some(isOpen)).map((by) => ({ by, isKey: isKey(by) }))
  return { own, few: [...ids, ...self, ...others], points }
}

/** Whether what a path leads to is an item's own: an id, or a name that no two of them share. */
function isOwn(path: string, values: readonly Json[]): boolean {
  // What its own lists hold has ids too, which a view can show in one list, unless two of the items have the same thing
  if (path.includes('[]')) return isOwnId(path.slice(path.lastIndexOf('[].') + '[].'.length)) && isDistinct(values)
  return isOwnId(path) || (!path.includes('.') && values.every(isName) && isDistinct(values))
}

/**
 * The items to add to a list, one after the other, each like the one before but for what tells them apart. They
 * end once the view keys the list by what there are a few values for, and there's an item for each.
 */
export function* newItems(list: List, keys: readonly ListKey[]): Generator<Json, void> {
  const places = placesIn(list)
  const { own, few } = tellingOf(list, keys, places)
  const taken = takenIn(list.among ?? {})
  const others = new Map([...own].map((path) => [path, othersLike(places.get(path)!.values, path, taken)]))
  const there = few.map(({ by }) => new Set(list.items.map((item) => keyOf(item, by))))
  for (let last = list.items.at(-1); last !== undefined; ) {
    let item = changedIn(last, (value, path) => others.get(path)?.(value) ?? value)
    for (const [index, { by, isKey }] of few.entries()) {
      const free = withFreeKey(item, by, there[index]!, places)
      if (free === undefined && isKey) return
      item = free ?? item
      there[index]!.add(keyOf(item, by))
    }
    yield item
    last = item
  }
}

/** An item with a key that isn't there yet, by another value of one of its parts; undefined when they all are. */
function withFreeKey(item: Json, by: readonly string[], there: ReadonlySet<string>, places: Places): Json | undefined {
  if (!there.has(keyOf(item, by))) return item
  for (const part of by) {
    for (const one of places.get(part)?.few ?? []) {
      const other = changedIn(item, (value, path) => (path === part ? one : value))
      if (!there.has(keyOf(other, by))) return other
    }
  }
  return undefined
}

/** What's at each path in a list's items. */
type Places = ReadonlyMap<string, Place>

interface Place {
  /** What each item has there: a text, a number, true or false, a Date or null. */
  values: Json[]
  /** The few values that there are for it: those its type names, none when it says what kind of object it's in, or the ids of the list it points to; null for any. */
  few: readonly Literal[] | null
  /** It points to what's in another list. */
  points?: true
}

function placesIn({ items, of, name, among }: List): Places {
  const places = new Map<string, Place>()
  const walk = (value: Json, shape: ArgShape, path: string, tells = false): void => {
    const own = ownShape(value, shape)
    if (Array.isArray(value)) {
      for (const each of value) walk(each as Json, own.is === 'list' ? own.of : UNKNOWN, `${path}[]`)
    } else if (isObject(value)) {
      for (const { name, field, value: each, tells } of membersOf(value, shape)) if (each !== undefined) walk(each, field.shape, joined(path, name), tells)
    } else {
      const few = tells ? [] : own.is === 'choice' ? own.of : typeof value === 'boolean' ? [true, false] : null
      const place = places.get(path)
      if (place === undefined) places.set(path, { values: [value], few })
      else {
        place.values.push(value)
        // By the last item, which a new one is like: in a union, another can have any there
        place.few = few
      }
    }
  }
  for (const item of items) walk(item, of, '')
  for (const [path, place] of places) {
    if (place.few !== null || among === undefined || !canPoint(path, name, place.values)) continue
    const ids = idsWith(place.values, among)
    if (ids !== undefined) places.set(path, { ...place, few: ids, points: true })
  }
  return places
}

/** Whether what's there can be another's id: by its name, or when it's an item itself, like each of `selected`, for a text whatever the list's is. */
function canPoint(path: string, name: string | undefined, values: readonly Json[]): boolean {
  if (path === '') return areIds(name ?? '') || values.every((value) => typeof value === 'string')
  return isId(lastName(path)) && !isOwnId(lastName(path))
}

/** The ids of the list that has all of these, in the args, and the most others: what they point to. Undefined when there's none. */
function idsWith(values: readonly Json[], among: Json): readonly Literal[] | undefined {
  let found: readonly Literal[] | undefined
  const walk = (value: Json): void => {
    if (value === null || typeof value !== 'object') return
    if (Array.isArray(value)) {
      const items = value.filter(isObject)
      for (const name of new Set(items.flatMap((item) => Object.keys(item).filter(isOwnId)))) {
        const ids = [...new Set(items.map((item) => item[name]).filter(isLiteral))]
        if (ids.length > (found?.length ?? 0) && values.every((each) => isLiteral(each) && ids.includes(each))) found = ids
      }
    }
    for (const each of Object.values(value)) walk(each as Json)
  }
  walk(among)
  return found
}

/** What's in the args that a new value is none of: every text and Date, and the numbers that are ids. */
function takenIn(among: Json): ReadonlySet<string> {
  const taken = new Set<string>()
  const walk = (value: Json, name: string): void => {
    if (Array.isArray(value)) for (const each of value) walk(each as Json, name)
    else if (isObject(value)) for (const [member, each] of Object.entries(value)) walk(each, member)
    else if (typeof value !== 'number' || isOwnId(name)) taken.add(textOf(value))
  }
  walk(among, '')
  return taken
}

/** An item with its texts, numbers and the like changed, each by the path to it. */
function changedIn(value: Json, change: (value: Json, path: string) => Json, path = ''): Json {
  if (Array.isArray(value)) return value.map((each) => changedIn(each as Json, change, `${path}[]`))
  if (!isObject(value)) return change(value, path)
  return Object.fromEntries(Object.entries(value).map(([name, each]) => [name, changedIn(each, change, joined(path, name))]))
}

/** What an item has at a path, but for what's in a list of its own. */
export function valueIn(item: Json, path: string): Json | undefined {
  return path === '' ? item : path.split('.').reduce<Json | undefined>((value, name) => (isObject(value) ? value[name] : undefined), item)
}

/** What a key reads of an item, as a text. */
function keyOf(item: Json, by: readonly string[]): string {
  return JSON.stringify(by.map((path) => valueIn(item, path)))
}

const joined = (path: string, name: string) => (path === '' ? name : `${path}.${name}`)
const lastName = (path: string) => path.slice(path.lastIndexOf('.') + 1)

/** A path, and what's left of it further in: 'person.email' and 'email', for a list of people that the view makes rows of. */
function endsOf(path: string): string[] {
  const names = path.split('.')
  return names.map((_, index) => names.slice(index).join('.'))
}

function isDistinct(values: readonly Json[]): boolean {
  return new Set(values.map(textOf)).size === values.length
}

const textOf = (value: Json) => JSON.stringify(value)

/** Makes values like one that's at a path, each another than those there, those made and those taken elsewhere, which a number only is as an id. */
function othersLike(values: readonly Json[], path: string, taken: ReadonlySet<string>): (value: Json) => Json {
  const there = new Set(values.map(textOf))
  const isThere = (value: Json) => there.has(textOf(value)) || ((typeof value !== 'number' || isOwnId(lastName(path))) && taken.has(textOf(value)))
  const [most = 0, next = most - 1] = [...new Set(values)].filter((each) => typeof each === 'number').sort((a, b) => b - a)
  let last = most
  const another = (value: Json): Json => {
    if (typeof value === 'number') {
      // As far past the most as that is past the next: 75 after 10, 25 and 50
      do {
        last += most - next
      } while (isThere(last))
      return last
    }
    if (isDate(value)) return { $date: anotherText(value.$date, (text) => isThere({ $date: text })) }
    return typeof value === 'string' ? anotherText(value, isThere) : value
  }
  return (value) => {
    const made = another(value)
    there.add(textOf(made))
    return made
  }
}

/** Words that start with a capital, and a number at their end at most: Sushi, Step 3, INV-0042. Not a code (USD), nor a word as code writes one (FreePlan). */
const NAME = /^(?=.*(?:[\p{Ll}\p{Lo}]|\d$))(?!\S*\p{Ll}\p{Lu}\S*$)[\p{Lu}\p{Lo}][\p{L}\p{M}\s'’.,&()!?:–—-]*\d*$/u

/** Whether a value reads as what something is called, or as its day. */
export function isName(value: Json): boolean {
  return typeof value === 'string' ? NAME.test(value) || dayAfter(value, 0) !== undefined : isDate(value)
}

/** A text like one, that isn't there: `Sushi 2` after `Sushi`, `INV-0043` after `INV-0042`, the next day or month, `ana2@example.com`, and an address that leads to the same place. */
export function anotherText(text: string, isThere: (text: string) => boolean): string {
  const [, stem = '', number = '', domain = ''] = /^(.*?)(\d*)(@[^\s@]+\.[^\s@]+)?$/s.exec(text) ?? []
  const joint = stem === '' || number !== '' || domain !== '' ? '' : isAddress(text) ? '#' : ' '
  for (let next = 1; ; next++) {
    const another = dayAfter(text, next) ?? `${stem}${joint}${String(Number(number || 1) + next).padStart(number.length, '0')}${domain}`
    if (!isThere(another)) return another
  }
}

/** Where a link or a picture leads: https://example.com/a.png, /polls on this site, ./ana.png or data: itself. */
const ADDRESS = /^(?:(?:[a-z][\w+.-]*:\/\/|(?:data|blob):|\.{0,2}\/)\S*|\S+\.(?:avif|gif|jpe?g|png|svg|webp))$/i

/** Whether a text is an address, which leads somewhere rather than being read. */
export function isAddress(text: string): boolean {
  return ADDRESS.test(text)
}

const A_DAY = 24 * 60 * 60 * 1000

/** The day so many after one, as data has it: 2026-01-15, with its time or without, or its month alone, 2026-01. Undefined for a text that says none. */
export function dayAfter(text: string, by: number): string | undefined {
  const [, day = '', time = ''] = /^(\d{4}-\d\d(?:-\d\d)?)([T\s].*)?$/.exec(text) ?? []
  const start = Date.parse(day)
  return Number.isNaN(start) ? undefined : `${new Date(start + by * A_DAY).toISOString().slice(0, day.length)}${time}`
}

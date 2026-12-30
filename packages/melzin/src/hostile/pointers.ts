// What an app's data changes too when a list has fewer items. A view is often told of one of them by another
// arg: the open tab by `active: 'members'`, the step by `current: 2`, a card's column by its `columnId`. An app
// that sends fewer items doesn't point to one that isn't there, so a view that breaks with fewer is tried
// again with the rest pointing at what's left, and only one that breaks then too can't hold them.
//
// Nothing says what points to an item. A text that's the same as a member of one that goes is taken to, and so
// is a small whole number, which can be an item's place, or how many there are. That can be wrong, and does no
// harm then: it can only make the check say nothing. Someone who tries a view with fewer items by hand sees
// what changes with them, so there only what surely points to one does (sureOf).
//
// Pure.

import type { Shape } from '../analyzer/shape.ts'
import { areIds, isId, isName, isOwnId } from '../canvas/core/another.ts'
import { isInside, isSamePath, pathText, type Change, type Path } from './change.ts'
import { SELF } from './copies.ts'
import { limitAt, type Limits } from './limits.ts'
import { isList, isObject, type Outline } from './outline.ts'
import type { Place } from './places.ts'

/** What a pointer can be instead: another value, or 'nothing' when no item is left to point to. */
type Instead = { is: string | number } | 'nothing'

/** The changes that go with these lists having this many items, each way that the rest can point at what's left: none when nothing seems to point to what goes. */
export function pointing(places: readonly Place[], lists: readonly Path[], items: number): Change[][] {
  const listOf = (at: Path) => lists.find((list) => list.every((step, index) => at[index] === step))
  const own = places.flatMap(({ at, value }) => (isList(value) && listOf(at)?.length === at.length ? [value] : []))
  const left = whatIsLeft(own, items)
  const count = Math.max(0, ...own.map((list) => list.length))
  // Of a list's own numbers, like votes or a graph's links, those that all can be places are taken to be
  const notPlaces = new Set(places.flatMap(({ at, value }) => (typeof value === 'number' && isInList(at) && !isWithin(value, 0, count) ? [pathText(at)] : [])))

  /** What a value can be instead, the likeliest first: none when it doesn't seem to point to an item that goes. */
  const insteadOf = ({ at, value, field }: Place): Instead[] => {
    if (typeof value !== 'string' && typeof value !== 'number') return []
    const known = typeof value === 'string' || saysId(at) ? left.get(value) : undefined
    const list = listOf(at)
    if (list !== undefined) {
      // In an item that stays, like a step that says the next, it can only stop pointing: a view that follows one to itself never ends
      const isInOneThatStays = (at[list.length] as number) < items
      return isInOneThatStays && known !== undefined && (field?.optional === true || field?.null === true) ? ['nothing'] : []
    }
    const canBePlace = typeof value === 'number' && value > 0 && isWithin(value, items, count) && !notPlaces.has(pathText(at))
    return [...(known === undefined ? [] : [known]), ...(canBePlace ? [items === 0 ? ('nothing' as const) : { is: items - 1 }, { is: items }] : [])]
  }
  const pointers = places.map((place) => ({ place, instead: insteadOf(place), alone: listOf(place.at) !== undefined })).filter(({ instead }) => instead.length > 0)
  const ways = Math.max(0, ...pointers.map(({ instead }) => instead.length))
  return distinct(Array.from({ length: ways }, (_, way) => distinct(pointers.flatMap(({ place, instead, alone }) => moved(place, instead[way] ?? instead.at(-1)!, alone)))))
}

const isInList = (at: Path) => at.some((step) => typeof step === 'number')

/** Whether a number is an id where it is, by the name of what it's in: `authorId`, or a list called `selectedIds`. */
function saysId(at: Path): boolean {
  const name = at.at(-1)
  return typeof name === 'string' ? isId(name) : areIds(String(at.at(-2)))
}

const isWithin = (value: number, least: number, most: number) => Number.isInteger(value) && value >= least && value <= most

/** For the values that tell an item that goes from those that stay: the first of these has the same member, or 'nothing' is left. */
function whatIsLeft(lists: readonly (readonly Outline[])[], items: number): Map<string | number, Instead> {
  const left = new Map<string | number, Instead>()
  for (const list of lists) {
    const stay = list.slice(0, items)
    for (const item of list.slice(items)) {
      for (const [name, value] of isObject(item) ? Object.entries(item) : [[SELF, item] as const]) {
        const isName = (typeof value === 'string' && value !== '') || (typeof value === 'number' && isId(name))
        const member = (each: Outline) => (isObject(each) ? each[name] : each)
        if (!isName || left.has(value) || stay.some((each) => member(each) === value)) continue
        const first = stay.length === 0 ? undefined : member(stay[0]!)
        left.set(value, typeof first === 'string' || typeof first === 'number' ? { is: first } : 'nothing')
      }
    }
  }
  return left
}

/** The changes that make a pointer point there. In a list, every item's does. `alone`: only this one, as the other items are what's pointed to. */
function moved({ at, value, field }: Place, instead: Instead, alone: boolean): Change[] {
  const everywhere = (path: Path) => (alone ? path : path.map((step) => (typeof step === 'number' ? null : step)))
  const path = everywhere(at)
  const inList = at.findLastIndex((step) => typeof step === 'number')
  if (instead !== 'nothing') {
    // A list of pointers, like the rows selected, has the one
    const isItem = inList === at.length - 1
    return [...(isItem ? [{ at: path.slice(0, -1), items: 1 }] : []), { at: path, is: instead.is }]
  }
  // What's of an item that isn't there isn't there either, like a card with no column
  if (inList >= 0 && !alone) return [{ at: path.slice(0, inList), items: 0 }]
  if (field?.optional === true) return [{ at: path, without: true }]
  return [{ at: path, is: field?.null === true ? null : typeof value === 'number' ? 0 : '' }]
}

function distinct<Value>(values: readonly Value[]): Value[] {
  return [...new Map(values.map((value) => [JSON.stringify(value), value])).values()]
}

/** A list with fewer items than it had: its first ones. */
export interface Fewer {
  at: Path
  items: number
}

/**
 * The changes that go with these lists having fewer items, for what surely points to one that goes, by its id or by
 * its text: it points to the first that's left, or to nothing, where it can. They're made after those, so one to what's
 * in an item that goes does nothing.
 */
export function sureOf(places: readonly Place[], lists: readonly Fewer[], limits: Limits): Change[] {
  const gone = goneFrom(places, lists)
  return places.flatMap(({ at, value, field }): Change[] => {
    if (limitAt(limits, at) === 'fixed') return []
    if (isList(value)) return pointersLeft(at, value, field?.shape, lists.find((list) => isSamePath(at, list.at)), gone)
    const name = at.at(-1)
    // A text in a list goes with the others there, and an item's own id is what's pointed to
    if (typeof name !== 'string' || (at.length > 1 && isOwnId(name))) return []
    const pointed = typeof value === 'string' || (typeof value === 'number' && saysId(at)) ? gone.get(value) : undefined
    if (pointed === undefined) return []
    const { list, left } = pointed
    // In its own list it may point to itself then, like a step that says the next, and a view that follows it never ends
    if (left !== undefined && canBe(left, field?.shape) && !isInside(at, list.at)) return [{ at, is: left }]
    return field?.optional === true ? [{ at, without: true }] : field?.null === true ? [{ at, is: null }] : []
  })
}

/** What tells each item that goes from the others: its list, and what the first of those left has there, if there's one. */
type Gone = ReadonlyMap<Outline | undefined, { list: Fewer; left: string | number | undefined }>

function goneFrom(places: readonly Place[], lists: readonly Fewer[]): Gone {
  const gone = new Map<Outline | undefined, { list: Fewer; left: string | number | undefined }>()
  for (const list of lists) {
    const items = places.find(({ at }) => isSamePath(at, list.at))?.value
    if (items === undefined || !isList(items)) continue
    const [first] = items
    const names = isObject(first) ? Object.keys(first) : [SELF]
    for (const name of names) {
      const values = items.map((item) => (isObject(item) ? item[name] : item))
      if (!tellsApart(name, values, names.some(isOwnId))) continue
      const left = list.items === 0 ? undefined : (values[0] as string | number)
      for (const value of values.slice(list.items)) if (!gone.has(value)) gone.set(value, { list, left })
    }
  }
  return gone
}

/**
 * Whether what a list's items have under a name surely tells them apart: their id, a list's own texts, or, in items
 * with no id, a text that reads as a code, like 'members'.
 */
function tellsApart(name: string, values: readonly (Outline | undefined)[], haveIds: boolean): boolean {
  if (new Set(values).size < values.length) return false
  if (isOwnId(name)) return values.every((value) => typeof value === 'string' || typeof value === 'number')
  const isCode = (value: Outline | undefined) => typeof value === 'string' && value !== '' && (name === SELF || !isName(value))
  return values.every(isCode) && (name === SELF || (!haveIds && values.length > 1))
}

/** Whether a pointer can be to this item: a type can name the few that there are. */
const canBe = (left: string | number, shape: Shape | undefined) => shape?.is !== 'choice' || shape.of.includes(left)

/**
 * What's left of a list of pointers, like the rows selected: those before the first that goes, or one to the item that's
 * left. All of them, when its type says that it has more.
 */
function pointersLeft(at: Path, pointers: readonly Outline[], shape: Shape | undefined, own: Fewer | undefined, gone: Gone): Change[] {
  const { of, least = 0 } = shape?.is === 'list' ? shape : {}
  const pointed = pointers.slice(0, own?.items).map((pointer) => (typeof pointer === 'string' || (typeof pointer === 'number' && saysId([...at, 0])) ? gone.get(pointer) : undefined))
  const first = pointed.findIndex((each) => each !== undefined)
  if (first === -1) return []
  const { left } = pointed[first]!
  const isLeft = first === 0 && left !== undefined && canBe(left, of)
  const items = isLeft ? 1 : first
  if (items < least) return []
  return [{ at, items }, ...(isLeft ? [{ at: [...at, 0], is: left }] : [])]
}

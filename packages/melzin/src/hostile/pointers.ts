// What an app's data changes too when a list has fewer items. A view is often told of one of them by another
// arg: the open tab by `active: 'members'`, the step by `current: 2`, a card's column by its `columnId`. An app
// that sends fewer items doesn't point to one that isn't there, so a view that breaks with fewer is tried
// again with the rest pointing at what's left, and only one that breaks then too can't hold them.
//
// Nothing says what points to an item. A text that's the same as a member of one that goes is taken to, and so
// is a small whole number, which can be an item's place, or how many there are. That can be wrong, and does no
// harm then: it can only make the check say nothing. Pure.

import { pathText, type Change, type Path } from './change.ts'
import { isId, SELF } from './copies.ts'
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
    const known = typeof value === 'string' || isId(String(at.at(-1))) ? left.get(value) : undefined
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

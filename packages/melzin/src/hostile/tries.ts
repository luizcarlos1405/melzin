// What to try a view with by hand: the hostile states of its story (states.ts) as someone looks at them,
// on the canvas, in every frame of the story. The check tries them to find what breaks, so it changes the
// first of a list's items alone, and what may go with that. Here every item has a long text, and long lists
// of its own; the copies in a long list read as items of their own, and what points to them does; and what a
// state doesn't say it changes stays as it is. A value that a type names isn't one of these: the arg's own
// control picks it.
//
// Pure: a story's outline and its view's types come in, and the changes to its args go out.

import type { ListKey } from '../analyzer/each-keys.ts'
import type { Fields } from '../analyzer/shape.ts'
import { isId, isOwnId, tellingOf, valueIn, type Telling } from '../canvas/core/another.ts'
import { changed, pathText, valueAt, type Change, type Keys, type Path } from './change.ts'
import { SELF } from './copies.ts'
import { limitAt, type Limits } from './limits.ts'
import { isList, isObject, type ArgsOutline, type Outline, type StoryOutline } from './outline.ts'
import { placesIn, type Place } from './places.ts'
import { sureOf } from './pointers.ts'
import { canEmpty, changesOf, dataList, dataText, fewer, isIn, longer, missing, more, oneWord, shownTexts, type DataText, type Trial } from './states.ts'
import { wordOf } from './texts.ts'

/** A state to look at: its name, as a button says it, and what makes it. */
export interface Try {
  /** Which of them it is, whatever its name says. */
  of: 'texts' | 'words' | 'none' | 'one' | 'many' | 'missing'
  label: string
  changes: readonly Change[]
  /** What tells a list's items apart, for its copies to have their own. */
  keys: Keys
}

const NO_KEYS: Keys = new Map()

/**
 * `takes`: the props the view takes, by its types; undefined when they can't be read. `views`: what it keys its lists
 * by. `now`: the args that the page shows, when edits are over the story's, which are what's tried.
 */
export function triesOf(story: StoryOutline, takes: Fields | undefined, views: readonly ListKey[], now: ArgsOutline = story.args): Try[] {
  const { args, limits } = story
  const places = [...placesIn(args, takes)]
  const texts = new Set(shownTexts(places, shownUnedited(story, now), limits).map(({ at }) => pathText(at)))
  const emptied = places.flatMap((place) => dataList(place, limits) ?? []).filter(canEmpty)
  const [none, one] = [0, 1].map((nth) => emptied.flatMap((list) => fewer(list)[nth] ?? [])) as [Trial[], Trial[]]
  const withFewer = (trials: readonly Trial[]) => {
    const changes = trials.flatMap(changesOf)
    return [...changes, ...sureOf(places, changes.filter((change) => 'items' in change), limits)]
  }
  const tries: (Omit<Try, 'keys'> & Partial<Try>)[] = [
    { of: 'texts', label: 'Long texts', changes: inEveryItem(texts, places, limits, longer) },
    { of: 'words', label: 'Long words', changes: inEveryItem(texts, places, limits, oneWord) },
    // The fewest that the stories file says there are stand for none
    { of: 'none', label: none.every(({ declared }) => declared === true) ? 'Fewest items' : 'No items', changes: withFewer(none) },
    { of: 'one', label: 'One item', changes: withFewer(one) },
    { of: 'many', label: 'Many items', ...growing(places, args, limits, views) },
    { of: 'missing', label: 'Nothing optional', changes: missing(places, limits).flatMap(changesOf) },
  ]
  return tries.filter(({ changes }) => changes.length > 0).map((each) => ({ keys: NO_KEYS, ...each }))
}

/**
 * The texts at these paths, in every item of their lists, each as long as its own words make it: so one that's there
 * twice, like a tab and the one that's open, stays the same, and two that differ, like the questions that a list is
 * keyed by, still do. What's also where it can't change stays as it is, and so does what a type names a member by.
 */
function inEveryItem(paths: ReadonlySet<string>, places: readonly Place[], limits: Limits, grown: (text: DataText) => Trial[]): Change[] {
  const still = new Set<unknown>()
  // Of a text at several paths with limits, the least says how long it can be
  const most = new Map<string, number>()
  const texts = places.flatMap((place) => {
    const text = dataText(place, limits)
    if (text === undefined) still.add(place.value)
    else if (text.limit !== undefined) most.set(text.text, Math.min(text.limit.most, most.get(text.text) ?? Infinity))
    if (place.at.length > 1 && place.field !== undefined) still.add(place.at.at(-1))
    return text !== undefined && paths.has(pathText(place.at)) ? [text] : []
  })
  const longer = texts.flatMap(({ at, text }) => {
    const limit = most.get(text)
    return still.has(text) ? [] : grown({ at, text, ...(limit === undefined ? {} : { limit: { most: limit } }) }).map(({ change }) => ({ text, change }))
  })
  const ways = apart(new Map(longer.map(({ text, change }) => [text, change])))
  return longer.flatMap(({ text, change }) => {
    const way = ways.get(text)
    return way === undefined ? [] : [{ ...way, at: change.at }]
  })
}

/**
 * The change to each text, for all of them to differ still. Of long words that begin the same, like those of "How do I
 * pay?" and "How do I leave?", each begins where they don't. One that would be another's all the same has none.
 */
function apart(changes: ReadonlyMap<string, Change>): ReadonlyMap<string, Change> {
  const ways = new Map<string, Change>()
  const made = (text: string, change: Change) => changed({ text }, [{ ...change, at: ['text'] }]).text
  const settle = (texts: readonly string[], change: (text: string) => Change): void => {
    for (const alike of Map.groupBy(texts, (text) => made(text, change(text))).values()) {
      const way = change(alike[0]!)
      const from = 'word' in way ? firstUnlike(alike) : undefined
      if (alike.length === 1) ways.set(alike[0]!, way)
      else if (from !== undefined) settle(alike, (text) => ({ ...changes.get(text)!, from }) as Change)
    }
  }
  settle([...changes.keys()], (text) => changes.get(text)!)
  return ways
}

/** How many letters some texts all begin with, as words; undefined for one alone, and when they're the same however long. */
function firstUnlike(texts: readonly string[]): number | undefined {
  // Two that go on alike for as long as both together are always so
  const length = 2 * Math.max(...texts.map((text) => Array.from(text).length))
  const [first = [], ...others] = texts.map((text) => Array.from(wordOf(text, length)))
  const at = first.findIndex((letter, index) => others.some((other) => other[index] !== letter))
  return at === -1 ? undefined : at
}

/** A list to have this many items, and what tells them apart. */
interface LongList {
  at: Path
  list: readonly Outline[]
  items: number
  telling: Telling
}

/**
 * Every list with more items, each with what tells them apart, as the panel tells it to add one: a view may key them by
 * it, and someone reads it. One that the view keys by what a type names a few values for can't have many, and one that it
 * keys by what's in another list, like a cart's lines by their products, has as many as that one has for them to point to.
 */
function growing(places: readonly Place[], args: ArgsOutline, limits: Limits, views: readonly ListKey[]): Pick<Try, 'changes' | 'keys'> {
  const lists = places.flatMap((place): LongList[] => {
    const { at, value, field } = place
    const longer = dataList(place, limits)
    const [change] = longer === undefined ? [] : more(longer).map((trial) => trial.change)
    if (change === undefined || !('items' in change) || !isList(value)) return []
    const name = at.at(-1)
    // One that wasn't looked into says nothing of them
    const items = value.filter((item) => !isObject(item) || Object.keys(item).length > 0)
    const list = { items, of: field?.shape.is === 'list' ? field.shape.of : ({ is: 'unknown' } as const), name: typeof name === 'string' ? name : undefined, among: args }
    return [{ at, list: value, items: change.items, telling: tellingOf(list, views) }]
  })
  /** With as many items as they can have, when each can have this many that point to what's in another list. */
  const grown = (some: readonly LongList[], roomFor: (long: LongList, path: string) => number) =>
    some.flatMap((long) => {
      const { few, own, points } = long.telling
      const room = (path: string) => (points.includes(path) ? roomFor(long, path) : 0)
      const items = Math.min(long.items, ...few.flatMap(({ by, isKey }) => (isKey ? [Math.max(...by.map(room))] : [])))
      return items <= long.list.length ? [] : [{ ...long, items, own: [...own, ...points.filter((path) => room(path) >= items)] }]
    })
  const [first = [], pointing = []] = [false, true].map((points) => lists.filter(({ telling }) => telling.points.length > 0 === points))
  const longer = grown(first, () => 0)
  const all = [...longer, ...grown(pointing, roomIn(longer))]
  // The keys of the lists at one path, in the items of another, are one list's
  const keys = Map.groupBy(all, ({ at }) => pathText(at))
  return {
    // The innermost first, for the copies of what they're in to have them as long
    changes: all.toSorted((one, other) => other.at.length - one.at.length).map(({ at, items }) => ({ at, items })),
    keys: new Map([...keys].map(([path, each]) => [path, new Set(each.flatMap(({ own }) => own.map((of) => (of === '' ? SELF : `.${of}`))))])),
  }
}

/** Says how many items a list can have for each to point to one of its own in these lists, by the id at a path in it. */
function roomIn(lists: readonly LongList[]): (long: LongList, path: string) => number {
  /** By an id, how many copies there are to be of the item that has it. A list in another's items is copied with them too, so it's told apart. */
  const copies = new Map<string, number>()
  const keyOf = ({ at }: LongList, id: Outline) => JSON.stringify([at.filter((step) => typeof step === 'number').length, id])
  for (const each of lists) {
    for (const [index, item] of each.list.entries()) {
      const ids = isObject(item) ? Object.entries(item).filter(([name]) => isOwnId(name)) : []
      for (const [, id] of ids) copies.set(keyOf(each, id), Math.ceil((each.items - index) / each.list.length) - 1)
    }
  }
  return (long, path) => {
    const rooms = long.list.flatMap((item, index) => {
      const id = valueIn(item, path)
      return id === undefined ? [] : [long.list.length * ((copies.get(keyOf(long, id)) ?? 0) + 1) + index]
    })
    return Math.min(...rooms)
  }
}

/**
 * The text the page would show without edits, as far as it matters here: a text that one changed shows when what
 * it was changed to does, and one that isn't there now, as its item isn't, counts as shown when it reads as one.
 */
function shownUnedited({ args, shown }: StoryOutline, now: ArgsOutline): string {
  if (now === args) return shown
  const texts = [...placesIn(args, undefined)].flatMap(({ at, value }) => {
    if (typeof value !== 'string') return []
    const current = valueAt(now, at)
    const isShown = typeof current === 'string' ? isIn(shown, current) : !isId(String(at.at(-1))) && /^\p{Lu}|\s/u.test(value)
    return isShown ? [value] : []
  })
  return [shown, ...texts].join('\n')
}

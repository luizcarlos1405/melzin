// The hostile states of a story (decision 5): its args changed as real data may change them. Long texts,
// one long word, no items, one item and many, everything that can be missing left out, and each value a
// type names that no story of the file shows.
//
// A state changes all it can at once, since most views hold it all, and the search (search.ts) finds what
// breaks one that doesn't. What it changes is what an app's data can change: the texts the page shows,
// rather than ids, codes, dates and amounts, whose form says how long they are; and by as much as real
// data does. What the stories file says is 'fixed' stays as it is, and what it gives a limit goes up to it.
//
// Pure: a story's outline and its view's types come in, and the states go out.

import type { Field, Fields, Literal, Shape } from '../analyzer/shape.ts'
import { isAddress, isId } from '../canvas/core/another.ts'
import { isInside, pathText, type Change, type Path, type Step } from './change.ts'
import { limitAt, type Bounds, type Limits } from './limits.ts'
import { isList, isObject, type ArgsOutline, type Outline, type StoryOutline } from './outline.ts'
import { placesIn, type Place } from './places.ts'
import { pointing } from './pointers.ts'
import { flat, isEmail, longestWord } from './texts.ts'

/** A change to try. */
export interface Trial {
  change: Change
  /**
   * What it changes too: the other lists as long as the one it changes, as a chart's values go with its labels, or the
   * same member of the other items that can miss it.
   */
  along?: readonly Path[]
  /** How far the story itself goes: the text's characters, its longest word's letters, the list's items. */
  own?: number
  /** It's what the stories file says that the app sends. */
  declared?: true
  /** What an app's data would change with it, one way or another: a view that breaks with it only can't hold it when it does each way. */
  ways?: readonly (readonly Change[])[]
}

/** Changes made at once. */
export interface State {
  trials: readonly Trial[]
  /**
   * What a view that throws with it says: that it can't show it ('limit'), or that what was changed isn't
   * only shown, like a key the view looks something up by, and is to be left alone ('key').
   */
  throws: 'limit' | 'key'
}

/** A state of a story, with what it's of: longer texts, long words, no items, one, many, what can be missing left out, or a value its type names. */
export interface HostileState extends State {
  of: 'texts' | 'words' | 'none' | 'one' | 'many' | 'missing' | 'choice'
}

/** The changes a trial makes. */
export function changesOf({ change, along = [] }: Trial): Change[] {
  return [change, ...along.map((at) => ({ ...change, at }))]
}

/** The members a type can name for a value to be tried as each: past it, they're a list of data, like the world's currencies. */
const MOST_CHOICES = 12

/** A text or a list grows to three times what it is, and by this many characters or items at most. */
const TIMES = 3
const MORE_TEXT = 120
const MORE_ITEMS = 60
/** And to this many at least: a name of 4 letters says little of how long one can be. */
const LEAST = 12
/** One word is twice the text's longest, up to this many letters: most languages have words this long, and few longer. */
const LONG_WORD = 24
/** An email this long isn't rare, and few are longer: a name, a surname and a company's. */
const LONG_EMAIL = 36

/** `takes`: the props the view takes, by its types; undefined when they can't be read. */
export function hostileStates({ args, others, shown, limits }: Pick<StoryOutline, 'args' | 'others' | 'shown' | 'limits'>, takes: Fields | undefined): HostileState[] {
  const places = [...placesIn(args, takes)]
  const texts = shownTexts(places, shown, limits)
  // The first one at each path, as the others are like it
  const lists = [...Map.groupBy(places.flatMap((place) => dataList(place, limits) ?? []), ({ at }) => pathText(at)).values()].map(([first]) => first!)
  const emptied = lists.filter(canEmpty)
  const states: HostileState[] = [
    { of: 'texts', throws: 'key', trials: texts.flatMap(longer) },
    { of: 'words', throws: 'key', trials: texts.flatMap(oneWord) },
    { of: 'none', throws: 'limit', trials: withWays(sideBySide(emptied.flatMap((list) => fewer(list)[0] ?? [])), emptied, places) },
    { of: 'one', throws: 'limit', trials: withWays(sideBySide(emptied.flatMap((list) => fewer(list)[1] ?? [])), emptied, places) },
    { of: 'many', throws: 'key', trials: sideBySide(lists.flatMap(more)) },
    { of: 'missing', throws: 'limit', trials: missing(places, limits) },
    ...choices(places, args, others, takes, limits).map((trial): HostileState => ({ of: 'choice', throws: 'limit', trials: [trial] })),
  ]
  // What the stories file says comes first, apart: whether a view holds that doesn't hang on what else is tried with it
  const isSaid = ({ declared }: Trial) => declared === true
  const said = states.map((state) => ({ ...state, trials: state.trials.filter(isSaid) }))
  const rest = states.map((state) => ({ ...state, trials: state.trials.filter((trial) => !isSaid(trial)) }))
  return [...said, ...rest].filter((state) => state.trials.length > 0)
}

/** A text of an app's data. */
export interface DataText {
  at: Path
  text: string
  limit?: Bounds
}

/** The texts to try longer: the first one that the page shows, or that has a limit, at each path, as a list's items show the same way. */
export function shownTexts(places: readonly Place[], shown: string, limits: Limits): DataText[] {
  const found = new Map<string, DataText>()
  for (const place of places) {
    const text = found.has(pathText(place.at)) ? undefined : dataText(place, limits)
    if (text !== undefined && (text.limit !== undefined || isIn(shown, text.text))) found.set(pathText(place.at), text)
  }
  return [...found.values()]
}

/** What's at a place, if it's a text that an app's data can have longer: one with a limit, or that no type names and whose form doesn't say how long it is. */
export function dataText({ at, value, field }: Place, limits: Limits): DataText | undefined {
  if (typeof value !== 'string') return undefined
  const limit = limitAt(limits, at)
  if (limit === 'fixed') return undefined
  if (limit !== undefined) return flat(value) === '' ? undefined : { at, text: value, limit }
  return canGrow(value) && !isNamed(value, field?.shape) ? { at, text: value } : undefined
}

/** Whether a text is one of a few that its type names, also among what else it can be: 'Free' of `'Free' | number`. */
function isNamed(text: string, shape: Shape | undefined): boolean {
  return shape?.is === 'choice' || (shape?.is === 'either' && shape.of.some((each) => (each.is === 'choice' ? each.of.includes(text) : isNamed(text, each))))
}

/**
 * Whether other words could be there: not a code (USD), a date, an address, a color, or an amount, a time
 * or a count in a few words, whose form says how long it is.
 */
function canGrow(value: string): boolean {
  const text = flat(value)
  if (!/\p{L}{2}/u.test(text)) return false
  if (text.length <= 5 && !/\p{Ll}/u.test(text)) return false
  if (isAddress(text) || /^\d{4}-\d\d-\d\d|^(?:mailto|tel):|^#[\da-f]{3,8}$/i.test(text)) return false
  if (isEmail(text) || !/\d/.test(text)) return true
  // Many words with few numbers are prose, and "Thu, Jan 15, 2026, 12:00 PM" isn't
  const words = text.split(' ')
  return words.length >= 5 && 3 * words.filter((word) => /\d/.test(word)).length < words.length
}

/** Whether the page shows this text, whole: on its own, or as words in another. */
export function isIn(shown: string, value: string): boolean {
  const text = flat(value)
  if (text === '') return false
  const isWord = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}]/u.test(char)
  for (let at = shown.indexOf(text); at >= 0; at = shown.indexOf(text, at + 1)) {
    if (!isWord(shown[at - 1]) && !isWord(shown[at + text.length])) return true
  }
  return false
}

/** A text as long as real data goes, or up to its limit. */
export function longer({ at, text, limit }: DataText): Trial[] {
  const own = Array.from(flat(text)).length
  return grown(own, limit?.most, (size) => ({ at, text: size }), isEmail(text) ? LONG_EMAIL : Math.max(LEAST, Math.min(TIMES * own, own + MORE_TEXT)))
}

/** A text as one long word. */
export function oneWord({ at, text, limit }: DataText): Trial[] {
  // An email is one word already
  if (isEmail(text)) return []
  const own = longestWord(text)
  const longest = Math.max(LEAST, Math.min(2 * own, LONG_WORD))
  const size = Math.min(longest, limit?.most ?? longest)
  // A long word is the page's to hold, whatever the most characters are: a box can break it
  return size <= own ? [] : [{ change: { at, word: size }, own }]
}

/** A change up to the declared limit, or as far as real data goes; none when the story goes that far itself. */
function grown(own: number, declared: number | undefined, change: (size: number) => Change, far: number): Trial[] {
  const size = declared ?? far
  return size <= own ? [] : [{ change: change(size), own, ...(declared === undefined ? {} : { declared: true }) }]
}

/** A list of an app's data, with something in it. */
export interface DataList {
  at: Path
  count: number
  /** The fewest and the most it can have, by its type: as many as it has when the type names its items, or their ids. */
  least: number
  most: number
  limit?: Bounds
}

/** What's at a place, if it's a list to try with other items. A drawing isn't data, unless the stories file says how much of it there can be. */
export function dataList({ at, value, field }: Place, limits: Limits): DataList | undefined {
  const limit = limitAt(limits, at)
  if (!isList(value) || value.length === 0 || limit === 'fixed' || (limit === undefined && isDrawing(value))) return undefined
  const { of: item, least = 0, most = Infinity } = field?.shape.is === 'list' ? field.shape : {}
  const isClosed = item?.is === 'choice' || (item?.is === 'object' && Object.entries(item.has).some(([name, each]) => isId(name) && each.shape.is === 'choice'))
  return { at, count: value.length, least, most: isClosed ? value.length : most, ...(limit === undefined ? {} : { limit }) }
}

/** Whether to try a list with fewer items: one in another's item has some, as a table's row has its cells, unless the stories file says how few it can have. */
export function canEmpty({ at, limit }: DataList): boolean {
  return limit?.least !== undefined || at.every((step) => typeof step === 'string')
}

/** With no items, and with one; or with the fewest it can have, which stand for none. */
export function fewer({ at, count, least: ofType, limit }: DataList): Trial[][] {
  const least = limit?.least ?? ofType
  const said = limit?.least === undefined ? {} : { declared: true as const }
  return (least === 0 ? [0, 1] : [least]).map((items) => (items < count ? [{ change: { at, items }, own: count, ...said }] : []))
}

export function more({ at, count, most, limit }: DataList): Trial[] {
  return grown(count, limit?.most, (size) => ({ at, items: size }), Math.min(most, Math.max(LEAST, Math.min(TIMES * count, count + MORE_ITEMS))))
}

/** Lists as long as each other change together, as they may be one list's parts: one without the others isn't data that an app has. */
function sideBySide(trials: readonly Trial[]): Trial[] {
  const alike = Map.groupBy(trials, ({ change, own, declared }) => JSON.stringify([{ ...change, at: [] }, own, declared]))
  return [...alike.values()].map(([first, ...others]) => (others.length === 0 ? first! : { ...first!, along: others.map(({ change }) => change.at) }))
}

/** What goes with fewer items: the lists as long that don't change with these, as they have limits of their own, and what points to the items that go. */
function withWays(trials: readonly Trial[], lists: readonly DataList[], places: readonly Place[]): Trial[] {
  return trials.map((trial) => {
    const { change, along = [], own } = trial
    if (!('items' in change)) return trial
    const { items } = change
    const changing = [change.at, ...along]
    const beside = lists.flatMap(({ at, count }) => (count === own && !changing.includes(at) ? [at] : []))
    const without = beside.map((at): Change => ({ at, items }))
    const pointed = pointing(places, [...changing, ...beside], items)
    const ways = pointed.length === 0 && beside.length > 0 ? [without] : pointed.map((changes) => [...without, ...changes])
    return ways.length === 0 ? trial : { ...trial, ways }
  })
}

/**
 * Everything the types say can be missing, left out, or null when only that is what it can be: in every item of a list
 * at once, but for those that always have it, being another of a union's objects.
 */
export function missing(places: readonly Place[], limits: Limits): Trial[] {
  const byPath = new Map<string, { without: Path[]; none: Path[]; areNull: number; stay: number }>()
  let gone: Path | undefined
  for (const { at, value, field } of places) {
    // What's in one that's left out goes with it, and comes right after it
    if (limitAt(limits, at) === 'fixed' || (gone !== undefined && isInside(at, gone))) continue
    const found = byPath.get(pathText(at)) ?? { without: [], none: [], areNull: 0, stay: 0 }
    byPath.set(pathText(at), found)
    if (value === null) found.areNull += field?.optional === true ? 0 : 1
    else if (field?.optional !== true && field?.null !== true) found.stay++
    else {
      const paths = field.optional === true ? found.without : found.none
      paths.push(at)
      gone = at
    }
  }
  return [...byPath.values()].flatMap(({ without, none, areNull, stay }) => {
    // `others`: how many of the items have one that the change isn't for
    const trial = ([first, ...along]: readonly Path[], others: number, change: (at: Path) => Change): Trial[] => {
      if (first === undefined) return []
      if (others === 0) return [{ change: change(first.map((step): Step => (typeof step === 'number' ? null : step))) }]
      return [{ change: change(first), ...(along.length === 0 ? {} : { along }) }]
    }
    return [
      ...trial(without, none.length + areNull + stay, (at) => ({ at, without: true })),
      ...trial(none, without.length + stay, (at) => ({ at, is: null })),
    ]
  })
}

/**
 * Each value that a type names and no story of the file shows, one at a time: 'refund' for a kind, true or
 * false. In the first item of a list. A member that tells a union's objects apart isn't changed alone.
 */
function choices(places: readonly Place[], args: ArgsOutline, others: readonly ArgsOutline[], takes: Fields | undefined, limits: Limits): Trial[] {
  const shows = new Map<string, Set<Outline>>()
  const note = (at: Path, value: Outline) => shows.set(pathText(at), (shows.get(pathText(at)) ?? new Set()).add(value))
  for (const { at, value } of places) note(at, value)
  for (const each of others) for (const { at, value } of placesIn(each, undefined)) note(at, value)

  // A prop the story leaves out shows what the view takes it for: its default, or false for a true or false
  const unset = Object.entries(takes ?? {}).filter(([name]) => !Object.hasOwn(args, name))
  for (const [name, field] of unset) note([name], field.default ?? false)

  const trials: Trial[] = []
  const tried = new Set<string>()
  const tryEach = (at: Path, field: Field) => {
    const path = pathText(at)
    const values: readonly Literal[] = field.shape.is === 'boolean' ? [true, false] : field.shape.is === 'choice' ? field.shape.of : []
    if (tried.has(path) || values.length > MOST_CHOICES || limitAt(limits, at) === 'fixed') return
    tried.add(path)
    trials.push(...values.filter((value) => shows.get(path)?.has(value) !== true).map((is): Trial => ({ change: { at, is } })))
  }
  for (const { at, field, inUnion } of places) if (field !== undefined && !inUnion) tryEach(at, field)
  for (const [name, field] of unset) tryEach([name], field)
  return trials
}

/** What an SVG's path is drawn with: `M12 4.5v15m7.5-7.5h-15`. The shortest line has three numbers, `M5 12h14`, and m2 and M4 are a unit and a size. */
const DRAWN = /^\s*M[\s,]*[-+]?[\d.][-+\d\s.,MZLHVCSQTAE]*$/i
const isPath = (text: string) => DRAWN.test(text) && (text.match(/\d*\.\d+|\d+/g)?.length ?? 0) >= 3

/** What an SVG calls its shapes, and the names it has their numbers and their looks by. */
const SHAPE = /^(?:path|circle|ellipse|rect|line|polyline|polygon|g)$/
const OF_A_SHAPE = /^(?:d|path|points|[xy][12]?|c[xy]|r[xy]?|width|height|opacity|transform|(?:fill|stroke|clip)[\w-]*)$/

/** Whether a list is a drawing, like an icon's: only shapes, one of them a path. A menu whose items each have an icon's path isn't. */
function isDrawing(items: readonly Outline[]): boolean {
  const isDrawn = (value: Outline | undefined) => typeof value === 'string' && isPath(value)
  const isShape = (item: Outline) => isDrawn(item) || (isObject(item) && Object.entries(item).every(([name, value]) => OF_A_SHAPE.test(name) || (typeof value === 'string' && SHAPE.test(value))))
  return items.every(isShape) && items.some((item) => isDrawn(item) || (isObject(item) && Object.values(item).some(isDrawn)))
}

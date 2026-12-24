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

import type { Field, Fields, Literal } from '../analyzer/shape.ts'
import { pathText, type Change, type Path, type Step } from './change.ts'
import { isId } from './copies.ts'
import { limitAt, type Bounds, type Limits } from './limits.ts'
import { isList, type ArgsOutline, type Outline, type StoryOutline } from './outline.ts'
import { placesIn, type Place } from './places.ts'
import { pointing } from './pointers.ts'
import { flat, isAddress, isEmail, longestWord } from './texts.ts'

/** A change to try. */
export interface Trial {
  change: Change
  /** The other lists as long as the one it changes, which it changes too: a chart's values go with its labels. */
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
export function hostileStates({ args, others, shown, limits }: Pick<StoryOutline, 'args' | 'others' | 'shown' | 'limits'>, takes: Fields | undefined): State[] {
  const places = [...placesIn(args, takes)]
  const texts = shownTexts(places, shown, limits)
  const lists = listsOf(places, limits)
  // A list in another's item has some items, as a table's row has its cells, unless the file says how few it can have
  const emptied = lists.filter(({ at, limit }) => limit?.least !== undefined || at.every((step) => typeof step === 'string'))
  const states: State[] = [
    { throws: 'key', trials: texts.flatMap(longer) },
    { throws: 'key', trials: texts.flatMap(oneWord) },
    { throws: 'limit', trials: withWays(sideBySide(emptied.flatMap((list) => fewer(list)[0] ?? [])), emptied, places) },
    { throws: 'limit', trials: withWays(sideBySide(emptied.flatMap((list) => fewer(list)[1] ?? [])), emptied, places) },
    { throws: 'key', trials: sideBySide(lists.flatMap(more)) },
    { throws: 'limit', trials: missing(places, limits) },
    ...choices(places, args, others, takes, limits).map((trial): State => ({ throws: 'limit', trials: [trial] })),
  ]
  // What the stories file says comes first, apart: whether a view holds that doesn't hang on what else is tried with it
  const isSaid = ({ declared }: Trial) => declared === true
  const said = states.map((state): State => ({ ...state, trials: state.trials.filter(isSaid) }))
  const rest = states.map((state): State => ({ ...state, trials: state.trials.filter((trial) => !isSaid(trial)) }))
  return [...said, ...rest].filter((state) => state.trials.length > 0)
}

/** A text that the page shows, or that has a limit. */
interface ShownText {
  at: Path
  text: string
  limit?: Bounds
}

/** The texts to try longer: the first one shown at each path, as a list's items show the same way. */
function shownTexts(places: readonly Place[], shown: string, limits: Limits): ShownText[] {
  const found = new Map<string, ShownText>()
  for (const { at, value, field } of places) {
    const path = pathText(at)
    if (typeof value !== 'string' || found.has(path)) continue
    const limit = limitAt(limits, at)
    if (limit === 'fixed') continue
    // One of a few that the type names isn't data
    const isData = field?.shape.is !== 'choice' && canGrow(value) && isIn(shown, value)
    if (limit !== undefined ? flat(value) !== '' : isData) found.set(path, { at, text: value, ...(limit === undefined ? {} : { limit }) })
  }
  return [...found.values()]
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
function isIn(shown: string, value: string): boolean {
  const text = flat(value)
  const isWord = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}]/u.test(char)
  for (let at = shown.indexOf(text); at >= 0; at = shown.indexOf(text, at + 1)) {
    if (!isWord(shown[at - 1]) && !isWord(shown[at + text.length])) return true
  }
  return false
}

function longer({ at, text, limit }: ShownText): Trial[] {
  const own = Array.from(flat(text)).length
  return grown(own, limit?.most, (size) => ({ at, text: size }), isEmail(text) ? LONG_EMAIL : Math.max(LEAST, Math.min(TIMES * own, own + MORE_TEXT)))
}

function oneWord({ at, text, limit }: ShownText): Trial[] {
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

/** A list of the story's, with something in it. */
interface OwnList {
  at: Path
  count: number
  /** The fewest and the most it can have, by its type: as many as it has when the type names its items, or their ids. */
  least: number
  most: number
  limit?: Bounds
}

/** The lists to try with other items: the first one at each path. */
function listsOf(places: readonly Place[], limits: Limits): OwnList[] {
  const found = new Map<string, OwnList>()
  for (const { at, value, field } of places) {
    const path = pathText(at)
    if (!isList(value) || value.length === 0 || found.has(path)) continue
    const limit = limitAt(limits, at)
    if (limit === 'fixed') continue
    const { of: item, least = 0, most = Infinity } = field?.shape.is === 'list' ? field.shape : {}
    const isClosed = item?.is === 'choice' || (item?.is === 'object' && Object.entries(item.has).some(([name, each]) => isId(name) && each.shape.is === 'choice'))
    found.set(path, { at, count: value.length, least, most: isClosed ? value.length : most, ...(limit === undefined ? {} : { limit }) })
  }
  return [...found.values()]
}

/** With no items, and with one; or with the fewest it can have, which stand for none. */
function fewer({ at, count, least: ofType, limit }: OwnList): Trial[][] {
  const least = limit?.least ?? ofType
  const said = limit?.least === undefined ? {} : { declared: true as const }
  return (least === 0 ? [0, 1] : [least]).map((items) => (items < count ? [{ change: { at, items }, own: count, ...said }] : []))
}

function more({ at, count, most, limit }: OwnList): Trial[] {
  return grown(count, limit?.most, (size) => ({ at, items: size }), Math.min(most, Math.max(LEAST, Math.min(TIMES * count, count + MORE_ITEMS))))
}

/** Lists as long as each other change together, as they may be one list's parts: one without the others isn't data that an app has. */
function sideBySide(trials: readonly Trial[]): Trial[] {
  const alike = Map.groupBy(trials, ({ change, own, declared }) => JSON.stringify([{ ...change, at: [] }, own, declared]))
  return [...alike.values()].map(([first, ...others]) => (others.length === 0 ? first! : { ...first!, along: others.map(({ change }) => change.at) }))
}

/** What goes with fewer items: the lists as long that don't change with these, as they have limits of their own, and what points to the items that go. */
function withWays(trials: readonly Trial[], lists: readonly OwnList[], places: readonly Place[]): Trial[] {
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

/** Everything the types say can be missing, left out, or null when only that is what it can be: in every item of a list at once. */
function missing(places: readonly Place[], limits: Limits): Trial[] {
  const found = new Map<string, Trial>()
  for (const { at, value, field } of places) {
    if (value === null || (field?.optional !== true && field?.null !== true) || limitAt(limits, at) === 'fixed') continue
    const everyItem = at.map((step): Step => (typeof step === 'number' ? null : step))
    found.set(pathText(at), { change: field.optional === true ? { at: everyItem, without: true } : { at: everyItem, is: null } })
  }
  // What's in one that's left out goes with it
  const isInside = (at: Path) => at.some((_, index) => index > 0 && found.has(pathText(at.slice(0, index))))
  return [...found.values()].filter(({ change }) => !isInside(change.at))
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

  const trials: Trial[] = []
  const tried = new Set<string>()
  const tryEach = (at: Path, field: Field) => {
    const path = pathText(at)
    const values: readonly Literal[] = field.shape.is === 'boolean' ? [true, false] : field.shape.is === 'choice' ? field.shape.of : []
    if (tried.has(path) || values.length > MOST_CHOICES || limitAt(limits, at) === 'fixed') return
    tried.add(path)
    // A value left out is what the view takes it for: false, for a true or false
    const seen = shows.get(path) ?? new Set([false])
    trials.push(...values.filter((value) => !seen.has(value)).map((is): Trial => ({ change: { at, is } })))
  }
  for (const { at, field, inUnion } of places) if (field !== undefined && !inUnion) tryEach(at, field)
  // A prop the story leaves out
  for (const [name, field] of Object.entries(takes ?? {})) if (!Object.hasOwn(args, name)) tryEach([name], field)
  return trials
}

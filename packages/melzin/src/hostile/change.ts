// What makes a story's args hostile, a change at a time: a text made longer out of its own words, or into
// one long word (texts.ts); a list with no items, one or many (copies.ts); a value left out; another of the
// values its type takes. A change is plain data, so the check that looks for a view's limits can ask the
// frame for it.
//
// Pure: the args come in and changed ones go out. Only what a change touches is copied, so the values
// JSON has no words for, like a Date or a class's object, stay as the story has them.

import { isPlainObject } from '../plain.ts'
import { itemsOf, NewIds } from './copies.ts'
import { textOf, wordOf } from './texts.ts'

/** A step into a value: an object's key, an item's index, or null for every item of a list. */
export type Step = string | number | null
export type Path = readonly Step[]

/** A value a type can name: 'draft', 3, true. */
export type Choice = string | number | boolean | null

/** One change to a story's args, at a path in them. */
export type Change = { at: Path } & (
  /** A text of this many characters, out of its own words; an email, with a longer name. */
  | { text: number }
  /** One word of this many letters. */
  | { word: number }
  /** A list of this many items: its first ones, or its own and copies of them. */
  | { items: number }
  /** Left out. */
  | { without: true }
  /** This value. */
  | { is: Choice }
)

/** What a change does, by its name. */
export type Kind = 'text' | 'word' | 'items' | 'without' | 'is'

export function kindOf(change: Change): Kind {
  if ('text' in change) return 'text'
  if ('word' in change) return 'word'
  if ('items' in change) return 'items'
  return 'is' in change ? 'is' : 'without'
}

/** How far a change goes: its characters, letters or items. Undefined for one with no size. */
export function sizeOf(change: Change): number | undefined {
  if ('text' in change) return change.text
  if ('word' in change) return change.word
  return 'items' in change ? change.items : undefined
}

/** The same change, that far. */
export function resized(change: Change, size: number): Change {
  if ('text' in change) return { at: change.at, text: size }
  if ('word' in change) return { at: change.at, word: size }
  return 'items' in change ? { at: change.at, items: size } : change
}

const NAME = /^[A-Za-z_$][\w$]*$/

/** A path as a stories file's limits and the report write it, any item of a list as []: 'title', 'options[].label', 'rows["a b"]'. */
export function pathText(path: Path): string {
  const steps = path.map((step, index) => {
    if (typeof step !== 'string') return '[]'
    if (!NAME.test(step)) return `[${JSON.stringify(step)}]`
    return index === 0 ? step : `.${step}`
  })
  return steps.join('')
}

/**
 * The names of the members a list's items are told apart by, found as the view renders them, by the list's
 * path (pathText): each copy gets its own. SELF (copies.ts) for a list whose items are what they're told apart by.
 */
export type Keys = ReadonlyMap<string, ReadonlySet<string>>

/** The args with the changes made, in order. A change whose path leads nowhere in them does nothing. */
export function changed(args: Record<string, unknown>, changes: readonly Change[], keys: Keys = new Map()): Record<string, unknown> {
  let ids: NewIds | undefined
  const made: Making = {
    keysOf: (path) => keys.get(pathText(path)),
    // Read from the args when a list first grows, and the same for all that do
    ids: () => (ids ??= new NewIds(args, new Set([...keys.values()].flatMap((names) => [...names])))),
  }
  return changes.reduce<unknown>((next, change) => put(next, change.at, change, made, []), args) as Record<string, unknown>
}

/** What a list that grows is made with. */
interface Making {
  keysOf(path: Path): ReadonlySet<string> | undefined
  ids(): NewIds
}

/** `around`: the lists and objects that the value is in. */
function put(value: unknown, path: Path, change: Change, making: Making, around: readonly object[]): unknown {
  const [step, ...rest] = path
  if (step === undefined) return made(value, change, making, around)
  if (Array.isArray(value)) return value.map((item, index) => (step === null || step === index ? put(item, rest, change, making, [...around, value]) : item))
  if (typeof step !== 'string' || !isPlainObject(value)) return value
  const isThere = Object.hasOwn(value, step)
  // Only a value of a type's can be put where there was none
  if (!isThere && (rest.length > 0 || !('is' in change))) return value
  const copy = { ...value }
  if (rest.length === 0 && 'without' in change) delete copy[step]
  else copy[step] = put(copy[step], rest, change, making, [...around, value])
  return copy
}

/** The value at a path, undefined where it leads nowhere. */
export function valueAt(value: unknown, path: Path): unknown {
  return path.reduce<unknown>((at, step) => {
    if (Array.isArray(at)) return typeof step === 'number' ? at[step] : undefined
    return typeof step === 'string' && isPlainObject(at) && Object.hasOwn(at, step) ? at[step] : undefined
  }, value)
}

/** A value as the change makes it: as it is when it isn't of the kind the change is for. */
function made(value: unknown, change: Change, { keysOf, ids }: Making, around: readonly object[]): unknown {
  if ('text' in change) return typeof value === 'string' ? textOf(value, change.text) : value
  if ('word' in change) return typeof value === 'string' ? wordOf(value, change.word) : value
  if ('items' in change) {
    if (!Array.isArray(value)) return value
    return change.items <= value.length ? value.slice(0, change.items) : itemsOf(value, change.items, keysOf(change.at), ids(), around)
  }
  return 'is' in change ? change.is : value
}

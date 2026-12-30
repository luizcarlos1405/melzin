// The controls of a story's args in the panel (#16): what each arg shows to edit it, by what its frame says
// the view takes there (shapes.ts), or by what its value is when that says nothing. And what the controls
// make of a value: a list with one more item, or two that changed places, an object of another kind, and a
// start for what isn't set.
//
// One that isn't set is undefined, in an arg as in an object's member, which JSON has no word for.

import { isId, newItems, type List, type ListKey } from './another.ts'
import { isDate, isObject, type Json } from './json.ts'
import { canStart, isLiteral, isOf, isWhole, membersOf, ownShape, partOf, UNKNOWN, type ArgField, type ArgFields, type ArgShape, type Literal, type Member } from './shapes.ts'

/** What the controls go by besides an arg's own value and type. */
export interface Known {
  /** What the view keys its lists by: a new item has its own of it. */
  keys: readonly ListKey[]
  /** All of the args as they are now: an id in one can be of what's in another. */
  args: Readonly<Record<string, Json>>
  /** The story's time zone, which its view shows dates in: undefined for the machine's. */
  timeZone?: string | undefined
}

/** The control that edits a value. */
export type Control =
  | { kind: 'text' | 'number' | 'switch' | 'date' }
  /** One of these: side by side when they're few and short, else in a menu. */
  | { kind: 'choice'; of: readonly Literal[]; inRow: boolean }
  /** From the least items it can have to the most. */
  | { kind: 'list'; items: readonly Json[]; of: ArgShape; least: number; most: number }
  | { kind: 'object'; members: readonly Member[] }
  /** What has no control of its own is edited as JSON. */
  | { kind: 'json' }

/** The values side by side take this many characters at most, each with the room around it, in the panel's width. */
const ROW_ROOM = 26
const CHOICE_ROOM = 3

/** The control for a value, set or not, that can be of this shape. */
export function controlFor(value: Json | undefined, shape: ArgShape): Control {
  const own = ownShape(value, shape)
  switch (own.is) {
    case 'text':
    case 'number':
    case 'date':
      return { kind: own.is }
    case 'boolean':
      return { kind: 'switch' }
    case 'choice': {
      // One that the type doesn't name is what the story gives still
      const of = isLiteral(value) && !own.of.includes(value) ? [...own.of, value] : own.of
      const room = of.reduce<number>((sum, each) => sum + String(each).length + CHOICE_ROOM, 0)
      return { kind: 'choice', of, inRow: room <= ROW_ROOM }
    }
    case 'list': {
      const items = Array.isArray(value) ? (value as readonly Json[]) : []
      return { kind: 'list', items, of: own.of, least: own.least ?? 0, most: Math.min(own.most ?? Infinity, Math.max(MOST_ITEMS, items.length)) }
    }
    case 'object':
      return { kind: 'object', members: membersOf(isObject(value) ? value : {}, shape) }
    default:
      return { kind: 'json' }
  }
}

/**
 * An object with a member set, or left out (undefined). One that tells a union's objects apart makes it another of
 * them, with what they share, and what it had when it was that one last (`had`), for whoever goes through the kinds
 * to have it back.
 */
export function withMember(object: Json | undefined, name: string, next: Json | undefined, shape: ArgShape, now: string, had?: Json): Json {
  const value = isObject(object) ? object : {}
  // In the place it has, or last
  const members = [...new Set([...Object.keys(value), name])].flatMap((each): [string, Json][] => {
    const kept = each === name ? next : value[each]
    return kept === undefined ? [] : [[each, kept]]
  })
  const copy = Object.fromEntries(members)
  const tells = membersOf(value, shape).some((member) => member.name === name && member.tells === true)
  const own = ownShape(value, shape)
  // Two can tell, each at odds with the other then: the one that's set says which it is
  const other = tells && shape.is === 'either' ? (partOf(copy, shape.of) ?? partOf(Object.fromEntries(members.filter(([each]) => each === name)), shape.of)) : undefined
  return other?.is !== 'object' || other === own ? copy : remade(copy, other.has, own, had, now)
}

/**
 * An object with other members than its type had for it (`from`): of what it has, all that fits, however deep; what it
 * had when it was of these last; and a start for the rest that has to be there.
 */
function remade(object: { readonly [name: string]: Json }, to: ArgFields, from: ArgShape, had: Json | undefined, now: string): Json {
  const was = from.is === 'object' ? from.has : {}
  const before = isObject(had) ? had : {}
  const members = Object.entries(to).flatMap(([name, field]): [string, Json][] => {
    const value = object[name]
    // One that both can have, and that's left out here, stays so
    const last = value === undefined && Object.hasOwn(was, name) ? undefined : before[name]
    const own = ownShape(value, field.shape)
    if (isObject(value) && own.is === 'object' && Object.keys(own.has).length > 0) return [[name, remade(value, own.has, ownShape(value, was[name]?.shape ?? UNKNOWN), last, now)]]
    const isAll = value === null ? field.null === true : value !== undefined && isWhole(value, field.shape)
    if (isAll) return [[name, value!]]
    if (last !== undefined && (last === null ? field.null === true : isOf(last, field.shape))) return [[name, last]]
    const start = field.optional === true ? undefined : startOfField(field, now, name)
    return start === undefined ? [] : [[name, start]]
  })
  return Object.fromEntries(members)
}

/** What a value is once it's cleared: left out (undefined), or null when it can only be that; and whether it can be either. */
export function cleared({ optional, null: isNull }: ArgField): { can: boolean; to: undefined | null } {
  return { can: optional === true || isNull === true, to: optional === true || isNull !== true ? undefined : null }
}

/**
 * A value to start from for what isn't set, undefined when its shape doesn't say enough: a text says its own
 * name, so that it shows. `now`: the instant a date starts at, as ISO text.
 */
export function startOf(shape: ArgShape, now: string, name = 'text'): Json | undefined {
  switch (shape.is) {
    case 'text':
      return wordsOf(name)
    case 'number':
      return 0
    case 'boolean':
      return false
    case 'date':
      return { $date: now }
    case 'choice':
      return shape.of[0]
    case 'list': {
      const { least = 0 } = shape
      const items = ofLength({ items: [], of: shape.of }, least, now)
      return items.length < least ? undefined : items
    }
    case 'object': {
      const members = Object.entries(shape.has).filter(([, field]) => field.optional !== true)
      const starts = members.map(([each, field]) => [each, startOfField(field, now, each)] as const)
      const known = starts.filter((start): start is [string, Json] => start[1] !== undefined)
      return known.length < starts.length ? undefined : Object.fromEntries(known)
    }
    case 'either':
      return shape.of.map((each) => startOf(each, now, name)).find((start) => start !== undefined)
    case 'unknown':
      return undefined
  }
}

/** What a member that has to be there starts from: null, where it can be. */
function startOfField(field: ArgField, now: string, name: string): Json | undefined {
  return field.null === true ? null : startOf(field.shape, now, name)
}

/** A member's name as words: `fullName` as `Full name`. */
function wordsOf(name: string): string {
  const words = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase()
  return words === '' ? 'Text' : `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

/** The most items the panel makes a list have, but for one that has more. */
const MOST_ITEMS = 500

/** A list of this many items: its first ones, or with more like the last, each told apart from the others, while there can be. */
export function ofLength(list: List, count: number, now: string, keys: readonly ListKey[] = []): Json[] {
  const next = list.items.slice(0, count)
  const most = Math.max(next.length, Math.min(MOST_ITEMS, count))
  if (next.length === 0 && most > 0) {
    const first = startOf(list.of, now, 'item')
    if (first === undefined) return next
    next.push(first)
  }
  const others = newItems({ ...list, items: next }, keys)
  while (next.length < most) {
    const other = others.next()
    if (other.done === true) break
    next.push(other.value)
  }
  return next
}

/** Whether a list can have another item. */
export function canGrow(list: List, keys: readonly ListKey[]): boolean {
  return list.items.length === 0 ? canStart(list.of) : newItems(list, keys).next().done !== true
}

/** A list with an item at another's place, and those between moved up or down by one. */
export function moved(list: readonly Json[], from: number, to: number): Json[] {
  const next = [...list]
  if (from < 0 || from >= next.length || to < 0 || to >= next.length) return next
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

/** What an item is called in its list: its first text that isn't an id, else its id, else what it is. */
export function itemName(item: Json, index: number): string {
  const place = `Item ${index + 1}`
  if (Array.isArray(item)) return `${place}, ${item.length === 1 ? '1 item' : `${item.length} items`}`
  if (!isObject(item)) return item === null || item === '' || isDate(item) ? place : String(item)
  const texts = Object.entries(item).filter((member): member is [string, string] => typeof member[1] === 'string' && member[1].trim() !== '')
  const [, name] = texts.find(([key, text]) => !isId(key) && /\p{L}/u.test(text)) ?? texts[0] ?? []
  return name ?? place
}

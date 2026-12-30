// What a story holds, as data the server can read from its frame: the args, with their texts, numbers and
// true/false as they are, what the file's other stories give, and what the page shows. The states to try
// are made from it (states.ts). Pure: the frame gives it the values and the page's text.

import { isObject, type DateJson, type Json } from '../canvas/core/json.ts'
import { isPlainObject, isValidDate } from '../plain.ts'
import { MOST_DEEP } from './copies.ts'
import type { Nowhere } from './held.ts'
import type { Limits } from './limits.ts'

/**
 * A value as data, a Date as the panel has it too: { "$date": "2026-02-01T18:30:00.000Z" }. {} for what JSON has no
 * words for, like a function or a Map, which is there but isn't looked into.
 */
export type Outline = Json

export type ArgsOutline = Readonly<Record<string, Outline>>

export interface StoryOutline {
  /** What the story sets. */
  args: ArgsOutline
  /** What the file's other stories set: the values they show already. */
  others: readonly ArgsOutline[]
  /** The text the page shows, a line for each piece of it. */
  shown: string
  /** What the stories file says the app sends this story's view at most. */
  limits: Limits
  /** The limits it says that can't be tried in any. */
  nowhere: readonly Nowhere[]
}

export { isObject }

export function isList(value: Outline): value is readonly Outline[] {
  return Array.isArray(value)
}

/** The items of a list that are looked into: the first of them show what the others are like. */
const MOST_ITEMS = 100
/** The lists and objects that are looked into, in all. */
const MOST_OBJECTS = 20_000

/**
 * A story's args as data. What isn't looked into is there as {}: what's past the first items of a long list, and
 * what's inside itself, like a group whose members each have it.
 */
export function outlineOfArgs(args: Readonly<Record<string, unknown>>): ArgsOutline {
  const around = new Set<object>()
  let left = MOST_OBJECTS

  /** Undefined for undefined: nothing's there. */
  const outlineOf = (value: unknown): Outline | undefined => {
    if (value === undefined) return undefined
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
    if (typeof value === 'number') return Number.isFinite(value) ? value : {}
    if (isValidDate(value)) return { $date: value.toISOString() } satisfies DateJson
    if (typeof value !== 'object' || around.has(value)) return {}
    // A list has as many items as it has, however little is said of them
    const isLookedInto = around.size < MOST_DEEP && --left >= 0
    around.add(value)
    try {
      // An item that's undefined still counts
      if (Array.isArray(value)) return value.map((item, index) => (isLookedInto && index < MOST_ITEMS ? (outlineOf(item) ?? {}) : {}))
      return isLookedInto && isPlainObject(value) ? membersOf(value) : {}
    } finally {
      around.delete(value)
    }
  }
  const membersOf = (value: Readonly<Record<string, unknown>>): ArgsOutline => {
    const members = Object.entries(value).map(([name, each]) => [name, outlineOf(each)] as const)
    return Object.fromEntries(members.filter((member): member is readonly [string, Outline] => member[1] !== undefined))
  }
  return membersOf(args)
}

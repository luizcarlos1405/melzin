// The limits a stories file declares: the most characters of a text, or items of a list, that the app
// sends the view, by their path in the args. `limits: { title: 80, options: [2, 10], icon: 'fixed' }`.
// melzin check holds the view to them, and doesn't look for what's past them. Pure.

import { pathText, type Path } from './change.ts'

/** The most characters or items; the least and the most; or 'fixed', for what is always as the story has it, with all that's in it. */
export type Limit = number | readonly [least: number, most: number] | 'fixed'

/** The limits by path, like 'title' or 'options[].label'; or 'fixed' for every arg. */
export type Limits = 'fixed' | Readonly<Record<string, Limit>>

export interface Bounds {
  least?: number
  most: number
}

/** How much a limit says there is, at least and at most. */
export function boundsOf(limit: Exclude<Limit, 'fixed'>): Bounds {
  return typeof limit === 'number' ? { most: limit } : { least: limit[0], most: limit[1] }
}

/** What limits say of the value at a path: 'fixed' when it or what it's in is. */
export function limitAt(limits: Limits, path: Path): Bounds | 'fixed' | undefined {
  if (limits === 'fixed') return 'fixed'
  for (let length = 1; length <= path.length; length++) {
    if (limits[pathText(path.slice(0, length))] === 'fixed') return 'fixed'
  }
  const limit = limits[pathText(path)]
  return limit === undefined || limit === 'fixed' ? limit : boundsOf(limit)
}

/** Limits with these args as they are, whatever else they say of them. */
export function withFixed(limits: Limits, names: readonly string[]): Limits {
  return limits === 'fixed' ? limits : { ...limits, ...Object.fromEntries(names.map((name) => [pathText([name]), 'fixed' as const])) }
}

/** A story's limits over its file's, name by name. */
export function mergedLimits(file: Limits | undefined, story: Limits | undefined): Limits {
  if (story === undefined) return file ?? {}
  if (story === 'fixed' || file === undefined || file === 'fixed') return story
  return { ...file, ...story }
}

const EXAMPLE = "limits: { title: 80, options: [2, 10], icon: 'fixed' }"

/** What's wrong with a value given as limits, or undefined when it's fine: "says title: 0, which isn't a limit. …" */
export function limitsProblem(value: unknown): string | undefined {
  if (value === undefined || value === 'fixed') return undefined
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return `isn't an object of limits by arg, like ${EXAMPLE}`
  for (const [name, limit] of Object.entries(value)) {
    const isCount = (each: unknown): each is number => typeof each === 'number' && Number.isInteger(each) && each >= 0
    const isPair = Array.isArray(limit) && limit.length === 2 && isCount(limit[0]) && isCount(limit[1]) && limit[0] <= limit[1]
    if (limit === 'fixed' || (isCount(limit) && limit > 0) || isPair) continue
    return `says ${name}: ${JSON.stringify(limit) ?? String(limit)}, which isn't a limit. A limit is the most characters or items the app sends, the least and the most, or 'fixed', like ${EXAMPLE}`
  }
  return undefined
}

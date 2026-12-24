// What a story's view is held to, of the limits that its stories file says and the story itself. The file's are
// for the story that shows the view as designed, the main one, where the check looks for the rest too. Another
// story is held to its own, and to the file's for what the main one has nothing of, like an error's message:
// else nobody would try the view with it. Pure.

import { pathText } from './change.ts'
import { boundsOf, mergedLimits, type Limit, type Limits } from './limits.ts'
import { isList, type ArgsOutline } from './outline.ts'
import { placesIn } from './places.ts'

export interface HeldInput {
  /** What the story sets, and what each of the file's others does. */
  args: ArgsOutline
  others: readonly ArgsOutline[]
  /** What the main story sets, for one that isn't it. */
  main?: ArgsOutline
  /** The limits its file says, and its own. */
  file: Limits | undefined
  own: Limits | undefined
}

/** A limit with nothing to try it with at its path: in any story, for one the file says, or in the story that says it. */
export interface Nowhere {
  path: string
  in: 'file' | 'story'
}

export function heldTo({ args, others, main, file, own }: HeldInput): { limits: Limits; nowhere: Nowhere[] } {
  const here = thereIn(args)
  const ownNowhere = nowhere(own, [here]).map((path): Nowhere => ({ path, in: 'story' }))
  if (main === undefined) {
    const inFile = nowhere(file, [here, ...others.map(thereIn)]).map((path): Nowhere => ({ path, in: 'file' }))
    return { limits: mergedLimits(file, own), nowhere: [...inFile, ...ownNowhere] }
  }
  const inMain = thereIn(main)
  const left = Object.entries(entriesOf(file)).filter(([path, limit]) => !isAt(path, limit, inMain) && isAt(path, limit, here))
  return { limits: mergedLimits(Object.fromEntries(left), own), nowhere: ownNowhere }
}

/** Whether limits say how much the app sends of anything. */
export function sayHowMuch(limits: Limits): boolean {
  return Object.values(entriesOf(limits)).some((limit) => limit !== 'fixed')
}

const entriesOf = (limits: Limits | undefined): Readonly<Record<string, Limit>> => (limits === undefined || limits === 'fixed' ? {} : limits)

/** What's at a path: a value with no size, a text or a list with nothing in it, or one that can have more of what it has. */
const THERE = ['value', 'empty', 'filled'] as const
type There = ReadonlyMap<string, (typeof THERE)[number]>

function thereIn(args: ArgsOutline): There {
  const there = new Map<string, (typeof THERE)[number]>()
  for (const { at, value } of placesIn(args, undefined)) {
    const path = pathText(at)
    const is = typeof value !== 'string' && !isList(value) ? 'value' : value.length === 0 ? 'empty' : 'filled'
    if (THERE.indexOf(is) >= THERE.indexOf(there.get(path) ?? 'value')) there.set(path, is)
  }
  return there
}

/** Whether what a limit says can be tried at its path: 'fixed' says nothing of its size, and nothing in it is all there is to try of none. */
function isAt(path: string, limit: Limit, there: There): boolean {
  const is = there.get(path)
  const needs = limit === 'fixed' ? 'value' : boundsOf(limit).most === 0 ? 'empty' : 'filled'
  return is !== undefined && THERE.indexOf(is) >= THERE.indexOf(needs)
}

function nowhere(limits: Limits | undefined, stories: readonly There[]): string[] {
  return Object.entries(entriesOf(limits)).flatMap(([path, limit]) => (stories.some((there) => isAt(path, limit, there)) ? [] : [path]))
}

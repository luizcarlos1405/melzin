// What a story's view can't hold, as the check's report says it: what changes in its args, and how far they
// can go. Pure.

import type { Problem } from '../canvas/core/checks.ts'
import { count, list } from './text.ts'

/** A limit found in a view, rather than what kept them from being looked for. */
export type LimitProblem = Extract<Problem, { kind: 'limit'; args: string[] }>

export function isLimit<T extends { kind: string }>(problem: T): problem is T & LimitProblem {
  return problem.kind === 'limit' && 'args' in problem
}

/**
 * "title over 25 characters", "title with a word over 17 letters", "no items in options", "without note", 'kind "refund"'. What
 * couldn't be tried is as far as the stories file says: "title up to 60 characters".
 */
export function limitText({ args, change, holds, items, value, declared = [], untried }: LimitProblem): string {
  const names = list(args)
  const sizes = `${items === undefined ? 'up to' : 'as few as'} ${list([...new Set(declared)].map(String))}`
  if (untried) return `${names} ${sizes} ${change === 'items' ? (declared.at(-1) === 1 ? 'item' : 'items') : 'characters'}`
  const says = declared.length === 0 ? '' : ` (limits says ${sizes})`
  switch (change) {
    case 'text':
      return `${holds === undefined ? `long texts in ${names}` : `${names} over ${count(holds, 'character')}`}${says}`
    case 'word':
      return holds === undefined ? `long words in ${names}` : `${names} with a word over ${count(holds, 'letter')}`
    case 'items':
      if (items !== undefined) return `${items === 0 ? 'no items' : items === 1 ? 'one item' : `only ${items} items`} in ${names}${says}`
      return `${holds === undefined ? `many items in ${names}` : `${names} over ${count(holds, 'item')}`}${says}`
    case 'without':
      return `without ${names}`
    case 'value':
      return `${names} ${JSON.stringify(value)}`
  }
}

/** Where the limits come from and what to do about them, said once for them all. */
export const WHAT_LIMITS_ARE =
  'What a view can hold comes from rendering its story again with longer texts, other numbers of items, and values left out or changed as its types allow. ' +
  "Make the view hold these. If the app never sends them, say so: in the view's types, for a value that's always there or never is another; " +
  "in the stories file, next to args, for how long and how many: limits: { title: 80, options: [2, 10], icon: 'fixed' }. " +
  "Take the numbers from what the app lets through, in its forms and its data, and not from here: the check holds the view to them."

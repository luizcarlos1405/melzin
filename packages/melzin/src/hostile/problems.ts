// What's broken in a hostile render, and what the search found by it (search.ts), as the check's problems
// (canvas/core/checks.ts). Pure.

import type { Problem } from '../canvas/core/checks.ts'
import { kindOf, pathText, sizeOf } from './change.ts'
import type { Nowhere } from './held.ts'
import { limitAt, type Limits } from './limits.ts'
import type { Found } from './search.ts'
import { changesOf, type Trial } from './states.ts'

/**
 * What's broken in a page's layout, by the box and how: a box that's broken in the story as it is, or its like
 * in another item of a list, isn't news in a hostile state. Nor is one with another number in its id, as
 * Svelte's $props.id() gives each time the story renders.
 */
export function brokenBoxes(problems: readonly Problem[]): Map<string, Problem> {
  const boxes = new Map<string, Problem>()
  const add = (kind: string, selector: string, problem: Problem) => {
    const box = `${kind} ${selector.replace(/:nth-child\(\d+\)/g, '').replace(/#[^\s.:>#[]+/g, (id) => id.replace(/\d+/g, ''))}`
    if (!boxes.has(box)) boxes.set(box, problem)
  }
  for (const problem of problems) {
    if (problem.kind === 'beyond') for (const element of problem.elements) add('beyond', element.selector, { level: 'layout', kind: 'beyond', frame: problem.frame, elements: [element] })
    else if ((problem.kind === 'cut' || problem.kind === 'spill') && problem.selector !== undefined) add(problem.kind, problem.selector, problem)
  }
  return boxes
}

/** A limit found, as a problem: a note, or what it breaks when the stories file says that the app sends as much. */
export function limitProblem({ trials, wrong }: Found<Problem>, limits: Limits): Problem {
  // Several at once were only tried as far as real data goes: what they hold isn't known
  return problemOf(trials, limits, firstOf(wrong), { isLeast: trials.length === 1 })
}

/** What the stories file says that the app sends, and that couldn't be tried, as a problem: why the story stopped. */
export function untriedProblem({ trials, wrong }: Found<Problem>, limits: Limits): Problem {
  return { ...problemOf(trials, limits, firstOf(wrong), { isLeast: false }), level: 'note', untried: true }
}

/** What a page that stopped answering was tried with, as a problem. */
export function stuckProblem(trials: readonly Trial[], message: string, limits: Limits): Problem {
  return problemOf(trials, limits, { level: 'error', kind: 'check', message }, { isLeast: false })
}

/** A limit that can't be tried in any story, as a problem of the stories file. */
export function nowhereProblem({ path, in: where }: Nowhere): Problem {
  const has = where === 'file' ? 'no story of the file has' : "the story doesn't have"
  return { level: 'error', kind: 'limit', message: `limits says ${JSON.stringify(path)}, and ${has} a text or a list there, with something in it` }
}

function firstOf(wrong: ReadonlyMap<string, Problem>): Problem {
  const [problem] = wrong.values()
  if (problem === undefined) throw new Error('A limit found has what it breaks.')
  return problem
}

/** Trials and what's wrong with them, in the report's terms. `isLeast`: they go only as far as it takes to break the view. */
function problemOf(trials: readonly Trial[], limits: Limits, problem: Problem, { isLeast }: { isLeast: boolean }): Extract<Problem, { kind: 'limit'; args: string[] }> {
  const [first] = trials
  if (first === undefined) throw new Error('A limit found has what was tried.')
  const { change, own } = first
  const kind = kindOf(change)
  const size = sizeOf(change)
  const isMore = size !== undefined && (own === undefined || size > own)
  const changes = trials.flatMap(changesOf)
  const declared = changes.flatMap(({ at }) => {
    const bounds = first.declared === true ? limitAt(limits, at) : undefined
    return bounds === undefined || bounds === 'fixed' ? [] : [isMore ? bounds.most : (bounds.least ?? 0)]
  })
  return {
    level: declared.length === 0 ? 'note' : problem.level,
    kind: 'limit',
    args: [...new Set(changes.map(({ at }) => pathText(at)))],
    change: kind === 'is' ? 'value' : kind,
    ...(size === undefined ? {} : !isMore ? { items: size } : isLeast ? { holds: size - 1 } : {}),
    ...('is' in change ? { value: change.is } : {}),
    ...(declared.length === 0 ? {} : { declared }),
    problem,
  }
}

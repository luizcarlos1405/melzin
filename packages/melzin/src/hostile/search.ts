// Finds what a view can't hold: shows it each hostile state of its story (states.ts), with all that the
// state changes at once, since most views hold it. When one breaks the view, halving the changes finds
// which of them does, and halving again how far that one can go before it does: "title over 25 characters".
//
// It looks at each as soon as it has rendered, which is quick and can be too soon: a menu that moves what
// doesn't fit under "More" does it a moment later. So what breaks is shown again, and told only when it
// breaks once the page has come to rest too, with the rest of the data as an app would have it (pointers.ts),
// and when the story as it is doesn't break the same way by then: what its play types can pile up in its args.
//
// Pure: a generator that says how to render the story next, and is told what came of it. The check runs it
// in a page (routes/limits.ts), and can stop at any time: what's found is in its findings.

import { pathText, resized, sizeOf, type Change, type Path } from './change.ts'
import { changesOf, type State, type Trial } from './states.ts'

/** The story to render next. */
export interface Render {
  /** What's tried: nothing for the story as it is. */
  trials: readonly Trial[]
  /** The changes to make in its args for that. */
  changes: readonly Change[]
  /** Whether to look at it once its page has come to rest, rather than as soon as it has rendered. */
  atRest: boolean
}

/** What came of rendering a story with some changes. `P` is a problem as whoever renders it says them. */
export interface Outcome<P> {
  /**
   * There's nothing to look at: it threw as it rendered, or was lost, when its play couldn't do its steps, which look
   * for what the story has, or when the changes make data that no app has. Losing it says nothing of the view.
   */
  stopped?: 'threw' | 'lost'
  /** What's wrong, by its cause: in the page, or why it stopped. */
  wrong: ReadonlyMap<string, P>
}

/** Trials that break a view, alone or several only together, and what's wrong then, by its cause. */
export interface Found<P> {
  trials: readonly Trial[]
  wrong: ReadonlyMap<string, P>
}

export interface Findings<P> {
  /** What the view can't hold: the least that breaks it. */
  limits: Found<P>[]
  /** What the stories file says that the app sends, and that couldn't be tried: why the story stopped with it. */
  untried: Found<P>[]
}

/** The story doesn't render again as it did: why, and the states that weren't looked into. */
export interface Unsteady<P> {
  why: ReadonlyMap<string, P>
  left: readonly State[]
}

/** The steps of a search: the story to render next, for what came of the one before, until it has a result. */
type Steps<P, Result> = Generator<Render, Result, Outcome<P>>

/** Looks into each state, and says when it couldn't. */
export function* searchLimits<P>(states: readonly State[], findings: Findings<P>): Steps<P, Unsteady<P> | undefined> {
  const search = new Search(findings)
  const start = yield* search.start()
  if (start.stopped !== undefined) return { why: start.wrong, left: states }
  for (const [index, state] of states.entries()) {
    const after = yield* search.lookInto(state)
    if (after.stopped !== undefined) return { why: after.wrong, left: states.slice(index + 1) }
  }
  return undefined
}

/** How to look at a render. */
interface Look {
  atRest: boolean
  /** A view that throws can't hold the state, rather than having a key of its own changed. */
  canThrow: boolean
}

const FINE = { wrong: new Map<string, never>() }

class Search<P> {
  readonly #findings: Findings<P>
  /** What's wrong in the story as it is, by its cause. */
  readonly #own = new Set<string>()
  /** The page changes after it says that it has rendered, so it's always looked at at rest. */
  #isSlow = false

  constructor(findings: Findings<P>) {
    this.#findings = findings
  }

  /** Renders the story as it is: what's wrong with it then isn't what a change does. */
  *start(): Steps<P, Outcome<P>> {
    const soon = yield { trials: [], changes: [], atRest: false }
    if (soon.stopped === undefined && soon.wrong.size === 0) return soon
    const rested = yield* this.#asItIs()
    const causes = ({ wrong }: Outcome<P>) => JSON.stringify([...wrong.keys()].sort())
    this.#isSlow = causes(soon) !== causes(rested)
    return rested
  }

  *#asItIs(): Steps<P, Outcome<P>> {
    const outcome = yield { trials: [], changes: [], atRest: true }
    if (outcome.stopped === undefined) for (const cause of outcome.wrong.keys()) this.#own.add(cause)
    return outcome
  }

  /** Finds what breaks the view in a state: how the story as it is came out after it, when it was rendered again. */
  *lookInto({ trials, throws }: State): Steps<P, Outcome<P>> {
    for (;;) {
      const { limits, untried } = yield* this.#find(trials.flatMap((trial) => this.#news(trial)), throws === 'limit')
      const known = this.#own.size
      const own: Outcome<P> = limits.length === 0 ? FINE : yield* this.#asItIs()
      if (own.stopped !== undefined) return own
      // What its play does can pile up in its args: once more, knowing what's wrong with the story as it is by now
      if (this.#own.size > known) continue
      this.#findings.limits.push(...limits)
      this.#findings.untried.push(...untried)
      return own
    }
  }

  *#find(trials: readonly Trial[], canThrow: boolean): Steps<P, Findings<P>> {
    const found: Findings<P> = { limits: [], untried: [] }
    let left = trials
    // Again at rest, for what broke only when it was looked at too soon: it could have hidden what does break
    for (const atRest of this.#isSlow ? [true] : [false, true]) {
      const look = { atRest, canThrow }
      const doubted: Trial[] = []
      const { breaking, stopping } = yield* this.#breaking(left, look)
      for (const each of breaking) {
        const least = each.length === 1 ? [yield* this.#least(each[0]!, look)] : each
        const wrong = yield* this.#confirmed(least, canThrow)
        if (wrong === undefined) doubted.push(...each)
        else if (wrong.size > 0) found.limits.push({ trials: least.length === 1 ? [yield* this.#culprit(least[0]!, wrong, canThrow)] : least, wrong })
      }
      if (atRest) found.untried.push(...stopping)
      else doubted.push(...stopping.flatMap((each) => each.trials))
      if (doubted.length === 0) break
      left = doubted
    }
    return found
  }

  /** A trial as far as it says something new: a word as long as a text that breaks the view doesn't. */
  #news(trial: Trial): Trial[] {
    const { change, own = 0 } = trial
    if (!('word' in change)) return [trial]
    const alone = this.#findings.limits.flatMap(({ trials }) => (trials.length === 1 ? trials : []))
    const text = alone.find((each) => 'text' in each.change && pathText(each.change.at) === pathText(change.at))
    const word = Math.min(change.word, text === undefined ? Infinity : sizeOf(text.change)! - 1)
    return word <= own ? [] : [{ ...trial, change: { at: change.at, word } }]
  }

  #notOwn(wrong: ReadonlyMap<string, P>): ReadonlyMap<string, P> {
    return new Map([...wrong].filter(([cause]) => !this.#own.has(cause)))
  }

  /** What an outcome says is wrong with the view. */
  #wrongIn({ stopped, wrong }: Outcome<P>, canThrow: boolean): ReadonlyMap<string, P> {
    return stopped === 'lost' || (stopped === 'threw' && !canThrow) ? FINE.wrong : this.#notOwn(wrong)
  }

  /** What's wrong with these trials' changes made, and others with them. */
  *#wrong(trials: readonly Trial[], { atRest, canThrow }: Look, others: readonly Change[] = []): Steps<P, ReadonlyMap<string, P>> {
    return this.#wrongIn(yield { trials, changes: [...trials.flatMap(changesOf), ...others], atRest }, canThrow)
  }

  /**
   * The trials that break the view, found by halves: each alone, or several together when no half does. And those
   * the stories file says that only stop the story, which doesn't say whether the view holds them.
   */
  *#breaking(trials: readonly Trial[], look: Look): Steps<P, { breaking: (readonly Trial[])[]; stopping: Found<P>[] }> {
    if (trials.length === 0) return { breaking: [], stopping: [] }
    const outcome = yield { trials, changes: trials.flatMap(changesOf), atRest: look.atRest }
    const wrong = this.#wrongIn(outcome, look.canThrow)
    if (outcome.stopped === undefined && wrong.size === 0) return { breaking: [], stopping: [] }
    if (trials.length === 1) {
      const isUntried = wrong.size === 0 && trials[0]!.declared === true
      return { breaking: wrong.size > 0 ? [trials] : [], stopping: isUntried ? [{ trials, wrong: outcome.wrong }] : [] }
    }
    const middle = Math.ceil(trials.length / 2)
    const [first, last] = [yield* this.#breaking(trials.slice(0, middle), look), yield* this.#breaking(trials.slice(middle), look)]
    const breaking = [...first.breaking, ...last.breaking]
    return { breaking: breaking.length === 0 && wrong.size > 0 ? [trials] : breaking, stopping: [...first.stopping, ...last.stopping] }
  }

  /** A trial that breaks the view, going only as far as it takes to: halfway between what holds and what breaks, until they meet. */
  *#least(trial: Trial, look: Look): Steps<P, Trial> {
    let holds = trial.own
    let breaks = sizeOf(trial.change)
    if (holds === undefined || breaks === undefined) return trial
    // Fewer items than the story has aren't a size it grows to: they stay as they are
    while (breaks - holds > 1) {
      const middle = Math.floor((holds + breaks) / 2)
      if ((yield* this.#wrong([{ ...trial, change: resized(trial.change, middle) }], look)).size > 0) breaks = middle
      else holds = middle
    }
    return { ...trial, change: resized(trial.change, breaks) }
  }

  /**
   * What's wrong with these trials once the page is at rest, each way that an app's data can go with them: nothing when
   * the view holds one. Undefined when it holds them as they were tried: they were looked at too soon.
   */
  *#confirmed(trials: readonly Trial[], canThrow: boolean): Steps<P, ReadonlyMap<string, P> | undefined> {
    const look = { atRest: true, canThrow }
    let wrong = yield* this.#wrong(trials, look)
    if (wrong.size === 0) return undefined
    const ways = Math.max(...trials.map(({ ways = [] }) => ways.length))
    for (let way = 0; way < ways && wrong.size > 0; way++) {
      wrong = yield* this.#wrong(trials, look, trials.flatMap(({ ways = [] }) => ways[way] ?? ways.at(-1) ?? []))
    }
    return wrong
  }

  /** Of a trial's lists, those that break the view the same way when they change alone; all of them when none does. */
  *#culprit(trial: Trial, wrong: ReadonlyMap<string, P>, canThrow: boolean): Steps<P, Trial> {
    const { along, ...rest } = trial
    // The same member of several items is told by its path, which says nothing of which
    if (along === undefined || along.every((at) => pathText(at) === pathText(trial.change.at))) return trial
    const same: Path[] = []
    for (const at of [trial.change.at, ...along]) {
      const alone = yield* this.#wrong([{ ...rest, change: { ...trial.change, at } }], { atRest: true, canThrow })
      if ([...alone.keys()].some((cause) => wrong.has(cause))) same.push(at)
    }
    const [first, ...others] = same
    if (first === undefined) return trial
    return { ...rest, change: { ...trial.change, at: first }, ...(others.length === 0 ? {} : { along: others }) }
  }
}

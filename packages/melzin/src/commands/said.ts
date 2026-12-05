// What a story's frame said about itself, in the commands' words: shot and inspect still answer for a
// story that stopped with an error, since its frame shows the error, and for one that wasn't done when
// its time ran out, as it was then, and say so. Pure.

import type { Problem } from '../canvas/core/checks.ts'
import type { PageSaid } from '../canvas/core/inspector.ts'
import { placeOf } from './check-report.ts'

/** Vite's reason for a module that didn't load, as the routes answer it (routes/causes.ts). */
export type ModuleCause = Extract<Problem, { kind: 'module' }>

/**
 * A note on the story, for a command's stderr: why it stopped, or where it was when its time ran out;
 * undefined when it's ready, or the page isn't a story. `shows`: what the command's output shows of
 * it, like "the shot shows", said after.
 */
export function storyNote(said: PageSaid | null | undefined, cause?: ModuleCause | null, shows?: string): string | undefined {
  const stopped = stoppedBy(said, cause)
  if (stopped !== undefined) return `${stopped.what}${shows === undefined ? '' : `, and ${shows} its error`}${stopped.error === undefined ? '' : `: ${stopped.error}`}`
  const late = unfinished(said)
  return late === undefined ? undefined : `${late}${shows === undefined ? '' : `, and ${shows} it as it was`}`
}

/**
 * Why the story stopped, like 'the story threw while rendering', and its error's first line, or for a
 * story that didn't load, Vite's reason (`cause`) with its place; undefined when it didn't stop.
 */
export function stoppedBy(said: PageSaid | null | undefined, cause?: ModuleCause | null): { what: string; error?: string } | undefined {
  if (said?.status !== 'error') return undefined
  const what =
    said.failedWhile === 'loading'
      ? "the story didn't load"
      : said.failedWhile === 'rendering'
        ? 'the story threw while rendering'
        : said.failedWhile === 'playing'
          ? "the story's play function failed"
          : 'the story failed'
  if (said.failedWhile === 'loading' && cause != null) {
    const reason = firstLine(cause.message)
    return { what, error: reason === undefined ? placeOf(cause) : `${placeOf(cause)}: ${reason}` }
  }
  const error = firstLine(said.error ?? '')
  return error === undefined ? { what } : { what, error }
}

/** Where the story was when its time ran out, like "the story's play function didn't finish"; undefined when it was done, or isn't a story. */
export function unfinished(said: PageSaid | null | undefined): string | undefined {
  switch (said?.status) {
    case 'loading':
      return 'the story was still loading when its time ran out'
    case 'rendering':
      return 'the story was still rendering when its time ran out'
    case 'playing':
      return "the story's play function didn't finish in time"
    default:
      return undefined
  }
}

function firstLine(text: string): string | undefined {
  return text.split('\n').find((line) => line.trim() !== '')?.trim()
}

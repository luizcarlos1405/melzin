// What a story's frame said about itself, in the commands' words: shot and inspect still answer for a
// story that stopped with an error, since its frame shows the error, and for one that wasn't done when
// its time ran out, as it was then, and say so. Pure.

import type { PageSaid } from '../canvas/core/inspector.ts'

/** Why the story stopped, like 'the story threw while rendering', and its error's first line; undefined when it didn't. */
export function stoppedBy(said: PageSaid | null | undefined): { what: string; error?: string } | undefined {
  if (said?.status !== 'error') return undefined
  const what =
    said.failedWhile === 'loading'
      ? "the story didn't load"
      : said.failedWhile === 'rendering'
        ? 'the story threw while rendering'
        : said.failedWhile === 'playing'
          ? "the story's play function failed"
          : 'the story failed'
  const error = (said.error ?? '').split('\n').find((line) => line.trim() !== '')?.trim()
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

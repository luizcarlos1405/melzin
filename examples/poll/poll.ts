// The poll's data and rules: the poll, its counts, what the view shows of them, and what a vote
// request says. Plain functions on plain data, with no Bun and no I/O (decision 12): server.ts serves
// requests and asks these what to answer.

import type { PollData, Vote } from './src/contract.ts'

/** One choice of a poll, as the backend defines it. */
export interface PollOption {
  /** Unique in the poll: the view keys its rows by it. */
  id: string
  label: string
  emoji: string
}

/** A poll's fixed parts: the question, and its options in the order to show them. */
export interface PollDefinition {
  question: string
  options: readonly PollOption[]
}

/** The votes, by option id. An option that isn't there has none yet. */
export type Counts = Readonly<Record<string, number>>

/**
 * The poll, once checked. Two options with one id would make two rows with one key, which Svelte
 * catches only in a development build, so a poll like that is an error here.
 */
export function definePoll(poll: PollDefinition): PollDefinition {
  const seen = new Set<string>()
  for (const { id } of poll.options) {
    if (seen.has(id)) throw new Error(`Two of the poll's options have the id "${id}", and each needs its own: the view keys its rows by id.`)
    seen.add(id)
  }
  return poll
}

export const MEETUP_POLL: PollDefinition = definePoll({
  question: 'What should we eat at the next team meetup?',
  options: [
    { id: 'pizza', label: 'Pizza', emoji: '🍕' },
    { id: 'tacos', label: 'Tacos', emoji: '🌮' },
    { id: 'sushi', label: 'Sushi', emoji: '🍣' },
  ],
})

// The page is in English, so its numbers are too: "1,284,031".
const numbers = new Intl.NumberFormat('en-US')

/** Only the counts' own keys: an id like "toString" or "__proto__" has no votes. */
function votesOf(counts: Counts, id: string): number {
  return Object.hasOwn(counts, id) ? (counts[id] ?? 0) : 0
}

function percent(votes: number, total: number): string {
  // Times 100 first: 23 / 40 * 100 comes out just under 57.5 in floating point, and would round down.
  return total === 0 ? '0%' : `${Math.round((votes * 100) / total)}%`
}

function totalLabel(total: number): string {
  if (total === 0) return 'No votes yet'
  return total === 1 ? '1 vote' : `${numbers.format(total)} votes`
}

/**
 * The adapter: the counts as the poll view shows them, every number formatted for the reader. The
 * options keep the poll's order, never sorted by votes, so a row doesn't move away from the pointer
 * about to vote on it. Counts for ids the poll doesn't have are ignored.
 */
export function toPollData(poll: PollDefinition, counts: Counts): PollData {
  const total = poll.options.reduce((sum, { id }) => sum + votesOf(counts, id), 0)
  return {
    question: poll.question,
    options: poll.options.map(({ id, label, emoji }) => {
      const votes = votesOf(counts, id)
      return { id, label, emoji, votes: numbers.format(votes), percent: percent(votes, total) }
    }),
    totalLabel: totalLabel(total),
  }
}

/** The counts after one more vote. Its option is one of the poll's: readVote checks that. */
export function countVote(counts: Counts, vote: Vote): Counts {
  return { ...counts, [vote.optionId]: votesOf(counts, vote.optionId) + 1 }
}

export type VoteRequest = { ok: true; vote: Vote } | { ok: false; status: 400 | 415; error: string }

/**
 * What a POST to /api/poll/votes asks for, from its Content-Type and its body: a vote for one of the
 * poll's options, in the shape the view sends, or the error to answer with.
 */
export function readVote(poll: PollDefinition, contentType: string | null, body: string): VoteRequest {
  // JSON only: a cross-site form or a no-cors fetch can't send application/json without a preflight.
  if (!/^application\/json\s*(;|$)/i.test(contentType ?? '')) {
    return { ok: false, status: 415, error: 'send JSON with Content-Type: application/json' }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return { ok: false, status: 400, error: 'the body must be JSON like {"optionId": "pizza"}' }
  }
  const id = typeof parsed === 'object' && parsed !== null ? (parsed as { optionId?: unknown }).optionId : undefined
  // Only compared with the poll's own ids, so an id like "__proto__" never reaches the counts.
  const option = poll.options.find((known) => known.id === id)
  if (option !== undefined) return { ok: true, vote: { optionId: option.id } }
  if (poll.options.length === 0) return { ok: false, status: 400, error: 'the poll has no options to vote for yet' }
  return { ok: false, status: 400, error: `optionId must be one of ${poll.options.map((known) => known.id).join(', ')}` }
}

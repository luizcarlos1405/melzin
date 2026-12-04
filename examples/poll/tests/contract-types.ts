// Type tests for the contract: `bun run typecheck` checks this file, and nothing runs it. An expected
// error comment marks each mistake svelte-check has to catch. Plain tsc types Poll as taking any
// props, so under it these comments would be errors themselves, unused.

import { mount, type ComponentProps } from 'svelte'
import { MEETUP_POLL, readVote, toPollData } from '../poll.ts'
import type { PollData, Vote } from '../src/contract.ts'
import Poll from '../src/Poll.svelte'

type Props = ComponentProps<typeof Poll>
/** true when A and B are the same type, not only assignable one way. */
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false

// The adapter sends exactly the view's props but the callback and the mark, and the server reads
// exactly what the callback sends.
export const sendsTheProps: Equal<ReturnType<typeof toPollData>, Omit<Props, 'onvote' | 'votedId'>> = true
export const readsTheVote: Equal<Extract<ReturnType<typeof readVote>, { ok: true }>['vote'], Parameters<Props['onvote']>[0]> = true

// So a host mounts the view with the adapter's output and its own callback, and marks a vote once it
// has counted.
declare const target: HTMLElement
const data = toPollData(MEETUP_POLL, {})
mount(Poll, { target, props: { ...data, onvote: ({ optionId }) => void optionId } })
mount(Poll, { target, props: { ...data, votedId: 'tacos', onvote: ({ optionId }) => void optionId } })
// @ts-expect-error onvote is required, so a host that forgets it fails
mount(Poll, { target, props: data })
mount(Poll, {
  target,
  // @ts-expect-error onvote gets { optionId: string }
  props: { ...data, onvote: (vote: { id: number }) => void vote },
})
mount(Poll, {
  target,
  // @ts-expect-error the mark is an option's id
  props: { ...data, votedId: 1, onvote: () => {} },
})

// A prop missing, one of another type, or one the view doesn't have, fails.
// @ts-expect-error totalLabel is required
export const short: PollData = { question: data.question, options: data.options }
// @ts-expect-error votes is a string, formatted by the host
export const numeric: PollData = { ...data, options: [{ id: 'pizza', label: 'Pizza', emoji: '🍕', votes: 12, percent: '48%' }] }
// @ts-expect-error the view has no prop named total
export const extra: PollData = { ...data, total: 25 }
// @ts-expect-error the mark is the host's, so the API doesn't send it
export const marked: PollData = { ...data, votedId: 'tacos' }
// @ts-expect-error a vote names its option as optionId
export const renamed: Vote = { option: 'pizza' }

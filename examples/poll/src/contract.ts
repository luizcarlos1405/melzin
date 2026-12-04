// The poll view's contract, read from the view itself: what the API sends is Poll's props without its
// callback and the vote mark, and what the API takes is that callback's payload. The server and the
// page both use these types, so svelte-check fails when either stops matching the view.

import type { ComponentProps } from 'svelte'
import type Poll from './Poll.svelte'

/** All of the poll view's props: what its host gives it. */
export type PollProps = ComponentProps<typeof Poll>

/**
 * What the poll view shows of the poll: its props, without the callback and the mark. The API answers
 * with it. The mark, votedId, is the host's: it knows which vote was the reader's, and when it counted.
 */
export type PollData = Omit<PollProps, 'onvote' | 'votedId'>

/** What a Vote button sends, like `{ optionId: 'pizza' }`, and what POST /api/poll/votes takes. */
export type Vote = Parameters<PollProps['onvote']>[0]

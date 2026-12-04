// The poll view's contract, read from the view itself: what the API sends is Poll's props without its
// callback, and what the API takes is that callback's payload. The server and the page both use these
// types, so svelte-check fails when either stops matching the view.

import type { ComponentProps } from 'svelte'
import type Poll from './Poll.svelte'

type Props = ComponentProps<typeof Poll>

/** What the poll view shows: its props, without the callback. The API answers with it. */
export type PollData = Omit<Props, 'onvote'>

/** What a Vote button sends, like `{ optionId: 'pizza' }`, and what POST /api/poll/votes takes. */
export type Vote = Parameters<Props['onvote']>[0]

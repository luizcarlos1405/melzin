// The chores view's contract, read from the view itself: the API answers with the data among Chores'
// props, and takes what its callbacks send. The server and the page both use these types, so
// svelte-check fails when either stops matching the view.

import type { ComponentProps } from 'svelte'
import type Chores from './Chores.svelte'

/** All of the view's props: what its host gives it. */
export type ChoresProps = ComponentProps<typeof Chores>

/** What the API answers with. Which of the chores show isn't in it: the view keeps that itself. */
export type ChoresData = Pick<ChoresProps, 'chores'>

export type Chore = ChoresData['chores'][number]

/** What a row sends, like `{ choreId: 'bins', done: true }`, and what POST /api/chores/toggle takes. */
export type Change = Parameters<ChoresProps['ontoggle']>[0]

/** What the form sends, like `{ title: 'Mop the kitchen', priority: 'high' }`, and what POST /api/chores takes. */
export type NewChore = Parameters<ChoresProps['onadd']>[0]

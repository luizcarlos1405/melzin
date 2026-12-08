// Type tests for the contract: `bun run typecheck` checks this file, and nothing runs it. An expected
// error comment marks each mistake svelte-check has to catch. Plain tsc types Chores as taking any
// props, so under it these comments would be errors themselves, unused.

import { mount } from 'svelte'
import { STARTING_CHORES } from '../chores.ts'
import Chores from '../src/Chores.svelte'
import type { Change, NewChore } from '../src/contract.ts'

declare const target: HTMLElement
const chores = STARTING_CHORES
const ontoggle = async (change: Change) => void change
const onadd = async (chore: NewChore) => void chore

// A host gives the view what the API answers with, and its callbacks. Which chores show is up to the
// view, unless the host says where to start.
mount(Chores, { target, props: { chores, ontoggle, onadd } })
mount(Chores, { target, props: { chores, ontoggle, onadd, show: 'open' } })

// @ts-expect-error a host that forgets a callback fails
mount(Chores, { target, props: { chores, ontoggle } })
mount(Chores, {
  target,
  // @ts-expect-error a callback returns a promise: the view waits for it to know how it went
  props: { chores, ontoggle, onadd: (chore: NewChore) => void chore },
})
// @ts-expect-error the filters are all, open and done
mount(Chores, { target, props: { chores, ontoggle, onadd, show: 'late' } })
// @ts-expect-error a chore has one of three priorities
mount(Chores, { target, props: { chores: [{ id: 'mop', title: 'Mop', done: false, priority: 'urgent' }], ontoggle, onadd } })
// @ts-expect-error a change says what done should become
export const flipped: Change = { choreId: 'bins' }
// @ts-expect-error a new chore has no id yet: the server gives it one
export const named: NewChore = { id: 'mop', title: 'Mop', priority: 'low' }

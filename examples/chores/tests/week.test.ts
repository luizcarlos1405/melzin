// What the view works out from the chores, without a browser: which rows show, and what the status
// and an empty list say.

import { expect, test } from 'bun:test'
import { STARTING_CHORES } from '../chores.ts'
import { emptyText, progressText, shownChores } from '../src/week.ts'

const ids = (chores: readonly { id: string }[]) => chores.map((chore) => chore.id)

test('the list shows all the chores, the open ones or the done ones, each in its place', () => {
  expect(ids(shownChores(STARTING_CHORES, 'all'))).toEqual(['plants', 'bins', 'laundry', 'bathroom', 'groceries'])
  expect(ids(shownChores(STARTING_CHORES, 'open'))).toEqual(['bins', 'bathroom', 'groceries'])
  expect(ids(shownChores(STARTING_CHORES, 'done'))).toEqual(['plants', 'laundry'])
})

test('the status says how many are done, that all of them are, or that there are none yet', () => {
  const allDone = STARTING_CHORES.map((chore) => ({ ...chore, done: true }))
  expect([progressText(STARTING_CHORES), progressText(allDone), progressText([])]).toEqual(['2 of 5 done', 'All done', 'Nothing to do yet'])
})

test('an empty list says why it is empty', () => {
  expect([emptyText([], 'all'), emptyText([], 'done')]).toEqual(Array(2).fill('No chores yet. Add the first one below.'))
  expect([emptyText(STARTING_CHORES, 'open'), emptyText(STARTING_CHORES, 'done')]).toEqual(['Nothing left to do', 'Nothing done yet'])
})

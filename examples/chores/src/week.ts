// What the chores view works out from the chores it's given: which of them the list shows, how the
// week is going, and what shows when the list has no rows. Plain functions (decision 12), so their
// tests need no browser.

/** Which chores the list shows, as the view's filters say. */
export type Show = 'all' | 'open' | 'done'

/** The chores the list shows, in their order. */
export function shownChores<Chore extends { done: boolean }>(chores: readonly Chore[], show: Show): Chore[] {
  return chores.filter((chore) => show === 'all' || chore.done === (show === 'done'))
}

/** How the week is going, as the status under the heading says it. */
export function progressText(chores: readonly { done: boolean }[]): string {
  if (chores.length === 0) return 'Nothing to do yet'
  const done = chores.filter((chore) => chore.done).length
  return done === chores.length ? 'All done' : `${done} of ${chores.length} done`
}

/** What shows instead of the list when it has no rows. */
export function emptyText(chores: readonly unknown[], show: Show): string {
  if (chores.length === 0) return 'No chores yet. Add the first one below.'
  return show === 'done' ? 'Nothing done yet' : 'Nothing left to do'
}

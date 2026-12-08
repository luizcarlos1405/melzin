// How soon a chore should be done, and what the screen calls it, in the order the form offers them.
// Both views use it, and the server takes no other priority.

export const PRIORITIES = { high: 'Today', normal: 'This week', low: 'Whenever' } as const

export type Priority = keyof typeof PRIORITIES

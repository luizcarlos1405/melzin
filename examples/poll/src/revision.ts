// Which counts an answer of the poll API shows, so the page can tell a newer answer from an older one,
// whatever order they arrive in. The server sends it in a header, so the body stays the view's data.
// Plain functions, used by the server and by the page.

/** The header on each answer that carries the poll: GET /api/poll's, and a counted vote's. */
export const REVISION_HEADER = 'Poll-Revision'

export interface Revision {
  /** When the server started, in milliseconds since 1970: a restarted server's answers are newer. */
  started: number
  /** How many votes it had counted since, when it answered. */
  counted: number
}

/** Like "1796391925874-3": the start, then the votes counted. */
export function formatRevision({ started, counted }: Revision): string {
  return `${started}-${counted}`
}

/** The revision a header gives, or undefined if it gives none. */
export function readRevision(value: string | null): Revision | undefined {
  const match = /^(\d+)-(\d+)$/.exec(value ?? '')
  return match === null ? undefined : { started: Number(match[1]), counted: Number(match[2]) }
}

/** Whether counts at revision `a` are at least as new as those at `b`. */
export function isAtLeastAsNew(a: Revision, b: Revision): boolean {
  return a.started === b.started ? a.counted >= b.counted : a.started > b.started
}

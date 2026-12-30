// An instant as a date-and-time field has it, and back (#16): in the story's time zone, which its view shows dates
// in, else in the machine's. The field knows no time zone, so what's in it is a local time: 2026-02-01T18:30.
//
// The frames read local times the same way (src/time-zone.ts), in a function of their own: its source goes into their
// pages, so it can use nothing of this.

/** The time zone a page says its story is in: undefined for the machine's, and for one that this browser doesn't know. */
export function zoneSaid(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone
  } catch {
    return undefined
  }
}

/** An instant as the field has it, with its seconds when it has some: '' for a text that says none. */
export function localText(instant: string, timeZone?: string): string {
  const time = Date.parse(instant)
  if (Number.isNaN(time)) return ''
  // The last instant there is, as data says never, may have a local time past it
  const local = new Date(Math.min(MOST, time + aheadAt(time, timeZone))).toISOString().slice(0, -1)
  return local.replace(/(?::00)?\.000$/, '')
}

const A_DAY = 24 * 60 * 60 * 1000
/** The last instant that a Date can be. */
const MOST = 8.64e15

/**
 * The instant that the field says, as ISO text; null for none, and while its year is being typed (0002, 0020). As the
 * language has it, a time that the clock skips is read as it was before the change, and one that it shows twice is the first.
 */
export function instantOf(local: string, timeZone?: string): string | null {
  // The local time, as if in UTC
  const shown = Date.parse(`${local}Z`)
  if (Number.isNaN(shown) || new Date(shown).getUTCFullYear() < 1000) return null
  const [before, after] = [shown - A_DAY, shown + A_DAY].map((near) => shown - aheadAt(near, timeZone)) as [number, number]
  const isIt = (time: number) => time + aheadAt(time, timeZone) === shown
  return new Date(!isIt(before) && isIt(after) ? after : before).toISOString()
}

/** How far ahead of UTC a time zone is at an instant, in milliseconds: the machine's, when it's undefined. */
function aheadAt(time: number, timeZone: string | undefined): number {
  // The date, then GMT-03:00; with seconds for the old local times, GMT-03:06:28; and GMT alone for UTC
  const text = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).format(time)
  const [, sign, ...parts] = /GMT([+-]?)(\d*):?(\d*):?(\d*)$/.exec(text) ?? []
  const [hours = 0, minutes = 0, seconds = 0] = parts.map(Number)
  return (sign === '-' ? -1000 : 1000) * (hours * 3600 + minutes * 60 + seconds)
}

// The time zone of a story's frame, beside its frozen clock (determinism.ts): with `timeZone`, the
// frame's local time is that zone's on every machine, on the canvas and in the commands. The server
// inlines this function's source into the frame's HTML, after the frozen clock's, so it must not use
// anything from outside its own body.

import type { FrameState } from './frame-state.ts'

/**
 * Lets a story set the time zone of `global` (the frame's window), with `global.__melzin.setTimeZone`.
 * These follow it instead of the machine's:
 *
 * - `Date`: a local time given to `new Date` or `Date.parse`, in parts or as text that says no offset;
 *   the getters and setters of the local time, and `getTimezoneOffset`; and a date shown as text.
 * - `Intl.DateTimeFormat`, made with no `timeZone`.
 * - `Temporal.Now.timeZoneId()`, which the rest of `Temporal.Now` asks (determinism.ts), and an
 *   `Instant`'s `toLocaleString`, where the browser has Temporal.
 *
 * `start`: the time zone the story sets, when it's written in place, so its files run in it. One worked
 * out as they run is only known then. So each call looks it up, and a formatter made at the top of a
 * module follows it too. Without one, each call goes straight to the browser's own.
 */
export function installTimeZone(global: any, start?: string): void {
  const frame: FrameState = global.__melzin
  const { Intl, Temporal } = global
  const FrameDate = global.Date
  const RealFormat = Intl.DateTimeFormat
  const dates = FrameDate.prototype
  const formats = RealFormat.prototype
  const { getTime, setTime, toUTCString } = dates
  const DAY = 86_400_000

  /** The story's time zone: its name, as the browser says it, and what tells its offset and its name in words. */
  let zone: { id: string; offsets: Intl.DateTimeFormat; names: Intl.DateTimeFormat } | undefined
  frame.setTimeZone = (timeZone) => {
    if (timeZone === undefined) zone = undefined
    else {
      const offsets = new RealFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
      zone = { id: offsets.resolvedOptions().timeZone, offsets, names: new RealFormat(undefined, { timeZone, timeZoneName: 'long' }) }
    }
    frame.timeZone = timeZone
  }

  // A local time is kept as the instant when UTC shows it, so a date at that instant has it in its UTC methods.

  /** A time that a Date can hold: 8.64e15 is the last one, and an invalid date has none. */
  const held = (time: number) => Math.min(Math.max(time, -8.64e15), 8.64e15)
  /** How far ahead of UTC the time zone is at an instant, in milliseconds. */
  const offsetAt = (time: number): number => {
    // The date, then `GMT-03:00`; with seconds for the old local times, `GMT-03:06:28`; `GMT` alone for UTC, in some browsers
    const shown = zone!.offsets.format(held(time) || 0) // an invalid date is as invalid with any offset
    const [, sign, ...parts] = /GMT([+-]?)(\d*):?(\d*):?(\d*)$/.exec(shown)!
    const [hours = 0, minutes = 0, seconds = 0] = parts.map(Number)
    return (sign === '-' ? -1000 : 1000) * (hours * 3600 + minutes * 60 + seconds)
  }
  /** A date's local time. Anything but a date throws, as it does in the browser's own methods. */
  const localOf = (date: unknown): Date => {
    const time = getTime.call(date)
    return new FrameDate(held(time + offsetAt(time)))
  }
  /**
   * The instant of a local time. As the language says, one that the clock skips is read with the offset
   * before the change, and one that it shows twice is the first. No zone changes twice in two days.
   */
  const instantOf = (local: number): number => {
    const before = local - offsetAt(local - DAY)
    if (before + offsetAt(before) === local) return before
    const after = local - offsetAt(local + DAY)
    return after + offsetAt(after) === local ? after : before
  }

  /**
   * Text that isn't a local time: a date alone in ISO's form, which is in UTC, and a text that says its
   * offset, by a name after its first number (`Z`, `GMT`, `EST`) or by a sign after its time (`+05:30`).
   */
  const NOT_LOCAL = /^(?:\d{4}|[+-]\d{6})(?:-\d\d){0,2}$|\d(?:.*[^a-z])?(?:z|ut|gmt|[ecmp][sd]t)|:.*\+|:\d+(?:\.\d+)?(?:.*\W|\s*[ap]m)?-/i
  const realParse = FrameDate.parse
  const parse = (value: unknown): number => {
    const text = `${value}`
    const time = realParse(text)
    // The browser skips what's in parentheses, with others in them too, and to the end when they aren't closed
    let read = text
    while (/\([^()]*\)/.test(read)) read = read.replace(/\([^()]*\)/g, ' ')
    read = read.replace(/\(.*/s, ' ')
    if (Number.isNaN(time) || NOT_LOCAL.test(read)) return time
    // The local time, as if in UTC: ISO's form takes a `Z` for that, and any other a name
    const local = realParse(`${read} UTC`)
    return instantOf(Number.isNaN(local) ? realParse(`${read}Z`) : local)
  }
  /** What `new Date` gets in place of its arguments: the instant of a local time, if they say one. */
  const instantIn = (args: any[]): any[] => {
    if (args.length > 1) return [instantOf(FrameDate.UTC(...args))]
    let [value] = args
    if (typeof value === 'object') {
      try {
        getTime.call(value)
        return args // a date is its instant
      } catch {
        // Any other object is the text or the number it turns into when it's added to one, and null is 0
        value += 0
        if (typeof value === 'string') value = value.slice(0, -1)
      }
    }
    return typeof value === 'string' ? [parse(value)] : args.length === 0 ? args : [value]
  }

  /**
   * The time zone's name in a date's text. For a year before 1970 or after 2037, the browser takes the
   * name from one it takes for its equal: between 2008 and 2035, as long, and from the same weekday. A
   * zone that has changed its name has the one of that time here, where the browser says today's.
   */
  const nameAt = (time: number): string => {
    const date = new FrameDate(time)
    if (time < 0 || time > (2 ** 31 - 1) * 1000) {
      // The calendar repeats every 400 years: a date doesn't hold the start of the first year it can show
      const year = 2000 + (date.getUTCFullYear() % 400)
      const weekday = new FrameDate(FrameDate.UTC(year, 0, 1)).getUTCDay()
      const leap = new FrameDate(FrameDate.UTC(year, 1, 29)).getUTCDate() === 29
      date.setUTCFullYear(2008 + (((leap ? 4 : 15) + 12 * weekday) % 28))
    }
    return zone!.names.formatToParts(date).find((part) => part.type === 'timeZoneName')!.value
  }
  /** A date's text in two halves, `Sun Mar 08 2026` and `02:30:00 GMT-0300 (Brasilia Standard Time)`, or an invalid date's in one. */
  const textOf = (date: unknown): string[] => {
    const time = getTime.call(date)
    const text = toUTCString.call(localOf(date)) // Sun, 08 Mar 2026 02:30:00 GMT
    if (Number.isNaN(time)) return [text]
    const [weekday, day, month, year, clock] = text.split(/,? /)
    const minutes = offsetAt(time) / 60_000
    const digits = (count: number) => String(Math.trunc(Math.abs(count))).padStart(2, '0')
    return [`${weekday} ${month} ${day} ${year}`, `${clock} GMT${minutes < 0 ? '-' : '+'}${digits(minutes / 60)}${digits(minutes % 60)} (${nameAt(time)})`]
  }

  /**
   * Has `ours` answer for one of the browser's methods while the story sets a time zone. What takes the
   * method's place looks like it: it has its name and its length, and a loop over the object skips it.
   */
  const replace = (object: any, name: string, ours: (self: any, args: any[], real: any) => unknown): void => {
    const property = Object.getOwnPropertyDescriptor(object, name)
    if (property === undefined) return
    const real = property.value
    const { method } = {
      method(this: unknown, ...args: unknown[]): unknown {
        return zone === undefined ? Reflect.apply(real, this, args) : ours(this, args, real)
      },
    }
    Object.defineProperties(method, { name: { value: real.name }, length: { value: real.length } })
    Object.defineProperty(object, name, { ...property, value: method })
  }
  /** Puts `ours` in the place of one of the browser's constructors, with all it has. */
  const replaceConstructor = (object: any, name: string, ours: unknown): void => {
    const real = object[name]
    Object.defineProperties(ours, Object.getOwnPropertyDescriptors(real))
    real.prototype.constructor = ours
    object[name] = ours
  }

  function ZonedDate(this: unknown, ...args: unknown[]): unknown {
    if (new.target === undefined) return FrameDate()
    return Reflect.construct(FrameDate, zone === undefined ? args : instantIn(args), new.target)
  }
  replaceConstructor(global, 'Date', ZonedDate)
  replace(ZonedDate, 'parse', (_, [text]) => parse(text))
  for (const unit of ['FullYear', 'Month', 'Date', 'Day', 'Hours', 'Minutes', 'Seconds', 'Milliseconds']) {
    const get = dates[`getUTC${unit}`]
    const set = dates[`setUTC${unit}`]
    replace(dates, `get${unit}`, (date) => get.call(localOf(date)))
    replace(dates, `set${unit}`, (date, args) => setTime.call(date, instantOf(set.apply(localOf(date), args))))
  }
  replace(dates, 'getYear', (date) => localOf(date).getUTCFullYear() - 1900)
  replace(dates, 'setYear', (date, [value]) => {
    const year = Math.trunc(+value)
    return setTime.call(date, instantOf(localOf(date).setUTCFullYear(year >= 0 && year <= 99 ? 1900 + year : year)))
  })
  replace(dates, 'getTimezoneOffset', (date) => (getTime.call(date) - getTime.call(localOf(date))) / 60_000)
  replace(dates, 'toString', (date) => textOf(date).join(' '))
  replace(dates, 'toDateString', (date) => textOf(date)[0])
  replace(dates, 'toTimeString', (date) => textOf(date).at(-1))

  /**
   * Stands for a formatter's options: the browser reads each one through it, by name, as it does from the
   * options themselves. So a class's getters count, and what the browser doesn't read isn't read here.
   */
  const optionsBy = (read: (name: string) => unknown): any => new Proxy({}, { get: (_, name) => read(name as string) })
  const toLocale = (self: unknown, [locales, options]: any[], real: any): string =>
    real.call(self, locales, options === null || options?.timeZone !== undefined ? options : optionsBy((name) => (name === 'timeZone' ? zone!.id : options?.[name])))
  for (const name of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']) replace(dates, name, toLocale)

  /** The formatters made with no time zone: how each was made, and its twin in the story's, made when it's first used there. */
  const made = new WeakMap<object, { locales: string[]; options: any; zone?: typeof zone; twin?: any; format?: (date?: unknown) => string }>()
  function ZonedFormat(this: unknown, ...args: any[]): unknown {
    const [locales, options] = args
    // Kept as the browser reads them, for the twin: they can change later
    const kept: any = {}
    if (options !== undefined) args[1] = optionsBy((name) => (kept[name] = options[name]))
    const format = new.target === undefined ? Reflect.apply(RealFormat, this, args) : Reflect.construct(RealFormat, args, new.target)
    if (kept.timeZone === undefined) made.set(format, { locales: Intl.getCanonicalLocales(locales), options: kept })
    return format
  }
  replaceConstructor(Intl, 'DateTimeFormat', ZonedFormat)
  /** What formats for a formatter while the story sets a time zone: its twin, or itself when it was made with one. */
  const twinOf = (format: any): any => {
    const how = made.get(format)
    if (how === undefined) return format
    if (how.zone !== zone) {
      how.zone = zone
      how.twin = new RealFormat(how.locales, { ...how.options, timeZone: zone!.id })
    }
    return how.twin
  }
  for (const name of ['formatToParts', 'formatRange', 'formatRangeToParts', 'resolvedOptions']) {
    replace(formats, name, (format, args, real) => Reflect.apply(real, twinOf(format), args))
  }
  // `format` is a getter: its function works without the formatter, and is the same each time
  const { get: formatOf } = Object.getOwnPropertyDescriptor(formats, 'format')!
  Object.defineProperty(formats, 'format', {
    get(this: any) {
      const real = formatOf!.call(this)
      const how = made.get(this)
      return how === undefined ? real : (how.format ??= (date) => (zone === undefined ? real : formatOf!.call(twinOf(this)))(date))
    },
  })

  if (Temporal) {
    replace(Temporal.Now, 'timeZoneId', () => zone!.id)
    replace(Temporal.Instant.prototype, 'toLocaleString', toLocale)
  }

  try {
    frame.setTimeZone(start)
  } catch {
    // The browser doesn't know it, as the story's frame says once its files have run (client/compose.ts)
  }
}

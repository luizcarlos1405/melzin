// The time zone a story sets (src/time-zone.ts). First on a realm of its own in Bun, with a few times
// worked out by hand. Then in Chromium, where a frame on a machine in UTC says of the same dates what
// Chromium says in the zone itself: around each change of a dozen zones' offsets, all that a date and a
// formatter can say.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { runInNewContext } from 'node:vm'
import type { Browser, CDPSession, Page } from 'playwright-core'
import { installDeterminism } from '../src/determinism.ts'
import type { FrameState } from '../src/frame-state.ts'
import { installTimeZone } from '../src/time-zone.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, launchBrowser } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const NOW = Date.UTC(2026, 0, 15, 12)

/** The installer as the server sends it: its own source text, run on its own. */
const serialized = new Function(`return (${installTimeZone.toString()})`)() as typeof installTimeZone

describe.each([
  ['as imported', installTimeZone],
  ['from its source text', serialized],
])('installTimeZone, %s', (_, install) => {
  const newWindow = () => runInNewContext('globalThis') as { Date: DateConstructor; Intl: typeof Intl; Temporal: any; __melzin: FrameState }
  /** A frame's window with its first scripts run, in a time zone or in the machine's. */
  function frameIn(timeZone?: string, window = newWindow()) {
    installDeterminism(window, 'seed', NOW)
    install(window)
    window.__melzin.setTimeZone!(timeZone)
    /** The instant that `new Date` makes of its arguments. */
    const at = (...args: unknown[]): string => (Reflect.construct(window.Date, args) as Date).toISOString()
    return { ...window, Date: window.Date, Intl: window.Intl, Temporal: window.Temporal, frame: window.__melzin, at }
  }

  test('a local time is the instant it is there, on both sides of a change of the clock', () => {
    const { at, Date } = frameIn('America/New_York')
    expect([at(2026, 0, 15, 9), at(2026, 6, 15, 9)]).toEqual(['2026-01-15T14:00:00.000Z', '2026-07-15T13:00:00.000Z'])
    // At 2:00 the clock went to 3:00: a time in between is read with the offset before
    for (const skipped of [[2026, 2, 8, 2, 30], ['2026-03-08T02:30'], ['2026-03-08 02:30'], ['March 8, 2026 2:30 AM']]) expect(at(...skipped)).toBe('2026-03-08T07:30:00.000Z')
    expect(Date.parse('3/8/2026, 2:30:00 AM')).toBe(globalThis.Date.UTC(2026, 2, 8, 7, 30))
    // At 2:00 it went back to 1:00: a time in between is its first
    for (const repeated of [[2026, 10, 1, 1, 30], ['2026-11-01T01:30'], ['Nov 1, 2026 1:30']]) expect(at(...repeated)).toBe('2026-11-01T05:30:00.000Z')
    // Parts past their end, and a year of two digits
    expect([at(2026, 12, 32, 25, 61), at(99, 0)]).toEqual(['2027-02-02T07:01:00.000Z', '1999-01-01T05:00:00.000Z'])
    expect(new Date(2026, Number.NaN).getTime()).toBeNaN()
  })

  test('a change at midnight, one of half an hour, a day skipped, and two changes in two weeks', () => {
    // São Paulo had no midnight on 4 November 2018, and two hours before midnight on 17 February
    const saoPaulo = frameIn('America/Sao_Paulo')
    expect([saoPaulo.at(2018, 10, 4), saoPaulo.at('Nov 4, 2018'), saoPaulo.at(2018, 1, 17, 23, 30)]).toEqual(['2018-11-04T03:00:00.000Z', '2018-11-04T03:00:00.000Z', '2018-02-18T01:30:00.000Z'])
    expect(new saoPaulo.Date(2018, 10, 4).getHours()).toBe(1)
    const lordHowe = frameIn('Australia/Lord_Howe')
    expect([lordHowe.at(2026, 3, 5, 1, 45), lordHowe.at(2026, 9, 4, 2, 15)]).toEqual(['2026-04-04T14:45:00.000Z', '2026-10-03T15:45:00.000Z'])
    expect(new lordHowe.Date(2026, 9, 4, 2, 15).toTimeString()).toStartWith('02:45:00 GMT+1100 (')
    const apia = frameIn('Pacific/Apia')
    expect(new apia.Date(2011, 11, 30).toDateString()).toBe('Sat Dec 31 2011')
    // Fortaleza's clock went forward on 8 October 2000 and back on the 22nd
    expect(frameIn('America/Fortaleza').at(2000, 9, 15, 12)).toBe('2000-10-15T14:00:00.000Z')
  })

  test("text that says its offset, a date alone, a date's own instant and milliseconds don't depend on it", () => {
    const { at } = frameIn('Asia/Tokyo')
    for (const text of ['2026-03-08T02:30Z', '2026-03-08T02:30+00:00', 'Sun, 08 Mar 2026 02:30:00 GMT', 'Sun Mar 08 2026 02:30:00 GMT+0000 (Coordinated Universal Time)', 'Mar 7 2026 21:30 EST']) expect(at(text)).toBe('2026-03-08T02:30:00.000Z')
    expect(at('2026-03-08')).toBe('2026-03-08T00:00:00.000Z')
    expect(at(new Date(NOW + 250))).toBe(new Date(NOW + 250).toISOString())
    expect([at(NOW), at(null), at()]).toEqual([new Date(NOW).toISOString(), '1970-01-01T00:00:00.000Z', new Date(NOW).toISOString()])
    // What's in parentheses isn't read, with others in them or not closed
    for (const text of ['Mar 8, 2026 2:30 (GMT)', 'Mar 8, 2026 (at (about) 1:00 GMT) 2:30', 'Mar 8, 2026 2:30 (GMT (or so']) expect(at(text)).toBe('2026-03-07T17:30:00.000Z')
    // An object that turns into text is read as it, once
    let asked = 0
    expect(at({ toString: () => ((asked += 1), '2026-03-08T02:30') })).toBe('2026-03-07T17:30:00.000Z')
    expect(asked).toBe(1)
  })

  test('getters, setters and text are of the local time', () => {
    const { Date } = frameIn('Asia/Kathmandu') // 5:45 ahead
    const date = new Date('2026-03-08T20:30:15.250Z')
    expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getDay(), date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds(), date.getTimezoneOffset()]).toEqual([2026, 2, 9, 1, 2, 15, 15, 250, -345])
    expect([date.toString(), date.toDateString()]).toEqual([expect.stringMatching(/^Mon Mar 09 2026 02:15:15 GMT\+0545 \(.+\)$/), 'Mon Mar 09 2026'])
    expect([String(date), `${date}`, date + '']).toEqual(Array(3).fill(date.toString()))
    expect(Date()).toStartWith('Thu Jan 15 2026 17:45:00 GMT+0545 (') // the frozen clock's
    expect([date.toISOString(), date.toJSON(), date.toUTCString()]).toEqual(['2026-03-08T20:30:15.250Z', '2026-03-08T20:30:15.250Z', 'Sun, 08 Mar 2026 20:30:15 GMT'])
    expect([date.toLocaleDateString('en-US'), date.toLocaleTimeString('en-GB'), date.toLocaleString('en-GB', { timeZone: 'UTC' })]).toEqual(['3/9/2026', '02:15:15', '08/03/2026, 20:30:15'])

    expect(date.setHours(0, 0, 0, 0)).toBe(date.getTime())
    expect(date.toISOString()).toBe('2026-03-08T18:15:00.000Z')
    date.setFullYear(50, 0, 1)
    expect([date.getFullYear(), date.getMonth(), date.getDate()]).toEqual([50, 0, 1])
    // With no argument, a setter makes the date invalid, and a year makes it valid again
    expect(date.setMinutes(...([] as unknown as [number]))).toBeNaN()
    expect([date.getHours(), date.toString(), date.toDateString(), date.toTimeString()]).toEqual([Number.NaN, 'Invalid Date', 'Invalid Date', 'Invalid Date'])
    date.setFullYear(2026)
    expect(date.toISOString()).toBe('2025-12-31T18:15:00.000Z')
    expect(() => Date.prototype.getHours.call({} as Date)).toThrow()
    // The first and the last instant a date can hold still have a local year, as a calendar's last date needs
    expect([new Date(-8.64e15).getFullYear(), new Date(8.64e15).getFullYear()]).toEqual([-271821, 275760])
    expect(new (frameIn('America/New_York').Date)(-8.64e15).getFullYear()).toBe(-271821)
    expect(new Date(-8.64e15).toString()).toStartWith('Tue Apr 20 -271821 05:41:16 GMT+0541 (')
  })

  test('formatters follow it, also those made before it was known, but for one with a time zone of its own', () => {
    const { Intl, Date, Temporal, frame } = frameIn()
    const options: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
    const locales = ['en-US']
    const early = new Intl.DateTimeFormat(locales, options)
    const { format } = Intl.DateTimeFormat('en-US', Object.create(options)) // options it inherits count too
    const own = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'Asia/Tokyo' })
    // Too late to change them
    options.second = '2-digit'
    locales[0] = 'ar-EG'
    const machine = early.format(NOW)

    frame.setTimeZone!('America/Sao_Paulo')
    expect([early.format(NOW), format(NOW), [NOW].map(early.format), own.format(NOW)]).toEqual(['09:00', '09:00', ['09:00'], '21:00'])
    expect(early.formatToParts(new Date(NOW)).map((part) => part.value).join('')).toBe('09:00')
    expect(early.formatRange(NOW, NOW + 3_600_000)).toBe('09:00 – 10:00')
    expect(early.formatRangeToParts(NOW, NOW + 3_600_000)[0]).toMatchObject({ type: 'hour', value: '09' })
    expect([early, own, new Intl.DateTimeFormat()].map((each) => each.resolvedOptions().timeZone)).toEqual(['America/Sao_Paulo', 'Asia/Tokyo', 'America/Sao_Paulo'])
    expect(early.format).toBe(early.format)
    if (Temporal) expect([Temporal.Now.timeZoneId(), Temporal.Now.plainTimeISO().toString(), Temporal.Now.instant().toLocaleString('en-GB', { timeStyle: 'short' })]).toEqual(['America/Sao_Paulo', '09:00:00', '09:00'])

    frame.setTimeZone!('Asia/Kolkata')
    expect([early.format(NOW), format(NOW), own.format(NOW)]).toEqual(['17:30', '17:30', '21:00'])
    frame.setTimeZone!(undefined)
    expect([early.format(NOW), format(NOW), own.format(NOW)]).toEqual([machine, machine, '21:00'])
    expect(early.resolvedOptions().timeZone).toBe(globalThis.Intl.DateTimeFormat().resolvedOptions().timeZone)
  })

  test("a formatter's options are read as the browser reads them: a class's getters too, once, and nothing else", () => {
    const { Intl, Date, frame } = frameIn()
    // As a class with $state fields has them: getters on its prototype, that read fields of its own
    let read = 0
    class Options {
      #digits = '2-digit' as const
      hourCycle = 'h23' as const
      get hour() {
        read += 1
        return this.#digits
      }
      get minute() {
        return this.#digits
      }
    }
    const options = new Options()
    new globalThis.Intl.DateTimeFormat('en-US', options)
    const once = read
    const early = new Intl.DateTimeFormat('en-US', options)
    expect(read).toBe(once * 2)
    const unread = {
      timeStyle: 'short' as const,
      get other(): string {
        throw new Error('No formatter reads this')
      },
    }
    expect(() => new Intl.DateTimeFormat('en-GB', unread)).not.toThrow()

    frame.setTimeZone!('Asia/Tokyo')
    expect([early.format(NOW), new Intl.DateTimeFormat('en-US', options).format(NOW), new Date(NOW).toLocaleTimeString('en-US', options)]).toEqual(['21:00', '21:00', '21:00'])
    expect([new Intl.DateTimeFormat('en-GB', unread).format(NOW), new Date(NOW).toLocaleTimeString('en-GB', unread)]).toEqual(['21:00', '21:00'])
    // What isn't an option's value is as wrong as it is to the browser
    expect(() => new Intl.DateTimeFormat('en-GB', null as unknown as undefined)).toThrow()
    expect(() => new Date(NOW).toLocaleString('en-GB', { hour: 'long' as 'numeric' })).toThrow()
  })

  test('classes made from them work, with methods of their own', () => {
    const { Date, Intl } = frameIn('Asia/Tokyo')
    // As SvelteDate does, one that hears of each time read
    let read = 0
    class Counted extends Date {
      override getTime() {
        read += 1
        return super.getTime()
      }
    }
    const date = new Counted(2026, 2, 8, 9)
    expect([date instanceof Counted, date instanceof Date, date.toISOString(), date.getHours(), read]).toEqual([true, true, '2026-03-08T00:00:00.000Z', 9, 0])
    class Short extends Intl.DateTimeFormat {
      constructor() {
        super('en-GB', { timeStyle: 'short' })
      }
    }
    const short = new Short()
    expect([short instanceof Short, short instanceof Intl.DateTimeFormat, short.format(date)]).toEqual([true, true, '09:00'])
  })

  test('a formatter is made again once for a time zone, not for each date', () => {
    const window = newWindow()
    const { DateTimeFormat } = window.Intl
    let made = 0
    const Counted = function (...args: unknown[]): unknown {
      made += 1
      return Reflect.construct(DateTimeFormat, args, new.target)
    }
    Counted.prototype = DateTimeFormat.prototype
    window.Intl.DateTimeFormat = Counted as unknown as typeof DateTimeFormat
    const { Intl } = frameIn('Asia/Tokyo', window)
    const format = new Intl.DateTimeFormat('en-GB', { timeStyle: 'short' })
    made = 0
    expect([NOW, NOW + 3_600_000, NOW + 7_200_000].map(format.format)).toEqual(['21:00', '22:00', '23:00'])
    expect(format.formatToParts(NOW)[0]).toEqual({ type: 'hour', value: '21' })
    expect(made).toBe(1)
  })

  test("works in a browser without Temporal, that says UTC's offset as `GMT` alone", () => {
    const window = newWindow()
    delete window.Temporal
    const formats = window.Intl.DateTimeFormat.prototype
    const { get: formatOf } = Object.getOwnPropertyDescriptor(formats, 'format')!
    Object.defineProperty(formats, 'format', {
      get(this: Intl.DateTimeFormat) {
        const format = formatOf!.call(this)
        return (date?: Date | number) => format(date).replace('GMT+00:00', 'GMT')
      },
    })
    const { at, frame } = frameIn('Europe/London', window)
    expect([at(2026, 0, 15, 9), at(2026, 6, 15, 9)]).toEqual(['2026-01-15T09:00:00.000Z', '2026-07-15T08:00:00.000Z'])
    frame.setTimeZone!('UTC')
    expect(at(2026, 6, 15, 9)).toBe('2026-07-15T09:00:00.000Z')
  })

  test('starts in the time zone its page gives, and in the machine\'s when the browser doesn\'t know it', () => {
    const started = (start: string) => {
      const window = newWindow()
      installDeterminism(window, 'seed', NOW)
      install(window, start)
      return [window.__melzin.timeZone, new window.Date(2026, 0, 15, 9).toISOString()]
    }
    expect(started('Asia/Tokyo')).toEqual(['Asia/Tokyo', '2026-01-15T00:00:00.000Z'])
    expect(started('Sao_Paulo')).toEqual([undefined, new globalThis.Date(2026, 0, 15, 9).toISOString()])
  })

  test("with none, everything is the machine's", () => {
    const { Date, Intl, Temporal, frame, at } = frameIn()
    expect(at(2026, 2, 8, 2, 30)).toBe(new globalThis.Date(2026, 2, 8, 2, 30).toISOString())
    expect(at('2026-03-08T02:30')).toBe(new globalThis.Date('2026-03-08T02:30').toISOString())
    const [date, real] = [new Date(NOW), new globalThis.Date(NOW)]
    expect([date.getHours(), date.toString(), date.toLocaleString(), date.getTimezoneOffset()]).toEqual([real.getHours(), real.toString(), real.toLocaleString(), real.getTimezoneOffset()])
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(globalThis.Intl.DateTimeFormat().resolvedOptions().timeZone)
    if (Temporal) expect(Temporal.Now.timeZoneId()).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
    expect(frame.timeZone).toBeUndefined()
    frame.setTimeZone!('UTC')
    expect(frame.timeZone).toBe('UTC')
  })
})

/** Zones that change at midnight or by half an hour, two hours or a day, that kept seconds, or are far from UTC; and UTC. */
const ZONES = [
  'America/Asuncion',
  'America/New_York',
  'America/Sao_Paulo',
  'America/St_Johns',
  'Antarctica/Troll',
  'Asia/Kathmandu',
  'Asia/Kolkata',
  'Asia/Tehran',
  'Australia/Lord_Howe',
  'Europe/Amsterdam',
  'Pacific/Apia',
  'Pacific/Chatham',
  'UTC',
]
/**
 * Zones that have changed their name. In a date's text, Chromium gives them today's at any time, and the
 * frame the one they had, so the name isn't compared.
 */
const RENAMED = ['Australia/Lord_Howe']

/** Texts for `Date.parse`: local times, and others that look like one. */
const TEXTS = [
  '2026-03-08', '2026-03', '2026', '+002026-03-08', '-000001-01-01', '2026-3-8', ' 2026-03-08', '2026-03-08 ', '2026-03-08 (Sunday)',
  '2026-03-08T02:30', '2026-03-08T02:30:15.123', '2026-03-08T24:00', '2026-03-08 02:30', '2026-03-08 02:30 PM', '2026/03/08 02:30',
  '2026-03-08T02:30Z', '2026-03-08T02:30:15z', '2026-03-08T02:30+05:30', '2026-03-08T02:30:15-0300', '2026-03-08T02:30:15.123-03:00', '+002026-03-08T02:30', '2026-03-08 02:30 -0300', '2026-03-08 02:30-03', '02:30 2026-03-08+0530',
  'March 8, 2026', '8 marzo 2026', '8 Mar 2026', '8-Mar-2026', 'Sun Mar 08 2026', 'Mar 8', '3/8/2026', '3/8/26', '3/8/49', '3/8/50', '08.03.2026', '3-8-2026',
  'March 8, 2026 2:30 PM', 'Mar 8 2026 2:30pm', '2:30 PM March 8, 2026', '10:30 8-3-2026', '10:30 8-Mar-2026', '3/8/2026, 2:30:15 AM', 'Sun Mar  8 02:30:00 2026', '8 Mar 2026 02:30 (GMT)', '8 Mar 2026 02:30 (GMT', '8 Mar 2026 (a (b) 1:00 GMT) 02:30', '8 Mar 2026 02:30 (a (GMT)', '8 Mar 2026 02:30) GMT', '8 Mar 2026(Sunday)02:30', '2026-03-08 02:30(GMT)', '(UTC) 8 Mar 2026 02:30', 'UTC 8 Mar 2026 02:30',
  'Sun, 08 Mar 2026 02:30:00 GMT', 'Sun, 08 Mar 2026 02:30:00 +0000', 'Sun Mar 08 2026 02:30:00 GMT-0300 (Brasilia Standard Time)', 'Sun Mar 08 2026 02:30:00 UTC+3', 'Sun Mar 08 2026 02:30:00 GMT -3', 'Fri Dec 18 18:35:01 2026 -0400', 'Wed Aug 27 13:08:45 +0000 2008',
  '8 Mar 2026 02:30 EST', '8 Mar 2026 02:30 pdt', '8 Mar 2026 UT', '8 Mar 2026 02:30 AM GMT', '8 Mar 2026 02:30 PM-3', '02:30 GMT, 8 Mar 2026', '8 Mar 2026 02:30 BRT', 'soon', '', '1', '2026-13-01',
  '2018-11-04T00:00', '2018-02-17 23:30', 'Nov 1 2026 1:30', '2026-04-05T01:45', 'Oct 4 2026 2:15', '2011-12-30T12:00', '1914-01-01T00:00', '0050-01-01T00:00',
]

/** A page's first script, for the formatters that modules make as they load. */
function makeFormatters(): Intl.DateTimeFormat[] {
  return [
    new Intl.DateTimeFormat(),
    new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full', timeStyle: 'long' }),
    Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'shortOffset' }),
    new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Tokyo' }),
  ]
}

/** In the page: the instants when a zone's offset changed, the first one after each, from 1880 to 2037. */
function changesOf(zone: string): number[] {
  const format = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' })
  const offset = (time: number) => format.format(time).split('GMT')[1]
  const found: number[] = []
  const STEP = 20 * 86_400_000
  for (let from = Date.UTC(1880, 0); from < Date.UTC(2037, 11); from += STEP) {
    if (offset(from) === offset(from + STEP)) continue
    let [low, high] = [from, from + STEP]
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2)
      if (offset(middle) === offset(low)) low = middle
      else high = middle
    }
    found.push(high)
  }
  return found
}

/**
 * In the page: what dates say around these changes of the clock, a line for each: the instants on both
 * sides of each one, with their getters, setters and text; then the local times near it, from their
 * parts and as text; then the texts, and what formatters and the locales' text say. With `early`, the
 * formatters are those the page made before it had a time zone.
 */
function readDates({ changes, texts, early }: { changes: number[]; texts: string[]; early: boolean }): string[] {
  const HOUR = 3_600_000
  const Temporal = (globalThis as any).Temporal
  const say = (read: () => unknown): string => {
    try {
      const value = read()
      return Object.is(value, -0) ? '-0' : typeof value === 'object' ? JSON.stringify(value) : String(value)
    } catch (error) {
      return String(error)
    }
  }
  const others = [0, -1, 1.8e12, 4e12, -7e13, -62_198_755_200_000, 2 ** 31 * 1000, Number.NaN]

  const GETTERS = ['getFullYear', 'getMonth', 'getDate', 'getDay', 'getHours', 'getMinutes', 'getSeconds', 'getMilliseconds', 'getYear', 'getTimezoneOffset', 'toString', 'toDateString', 'toTimeString', 'toISOString', 'toUTCString']
  const SETTERS: [string, ...unknown[]][] = [
    ['setHours', 0, 0, 0, 0], ['setHours', 2, 30], ['setHours', '26'], ['setHours'], ['setMinutes', -90, 5], ['setSeconds', 3601.9], ['setMilliseconds', 1500],
    ['setDate', 0], ['setDate', 45], ['setMonth', 14, 8], ['setMonth', 1], ['setFullYear', 2018, 10, 4], ['setFullYear', 50], ['setFullYear', NaN], ['setYear', 0], ['setYear', 99], ['setYear', 2026],
  ]
  const instants = [...changes.flatMap((at) => [at - 1, at]), ...others].map((time) => {
    const date = new Date(time) as any
    const set = SETTERS.map(([name, ...args]) => {
      const changed = new Date(time) as any
      return `${changed[name](...args)} ${changed.getTime()}`
    })
    return [time, ...GETTERS.map((name) => say(() => date[name]())), `${date}` === date + '', ...set].join(' | ')
  })

  // Each half an hour from three hours before a change to three hours after
  const locals = changes.flatMap((at) => {
    const shown = Math.round((at - new Date(at - 1).getTimezoneOffset() * 60_000) / 1000) * 1000
    return Array.from({ length: 13 }, (_, index) => {
      const [day, clock] = new Date(shown + (index - 6) * (HOUR / 2)).toISOString().slice(0, -1).split('T') as [string, string]
      const [year, month, date] = day.split('-').map(Number) as [number, number, number]
      const [hours, minutes, seconds] = clock.split(/[:.]/).map(Number) as [number, number, number]
      const read = [new Date(year, month - 1, date, hours, minutes, seconds), new Date(year, month - 1, date), new Date(`${day}T${clock}`), new Date(`${month}/${date}/${year} ${hours}:${minutes}`)]
      return [`${day} ${clock}`, ...read.map((date) => date.getTime()), Date.parse(`${day} ${clock}`), String(read[0])].join(' | ')
    })
  })
  const parsed = texts.map((text) => `${JSON.stringify(text)} | ${Date.parse(text)} | ${new Date(text).getTime()} | ${new Date([text] as any).getTime()}`)

  const formatters = early ? (window as any).formatters : (window as any).makeFormatters()
  const formatted = [...changes.slice(-4).flatMap((at) => [at - 1, at]), ...others].map((time) => {
    const date = new Date(time) as any
    return [
      time,
      ...formatters.flatMap((format: any) => [say(() => format.format(date)), say(() => format.formatToParts(time)), say(() => format.formatRange(date, time + 2 * HOUR)), say(() => format.formatRangeToParts(time, time + HOUR))]),
      ...['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'].flatMap((name) => [say(() => date[name]()), say(() => date[name]('pt-BR', { timeZone: 'Asia/Tokyo' })), say(() => date[name]('en', null))]),
      say(() => date.toLocaleString('pt-BR', { dateStyle: 'medium', timeStyle: 'short' })),
      say(() => Temporal?.Instant.fromEpochMilliseconds(time).toLocaleString('en-US')),
    ].join(' | ')
  })
  const names = [...formatters, new Intl.DateTimeFormat()].map((format) => format.resolvedOptions().timeZone)
  return [...instants, ...locals, ...parsed, ...formatted, [...names, Temporal?.Now.timeZoneId()].join(' | ')]
}

/** In the page: what the built-ins look like to a script: their own properties, how each is kept, and their functions' names and lengths. */
function looksOf(): Record<string, string[]> {
  const look = (object: any) =>
    Object.getOwnPropertyNames(object).map((name) => {
      const property = Object.getOwnPropertyDescriptor(object, name)!
      const shown = typeof property.value === 'function' ? `${property.value.name}/${property.value.length} ${Object.getOwnPropertyNames(property.value)}` : typeof (property.value ?? property.get)
      return `${name}: ${shown}${property.writable ? ' writable' : ''}${property.enumerable ? ' enumerable' : ''}${property.configurable ? ' configurable' : ''}`
    })
  const { Date, Intl } = window as any
  const [date, format] = [new Date(), new Intl.DateTimeFormat()]
  return {
    Date: [`${Date.name}/${Date.length}`, ...look(Date), ...Object.keys(Date)],
    dates: look(Date.prototype),
    DateTimeFormat: [`${Intl.DateTimeFormat.name}/${Intl.DateTimeFormat.length}`, ...look(Intl.DateTimeFormat)],
    formats: look(Intl.DateTimeFormat.prototype),
    instances: [date instanceof Date, date.constructor === Date, typeof Date(), format instanceof Intl.DateTimeFormat, format.constructor === Intl.DateTimeFormat, Intl.DateTimeFormat() instanceof Intl.DateTimeFormat].map(String),
    kinds: [Date, date, format].map((value) => Object.prototype.toString.call(value)),
    locales: Intl.DateTimeFormat.supportedLocalesOf(['pt-BR', 'xx']),
  }
}

describe.skipIf(BROWSER_PATH === undefined)('in Chromium', () => {
  let browsers: Browser[]
  /** A page with a story's first scripts, and one with none, which DevTools puts in a time zone. Both machines are in UTC. */
  let frame: Page
  let plain: Page
  let devtools: CDPSession

  beforeAll(async () => {
    // DevTools' time zone is a process's, so each page is in a browser of its own
    browsers = await Promise.all([1, 2].map(() => launchBrowser({ env: { ...process.env, TZ: 'UTC' } as Record<string, string> })))
    ;[frame, plain] = (await Promise.all(browsers.map((browser) => browser.newPage()))) as [Page, Page]
    devtools = await plain.context().newCDPSession(plain)
    const early = `window.makeFormatters = ${makeFormatters.toString()}\nwindow.formatters = makeFormatters()`
    await frame.setContent(`<!doctype html><script>(${installDeterminism.toString()})(globalThis, 'seed', ${NOW});\n(${installTimeZone.toString()})(globalThis)</script><script>${early}</script>`)
    await plain.setContent(`<!doctype html><script>${early}</script>`)
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await Promise.all((browsers ?? []).map((browser) => browser.close()))
  }, HOOK_TIMEOUT)

  const setTimeZone = (timeZone?: string) => frame.evaluate((timeZone) => window.__melzin.setTimeZone!(timeZone), timeZone)
  /** The lines that differ, as Chromium has them and as the frame does; none is what's wanted. */
  const differences = (real: string[], ours: string[]) => {
    expect(ours).toHaveLength(real.length)
    return real.flatMap((line, index) => (line === ours[index] ? [] : [{ real: line, frame: ours[index] }]))
  }

  test.each(ZONES)('%s: dates say in the frame what they say there', async (zone) => {
    await setTimeZone(zone)
    await devtools.send('Emulation.setTimezoneOverride', { timezoneId: zone })
    const changes = await plain.evaluate(changesOf, zone)
    expect(changes.length > 0).toBe(zone !== 'UTC')
    const [real, ours] = await Promise.all([plain.evaluate(readDates, { changes, texts: TEXTS, early: false }), frame.evaluate(readDates, { changes, texts: TEXTS, early: true })])
    const compared = (lines: string[]) => (RENAMED.includes(zone) ? lines.map((line) => line.replace(/(GMT[+-]\d{4}) \([^)]*\)/g, '$1')) : lines)
    expect(differences(compared(real), compared(ours)).slice(0, 3)).toEqual([])
  })

  test("with no time zone set, dates say what they say without Melzin, and what's in its place looks like the browser's own", async () => {
    await setTimeZone(undefined)
    await devtools.send('Emulation.setTimezoneOverride', { timezoneId: '' })
    const asked = { changes: [Date.UTC(1950, 5), Date.UTC(2026, 2, 8, 2)], texts: TEXTS }
    expect(differences(await plain.evaluate(readDates, { ...asked, early: false }), await frame.evaluate(readDates, { ...asked, early: true }))).toEqual([])
    expect(await frame.evaluate(looksOf)).toEqual(await plain.evaluate(looksOf))
  })
})

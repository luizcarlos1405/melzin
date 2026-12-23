// The first script in every frame, before any of the project's modules: a frozen clock and seeded
// randomness, so a story renders the same on every load. The locale stays the machine's, and so does the
// time zone, unless the story sets one (time-zone.ts). The server inlines this function's source into the
// frame's HTML, so it must not use anything from outside its own body.

import type { FrameState } from './frame-state.ts'

/**
 * Freezes the clock at `now` and seeds randomness from `seed`, on `global` (the frame's window):
 *
 * - `Date.now()`, `new Date()` and `Date()` return `now`; `new Date(value)` works as always. So do
 *   `Temporal.Now`'s functions, where the browser has Temporal. Timers and `performance.now()` keep
 *   running, so animations and transitions still play.
 * - `Math.random()`, `crypto.getRandomValues()` and `crypto.randomUUID()` come from a generator seeded
 *   with `seed`, the same sequence each time.
 *
 * It also starts `global.__melzin`, whose `setClock` and `reseed` move both.
 */
export function installDeterminism(global: any, seed: string, now: number): void {
  let frozen = now
  let state = 0
  const reseed = (text: string): void => {
    // FNV-1a over the text, then a murmur3 finish, for a well-spread 32-bit seed.
    let hash = 2166136261 ^ text.length
    for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619)
    hash ^= hash >>> 16
    hash = Math.imul(hash, 2246822507)
    hash ^= hash >>> 13
    hash = Math.imul(hash, 3266489909)
    hash ^= hash >>> 16
    state = hash >>> 0
  }
  // mulberry32: small, fast and good enough for sample data.
  const random = (): number => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
  reseed(seed)
  global.Math.random = random

  const crypto = global.crypto
  if (crypto && typeof crypto.getRandomValues === 'function') {
    const fill = <T extends ArrayBufferView>(array: T): T => {
      const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength)
      for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(random() * 256)
      return array
    }
    const realGetRandomValues = crypto.getRandomValues.bind(crypto)
    crypto.getRandomValues = function getRandomValues<T extends ArrayBufferView>(array: T): T {
      realGetRandomValues(array) // throws what the real one throws, for a float array or too many bytes
      return fill(array)
    }
    crypto.randomUUID = function randomUUID(): string {
      const bytes = fill(new Uint8Array(16))
      bytes[6] = (bytes[6]! & 0x0f) | 0x40
      bytes[8] = (bytes[8]! & 0x3f) | 0x80
      const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
    }
  }

  const RealDate: DateConstructor = global.Date
  function MelzinDate(this: unknown, ...args: unknown[]): unknown {
    if (new.target === undefined) return new RealDate(frozen).toString()
    return Reflect.construct(RealDate, args.length === 0 ? [frozen] : args, new.target)
  }
  // It has all the browser's has, as the browser has it: a loop over it finds nothing, for one
  const own = Object.getOwnPropertyDescriptors(RealDate)
  const { now: frozenNow } = { now: (): number => frozen }
  Object.defineProperties(MelzinDate, { ...own, now: { ...own.now, value: frozenNow } })
  Object.defineProperty(RealDate.prototype, 'constructor', { value: MelzinDate, writable: true, configurable: true })
  global.Date = MelzinDate

  const temporal = global.Temporal
  if (temporal && temporal.Now && temporal.Instant) {
    const Now = temporal.Now
    const instant = () => temporal.Instant.fromEpochMilliseconds(frozen)
    // The machine's time zone, or the one the story sets (time-zone.ts): asked for each time
    const zoned = (timeZone?: unknown) => instant().toZonedDateTimeISO(timeZone ?? Now.timeZoneId())
    Now.instant = instant
    Now.zonedDateTimeISO = zoned
    Now.plainDateTimeISO = (timeZone?: unknown) => zoned(timeZone).toPlainDateTime()
    Now.plainDateISO = (timeZone?: unknown) => zoned(timeZone).toPlainDate()
    Now.plainTimeISO = (timeZone?: unknown) => zoned(timeZone).toPlainTime()
  }

  const frame: FrameState = {
    status: 'loading',
    errors: [],
    events: [],
    render: 0,
    now: frozen,
    seed,
    setClock(time: number) {
      frozen = time
      frame.now = time
    },
    reseed(text: string) {
      reseed(text)
      frame.seed = text
    },
  }
  global.__melzin = frame
}

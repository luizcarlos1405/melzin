import { describe, expect, test } from 'bun:test'
import { runInNewContext } from 'node:vm'
import { installDeterminism } from '../src/determinism.ts'
import type { FrameState } from '../src/frame-state.ts'

const NOW = Date.UTC(2026, 0, 15, 12)

/** A stand-in for a frame's window, with the built-ins of a realm of its own and a crypto to replace. */
function fakeWindow() {
  const { Math, Date, Temporal } = runInNewContext('globalThis') as { Math: Math; Date: DateConstructor; Temporal: any }
  return {
    Math,
    Date,
    Temporal,
    crypto: {
      // Like a browser's: at most 65536 bytes at once.
      getRandomValues: <T extends ArrayBufferView>(array: T): T => {
        if (array.byteLength > 65536) throw new RangeError('QuotaExceededError')
        return array
      },
      randomUUID: () => crypto.randomUUID(),
    },
    __melzin: undefined as unknown as FrameState,
  }
}

/** The installer as the server sends it: its own source text, run on its own. */
const serialized = new Function(`return (${installDeterminism.toString()})`)() as typeof installDeterminism

describe.each([
  ['as imported', installDeterminism],
  ['from its source text', serialized],
])('installDeterminism, %s', (_, install) => {
  test('freezes Date at now, and leaves other dates alone', () => {
    const window = fakeWindow()
    install(window, 'seed', NOW)
    const FrozenDate = window.Date
    expect(FrozenDate.now()).toBe(NOW)
    expect(new FrozenDate().getTime()).toBe(NOW)
    expect(new FrozenDate('2020-02-02T00:00:00Z').toISOString()).toBe('2020-02-02T00:00:00.000Z')
    expect(new FrozenDate(2020, 1, 2).getFullYear()).toBe(2020)
    expect((FrozenDate as unknown as () => string)()).toBe(new Date(NOW).toString())
    expect(new FrozenDate()).toBeInstanceOf(FrozenDate)
    expect(new FrozenDate().constructor).toBe(FrozenDate)
    expect(FrozenDate.UTC(2020, 0, 1)).toBe(Date.UTC(2020, 0, 1))
    expect(FrozenDate.parse('2020-01-01T00:00:00Z')).toBe(Date.UTC(2020, 0, 1))
    // It looks like the real one
    expect([FrozenDate.name, FrozenDate.length, FrozenDate.now.name, FrozenDate.now.length]).toEqual(['Date', 7, 'now', 0])
    expect(Object.keys(FrozenDate)).toEqual([])
  })

  test('freezes Temporal.Now at now too, and asks it for the time zone each time', () => {
    const window = fakeWindow()
    install(window, 'seed', NOW)
    const { Now } = window.Temporal
    expect(Now.instant().epochMilliseconds).toBe(NOW)
    expect(Now.zonedDateTimeISO().timeZoneId).toBe(Now.timeZoneId())
    Now.timeZoneId = () => 'Asia/Tokyo'
    expect([Now.zonedDateTimeISO().timeZoneId, Now.plainDateTimeISO().toString(), Now.plainDateISO().toString(), Now.plainTimeISO().toString()]).toEqual(['Asia/Tokyo', '2026-01-15T21:00:00', '2026-01-15', '21:00:00'])
    expect(Now.plainTimeISO('America/Sao_Paulo').toString()).toBe('09:00:00')
    // Not every browser has Temporal
    const without = { ...fakeWindow(), Temporal: undefined }
    install(without, 'seed', NOW)
    expect(new without.Date().getTime()).toBe(NOW)
  })

  test('seeds Math.random and crypto from the seed text', () => {
    const run = (seed: string) => {
      const window = fakeWindow()
      install(window, seed, NOW)
      return {
        random: [window.Math.random(), window.Math.random()],
        bytes: Array.from(window.crypto.getRandomValues(new Uint8Array(8))),
        uuid: window.crypto.randomUUID(),
      }
    }
    const first = run('src/Poll.stories.ts:AsDesigned')
    expect(run('src/Poll.stories.ts:AsDesigned')).toEqual(first)
    expect(run('src/Poll.stories.ts:Empty').random).not.toEqual(first.random)
    expect(first.random.every((value) => value >= 0 && value < 1)).toBe(true)
    expect(first.uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })

  test('getRandomValues still throws what the real one throws', () => {
    const window = fakeWindow()
    install(window, 'seed', NOW)
    expect(() => window.crypto.getRandomValues(new Uint8Array(70000))).toThrow('QuotaExceededError')
  })

  test('starts the frame state, whose setClock and reseed move both', () => {
    const window = fakeWindow()
    install(window, 'one', NOW)
    const frame = window.__melzin
    expect(frame).toMatchObject({ status: 'loading', errors: [], events: [], now: NOW, seed: 'one' })
    const firstRandom = window.Math.random()

    frame.setClock(NOW + 1000)
    expect([window.Date.now(), frame.now]).toEqual([NOW + 1000, NOW + 1000])
    frame.reseed('one')
    expect(window.Math.random()).toBe(firstRandom)
    frame.reseed('two')
    expect(frame.seed).toBe('two')
    expect(window.Math.random()).not.toBe(firstRandom)
  })
})

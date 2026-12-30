// An instant as the field of a date has it in the panel (core/local-time.ts): in the story's time zone, or in the
// machine's. Pure, so tested without a browser; arg-controls.test.ts has the field, in one.

import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { instantOf, localText, zoneSaid } from '../src/canvas/core/local-time.ts'

describe('an instant as its field has it', () => {
  test("is in the story's time zone, with its seconds when it has some, and back", () => {
    for (const [local, timeZone, instant] of [
      ['2026-02-01T15:30', 'America/Sao_Paulo', '2026-02-01T18:30:00.000Z'],
      ['2026-02-01T15:30:15', 'America/Sao_Paulo', '2026-02-01T18:30:15.000Z'],
      ['2026-02-01T15:30:00.250', 'America/Sao_Paulo', '2026-02-01T18:30:00.250Z'],
      // Another day there, a part of an hour, and summer time
      ['2026-01-01T05:30', 'Asia/Kolkata', '2026-01-01T00:00:00.000Z'],
      ['2025-12-31T14:00', 'Pacific/Honolulu', '2026-01-01T00:00:00.000Z'],
      ['2026-07-01T14:00', 'Europe/Lisbon', '2026-07-01T13:00:00.000Z'],
      ['2026-01-01T13:00', 'Europe/Lisbon', '2026-01-01T13:00:00.000Z'],
      ['2026-01-01T13:00', 'UTC', '2026-01-01T13:00:00.000Z'],
      // The old local time of a place, which has seconds
      ['1900-01-01T00:00', 'America/Sao_Paulo', '1900-01-01T03:06:28.000Z'],
    ] as const) expect([timeZone, localText(instant, timeZone), instantOf(local, timeZone)]).toEqual([timeZone, local, instant])
  })

  test('as the clock changes, is read as the language says: one it skips by the time before, and one it shows twice as the first', () => {
    // In New York the clock goes from 2:00 to 3:00 on March 8, and from 2:00 back to 1:00 on November 1
    const at = (local: string) => instantOf(local, 'America/New_York')
    expect([at('2026-03-08T01:59'), at('2026-03-08T02:30'), at('2026-03-08T03:00')]).toEqual(['2026-03-08T06:59:00.000Z', '2026-03-08T07:30:00.000Z', '2026-03-08T07:00:00.000Z'])
    expect([at('2026-11-01T00:59'), at('2026-11-01T01:30'), at('2026-11-01T02:00')]).toEqual(['2026-11-01T04:59:00.000Z', '2026-11-01T05:30:00.000Z', '2026-11-01T07:00:00.000Z'])
    expect([localText('2026-11-01T05:30:00.000Z', 'America/New_York'), localText('2026-11-01T06:30:00.000Z', 'America/New_York')]).toEqual(['2026-11-01T01:30', '2026-11-01T01:30'])
  })

  test("is in the machine's time zone without one", () => {
    for (const local of ['2026-02-01T18:30', '2026-07-01T00:00', '2026-02-01T18:30:15.250']) {
      const instant = instantOf(local)!
      expect(instant).toBe(new Date(local).toISOString())
      expect(localText(instant)).toBe(local)
    }
    // Bun's tests run in UTC, so one in another time zone is asked by itself
    const script = `import { instantOf, localText } from '${join(import.meta.dir, '../src/canvas/core/local-time.ts')}'
      const all = ['2026-02-01T15:30', '2026-03-08T02:30', '2026-11-01T01:30', '2026-07-01T00:00']
      console.log(JSON.stringify([localText('2026-02-01T18:30:00.000Z'), all.map((local) => instantOf(local)), all.map((local) => new Date(local).toISOString())]))`
    const asked = (TZ: string) => JSON.parse(Bun.spawnSync([process.execPath, '-e', script], { env: { ...process.env, TZ } }).stdout.toString()) as [string, string[], string[]]
    const [local, ours, languages] = asked('America/New_York')
    expect([local, ours]).toEqual(['2026-02-01T13:30', languages])
    expect(asked('America/Sao_Paulo')[0]).toBe('2026-02-01T15:30')
  })

  test("is nothing for a text that says none, a field that has no whole date yet, and one whose year is being typed", () => {
    expect(localText('tomorrow')).toBe('')
    for (const local of ['', 'tomorrow', '0002-02-01T18:30', '0202-02-01T18:30']) expect([local, instantOf(local, 'America/Sao_Paulo')]).toEqual([local, null])
  })

  test('is the last there can be for the last instant, ahead of UTC too', () => {
    const last = new Date(8.64e15).toISOString()
    expect([localText(last, 'Asia/Tokyo'), localText(last, 'America/Sao_Paulo')]).toEqual(['+275760-09-13T00:00', '+275760-09-12T21:00'])
  })
})

test("a story's time zone is one that this browser knows, or the machine's", () => {
  expect(zoneSaid('America/Sao_Paulo')).toBe('America/Sao_Paulo')
  for (const other of [undefined, null, 3, '', 'Mars/Olympus', { id: 'UTC' }]) expect(zoneSaid(other)).toBeUndefined()
})

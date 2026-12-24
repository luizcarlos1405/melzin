// How the server follows a file to its last write, when Vite's watcher tells of its first change and
// drops the next ones (watch.test.ts tries it on a server, with Vite's own watcher).

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, jest, test } from 'bun:test'
import { EventEmitter } from 'node:events'
import { readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { followWrites, isMissed, lookAfter } from '../src/writes.ts'

describe('what a look at a file finds', () => {
  const said = (text?: string) => () => text

  test('a file written since it was heard of, or back after it was gone, has a change to tell of; one as it was, or gone, has none', () => {
    expect(isMissed({ version: 'first' }, 'second', said('one'))).toBe(true)
    expect(isMissed({ version: undefined }, 'second', said('one'))).toBe(true)
    expect(isMissed({ version: 'first' }, 'first', said('one'))).toBe(false)
    expect(isMissed({ version: 'first' }, undefined, said())).toBe(false)
    expect(isMissed({ version: undefined }, undefined, said())).toBe(false)
  })

  test('one told of again has a change too, unless it says the same', () => {
    expect(isMissed({ version: 'first', text: 'one' }, 'second', said('two'))).toBe(true)
    expect(isMissed({ version: 'first', text: 'one' }, 'second', said('one'))).toBe(false)
  })

  test('comes once the watcher drops nothing more, and twice as long after as the one before, up to 2 s', () => {
    expect(lookAfter(0)).toBeGreaterThan(50)
    expect([0, 1, 2, 3, 4, 5, 6, 99].map(lookAfter)).toEqual([60, 120, 240, 480, 960, 1920, 1920, 1920])
  })
})

describe('followWrites', () => {
  let folder: string
  let files = 0
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'melzin-writes-'))
  })
  afterAll(() => rm(folder, { recursive: true, force: true }))
  beforeEach(() => void jest.useFakeTimers())
  afterEach(() => void jest.useRealTimers())

  const pass = (ms: number) => void jest.advanceTimersByTime(ms)

  /**
   * A file, and a watcher that tells of it when the test says so. `told` has what the file said each
   * time it was told of, by a listener there before the follower, as Vite's own are.
   */
  function followed(onTold?: (path: string) => void) {
    const path = join(folder, `file-${++files}.txt`)
    writeFileSync(path, 'first')
    const watcher = new EventEmitter()
    const told: string[] = []
    watcher.on('change', (file: string) => {
      told.push(readFileSync(file, 'utf8'))
      onTold?.(file)
    })
    return { path, watcher, told, writes: followWrites(watcher) }
  }

  test('a file written again with nothing said of it is told of again, once, as the watcher tells of a change', () => {
    const { path, watcher, told } = followed()
    const all: unknown[][] = []
    watcher.on('all', (...args) => all.push(args))
    watcher.emit('change', path)
    writeFileSync(path, 'half')
    writeFileSync(path, 'second')
    pass(59)
    expect(told).toEqual(['first'])
    pass(1)
    expect(told).toEqual(['first', 'second'])
    expect(all).toEqual([['change', path]])
    pass(10_000)
    expect(told).toEqual(['first', 'second'])
  })

  test('so is one written as it is being read for the first time', () => {
    let read = 0
    const { path, watcher, told } = followed((file) => {
      if (++read === 1) writeFileSync(file, 'second')
    })
    watcher.emit('change', path)
    pass(60)
    expect(told).toEqual(['first', 'second'])
  })

  test('so is one just added, and one that was gone when it was heard of', () => {
    const { path, watcher, told } = followed()
    watcher.emit('add', path)
    writeFileSync(path, 'second')
    pass(60)
    expect(told).toEqual(['second'])

    rmSync(path)
    watcher.emit('add', path)
    writeFileSync(path, 'back')
    pass(120)
    expect(told).toEqual(['second', 'back'])
  })

  test('a file is another version by its time alone, by its size alone, or by being another file put in its place', () => {
    const [then, later] = [new Date(2026, 0, 1), new Date(2026, 0, 2)]
    const write = (path: string, text: string, time: Date) => {
      writeFileSync(path, text)
      utimesSync(path, time, time)
    }
    const ways: Record<string, (path: string) => void> = {
      bbb: (path) => write(path, 'bbb', later),
      cccc: (path) => write(path, 'cccc', then),
      ddd: (path) => {
        write(`${path}.new`, 'ddd', then)
        renameSync(`${path}.new`, path)
      },
    }
    for (const [text, writeAgain] of Object.entries(ways)) {
      const { path, watcher, told } = followed()
      write(path, 'aaa', then)
      watcher.emit('change', path)
      writeAgain(path)
      pass(60)
      expect(told).toEqual(['aaa', text])
    }
  })

  test('one the watcher tells of twice is looked at once, after the second', () => {
    const { path, watcher, told } = followed()
    watcher.emit('change', path)
    pass(50)
    watcher.emit('change', path)
    writeFileSync(path, 'second')
    pass(59)
    expect(told).toEqual(['first', 'first'])
    pass(1)
    expect(told).toEqual(['first', 'first', 'second'])
    pass(10_000)
    expect(told).toEqual(['first', 'first', 'second'])
  })

  test("a file left as it was isn't told of again, nor is one that's gone", () => {
    const { path, watcher, told } = followed()
    watcher.emit('change', path)
    pass(10_000)
    expect(told).toEqual(['first'])
    watcher.emit('change', path)
    rmSync(path)
    pass(10_000)
    expect(told).toEqual(['first', 'first'])
  })

  test('one written twice again and again, each time as soon as it is told of, always ends as it was last written', () => {
    const { path, watcher, told } = followed()
    for (let time = 0; time < 20; time++) {
      writeFileSync(path, `half ${time}`)
      watcher.emit('change', path)
      writeFileSync(path, `whole ${time}`)
      pass(lookAfter(time))
      expect(told.at(-1)).toBe(`whole ${time}`)
    }
    // Left for a moment, it's looked at as soon as the first time
    pass(2_000)
    writeFileSync(path, 'half')
    watcher.emit('change', path)
    writeFileSync(path, 'whole')
    pass(60)
    expect(told.at(-1)).toBe('whole')
  })

  test('one that a listener writes in its own way each time it hears of it is told of twice more, as the watcher tells of it once', () => {
    const { path, watcher, told } = followed((file) => writeFileSync(file, 'formatted'))
    // The watcher tells of a change once 50 ms have gone by since it last did
    let quiet = 0
    watcher.on('change', () => {
      if (Date.now() < quiet) return
      quiet = Date.now() + 50
      setTimeout(() => watcher.emit('change', path), 1)
    })
    writeFileSync(path, 'saved')
    quiet = Date.now() + 50
    watcher.emit('change', path)
    pass(60_000)
    expect(told).toEqual(['saved', 'formatted', 'formatted'])
  })

  test('nothing more is told once it is closed', () => {
    const { path, watcher, told, writes } = followed()
    watcher.emit('change', path)
    writeFileSync(path, 'second')
    writes.close()
    pass(10_000)
    expect(told).toEqual(['first'])
    // Nor of a file the watcher still tells of
    for (const event of ['add', 'change']) {
      watcher.emit(event, path)
      writeFileSync(path, `after ${event}`)
      pass(10_000)
    }
    expect(told).toEqual(['first', 'after add'])
  })
})

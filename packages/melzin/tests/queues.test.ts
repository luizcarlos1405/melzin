// Work queued under keys: one piece after another under each, whatever becomes of it, with no key
// waiting for another.

import { describe, expect, test } from 'bun:test'
import { Queues } from '../src/queues.ts'

/** Work that ends when the test says so, and that notes in `log` when it starts. */
function work(log: string[], name: string) {
  const { promise, resolve, reject } = Promise.withResolvers<string>()
  const start = () => {
    log.push(name)
    return promise
  }
  return { start, end: () => resolve(name), fail: () => reject(new Error(name)) }
}

/** Lets all that can go on without the test go on. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('Queues', () => {
  test('one piece of work starts once those added before it under its key are done', async () => {
    const queues = new Queues()
    const log: string[] = []
    const [first, second, third] = [work(log, 'first'), work(log, 'second'), work(log, 'third')]
    const results = [first, second, third].map((each) => queues.add('note', each.start))
    await settle()
    expect(log).toEqual(['first'])
    third.end()
    first.end()
    await settle()
    expect(log).toEqual(['first', 'second'])
    second.end()
    expect(await Promise.all(results)).toEqual(['first', 'second', 'third'])
  })

  test('and once one that fails has, which only the one who added it hears of', async () => {
    const queues = new Queues()
    const log: string[] = []
    const [first, second] = [work(log, 'first'), work(log, 'second')]
    const [failed, done] = [queues.add('note', first.start), queues.add('note', second.start)]
    first.fail()
    await expect(failed).rejects.toThrow('first')
    second.end()
    expect(await done).toBe('second')
  })

  test('work under another key waits for none of it', async () => {
    const queues = new Queues()
    const log: string[] = []
    void queues.add('slow', work(log, 'slow').start)
    void queues.add('quick', work(log, 'quick').start)
    await settle()
    expect(log).toEqual(['slow', 'quick'])
  })

  test('done waits for what was added until then under the keys it names, and for nothing else', async () => {
    const queues = new Queues()
    const log: string[] = []
    const [first, second, fails, later] = [work(log, 'first'), work(log, 'second'), work(log, 'fails'), work(log, 'later')]
    void queues.add('note', first.start)
    void queues.add('note', second.start)
    queues.add('card', fails.start).catch(() => {})
    void queues.add('other', work(log, 'other').start)
    void queues.done('note', 'card', 'nothing').then(() => log.push('done'))
    void queues.done('nothing').then(() => log.push('nothing to wait for'))
    void queues.add('note', later.start)
    await settle()
    expect(log).toEqual(['first', 'fails', 'other', 'nothing to wait for'])
    first.end()
    second.end()
    await settle()
    expect(log).not.toContain('done')
    fails.fail()
    await settle()
    expect(log).toEqual(['first', 'fails', 'other', 'nothing to wait for', 'second', 'later', 'done'])
  })

  test('a key whose work is all done starts the next at once', async () => {
    const queues = new Queues()
    for (const name of ['first', 'second']) expect(await queues.add('note', async () => name)).toBe(name)
  })
})

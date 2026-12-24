import { describe, expect, test } from 'bun:test'
import { eventName, withCallbackLoggers } from '../src/client/callbacks.ts'

function logged() {
  const calls: [string, unknown[]][] = []
  return { calls, log: (prop: string, args: unknown[]) => void calls.push([prop, args]) }
}

describe('withCallbackLoggers', () => {
  test('an on* prop the args lack reads as a logger, the same one every time', () => {
    const { calls, log } = logged()
    const args = withCallbackLoggers<Record<string, any>>({ question: 'Lunch?' }, log)
    expect(typeof args.onvote).toBe('function')
    expect(args.onvote).toBe(args.onvote)
    expect(args.onvote.name).toBe('onvote')
    args.onvote({ optionId: 'pizza' })
    args.onSelectRow(3, 'x')
    expect(calls).toEqual([
      ['onvote', [{ optionId: 'pizza' }]],
      ['onSelectRow', [3, 'x']],
    ])
  })

  test('it shows through `in` and property descriptors, as Svelte reads props', () => {
    const args = withCallbackLoggers<Record<string, any>>({}, () => {})
    expect('onvote' in args).toBe(true)
    expect(Object.getOwnPropertyDescriptor(args, 'onvote')?.value).toBe(args.onvote)
    // Spreading copies only what the story set, so a rest prop doesn't grow loggers.
    expect(Object.keys({ ...args })).toEqual([])
  })

  test("one to leave out isn't there unless the story sets it, which is then logged", () => {
    const { calls, log } = logged()
    const target: Record<string, any> = { onselect: () => 'own' }
    const args = withCallbackLoggers(target, log, ['ondelete', 'onselect', 'onlyStep'])
    expect([args.ondelete, args.onlyStep]).toEqual([undefined, undefined])
    expect(['ondelete' in args, 'onselect' in args, 'onsave' in args]).toEqual([false, true, true])
    expect(Object.getOwnPropertyDescriptor(args, 'ondelete')).toBeUndefined()
    expect(args.onselect('pizza')).toBe('own')
    // As play's updateArgs sets one, and its resetArgs takes it away
    target.ondelete = () => 'set later'
    expect(args.ondelete()).toBe('set later')
    delete target.ondelete
    expect(args.ondelete).toBeUndefined()
    args.onsave()
    expect(calls).toEqual([
      ['onselect', ['pizza']],
      ['ondelete', []],
      ['onsave', []],
    ])
  })

  test("a callback the story sets is logged as it runs, and gives back what it returns", async () => {
    const { calls, log } = logged()
    const own = (count: number) => Promise.resolve(count * 2)
    const args = withCallbackLoggers<Record<string, any>>({ onsave: own }, log)
    expect(args.onsave).not.toBe(own)
    expect(args.onsave).toBe(args.onsave)
    expect(args.onsave.name).toBe('own')
    expect(Object.getOwnPropertyDescriptor(args, 'onsave')?.value).toBe(args.onsave)
    expect({ ...args }.onsave).toBe(args.onsave)
    expect(await args.onsave(21)).toBe(42)
    expect(calls).toEqual([['onsave', [21]]])
  })

  test('a new callback for the same prop gets its own wrapper, as an edit sets the args again', () => {
    const { calls, log } = logged()
    const target: Record<string, any> = { onsave: () => 'first' }
    const args = withCallbackLoggers(target, log)
    const first = args.onsave
    target.onsave = () => 'second'
    expect(args.onsave).not.toBe(first)
    expect(args.onsave()).toBe('second')
    expect(first()).toBe('first')
    expect(calls).toEqual([
      ['onsave', []],
      ['onsave', []],
    ])
  })

  test("what isn't a function stays as the story set it, and other names don't get loggers", () => {
    const render = () => 'not a callback'
    const args = withCallbackLoggers<Record<string, any>>({ onclose: undefined, onlabel: 'Close', question: 'Lunch?', render }, () => {})
    expect(args.onclose).toBeUndefined()
    expect(args.onlabel).toBe('Close')
    expect(args.question).toBe('Lunch?')
    expect(args.render).toBe(render)
    expect(args.on).toBeUndefined()
    expect(args.one).toBeFunction() // on + letter: Melzin's naming rule for callbacks
    expect(args.title).toBeUndefined()
    expect((args as Record<PropertyKey, unknown>)[Symbol.iterator]).toBeUndefined()
  })

  test("a callback frozen in place stays the story's own, as a proxy has to give it back", () => {
    const { calls, log } = logged()
    const own = () => 'own'
    const args = withCallbackLoggers<Record<string, any>>(Object.freeze({ onvote: own }), log)
    expect(args.onvote).toBe(own)
    expect(Object.getOwnPropertyDescriptor(args, 'onvote')?.value).toBe(own)
    args.onvote()
    expect(calls).toEqual([])
  })

  test('wrapping twice gives back the same args', () => {
    const args = withCallbackLoggers({}, () => {})
    expect(withCallbackLoggers(args, () => {})).toBe(args)
  })
})

test('eventName drops on and lowercases what follows', () => {
  expect([eventName('onvote'), eventName('onVote'), eventName('onSelectRow')]).toEqual(['vote', 'vote', 'selectRow'])
})

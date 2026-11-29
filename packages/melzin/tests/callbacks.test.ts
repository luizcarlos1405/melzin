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

  test("what the story sets stays as it set it, and other names don't get loggers", () => {
    const own = () => 'own'
    const args = withCallbackLoggers<Record<string, any>>({ onvote: own, onclose: undefined, question: 'Lunch?' }, () => {})
    expect(args.onvote).toBe(own)
    expect(args.onclose).toBeUndefined()
    expect(args.question).toBe('Lunch?')
    expect(args.on).toBeUndefined()
    expect(args.one).toBeFunction() // on + letter: Melzin's naming rule for callbacks
    expect(args.title).toBeUndefined()
    expect((args as Record<PropertyKey, unknown>)[Symbol.iterator]).toBeUndefined()
  })

  test('wrapping twice gives back the same args', () => {
    const args = withCallbackLoggers({}, () => {})
    expect(withCallbackLoggers(args, () => {})).toBe(args)
  })
})

test('eventName drops on and lowercases what follows', () => {
  expect([eventName('onvote'), eventName('onVote'), eventName('onSelectRow')]).toEqual(['vote', 'vote', 'selectRow'])
})

import { describe, expect, test } from 'bun:test'
import { decorateStory, type LabeledDecorator, type Layer } from '../src/client/decorate.ts'
import { StoryError } from '../src/client/errors.ts'
import type { Decorator, StoryContext } from '../src/types.ts'

const Card = Object.assign(() => {}, { displayName: 'Card' })
const Frame = Object.assign(() => {}, { displayName: 'Frame' })
const Padding = Object.assign(() => {}, { displayName: 'Padding' })

const context = (args: Record<string, unknown> = { title: 'Hi' }) =>
  ({ id: 'card--typical', name: 'Typical', title: 'Card', args, parameters: {}, component: Card }) as unknown as StoryContext

const labeled = (...decorators: Decorator[]): LabeledDecorator[] => decorators.map((decorator, index) => ({ decorator, label: `decorator ${index + 1}` }))

/** A layer as nested names and props, outermost first, to compare. */
function shape(layer: Layer | undefined): unknown[] {
  if (layer === undefined) return []
  return [[(layer.Component as unknown as { displayName: string }).displayName, layer.props], ...shape(layer.inner)]
}

describe('decorateStory', () => {
  test('with no decorators, renders the component with the args', () => {
    expect(shape(decorateStory(context(), []))).toEqual([['Card', { title: 'Hi' }]])
  })

  test('the first decorator is the innermost', () => {
    const layer = decorateStory(context(), labeled(() => Padding, () => ({ Component: Frame, props: { label: 'outer' } })))
    expect(shape(layer)).toEqual([
      ['Frame', { label: 'outer' }],
      ['Padding', {}],
      ['Card', { title: 'Hi' }],
    ])
  })

  test('returning the story leaves it as it is, and runs the decorator once', () => {
    let calls = 0
    const layer = decorateStory(
      context(),
      labeled((story) => {
        calls++
        return story()
      }),
    )
    expect(shape(layer)).toEqual([['Card', { title: 'Hi' }]])
    expect(calls).toBe(1)
  })

  test('a decorator can render its story with other args, which inner decorators see', () => {
    const seen: unknown[] = []
    const layer = decorateStory(
      context(),
      labeled(
        (story, { args }) => {
          seen.push(args)
          return story()
        },
        (story, { args }) => story({ args: { ...args, title: 'Changed' } }),
      ),
    )
    expect(shape(layer)).toEqual([['Card', { title: 'Changed' }]])
    expect(seen).toEqual([{ title: 'Changed' }])
  })

  test('a decorator can wrap what its story returned', () => {
    const layer = decorateStory(
      context(),
      labeled((story) => {
        const inner = story()
        return { Component: Frame, props: { around: (inner.Component as unknown as { displayName: string }).displayName } }
      }),
    )
    expect(shape(layer)).toEqual([
      ['Frame', { around: 'Card' }],
      ['Card', { title: 'Hi' }],
    ])
  })

  test('says which decorator returned something it can\'t render', () => {
    expect(() => decorateStory(context(), labeled(() => Frame, (() => undefined) as unknown as Decorator))).toThrow(
      new StoryError('Decorator 2 returned nothing. A decorator returns a Svelte component, { Component, props }, or what calling the story it gets returned.'),
    )
    expect(() => decorateStory(context(), labeled((() => ({ props: {} })) as unknown as Decorator))).toThrow('Decorator 1 returned an object without a Component')
  })
})

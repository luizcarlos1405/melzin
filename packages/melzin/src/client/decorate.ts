// Applies a story's decorators the way Storybook's Svelte renderer does, and returns what to render:
// a layer per decorator, each holding the layer inside it, with the story's component at the core.

import type { AnyComponent, Decorator, StoryContext, StoryResult } from '../types.ts'
import { StoryError } from './errors.ts'

/** One layer to render: a component and its props, around `inner` when it's a decorator. */
export interface Layer {
  Component: AnyComponent
  props: Record<string, unknown>
  /** What this layer wraps, passed to it as `children`. */
  inner?: Layer
}

/** A decorator, and where it comes from for messages: "the preview file's decorator 1". */
export interface LabeledDecorator {
  decorator: Decorator
  label: string
}

/**
 * The layers for a story, outermost first. `decorators` go from the innermost (the story's own) to
 * the outermost (the preview file's), as in Storybook. A decorator returns a component, a
 * `{ Component, props }`, or the result of calling the story it gets, which leaves the story as it is.
 * Calling the story with `{ args }` renders it with those args instead.
 */
export function decorateStory(context: StoryContext, decorators: readonly LabeledDecorator[]): Layer {
  const render = (current: StoryContext): Layer => ({ Component: current.component, props: current.args })
  const decorated = decorators.reduce<(current: StoryContext) => Layer>(
    (inner, { decorator, label }) =>
      (current) => {
        let story: Layer | undefined
        const result = decorator((update) => {
          story = inner(update === undefined ? current : { ...current, ...pickUpdate(update) })
          return story
        }, current)
        story ??= inner(current)
        if (result === story) return story
        return { ...layerOf(result, label), inner: story }
      },
    render,
  )
  return decorated(context)
}

/** What a decorator may change when it calls its story: Storybook lets it pass new args and parameters. */
function pickUpdate(update: { args?: unknown; parameters?: unknown }): Partial<StoryContext> {
  const picked: Partial<StoryContext> = {}
  if (update.args !== undefined) picked.args = update.args as StoryContext['args']
  if (update.parameters !== undefined) picked.parameters = update.parameters as StoryContext['parameters']
  return picked
}

function layerOf(result: AnyComponent | StoryResult | undefined, label: string): Omit<Layer, 'inner'> {
  if (typeof result === 'function') return { Component: result, props: {} }
  if (result !== null && typeof result === 'object' && typeof result.Component === 'function') {
    return { Component: result.Component, props: result.props ?? {} }
  }
  throw new StoryError(
    `${capitalize(label)} returned ${describe(result)}. A decorator returns a Svelte component, ` +
      '{ Component, props }, or what calling the story it gets returned.',
  )
}

function describe(value: unknown): string {
  if (value === undefined) return 'nothing'
  if (value === null) return 'null'
  if (typeof value === 'object') return 'an object without a Component'
  return `a ${typeof value}`
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

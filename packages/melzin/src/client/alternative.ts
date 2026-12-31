// The stories an alternative shows in: those of the view it stands in for (directions.ts), made from their file's
// module for the frame to compose as it does any other's (compose.ts).

import { isPlainObject } from '../plain.ts'
import type { StoryContext } from '../types.ts'

type Module = Record<string, unknown>

/**
 * The module of a stories file with `view` in the place of the one it names, which goes by its own path rather than
 * the title the file has (csf.ts does so for its id).
 */
export function storiesFor(view: unknown, stories: Module, takesProps: boolean): Module {
  const { default: meta, ...named } = stories
  if (!isPlainObject(meta)) return stories // the frame says what's wrong with it
  const own = { ...without(meta, ['title']), component: view }
  if (takesProps) return { ...named, default: own }
  const ofDesign = Object.entries(named).map(([name, story]) => [name, isPlainObject(story) ? storyOfDesign(story, meta) : story])
  return { ...Object.fromEntries(ofDesign), default: without(own, ['args', 'play', 'decorators']) }
}

/**
 * A story of a view that takes no props, which is a design as it's written, the same in every story: it sets no args, and
 * doesn't play, as what a play clicks may not be there. What decorates it gets the args that it does around the current
 * version, as it may make the box the view is in with them.
 */
function storyOfDesign(story: Module, meta: Module): Module {
  const args = { ...argsOf(meta), ...argsOf(story) }
  const decorators = [...decoratorsOf(story), ...decoratorsOf(meta)].map((decorator) =>
    typeof decorator === 'function' ? (render: unknown, context: StoryContext) => decorator(render, { ...context, args: { ...context.args, ...args } }) : decorator,
  )
  return { ...without(story, ['args', 'play']), decorators }
}

const argsOf = ({ args }: Module): Module => (isPlainObject(args) ? args : {})
const decoratorsOf = ({ decorators = [] }: Module): unknown[] => (Array.isArray(decorators) ? decorators : [decorators])

function without(from: Module, names: readonly string[]): Module {
  return Object.fromEntries(Object.entries(from).filter(([name]) => !names.includes(name)))
}

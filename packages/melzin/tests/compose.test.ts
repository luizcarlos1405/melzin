import { describe, expect, test } from 'bun:test'
import { composeStory, mergeParameters, previewAnnotations } from '../src/client/compose.ts'
import { StoryError } from '../src/client/errors.ts'

// Svelte 5 components are functions; these stand in for them.
const Poll = () => {}
const Wrapper = () => {}
const file = 'src/Poll.stories.ts'

function compose(stories: Record<string, unknown>, exportName = 'Typical', preview: Record<string, unknown> = {}) {
  return composeStory({ file, exportName, stories, preview })
}

function composeError(stories: Record<string, unknown>, exportName = 'Typical', preview: Record<string, unknown> = {}): string {
  try {
    compose(stories, exportName, preview)
  } catch (error) {
    expect(error).toBeInstanceOf(StoryError)
    return (error as Error).message
  }
  throw new Error('expected a StoryError')
}

describe('composeStory', () => {
  test('merges args shallowly: the preview file, then the default export, then the story', () => {
    const story = compose(
      { default: { component: Poll, args: { question: 'Lunch?', options: ['a'] } }, Typical: { args: { options: ['b'] } } },
      'Typical',
      { default: { args: { tone: 'warm', question: 'From the preview' } } },
    )
    expect(story.args).toEqual({ tone: 'warm', question: 'Lunch?', options: ['b'] })
    expect(story.component).toBe(Poll)
  })

  test('merges parameters deeply, with arrays and other values replaced', () => {
    const story = compose(
      { default: { component: Poll, parameters: { a: { x: 1, list: [1, 2] }, melzin: { now: '2030-01-01T00:00:00Z' } } }, Typical: { parameters: { a: { y: 2, list: [3] } } } },
      'Typical',
      { parameters: { a: { z: 0 }, b: true } },
    )
    expect(story.parameters).toEqual({ a: { z: 0, x: 1, y: 2, list: [3] }, b: true, melzin: { now: '2030-01-01T00:00:00Z' } })
    expect(story.now).toBe(Date.UTC(2030, 0, 1))
  })

  test('stacks decorators from the story outward to the preview file', () => {
    const named = (name: string) => Object.assign(() => Wrapper, { label: name })
    const story = compose(
      { default: { component: Poll, decorators: [named('meta')] }, Typical: { decorators: named('story') } },
      'Typical',
      { decorators: [named('preview 1'), named('preview 2')] },
    )
    expect(story.decorators.map((entry) => (entry.decorator as unknown as { label: string }).label)).toEqual(['story', 'meta', 'preview 1', 'preview 2'])
    expect(story.decorators.map((entry) => entry.label)).toEqual([
      'the story Typical\'s decorator 1',
      `the default export of ${file}'s decorator 1`,
      "the preview file's decorator 1",
      "the preview file's decorator 2",
    ])
  })

  test("takes the story's play, else the default export's", () => {
    const own = async () => {}
    const shared = async () => {}
    expect(compose({ default: { component: Poll, play: shared }, Typical: { play: own } }).play).toBe(own)
    expect(compose({ default: { component: Poll, play: shared }, Typical: {} }).play).toBe(shared)
    expect(compose({ default: { component: Poll }, Typical: {} }).play).toBeUndefined()
  })

  test('names the story like Storybook, with its id from the title', () => {
    const story = compose({ default: { component: Poll }, AsDesigned: {} }, 'AsDesigned')
    expect([story.id, story.name, story.title]).toEqual(['src-poll--as-designed', 'As Designed', 'src/Poll'])
    const titled = compose({ default: { component: Poll, title: 'Polls/Poll' }, Typical: { name: 'Usual' } })
    expect([titled.id, titled.name, titled.title]).toEqual(['polls-poll--typical', 'Usual', 'Polls/Poll'])
  })

  test('keeps the preview file\'s context', () => {
    const context = () => new Map()
    expect(compose({ default: { component: Poll }, Typical: {} }, 'Typical', { default: { context } }).context).toBe(context)
  })

  test('explains what it can\'t render', () => {
    expect(composeError({ Typical: {} })).toContain('has no default export')
    expect(composeError({ default: { component: Poll }, Typical: {} }, 'Missing')).toBe(`${file} has no story named Missing. Its stories: Typical.`)
    expect(composeError({ default: { component: Poll, excludeStories: ['Typical'] }, Typical: {} })).toContain('has no story named Typical')
    expect(composeError({ default: { component: Poll }, Typical: {} }, '')).toBe("The frame's address names no story (?story=…). Its stories: Typical.")
    expect(composeError({ default: {}, Typical: {} })).toContain('has no component')
    expect(composeError({ default: { component: 'Poll' }, Typical: {} })).toContain("isn't a Svelte component")
    expect(composeError({ default: { component: Poll }, Typical: () => ({}) })).toContain('a CSF 2 story')
    expect(composeError({ default: { component: Poll }, Typical: [] })).toContain("isn't a story")
    expect(composeError({ default: { component: Poll }, Typical: { render: () => ({}) } })).toBe("The story Typical sets render, which Melzin doesn't support yet. Melzin renders the component with the story's args.")
    expect(composeError({ default: { component: Poll, loaders: [] }, Typical: {} })).toContain('sets loaders')
    expect(composeError({ default: { component: Poll }, Typical: {} }, 'Typical', { beforeEach: () => {} })).toContain('The preview file sets beforeEach')
    expect(composeError({ default: { component: Poll }, Typical: { args: [] } })).toContain("args in the story Typical isn't an object")
    expect(composeError({ default: { component: Poll }, Typical: { decorators: ['x'] } })).toContain("The story Typical's decorator 1 isn't a function")
    expect(composeError({ default: { component: Poll }, Typical: { play: 'click' } })).toContain("play in the story Typical isn't a function")
    expect(composeError({ default: { component: Poll }, Typical: { parameters: { melzin: { now: 'soon' } } } })).toContain("parameters.melzin.now isn't a date")
  })
})

describe('previewAnnotations', () => {
  test('reads a default export and named exports, the default winning', () => {
    expect(previewAnnotations({ decorators: ['named'], parameters: { a: 1 }, default: { decorators: ['default'] } })).toEqual({ decorators: ['default'], parameters: { a: 1 } })
  })
})

describe('mergeParameters', () => {
  test('skips undefined values and non-objects', () => {
    expect(mergeParameters(undefined, { a: 1, b: undefined }, null, { b: 2 })).toEqual({ a: 1, b: 2 })
  })

  test("doesn't share objects with its sources", () => {
    const source = { a: { b: 1 } }
    const merged = mergeParameters(source) as { a: { b: number } }
    merged.a.b = 2
    expect(source.a.b).toBe(1)
  })
})

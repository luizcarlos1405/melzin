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
      { default: { component: Poll, parameters: { a: { x: 1, list: [1, 2] }, layout: 'fullscreen' } }, Typical: { parameters: { a: { y: 2, list: [3] } } } },
      'Typical',
      { parameters: { a: { z: 0 }, b: true } },
    )
    expect(story.parameters).toEqual({ a: { z: 0, x: 1, y: 2, list: [3] }, b: true, layout: 'fullscreen' })
  })

  test("the frozen clock shows the story's now, else its file's, else the preview file's", () => {
    const meta = { component: Poll, now: '2031-01-01T00:00:00Z' }
    expect(compose({ default: meta, Typical: { now: new Date(Date.UTC(2032, 0, 1)) } }, 'Typical', { now: 0 }).now).toBe(Date.UTC(2032, 0, 1))
    // Text stays as it's written: with no offset, it's a time in the story's time zone
    expect(compose({ default: meta, Typical: {} }, 'Typical', { now: 0 }).now).toBe('2031-01-01T00:00:00Z')
    expect(compose({ default: { component: Poll }, Typical: {} }, 'Typical', { default: { now: 86_400_000 } }).now).toBe(86_400_000)
    expect(compose({ default: { component: Poll }, Typical: {} }, 'Typical').now).toBeUndefined()
  })

  test("the time zone is the story's, else its file's, else the preview file's, else the machine's", () => {
    const meta = { component: Poll, timeZone: 'Asia/Tokyo' }
    expect(compose({ default: meta, Typical: { timeZone: 'America/Sao_Paulo' } }, 'Typical', { timeZone: 'UTC' }).timeZone).toBe('America/Sao_Paulo')
    expect(compose({ default: meta, Typical: { timeZone: undefined } }, 'Typical', { timeZone: 'UTC' }).timeZone).toBe('Asia/Tokyo')
    expect(compose({ default: { component: Poll }, Typical: {} }, 'Typical', { default: { timeZone: 'UTC' } }).timeZone).toBe('UTC')
    expect(compose({ default: { component: Poll }, Typical: {} })).not.toHaveProperty('timeZone')
  })

  test("has the limits that its file says, and its own", () => {
    const meta = { component: Poll, limits: { question: 80, 'options[].label': 30 } }
    expect(compose({ default: meta, Typical: { limits: { question: [10, 40], options: 'fixed' } } }).limits).toEqual({ file: meta.limits, own: { question: [10, 40], options: 'fixed' } })
    expect(compose({ default: meta, Typical: { limits: 'fixed' } }).limits).toEqual({ file: meta.limits, own: 'fixed' })
    expect(compose({ default: { component: Poll }, Typical: {} }).limits).toEqual({ file: undefined, own: undefined })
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
    expect(composeError({ default: { component: Poll }, Typical: { now: 'soon' } })).toBe(
      "now in the story Typical isn't a date: it's \"soon\". Use a Date, an ISO string like '2026-03-01T09:00:00Z', or milliseconds.",
    )
    expect(composeError({ default: { component: Poll }, Typical: { timeZone: 'Sao_Paulo' } })).toBe(
      "timeZone in the story Typical isn't a time zone this browser knows: it's \"Sao_Paulo\". Use an IANA name like 'America/Sao_Paulo', or 'UTC'.",
    )
    expect(composeError({ default: { component: Poll, timeZone: -3 }, Typical: {} })).toStartWith(`timeZone in the default export of ${file} isn't a time zone this browser knows: it's number -3.`)
    expect(composeError({ default: { component: Poll }, Typical: { timeZone: ['UTC'] } })).toStartWith("timeZone in the story Typical isn't a time zone this browser knows: it's an array.")
    expect(composeError({ default: { component: Poll }, Typical: {} }, 'Typical', { timeZone: '' })).toStartWith("timeZone in the preview file isn't a time zone this browser knows: it's \"\".")
    expect(composeError({ default: { component: Poll }, Typical: { limits: { question: 0 } } })).toBe(
      "limits in the story Typical says question: 0, which isn't a limit. A limit is the most characters or items the app sends, the least and the most, or 'fixed', like limits: { title: 80, options: [2, 10], icon: 'fixed' }.",
    )
    expect(composeError({ default: { component: Poll, limits: 25 }, Typical: {} })).toStartWith(`limits in the default export of ${file} isn't an object of limits by arg, like limits: {`)
    // Melzin's settings are at the top of a story, not in parameters.melzin
    expect(composeError({ default: { component: Poll }, Typical: { parameters: { melzin: { now: '2030-05-01T08:00:00Z' } } } })).toBe(
      "The story Typical sets parameters.melzin.now, which is now at the top, next to args: now: '2030-05-01T08:00:00Z'.",
    )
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

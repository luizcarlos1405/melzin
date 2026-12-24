// Where the check looks for what a view can't hold, and what it makes of what the page answers, with a page
// that this makes up: it says how long a page can take, one that stops answering, and one that never renders
// the same twice. In a real browser: limits.test.ts.

import { describe, expect, spyOn, test } from 'bun:test'
import type { Fields } from '../src/analyzer/shape.ts'
import type { InPageProblem, Problem } from '../src/canvas/core/checks.ts'
import type { PageSaid } from '../src/canvas/core/inspector.ts'
import type { Design } from '../src/canvas/core/types.ts'
import { TimeUp, type OpenPage } from '../src/canvas/server/pages.ts'
import { pathText, sizeOf, type Change } from '../src/hostile/change.ts'
import type { StoryOutline } from '../src/hostile/outline.ts'
import { limitsIn, searchedDesigns, type LimitsOptions } from '../src/routes/limits.ts'
import type { StoryEntry, StoryFile } from '../src/stories.ts'

/** A design of a story: `src/Poll.stories.ts:AsDesigned` at a size and in a theme. */
const designOf = (ref: string, size = 'mobile', theme = 'light'): Design => ({ id: `${ref}:${size}:${theme}`, url: '/', name: size, ref, section: 'a', width: 390, size, theme })

describe('the designs it looks in', () => {
  const file = (name: string, stories: string[], view?: StoryFile['view']): StoryFile => ({
    file: name,
    title: name,
    stories: stories.map((story): StoryEntry => ({ id: story, file: name, story, name: story, title: name })),
    problems: [],
    ...(view === undefined ? {} : { view }),
  })
  const searched = (designs: Design[], files: StoryFile[]) => [...searchedDesigns(designs, files)].map(([id, { file, main, isMain }]) => `${id} for ${file.file}, ${isMain ? 'the main one' : `beside ${main}`}`)

  test('each story of a file, once at each size, and which is the main one: AsDesigned, else the first', () => {
    const files = [file('Poll.stories.ts', ['Closed', 'AsDesigned']), file('Row.stories.ts', ['Long', 'Short'])]
    const refs = ['Poll.stories.ts:Closed', 'Poll.stories.ts:AsDesigned', 'Row.stories.ts:Long', 'Row.stories.ts:Short']
    const designs = refs.flatMap((ref) => ['mobile', 'desktop'].flatMap((size) => ['light', 'dark'].map((theme) => designOf(ref, size, theme))))
    expect(searched(designs, files)).toEqual([
      'Poll.stories.ts:Closed:mobile:light for Poll.stories.ts, beside AsDesigned',
      'Poll.stories.ts:Closed:desktop:light for Poll.stories.ts, beside AsDesigned',
      'Poll.stories.ts:AsDesigned:mobile:light for Poll.stories.ts, the main one',
      'Poll.stories.ts:AsDesigned:desktop:light for Poll.stories.ts, the main one',
      'Row.stories.ts:Long:mobile:light for Row.stories.ts, the main one',
      'Row.stories.ts:Long:desktop:light for Row.stories.ts, the main one',
      'Row.stories.ts:Short:mobile:light for Row.stories.ts, beside Long',
      'Row.stories.ts:Short:desktop:light for Row.stories.ts, beside Long',
    ])
  })

  test('only of those checked, and none of a view with no stories file, which takes no args', () => {
    const files = [file('Poll.stories.ts', ['AsDesigned', 'Closed']), file('Logo.svelte', ['AsDesigned'], 'component'), file('Empty.stories.ts', [])]
    // The dark theme alone was asked for, and one story without the main one
    expect(searched([designOf('Poll.stories.ts:AsDesigned', 'mobile', 'dark'), designOf('Logo.svelte:AsDesigned')], files)).toEqual(['Poll.stories.ts:AsDesigned:mobile:dark for Poll.stories.ts, the main one'])
    expect(searched([designOf('Poll.stories.ts:Closed')], files)).toEqual(['Poll.stories.ts:Closed:mobile:light for Poll.stories.ts, beside AsDesigned'])
    // An HTML design of another board has no story
    const { ref: _, ...html } = designOf('a')
    expect(searched([html], files)).toEqual([])
  })
})

describe('what it makes of what the page answers', () => {
  const ORIGIN = 'http://127.0.0.1:4321'
  const SAID: PageSaid = { status: 'ready', errors: [] }
  const spill = (selector: string): InPageProblem => ({ level: 'layout', kind: 'spill', selector, text: 'Lunch' })

  /** What came of a render, by its changes: what's broken in the page, or how it stopped. */
  type Render = (changes: readonly Change[]) => { says?: boolean; said?: Partial<PageSaid>; broken?: InPageProblem[] } | Promise<never>

  /** Looks in a page with this story, whose renders come out as `render` says; and what the page was asked. */
  async function look(outline: Partial<StoryOutline> | null, render: Render, { takes = {}, ...options }: Partial<Omit<LimitsOptions, 'takes'>> & { takes?: Fields | LimitsOptions['takes'] } = {}, size: Partial<Pick<OpenPage, 'height'>> & { design?: Partial<Design> } = {}) {
    const asked: string[] = []
    let shown: Awaited<ReturnType<Render>> = {}
    const page: OpenPage = {
      design: { ...designOf('Poll.stories.ts:AsDesigned'), buildHeight: 844, ...size.design },
      facts: undefined as never, // it reads none of the page's own facts
      width: 390,
      height: size.height ?? 844,
      screenshot: () => Promise.reject(new Error('It takes no pictures.')),
      async resize(height) {
        asked.push(`resize ${height}`)
      },
      async call(name, ...args) {
        const answer = async () => {
          if (name === 'said') return { ...SAID, ...shown.said }
          if (name === 'check') {
            asked.push(`check ${JSON.stringify(args[0])}`)
            return shown.broken ?? []
          }
          if (name === 'settle') return void asked.push('settle')
          const [what, changes] = args as unknown as [string, readonly Change[]]
          if (what === 'outline') {
            expect(changes as unknown).toBe('AsDesigned')
            return outline === null ? null : { args: {}, others: [], shown: '', limits: {}, nowhere: [], ...outline }
          }
          asked.push(`render ${changes.map((change) => `${pathText(change.at)} ${sizeOf(change) ?? 'other'}`).join(', ')}`)
          shown = await render(changes)
          return shown.says ?? true
        }
        return (await answer()) as never
      },
    }
    const problems = await limitsIn(page, { main: 'AsDesigned', takes: typeof takes === 'function' ? takes : async () => takes, served: {}, where: { origin: ORIGIN, root: '/app' }, declaredOnly: false, ...options })
    return { problems, asked }
  }

  /** A title that's too long past 20 characters, on a page that spills it. */
  const TITLE = { args: { title: 'Lunch today' }, shown: 'Lunch today' }
  const over20: Render = (changes) => ({ broken: changes.some((change) => (sizeOf(change) ?? 0) > 20) ? [spill('h1.line')] : [] })

  test('says what breaks it, and from how far on', async () => {
    const { problems, asked } = await look(TITLE, over20)
    expect(problems).toEqual([{ level: 'note', kind: 'limit', args: ['title'], change: 'text', holds: 20, problem: spill('h1.line') }] as typeof problems)
    // As it is first, then with its title as long as it's tried
    const renders = asked.filter((each) => !each.startsWith('check'))
    expect(renders.slice(0, 2)).toEqual(['render ', 'render title 33'])
    // At rest, and after the one before is, once it's found; then as it is, and so are the ones after
    const found = renders.indexOf('settle')
    expect(renders.slice(found - 1)).toEqual(['render title 21', 'settle', 'render title 21', 'settle', 'render ', 'settle', 'render title 12'])
  })

  test("looks in a window as tall as its size, only at the layout, and leaves out what's broken in the story as it is", async () => {
    const both: Render = (changes) => ({ broken: [spill('p.already:nth-child(2)'), ...(sizeOf(changes[0] ?? { at: [], without: true }) === 33 ? [spill('p.already:nth-child(3)')] : [])] })
    const { problems, asked } = await look(TITLE, both, { served: { overlays: ['vite-error-overlay'] } }, { height: 1200 })
    expect(problems).toEqual([])
    expect(asked[0]).toBe('resize 844')
    // Something's wrong with it as it is, so it's looked at once it's at rest too
    expect(asked.filter((each) => !each.startsWith('check')).slice(1)).toEqual(['render ', 'settle', 'render ', 'settle', 'render title 33', 'render title 12'])
    expect(asked[2]).toBe('check {"fixedHeight":false,"layoutOnly":true,"most":50,"overlays":["vite-error-overlay"]}')
    // One that's that tall already is left alone
    expect((await look(TITLE, over20)).asked[0]).toBe('render ')
  })

  test("asks for nothing when there's nothing to change, or nothing shown", async () => {
    expect(await look({ args: { count: 3 } }, over20)).toEqual({ problems: [], asked: [] })
    expect(await look(null, over20)).toEqual({ problems: [], asked: [] })
  })

  test("says of a story that doesn't render twice only that its limits couldn't be tried", async () => {
    // Its play finds two of what the first render left, say
    const failed: Render = () => ({ said: { status: 'error', error: 'Error: two toasts', errors: ['Error: two toasts'], failedWhile: 'playing' } as Partial<PageSaid> })
    const asked = ['render ', 'settle', 'render ', 'settle']
    expect(await look(TITLE, failed)).toEqual({ problems: [], asked })
    expect(await look(TITLE, () => ({ says: false }))).toEqual({ problems: [], asked })
    const problem = { level: 'error', kind: 'story', message: 'Error: two toasts', while: 'playing' }
    expect(await look({ ...TITLE, limits: { title: 40 } }, failed)).toEqual({ problems: [{ level: 'note', kind: 'limit', message: "couldn't try what limits says, as the story doesn't render twice in its page", problem }], asked } as never)
  })

  test("says which of its limits couldn't be tried, and why", async () => {
    const plays: Render = (changes) => (changes.length === 0 ? {} : { said: { status: 'error', error: 'no button', errors: ['no button'], failedWhile: 'playing' } as Partial<PageSaid> })
    expect((await look({ args: { action: 'Open it' }, limits: { action: 40 } }, plays)).problems).toEqual([
      { level: 'note', kind: 'limit', args: ['action'], change: 'text', declared: [40], untried: true, problem: { level: 'error', kind: 'story', message: 'no button', while: 'playing' } },
    ] as unknown as Problem[])
    // Two items with one key, whatever the copies have: no app's data is like that
    expect((await look({ args: { tags: ['a', 'b'] }, limits: { tags: 9 } }, (changes) => ({ says: changes.length === 0 }))).problems).toEqual([
      { level: 'note', kind: 'limit', args: ['tags'], change: 'items', declared: [9], untried: true, problem: { level: 'error', kind: 'check', message: 'copies of its items have the same key' } },
    ] as unknown as Problem[])
  })

  test('says why it threw, when what its types say can go does', async () => {
    const throws: Render = (changes) => (changes.length === 0 ? {} : { said: { status: 'error', error: 'TypeError: no note', errors: ['TypeError: no note'], failedWhile: 'rendering' } as Partial<PageSaid> })
    const { problems } = await look({ args: { note: 'Hi' } }, throws, { takes: { note: { shape: { is: 'text' }, optional: true } } as Fields })
    expect(problems).toEqual([{ level: 'note', kind: 'limit', args: ['note'], change: 'without', problem: { level: 'error', kind: 'story', message: 'TypeError: no note', while: 'rendering' } }] as unknown as typeof problems)
  })

  test('says what throws after it has rendered', async () => {
    const later: Render = (changes) => (changes.length === 0 ? {} : { said: { status: 'ready', errors: ['TypeError: no note'] } })
    const { problems } = await look({ args: { note: 'Hi' } }, later, { takes: { note: { shape: { is: 'text' }, optional: true } } as Fields })
    expect(problems).toEqual([{ level: 'note', kind: 'limit', args: ['note'], change: 'without', problem: { level: 'error', kind: 'script', message: 'TypeError: no note' } }] as unknown as Problem[])
  })

  test("says nothing when its play can't do its steps then", async () => {
    const plays: Render = (changes) => (changes.length === 0 ? {} : { said: { status: 'error', error: 'no button', errors: ['no button'], failedWhile: 'playing' } as Partial<PageSaid> })
    expect((await look({ args: { note: 'Hi' } }, plays, { takes: { note: { shape: { is: 'text' }, optional: true } } as Fields })).problems).toEqual([])
  })

  test('says which limits lead nowhere, with nothing else to look for too', async () => {
    const nowhere = [{ path: 'titel', in: 'file' as const }]
    const problems = [{ level: 'error', kind: 'limit', message: 'limits says "titel", and no story of the file has a text or a list there, with something in it' }]
    expect(await look({ args: { count: 3 }, limits: { titel: 25 }, nowhere }, over20)).toEqual({ problems, asked: [] } as never)
    expect(await look({ args: { count: 3 }, limits: { icon: 'fixed' }, nowhere }, over20, { declaredOnly: true })).toEqual({ problems, asked: [] } as never)
    expect((await look({ ...TITLE, limits: { titel: 25, title: 20 }, nowhere }, over20)).problems).toEqual(problems as never)
  })

  test('a page that stops answering keeps what was found, and says what it was tried with', async () => {
    // It holds no text of 33 characters, and never comes back from one word that long
    const late = new TimeUp("the page didn't answer in 15 s when asked for what its frame answers")
    const stuck: Render = (changes) => (changes.some((change) => 'word' in change) ? Promise.reject(late) : over20(changes))
    expect((await look(TITLE, stuck)).problems).toEqual([
      { level: 'note', kind: 'limit', args: ['title'], change: 'word', problem: { level: 'error', kind: 'check', message: `${late.message}, and nothing more was tried` } },
      { level: 'note', kind: 'limit', args: ['title'], change: 'text', holds: 20, problem: spill('h1.line') },
    ] as Problem[])
    // As it is, it's stuck in nothing that was changed
    expect((await look(TITLE, () => Promise.reject(late))).problems).toEqual([{ level: 'note', kind: 'limit', message: `stopped looking for what it can't hold as ${late.message}` }])
  })

  test('one that takes too long says that it stopped', async () => {
    // Each render takes 6 s, so the fourth is the last
    let clock = 0
    const now = spyOn(performance, 'now').mockImplementation(() => clock)
    const slow: Render = (changes) => {
      clock += 6000
      return over20(changes)
    }
    const { problems, asked } = await look(TITLE, slow).finally(() => now.mockRestore())
    expect(problems).toEqual([{ level: 'note', kind: 'limit', message: "stopped looking for what it can't hold after 20 s" }])
    expect(asked.filter((each) => each.startsWith('render'))).toHaveLength(4)
  })

  test('lets any other failure through, for the check to say', async () => {
    await expect(look(TITLE, () => Promise.reject(new Error('the browser closed')))).rejects.toThrow('the browser closed')
  })

  test('quietly, looks only at what the stories file says the app sends', async () => {
    const limited = { args: { title: 'Lunch today', note: 'Bring it' }, shown: 'Lunch today\nBring it', limits: { title: 25 } }
    const { problems, asked } = await look(limited, over20, { declaredOnly: true })
    expect(problems).toEqual([{ level: 'layout', kind: 'limit', args: ['title'], change: 'text', holds: 20, declared: [25], problem: spill('h1.line') }] as typeof problems)
    expect(asked.slice(0, 5)).toEqual(['render ', expect.stringContaining('check'), 'render title 25', expect.stringContaining('check'), expect.stringContaining('render title')])
    expect(asked.join()).not.toContain('note')
    // With none to try, it doesn't read what the view takes either
    const takes = () => Promise.reject(new Error('It reads its types.'))
    expect(await look(TITLE, over20, { takes, declaredOnly: true })).toEqual({ problems: [], asked: [] })
  })
})

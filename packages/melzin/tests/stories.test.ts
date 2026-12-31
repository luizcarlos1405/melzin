import { afterAll, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DEFAULT_SIZES } from '../src/config.ts'
import { storyDesigns } from '../src/sources/stories.ts'
import { DEFAULT_STORIES, IGNORED, StoryIndex, indexPreview, indexStoryFile, ownStories, type StoryFile } from '../src/stories.ts'

const names = (source: string, file = 'src/Poll.stories.ts') => indexStoryFile(file, source).stories.map((story) => story.story)

describe('indexStoryFile', () => {
  test('lists named exports in order, with ids, names and the title from the path', () => {
    const indexed = indexStoryFile(
      'src/Poll.stories.ts',
      `import Poll from './Poll.svelte'
      import type { Meta, StoryObj } from 'melzin'
      const meta = { component: Poll, args: { question: 'Lunch?' } } satisfies Meta<typeof Poll>
      export default meta
      type Story = StoryObj<typeof meta>
      export const AsDesigned: Story = {}
      export const Empty = { name: 'No options', args: { options: [] } } satisfies Story`,
    )
    expect(indexed.problems).toEqual([])
    expect(indexed.title).toBe('src/Poll')
    expect(indexed.stories).toEqual([
      { id: 'src-poll--as-designed', file: 'src/Poll.stories.ts', story: 'AsDesigned', name: 'As Designed', title: 'src/Poll' },
      { id: 'src-poll--empty', file: 'src/Poll.stories.ts', story: 'Empty', name: 'No options', title: 'src/Poll' },
    ])
  })

  test('reads title, id, includeStories and excludeStories written in place', () => {
    const indexed = indexStoryFile(
      'src/Poll.stories.ts',
      `export default { component: Poll, title: 'Polls/Poll', excludeStories: /.*Data$/ } as Meta
      export const pollData = {}
      export const Typical = {}`,
    )
    expect(indexed.title).toBe('Polls/Poll')
    expect(indexed.stories.map((story) => [story.story, story.id])).toEqual([['Typical', 'polls-poll--typical']])
    expect(names(`export default { component: X, includeStories: ['B'] }; export const A = {}; export const B = {}`)).toEqual(['B'])
    expect(indexStoryFile('a.stories.ts', `export default { id: 'custom' }; export const A = {}`).stories[0]?.id).toBe('custom--a')
  })

  test('finds stories in every export form, and skips types', () => {
    const source = `
      const meta = { component: X }
      export { meta as default }
      const Hidden = {}, Shown = {}
      export { Shown, Hidden as Renamed }
      export function Fn() {}
      export type Story = {}
      export interface Props {}
      export { type Story as AlsoType }
      export { Remote } from './other.stories'
      export const { A, B: [C] } = sources`
    expect(names(source)).toEqual(['Shown', 'Renamed', 'Fn', 'Remote', 'A', 'C'])
    expect(indexStoryFile('a.stories.ts', source).problems).toEqual([])
  })

  test('reads the sizes, themes and parameters.layout written in place, the story\'s replacing its file\'s', () => {
    const indexed = indexStoryFile(
      'src/Members.stories.ts',
      `const themes = ['light', 'dark'] as const
      const shared = { parameters: { layout: 'padded' } }
      export default { component: Members, sizes: ['mobile', 'desktop'], themes, parameters: { layout: 'fullscreen' } } satisfies Meta
      export const Typical = {}
      export const Empty = { sizes: ['mobile'], themes: [\`light\`] }
      export const Card = { ...shared, name: 'As a card' }`,
    )
    expect(indexed.problems).toEqual([])
    const placed = indexed.stories.map(({ story, name, sizes, themes, layout }) => ({ story, name, sizes, themes, layout }))
    expect(placed).toEqual([
      { story: 'Typical', name: 'Typical', sizes: ['mobile', 'desktop'], themes: ['light', 'dark'], layout: 'fullscreen' },
      { story: 'Empty', name: 'Empty', sizes: ['mobile'], themes: ['light'], layout: 'fullscreen' },
      { story: 'Card', name: 'As a card', sizes: ['mobile', 'desktop'], themes: ['light', 'dark'], layout: 'padded' },
    ])
    // Without them, every size and theme, and no layout
    expect(indexStoryFile('a.stories.ts', 'export default {}; export const A = {}').stories[0]).toEqual({ id: 'a--a', file: 'a.stories.ts', story: 'A', name: 'A', title: 'a' })
  })

  test('a size, theme or layout that is computed is a problem, and ignored', () => {
    const indexed = indexStoryFile(
      'a.stories.ts',
      `import { SIZES, layout } from './shared'
      export default { sizes: SIZES, parameters: { layout } }
      export const A = { themes: ['light', mode()] }
      export const B = { parameters: { layout: \`full\${'screen'}\` } }`,
    )
    expect(indexed.problems).toEqual([
      "its sizes isn't a list of names written in place, like sizes: ['mobile', 'desktop'], so the canvas ignores it",
      "its parameters.layout isn't a string written in place, like layout: 'fullscreen', so the canvas ignores it",
      "A's themes isn't a list of names written in place, like themes: ['light'], so the canvas ignores it",
      "B's parameters.layout isn't a string written in place, like layout: 'fullscreen', so the canvas ignores it",
    ])
    expect(indexed.stories.map((story) => [story.sizes, story.themes, story.layout])).toEqual([
      [undefined, undefined, undefined],
      [undefined, undefined, undefined],
    ])
  })

  test("reads the time zone written in place, the story's replacing its file's, and leaves one worked out in code to the frame", () => {
    const indexed = indexStoryFile(
      'src/Members.stories.ts',
      `import { HERE } from './shared'
      const THERE = 'Asia/Kolkata'
      export default { component: Members, timeZone: 'America/Sao_Paulo' } satisfies Meta
      export const Typical = {}
      export const Elsewhere = { timeZone: THERE }
      export const Computed = { timeZone: HERE }`,
    )
    expect(indexed.stories.map(({ story, timeZone }) => [story, timeZone])).toEqual([
      ['Typical', 'America/Sao_Paulo'],
      ['Elsewhere', 'Asia/Kolkata'],
      ['Computed', 'America/Sao_Paulo'],
    ])
    expect(indexed.problems).toEqual([])
    expect(indexStoryFile('src/Members.stories.ts', 'export default { component: Members, timeZone: here() }\nexport const Typical = {}')).toMatchObject({ problems: [], stories: [expect.not.objectContaining({ timeZone: expect.anything() })] })
    expect(indexPreview('melzin.preview.ts', "export default { timeZone: 'UTC' } satisfies Preview")).toEqual({ timeZone: 'UTC', problems: [] })
    expect(indexPreview('melzin.preview.ts', 'export default { timeZone: here() }')).toEqual({ problems: [] })
  })

  test("reads the preview file's parameters.layout", () => {
    expect(indexPreview('melzin.preview.ts', "import './app.css'\nexport default { parameters: { layout: 'fullscreen' } } satisfies Preview")).toEqual({ layout: 'fullscreen', problems: [] })
    expect(indexPreview('melzin.preview.ts', 'const preview = { args: {} }\nexport default preview')).toEqual({ problems: [] })
    expect(indexPreview('melzin.preview.ts', 'export default { parameters: { layout: pick() } }').problems).toEqual([
      "its parameters.layout isn't a string written in place, like layout: 'fullscreen', so the canvas ignores it",
    ])
    expect(indexPreview('melzin.preview.ts', 'export default {').problems[0]).toStartWith("it doesn't parse:")
  })

  test("says what's wrong with a file, and never throws", () => {
    expect(indexStoryFile('a.stories.ts', 'export const A = {').problems[0]).toStartWith("it doesn't parse:")
    expect(indexStoryFile('a.stories.ts', 'export const A = {}').problems).toEqual(['it has no default export: export default { component: YourComponent }'])
    expect(indexStoryFile('a.stories.ts', 'export default {}').problems).toEqual(['it has no stories: add a named export, like export const AsDesigned = {}'])
    expect(indexStoryFile('a.stories.ts', "export default {}; export * from './b'; export const A = {}").problems[0]).toContain('export *')
    const dynamic = indexStoryFile('a.stories.ts', 'export default { excludeStories: names }; export const A = {}')
    expect(dynamic.problems[0]).toContain('excludeStories')
    expect(dynamic.stories.map((story) => story.story)).toEqual(['A'])
  })

  test('names the component its default export takes, and the import it comes from, for the catalog', () => {
    const component = (source: string) => indexStoryFile('src/Poll.stories.ts', `${source}\nexport const A = {}`).component
    const poll = { name: 'Poll', specifier: './Poll.svelte', imported: 'default' }
    expect(component(`import Poll from './Poll.svelte'\nexport default { component: Poll }`)).toEqual(poll)
    expect(component(`import Poll from './Poll.svelte'\nconst meta = { component: Poll } satisfies Meta<typeof Poll>\nexport default meta`)).toEqual(poll)
    expect(component(`import Poll from './Poll.svelte'\nconst meta = { component: Poll }\nexport { meta as default }`)).toEqual(poll)
    expect(component(`import Poll from './Poll.svelte'\nconst View = Poll\nexport default { component: View } as Meta`)).toEqual(poll)
    expect(component(`import { Card as C } from '$lib/ui'\nexport default { component: C }`)).toEqual({ name: 'C', specifier: '$lib/ui', imported: 'Card' })
    // Not a value the file imports, or none named
    expect(component(`import type Poll from './Poll.svelte'\nexport default { component: Poll }`)).toBeUndefined()
    expect(component(`import * as Polls from './polls.ts'\nexport default { component: Polls }`)).toBeUndefined()
    expect(component(`const Poll = {}\nexport default { component: Poll }`)).toBeUndefined()
    expect(component(`import Poll from './Poll.svelte'\nexport default { title: 'Poll' }`)).toBeUndefined()
    expect('component' in indexStoryFile('a.stories.ts', 'export default {}; export const A = {}')).toBe(false)
  })
})

describe('storyDesigns', () => {
  const file = indexStoryFile(
    'src/Members.stories.ts',
    `export default { component: Members }
    export const Typical = {}
    export const Empty = { themes: ['light'] }
    export const Page = { sizes: ['mobile', 'desktop'], parameters: { layout: 'fullscreen' } }`,
  )

  test('a design for each story at each size, in each theme, in rows grouped by size, its columns lined up', () => {
    const { sections, designs, sizes, themes, problems } = storyDesigns([file], { sizes: DEFAULT_SIZES, themes: ['light', 'dark'] })
    expect(problems).toEqual([])
    expect(sizes).toEqual([...DEFAULT_SIZES])
    expect(themes).toEqual(['light', 'dark'])
    expect(sections).toEqual([
      {
        id: 'stories:src/Members.stories.ts',
        name: 'src/Members',
        description: 'src/Members.stories.ts',
        rows: ['mobile', 'tablet', 'desktop'].flatMap((size) => ['light', 'dark'].map((theme) => ({ id: `${size}:${theme}`, name: `${size} · ${theme}` }))),
      },
    ])
    const rows = Map.groupBy(designs, (design) => design.row)
    expect([...rows].map(([row, list]) => `${row}: ${list.map((design) => design.column).join(', ')}`)).toEqual([
      'mobile:light: src-members--typical, src-members--empty, src-members--page',
      'mobile:dark: src-members--typical, src-members--page',
      'tablet:light: src-members--typical, src-members--empty',
      'tablet:dark: src-members--typical',
      'desktop:light: src-members--typical, src-members--empty, src-members--page',
      'desktop:dark: src-members--typical, src-members--page',
    ])
    expect(designs[0]).toEqual({
      id: 'src-members--typical:mobile:light',
      url: '/__melzin/frame?file=src/Members.stories.ts&story=Typical&theme=light',
      name: 'Typical · mobile · light',
      ref: 'src/Members.stories.ts:Typical',
      section: 'stories:src/Members.stories.ts',
      width: 390,
      startHeight: 100,
      buildHeight: 844,
      row: 'mobile:light',
      column: 'src-members--typical',
      size: 'mobile',
      theme: 'light',
      scheme: 'light',
      updatesItself: true,
    })
    // A page fills each size's height; the rest are as tall as they render, and render and play in a
    // window as tall as their size
    const page = designs.find((design) => design.id === 'src-members--page:desktop:dark')!
    expect([page.width, page.height, page.startHeight, page.buildHeight, page.scheme]).toEqual([1280, 800, undefined, undefined, 'dark'])
  })

  test("the preview's layout, other themes, one size, and no themes", () => {
    const fullscreen = storyDesigns([file], { sizes: DEFAULT_SIZES, themes: [], layout: 'fullscreen' }).designs
    expect(fullscreen.map((design) => `${design.id} ${design.width}×${design.height}`).slice(0, 3)).toEqual([
      'src-members--typical:mobile 390×844',
      'src-members--typical:tablet 768×1024',
      'src-members--typical:desktop 1280×800',
    ])
    expect(fullscreen.map((design) => design.name).slice(0, 3)).toEqual(['Typical · mobile', 'Typical · tablet', 'Typical · desktop'])
    expect(fullscreen.every((design) => design.theme === undefined && design.scheme === undefined && !design.url.includes('theme='))).toBe(true)
    // One size and one theme: neither in the names
    const one = storyDesigns([file], { sizes: [DEFAULT_SIZES[0]!], themes: ['sepia'] }).designs
    expect(one.map((design) => [design.name, design.theme, design.scheme])).toEqual([
      ['Typical', 'sepia', undefined],
      ['Page', 'sepia', undefined],
    ])
  })

  test('a size or a theme there isn\'t is a problem, told once for its file', () => {
    const named = indexStoryFile('src/A.stories.ts', "export default { sizes: ['phone', 'mobile'] }\nexport const A = {}\nexport const B = { themes: ['blue'] }")
    const { designs, problems } = storyDesigns([named], { sizes: DEFAULT_SIZES, themes: ['light', 'dark'] })
    expect(problems).toEqual([
      { file: 'src/A.stories.ts', message: 'there\'s no size "phone": the sizes are mobile, tablet, desktop' },
      { file: 'src/A.stories.ts', message: 'there\'s no theme "blue": the themes are light, dark' },
    ])
    expect(designs.map((design) => design.id)).toEqual(['src-a--a:mobile:light', 'src-a--a:mobile:dark'])
  })
})

describe('StoryIndex', () => {
  const roots: string[] = []
  afterAll(async () => {
    for (const root of roots) await rm(root, { recursive: true, force: true })
  })

  async function project(files: Record<string, string>): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), 'melzin-index-'))
    roots.push(root)
    for (const [path, content] of Object.entries(files)) {
      await mkdir(dirname(join(root, path)), { recursive: true })
      await writeFile(join(root, path), content)
    }
    return root
  }

  const story = 'export default { component: X }\nexport const A = {}\n'

  test('finds story files, skipping dependencies and build output, Meteor\'s included', async () => {
    const root = await project({
      'src/Poll.stories.ts': story,
      'imports/ui/Card.stories.js': story,
      'node_modules/lib/Lib.stories.ts': story,
      '.meteor/local/build/Copy.stories.ts': story,
      'dist/Built.stories.js': story,
      'src/Poll.svelte': '<p>Poll</p>',
      'src/Poll.stories.svelte': '<p>later</p>',
    })
    const index = new StoryIndex(root, DEFAULT_STORIES, IGNORED)
    await index.build()
    expect(index.files().map((file) => file.file)).toEqual(['imports/ui/Card.stories.js', 'src/Poll.stories.ts'])
    expect(index.stories().map((entry) => entry.id)).toEqual(['imports-ui-card--a', 'src-poll--a'])
  })

  test('follows files as they are added, changed and removed', async () => {
    const root = await project({ 'src/A.stories.ts': story })
    const index = new StoryIndex(root, DEFAULT_STORIES, IGNORED)
    await index.build()

    await writeFile(join(root, 'src/B.stories.ts'), story)
    expect(await index.update(join(root, 'src/B.stories.ts'), false)).toBe(true)
    await writeFile(join(root, 'src/A.stories.ts'), 'export default { component: X }\nexport const One = {}\nexport const Two = {}\n')
    expect(await index.update(join(root, 'src/A.stories.ts'), false)).toBe(true)
    expect(await index.update(join(root, 'src/A.svelte'), false)).toBe(false)
    expect(await index.update(join(root, 'node_modules/x/C.stories.ts'), false)).toBe(false)
    expect(await index.update('/elsewhere/D.stories.ts', false)).toBe(false)
    expect(index.stories().map((entry) => `${entry.file}#${entry.story}`)).toEqual(['src/A.stories.ts#One', 'src/A.stories.ts#Two', 'src/B.stories.ts#A'])

    expect(await index.update(join(root, 'src/B.stories.ts'), true)).toBe(true)
    expect(index.files().map((file) => file.file)).toEqual(['src/A.stories.ts'])
  })

  test('reports stories that share an id across files', async () => {
    const root = await project({
      'a/b-c.stories.ts': story,
      'a-b/c.stories.ts': story,
    })
    const index = new StoryIndex(root, DEFAULT_STORIES, IGNORED)
    await index.build()
    expect(index.problems()).toEqual([{ file: 'a/b-c.stories.ts', message: 'A has the id a-b-c--a, like A in a-b/c.stories.ts: give one file a title of its own' }])
  })

  describe("in a direction, where a title doesn't change the ids", () => {
    /** What's wrong with these stories files and views, each with an AsDesigned. */
    const problems = async (files: string[], views: StoryFile[] = []) => {
      const index = new StoryIndex(await project(Object.fromEntries(files.map((file) => [file, 'export default { component: X }\nexport const AsDesigned = {}\n']))), DEFAULT_STORIES, IGNORED)
      await index.build()
      index.setViews(views)
      return index.problems()
    }
    const like = 'AsDesigned has the id explore-bold-src-poll--as-designed, like AsDesigned in'

    test("a stories file that shows the project's view has to import the direction's", async () => {
      const [stories, view] = ['explore/bold/src/Poll.stories.ts', 'explore/bold/src/Poll.svelte']
      const advice = `have ${stories} import ${view} itself, as the project's files, like its index.js, lead to the project's view, or rename it if it's of another view`
      const own = ownStories(view, 'component')
      expect(await problems([stories], [own])).toEqual([{ file: view, message: `${like} ${stories}: ${advice}` }])
      // Also when the view takes the project's stories, and whichever of the two comes first
      const { view: _, ...borrowing } = { ...own, borrows: 'src/Poll.stories.ts' }
      expect(await problems([stories], [borrowing])).toEqual([{ file: view, message: `${like} ${stories}: ${advice}` }])
      const after = 'explore/bold/src/poll.stories.ts'
      expect(await problems([after], [borrowing])).toEqual([{ file: after, message: `${like} ${view}: ${advice.replace(stories, after)}` }])
    })

    test('two directions, or two files of one, need other names', async () => {
      const [one, two] = ['explore/bold 2/src/Poll.stories.ts', 'explore/bold-2/src/Poll.stories.ts']
      expect(await problems([one!, two!])).toEqual([{ file: two!, message: `AsDesigned has the id explore-bold-2-src-poll--as-designed, like AsDesigned in ${one}: rename one of the two directions` }])
      const [script, stories] = ['explore/bold/src/Poll.stories.js', 'explore/bold/src/Poll.stories.ts']
      expect(await problems([script!, stories!])).toEqual([{ file: stories!, message: `${like} ${script}: rename one of the two` }])
      // A page, which no stories file shows
      const page = ownStories('explore/bold/src/Poll.html', 'page')
      expect(await problems([stories!], [page])).toEqual([{ file: stories!, message: `${like} ${page.file}: rename one of the two` }])
    })

    test("one that's in none can have a title of its own", async () => {
      const bold = 'explore/bold/src/Poll.stories.ts'
      for (const other of ['explore-bold/src/Poll.stories.ts', 'explore_bold/src/Poll.stories.ts']) {
        const [first, second] = [bold, other].sort()
        expect(await problems([bold, other])).toEqual([{ file: second!, message: `${like} ${first}: give ${other} a title of its own` }])
      }
    })
  })
})

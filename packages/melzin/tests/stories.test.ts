import { afterAll, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DEFAULT_STORIES, IGNORED, StoryIndex, indexStoryFile } from '../src/stories.ts'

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

  test("says what's wrong with a file, and never throws", () => {
    expect(indexStoryFile('a.stories.ts', 'export const A = {').problems[0]).toStartWith("it doesn't parse:")
    expect(indexStoryFile('a.stories.ts', 'export const A = {}').problems).toEqual(['it has no default export: export default { component: YourComponent }'])
    expect(indexStoryFile('a.stories.ts', 'export default {}').problems).toEqual(['it has no stories: add a named export, like export const AsDesigned = {}'])
    expect(indexStoryFile('a.stories.ts', "export default {}; export * from './b'; export const A = {}").problems[0]).toContain('export *')
    const dynamic = indexStoryFile('a.stories.ts', 'export default { excludeStories: names }; export const A = {}')
    expect(dynamic.problems[0]).toContain('excludeStories')
    expect(dynamic.stories.map((story) => story.story)).toEqual(['A'])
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
})

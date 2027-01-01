// Directions, alternatives in explore/<direction>/ whose files stand in for those at the same path from the
// root (directions.ts). What shows of them and beside what; then the server on a project with two: what
// it lists, the frames in a real browser, the commands on them, and what it notices while it runs.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { banner } from '../src/banner.ts'
import type { Board } from '../src/canvas/core/types.ts'
import { storiesFor } from '../src/client/alternative.ts'
import { composeStory } from '../src/client/compose.ts'
import { decorateStory } from '../src/client/decorate.ts'
import type { Catalog } from '../src/catalog/types.ts'
import type { CheckReport } from '../src/commands/check-report.ts'
import { DEFAULT_SIZES } from '../src/config.ts'
import { sectionsOf, viewsShown, type ViewsRead } from '../src/directions.ts'
import { inDirections, placeIn } from '../src/explore.ts'
import { RELOAD_EVENT, type ReloadEvent } from '../src/frame-state.ts'
import type { MelzinServer } from '../src/server.ts'
import { storyDesigns } from '../src/sources/stories.ts'
import { CHANGED_PATH } from '../src/routes/paths.ts'
import { IGNORED, indexStoryFile, ownStories, StoryIndex, type StoryFile } from '../src/stories.ts'
import type { StoryContext } from '../src/types.ts'
import { ViewIndex, type ViewRead } from '../src/view-index.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, addFolder, chromium, eventually, launchBrowser, makeProject, openFrame, readFrame, runCli, serve, styleOf, writeIn } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const DESIGN: ViewRead = { kind: 'component', takesProps: false }
const COMPONENT: ViewRead = { kind: 'component', takesProps: true }
const PAGE: ViewRead = { kind: 'page', whole: true }

/** A stories file with these stories; `more`: what else its default export says. */
const storyFile = (file: string, stories: readonly string[] = ['AsDesigned'], more = '') =>
  indexStoryFile(file, [`import View from './View.svelte'`, `export default { component: View${more} }`, ...stories.map((name) => `export const ${name} = {}`)].join('\n'))

/** What the server has read. `shows`: the view each stories file shows, by its path; `named`: the files that `views` names. */
const read = (views: Record<string, ViewRead>, { storyFiles = [], shows = {}, named = [] }: { storyFiles?: StoryFile[]; shows?: Record<string, string>; named?: string[] } = {}): ViewsRead => ({
  views: new Map(Object.entries(views)),
  isNamed: (file) => named.includes(file),
  storyFiles,
  components: new Map(Object.entries(shows)),
})

/** The files a section shows, each with its direction. */
const versions = (files: readonly StoryFile[], shows: Record<string, string> = {}) =>
  sectionsOf(files, new Map(Object.entries(shows))).map((section) => [section.title, ...section.versions.map(({ file, direction }) => (direction === undefined ? file.file : `${file.file} (${direction})`))])

describe('placeIn', () => {
  test("a file in a direction's folder stands in for the one at the same path from the root", () => {
    expect(placeIn('explore/bold/src/Poll.svelte')).toEqual({ direction: 'bold', path: 'src/Poll.svelte' })
    expect(placeIn('explore/bold/index.html')).toEqual({ direction: 'bold', path: 'index.html' })
    for (const file of ['src/Poll.svelte', 'src/explore/bold/Poll.svelte', 'explore/notes.html', 'explorer/bold/Poll.svelte']) expect(placeIn(file)).toBeUndefined()
  })

  test('what a glob finds from the root is found in each direction too, and a path named whole as it is written', () => {
    expect(inDirections(['src/**/*.svelte', './pages/*.html'])).toEqual(['src/**/*.svelte', './pages/*.html', 'explore/*/src/**/*.svelte', 'explore/*/pages/*.html'])
    // Its brackets would mean something else after a wildcard. They do in a glob, which stays one
    expect(inDirections(['src/(app)/[id].svelte']).slice(1)).toEqual(['explore/*/src/(app)/[id].svelte', 'explore/*/src/\\(app\\)/\\[id\\].svelte'])
    for (const glob of ['src/(app)/*.svelte', 'src/!(old)/A.svelte', 'src/(a|b)/A.svelte', 'src/{a,b}/(c)/A.svelte']) expect(inDirections([glob])).toEqual([glob, `explore/*/${glob}`])
  })
})

test('what views names by its path is found in each direction too, whatever its folders are called', () => {
  const routes = ['src/routes/+page.svelte', './src/routes/[id]/+page.svelte', 'src/routes/(app)/+page.svelte', 'src/routes/[[lang]]/+page.svelte', 'src/routes/[...path]/+page.svelte']
  const views = new ViewIndex('/project', [...routes, 'src/parts/*.svelte', 'explore/calm/src/Own.svelte'], ['src/parts/Old.svelte'], async () => ({ kind: 'component' }))
  const named = [...routes.map((route) => route.replace('./', '')), 'src/parts/New.svelte']
  for (const path of named) for (const file of [path, `explore/bold/${path}`]) expect([file, views.isNamed(file)]).toEqual([file, true])
  for (const path of ['src/Poll.svelte', 'src/parts/Old.svelte']) for (const file of [path, `explore/bold/${path}`]) expect([file, views.isNamed(file)]).toEqual([file, false])
  // And one of a direction that it names itself, there alone
  expect(['src', 'explore/calm/src', 'explore/bold/src'].map((folder) => views.isNamed(`${folder}/Own.svelte`))).toEqual([false, true, false])
})

test('every view in a direction is read, whatever views names or leaves out, but those of packages and builds, and those that a ! glob names only there', async () => {
  const ours = ['src/Poll.svelte', 'explore/bold/src/Poll.svelte', 'explore/bold/src/routes/+page.svelte', 'explore/bold/src/Old.svelte']
  const others = ['src/Old.svelte', 'explore/old/src/Poll.svelte', 'explore/bold/node_modules/kit/Poll.svelte', 'explore/bold/dist/Poll.svelte', 'explore/bold/src/poll.css', 'docs/Poll.svelte']
  const root = await makeProject(Object.fromEntries([...ours, ...others].map((file) => [file, ''])))
  try {
    const views = new ViewIndex(root, ['src/*.svelte'], [...IGNORED, '**/Old.svelte', '!(src)/old/**'], async () => DESIGN)
    await views.build()
    expect([...views.read().keys()].sort()).toEqual([...ours].sort())
    for (const file of [...ours, ...others]) expect([file, await views.update(join(root, file), false)]).toEqual([file, ours.includes(file)])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

describe('which views show', () => {
  test('an alternative of a view with stories shows in each of them, in the place of the view', () => {
    const poll = storyFile('src/Poll.stories.ts', ['AsDesigned', 'Closed'], ", title: 'Polls/Poll', sizes: ['mobile'], parameters: { layout: 'fullscreen' }")
    const { stories, problems } = viewsShown(read({ 'explore/bold/src/Poll.svelte': COMPONENT }, { storyFiles: [poll], shows: { 'src/Poll.stories.ts': 'src/Poll.svelte' } }))
    expect(problems).toEqual([])
    const placed = { file: 'explore/bold/src/Poll.svelte', title: 'explore/bold/src/Poll', sizes: ['mobile'], layout: 'fullscreen' }
    expect(stories).toEqual([
      {
        file: 'explore/bold/src/Poll.svelte',
        title: 'explore/bold/src/Poll',
        borrows: 'src/Poll.stories.ts',
        stories: [
          { id: 'explore-bold-src-poll--as-designed', story: 'AsDesigned', name: 'As Designed', ...placed },
          { id: 'explore-bold-src-poll--closed', story: 'Closed', name: 'Closed', ...placed },
        ],
        problems: [],
      },
    ])
  })

  test('one that takes no props shows once, as designed, or as the first story when none is called that', () => {
    const shown = (stories: string[]) => {
      const poll = storyFile('src/Poll.stories.ts', stories)
      const [file] = viewsShown(read({ 'explore/bold/src/Poll.svelte': DESIGN }, { storyFiles: [poll], shows: { 'src/Poll.stories.ts': 'src/Poll.svelte' } })).stories
      return [file?.view, file?.borrows, file?.stories.map((story) => story.story)]
    }
    expect(shown(['Empty', 'AsDesigned', 'Closed'])).toEqual(['component', 'src/Poll.stories.ts', ['AsDesigned']])
    expect(shown(['Open', 'Closed'])).toEqual(['component', 'src/Poll.stories.ts', ['Open']])
  })

  test('of several stories files that show the view, it takes the stories of the one beside it, else of the first', () => {
    const files = ['src/Hostile.stories.ts', 'src/Poll.stories.ts', 'src/Wide.stories.ts'].map((file) => storyFile(file))
    const borrowed = (storyFiles: StoryFile[]) => {
      const shows = Object.fromEntries(storyFiles.map((file) => [file.file, 'src/Poll.svelte']))
      return viewsShown(read({ 'explore/bold/src/Poll.svelte': COMPONENT }, { storyFiles, shows })).stories.map((file) => file.borrows)
    }
    expect(borrowed(files)).toEqual(['src/Poll.stories.ts'])
    expect(borrowed([files[0]!, files[2]!])).toEqual(['src/Hostile.stories.ts'])
    // One with no stories, as while it's being written, has none to take
    expect(borrowed([storyFile('src/Poll.stories.ts', []), files[2]!])).toEqual(['src/Wide.stories.ts'])
  })

  test('a view that a stories file in the direction shows is shown by it alone, and never lends its stories', () => {
    const [bold, poll] = [storyFile('explore/bold/src/Poll.stories.ts'), storyFile('src/Poll.stories.ts')]
    const shows = { 'explore/bold/src/Poll.stories.ts': 'explore/bold/src/Poll.svelte', 'src/Poll.stories.ts': 'src/Poll.svelte' }
    expect(viewsShown(read({ 'explore/bold/src/Poll.svelte': COMPONENT }, { storyFiles: [bold, poll], shows })).stories).toEqual([])
    // One that shows the view as it is, in other stories, has them for its direction alone, and leaves the view where it is
    const same = viewsShown(read({ 'explore/calm/src/Poll.svelte': COMPONENT, 'src/Poll.svelte': DESIGN }, { storyFiles: [bold], shows: { 'explore/bold/src/Poll.stories.ts': 'src/Poll.svelte' }, named: ['src/Poll.svelte'] }))
    expect(same.stories).toEqual([ownStories('src/Poll.svelte', 'component')])
  })

  test("with no stories to take, it shows as its own AsDesigned when views names it, as any other view does", () => {
    const views = {
      'explore/bold/pages/landing.html': PAGE,
      'explore/bold/pages/piece.html': { kind: 'page', whole: false } as const,
      'explore/bold/src/Card.svelte': COMPONENT,
      'explore/bold/src/Header.svelte': DESIGN,
      'src/Header.svelte': DESIGN,
    }
    const named = viewsShown(read(views, { named: Object.keys(views) }))
    expect(named.stories).toEqual([ownStories('explore/bold/pages/landing.html', 'page'), ownStories('explore/bold/src/Header.svelte', 'component'), ownStories('src/Header.svelte', 'component')])
    expect(named.problems.map((problem) => problem.file)).toEqual(['explore/bold/pages/piece.html'])
    // Those that views doesn't name are only read for the stories they could take
    expect(viewsShown(read(views, { named: ['src/Header.svelte'] }))).toEqual({ stories: [ownStories('src/Header.svelte', 'component')], problems: [] })
  })
})

describe('the sections', () => {
  test('each file has its own, in order, while there are no directions', () => {
    const files = [ownStories('pages/landing.html', 'page'), storyFile('src/Card.stories.ts', ['AsDesigned'], ", title: 'Cards/Card'"), storyFile('src/CardLimits.stories.ts')]
    expect(versions(files, { 'src/Card.stories.ts': 'src/Card.svelte', 'src/CardLimits.stories.ts': 'src/Card.svelte' })).toEqual([
      ['pages/landing', 'pages/landing.html'],
      ['Cards/Card', 'src/Card.stories.ts'],
      ['src/CardLimits', 'src/CardLimits.stories.ts'],
    ])
  })

  test('an alternative goes in the section of what it stands in for, after it, by direction', () => {
    const poll = storyFile('src/Poll.stories.ts')
    const shows = { 'src/Poll.stories.ts': 'src/Poll.svelte' }
    const borrowed = viewsShown(read({ 'explore/calm/src/Poll.svelte': COMPONENT, 'explore/bold/src/Poll.svelte': DESIGN }, { storyFiles: [poll], shows })).stories
    const files = [...borrowed, ownStories('explore/bold/pages/landing.html', 'page'), ownStories('explore/bold/src/Header.svelte', 'component'), ownStories('pages/landing.html', 'page'), poll, ownStories('src/Header.svelte', 'component')]
    expect(versions(files, shows)).toEqual([
      ['pages/landing', 'pages/landing.html', 'explore/bold/pages/landing.html (bold)'],
      ['src/Header', 'src/Header.svelte', 'explore/bold/src/Header.svelte (bold)'],
      ['src/Poll', 'src/Poll.stories.ts', 'explore/bold/src/Poll.svelte (bold)', 'explore/calm/src/Poll.svelte (calm)'],
    ])
  })

  test("a direction's own stories file goes beside the one that shows what its view stands in for", () => {
    const [bold, calm, admin] = [storyFile('explore/bold/src/Admin.stories.ts'), storyFile('explore/calm/src/Redesign.stories.ts'), storyFile('src/Admin.stories.ts')]
    const shows = { [bold.file]: 'explore/bold/src/Admin.svelte', [calm.file]: 'explore/calm/src/Admin.svelte', [admin.file]: 'src/Admin.svelte' }
    const together = ['src/Admin', 'src/Admin.stories.ts', 'explore/bold/src/Admin.stories.ts (bold)', 'explore/calm/src/Redesign.stories.ts (calm)']
    expect(versions([bold, calm, admin], shows)).toEqual([together])
    // Or beside the view itself while it needs no stories file
    expect(versions([bold, ownStories('src/Admin.svelte', 'component')], { [bold.file]: 'explore/bold/src/Admin.svelte' })).toEqual([['src/Admin', 'src/Admin.svelte', 'explore/bold/src/Admin.stories.ts (bold)']])
    // Before its view is found, it's beside the stories file at the same path, and so is one of a view the project hasn't
    expect(versions([bold, admin], { [admin.file]: 'src/Admin.svelte' })).toEqual([together.slice(0, 3)])
    expect(versions([bold, admin], { [bold.file]: 'explore/bold/src/Console.svelte', [admin.file]: 'src/Admin.svelte' })).toEqual([together.slice(0, 3)])
  })

  test('directions of a view that has no current version share a section, and one alone keeps its own', () => {
    const [bold, calm] = [ownStories('explore/bold/src/New.svelte', 'component'), storyFile('explore/calm/src/New.stories.ts')]
    const shows = { [calm.file]: 'explore/calm/src/New.svelte' }
    const other = ownStories('explore/calm/src/Other.svelte', 'component')
    expect(versions([bold, calm, other, storyFile('src/Card.stories.ts')], shows)).toEqual([
      ['explore/calm/src/Other', 'explore/calm/src/Other.svelte'],
      ['src/Card', 'src/Card.stories.ts'],
      ['src/New', 'explore/bold/src/New.svelte (bold)', 'explore/calm/src/New.stories.ts (calm)'],
    ])
    expect(versions([calm], shows)).toEqual([['explore/calm/src/New', 'explore/calm/src/New.stories.ts']])
    const wide = storyFile('explore/calm/src/NewWide.stories.ts')
    expect(versions([calm, wide], { ...shows, [wide.file]: 'explore/calm/src/New.svelte' })).toEqual([['explore/calm/src/New', 'explore/calm/src/New.stories.ts'], ['explore/calm/src/NewWide', 'explore/calm/src/NewWide.stories.ts']])
  })
})

describe('the designs', () => {
  const settings = { sizes: DEFAULT_SIZES.slice(0, 2), themes: ['light', 'dark'] }

  test("each version of a story is in a column beside it, named by its direction", () => {
    const poll = storyFile('src/Poll.stories.ts', ['AsDesigned', 'Closed'])
    const shows = new Map([['src/Poll.stories.ts', 'src/Poll.svelte']])
    const { stories } = viewsShown(read({ 'explore/bold/src/Poll.svelte': COMPONENT, 'explore/calm/src/Poll.svelte': DESIGN }, { storyFiles: [poll], shows: Object.fromEntries(shows) }))
    const { sections, designs } = storyDesigns([...stories, poll], { ...settings, components: shows })
    expect(sections.map((section) => [section.id, section.name, section.description, section.rows?.length])).toEqual([['stories:src/Poll.stories.ts', 'src/Poll', 'src/Poll.stories.ts', 4]])
    expect(new Set(designs.map((design) => design.section))).toEqual(new Set(['stories:src/Poll.stories.ts']))
    expect(designs.filter((design) => design.row === 'mobile:dark').map((design) => [design.column, design.name, design.ref])).toEqual([
      ['src-poll--as-designed', 'As Designed · mobile · dark', 'src/Poll.stories.ts:AsDesigned'],
      ['explore-bold-src-poll--as-designed', 'As Designed · bold · mobile · dark', 'explore/bold/src/Poll.svelte:AsDesigned'],
      ['explore-calm-src-poll--as-designed', 'As Designed · calm · mobile · dark', 'explore/calm/src/Poll.svelte:AsDesigned'],
      ['src-poll--closed', 'Closed · mobile · dark', 'src/Poll.stories.ts:Closed'],
      ['explore-bold-src-poll--closed', 'Closed · bold · mobile · dark', 'explore/bold/src/Poll.svelte:Closed'],
    ])
    const bold = designs.find((design) => design.id === 'explore-bold-src-poll--closed:tablet:light')!
    expect([bold.url, bold.width, bold.buildHeight, bold.updatesItself]).toEqual(['/__melzin/frame?file=explore/bold/src/Poll.svelte&story=Closed&theme=light', 768, 1024, true])
  })

  test("a direction's own stories go beside those of the same name, and its others after", () => {
    const [bold, calm, admin] = [storyFile('explore/bold/src/Admin.stories.ts', ['Folded', 'AsDesigned']), storyFile('explore/calm/src/Admin.stories.ts', ['AsDesigned', 'Folded', 'Wide']), storyFile('src/Admin.stories.ts', ['AsDesigned', 'Empty'])]
    const components = new Map([bold, calm, admin].map((file) => [file.file, file.file.replace('.stories.ts', '.svelte')]))
    const { designs } = storyDesigns([bold, calm, admin], { sizes: settings.sizes.slice(0, 1), themes: [], components })
    expect(designs.map((design) => design.name)).toEqual(['As Designed', 'As Designed · bold', 'As Designed · calm', 'Empty', 'Folded · bold', 'Folded · calm', 'Wide · calm'])
  })

  test('a size or a theme there isn\'t is told of the stories file that names it, once', () => {
    const poll = storyFile('src/Poll.stories.ts', ['AsDesigned'], ", sizes: ['phone', 'mobile']")
    const shows = { 'src/Poll.stories.ts': 'src/Poll.svelte' }
    const { stories } = viewsShown(read({ 'explore/bold/src/Poll.svelte': COMPONENT }, { storyFiles: [poll], shows }))
    const { problems, designs } = storyDesigns([...stories, poll], { ...settings, components: new Map(Object.entries(shows)) })
    expect(problems).toEqual([{ file: 'src/Poll.stories.ts', message: 'there\'s no size "phone": the sizes are mobile, tablet' }])
    expect(designs.map((design) => design.name)).toEqual(['As Designed · mobile · light', 'As Designed · mobile · dark', 'As Designed · bold · mobile · light', 'As Designed · bold · mobile · dark'])
  })
})

describe('the stories an alternative takes', () => {
  const [Poll, Bold, Box] = [() => {}, () => {}, () => {}]
  /** What each decorator was called with, in order, as the story rendered. */
  const decorated = (stories: Record<string, unknown>, exportName: string, preview: Record<string, unknown> = {}) => {
    const story = composeStory({ file: 'explore/bold/src/Poll.svelte', exportName, stories, preview })
    decorateStory({ args: story.args, component: story.component } as unknown as StoryContext, story.decorators)
    return story
  }
  const calls: [string, unknown][] = []
  const noting = (name: string) => (_story: unknown, { args }: StoryContext) => {
    calls.push([name, args])
    return Box
  }
  const STORIES = {
    default: { component: Poll, title: 'Polls/Poll', args: { question: 'Lunch?', wide: false }, play: () => {}, decorators: [noting('file')] },
    AsDesigned: {},
    Wide: { args: { wide: true }, play: () => {}, decorators: noting('story') },
  }

  test('are those of their file, with it in the place of the view and by its own path', () => {
    const stories = storiesFor(Bold, STORIES, true)
    const { component, title, args, play } = decorated(stories, 'Wide')
    expect([component, title, args, play === STORIES.Wide.play]).toEqual([Bold, 'explore/bold/src/Poll', { question: 'Lunch?', wide: true }, true])
  })

  test("set a static design no args and don't play, and what decorates them gets the args that it does around the view", () => {
    calls.length = 0
    const { component, args, play } = decorated(storiesFor(Bold, STORIES, false), 'Wide', { args: { wide: 'maybe', dense: true } })
    expect([component, args, play]).toEqual([Bold, { wide: 'maybe', dense: true }, undefined])
    const around = { question: 'Lunch?', wide: true, dense: true }
    expect(calls).toEqual([['file', around], ['story', around]])
    calls.length = 0
    decorated(storiesFor(Bold, STORIES, false), 'AsDesigned')
    expect(calls).toEqual([['file', { question: 'Lunch?', wide: false }]])
  })

  test("are as they're written when something is wrong with them, for the frame to say what", () => {
    for (const takesProps of [true, false]) {
      expect(() => decorated(storiesFor(Bold, { AsDesigned: {} }, takesProps), 'AsDesigned')).toThrow('has no default export')
      expect(() => decorated(storiesFor(Bold, { default: { component: Poll }, AsDesigned: () => {} }, takesProps), 'AsDesigned')).toThrow('is a function')
      expect(() => decorated(storiesFor(Bold, { default: { component: Poll, decorators: ['box'] }, AsDesigned: {} }, takesProps), 'AsDesigned')).toThrow("isn't a function")
    }
  })
})

describe('ids', () => {
  test("a stories file's title and id wait for its place: in a direction, its stories' ids come from its path", () => {
    const more = ", title: 'Pages/Admin', id: 'admin'"
    const [bold, admin] = [storyFile('explore/bold/src/Admin.stories.ts', ['AsDesigned'], more), storyFile('src/Admin.stories.ts', ['AsDesigned'], more)]
    expect([bold, admin].map((file) => [file.title, file.stories[0]?.id])).toEqual([
      ['Pages/Admin', 'explore-bold-src-admin--as-designed'],
      ['Pages/Admin', 'admin--as-designed'],
    ])
  })

  test('the index finds the stories files of a direction where those they stand in for would be', () => {
    const files = ['src/Poll.stories.ts', 'explore/bold/src/Poll.stories.ts', 'explore/bold/Poll.stories.ts', 'explore/bold/src/old/Poll.stories.ts']
    for (const src of ['src', './src']) {
      const index = new StoryIndex('/app', inDirections([`${src}/**/*.stories.ts`]), inDirections([`${src}/old/**`]))
      expect(files.map((file) => index.matches(file))).toEqual([true, true, false, false])
    }
  })

  test('and those that `stories` names by their whole paths, whatever their folders are called', async () => {
    const named = ['src/(app)/Poll.stories.js', 'src/[id]/Poll.stories.js', 'src/[[lang]]/Poll.stories.js', 'src/[...path]/Poll.stories.js']
    const all = named.flatMap((file) => [file, `explore/bold/${file}`])
    const root = await makeProject(Object.fromEntries(['src/Other.stories.js', 'explore/bold/src/Other.stories.js', ...all].map((file) => [file, 'export const AsDesigned = {}\n'])))
    try {
      const index = new StoryIndex(root, inDirections(named), inDirections([]))
      await index.build()
      expect(index.files().map(({ file }) => file)).toEqual(all.sort())
      for (const file of all) expect([file, index.matches(file)]).toEqual([file, true])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

/** A poll with two directions: `bold` changes it and a part of it, and `calm` is a static design of it. Admin has stories of its own in `bold`. What's in `warm`, and the poll out of `bold`'s src/, show nowhere. */
const PROJECT = {
  'melzin.config.js': "export default { stories: ['src/**/*.stories.js'], views: ['src/**/*.svelte', '!src/drafts/**'], alias: { $lib: 'src/lib' }, sizes: { tablet: false } }\n",
  'melzin.preview.js': "import './src/app.css'\nimport './src/tokens.css'\n",
  'src/app.css': 'h1 { color: rgb(1, 1, 1) }\n',
  'src/poll.css': "@import './marks.css';\nh1 { letter-spacing: 5px }\n",
  'src/list.css': "@import './marks.css';\nol { padding-left: 4px }\n",
  'src/marks.css': 'ol { list-style: square }\n',
  'src/mark.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"></svg>\n',
  'src/lib/Badge.svelte': '<b>Sample</b>\n\n<style>\n  :global(h1) { text-indent: 3px }\n</style>\n',
  'src/lib/frame.css': 'button { border-top-width: 2px }\n',
  'src/lib/rule.css': 'button { border-bottom-width: 2px }\n',
  'src/tokens.css': ':root { --gap: 1px; --edge: 2px }\n',
  'src/Option.svelte': '<script>\n  let { label } = $props()\n</script>\n\n<li>{label}</li>\n',
  'src/Poll.svelte': `<script>
  import Badge from '$lib/Badge.svelte'
  import Option from './Option.svelte'
  import './poll.css'
  let { question, options, onvote } = $props()
</script>

<h1>{question}</h1>
<Badge />
<ul>{#each options as label (label)}<Option {label} />{/each}</ul>
<button onclick={() => onvote({ option: options[0] })}>Vote</button>
`,
  'src/Poll.stories.js': `import Poll from './Poll.svelte'
export default { component: Poll, title: 'Polls/Poll', id: 'poll', args: { question: 'Lunch?', options: ['Pizza', 'Tacos'] }, limits: { question: 30 } }
export const AsDesigned = { play: async ({ canvas }) => { await canvas.findByRole('button', { name: /^Vote/ }) } }
export const Closed = { args: { question: 'It is closed' }, sizes: ['mobile'] }
`,
  'src/Admin.svelte': '<script>\n  let { people } = $props()\n</script>\n\n<p>{people} people</p>\n',
  'src/Admin.stories.js': "import Admin from './Admin.svelte'\nexport default { component: Admin, title: 'Pages/Admin', id: 'admin' }\nexport const AsDesigned = { args: { people: 3 } }\n",
  'explore/bold/src/bold.css': 'h1 { color: rgb(2, 2, 2) }\n',
  'explore/bold/src/tokens.css': ':root { --gap: 7px }\n',
  'explore/bold/src/as-text.css': "@import './list.css';\n",
  'explore/bold/src/marks.css': 'ol { list-style: none }\n',
  'explore/bold/src/lib/Badge.svelte': '<b>Bold</b>\n',
  'explore/bold/src/lib/frame.css': 'button { border-top-width: 6px }\n',
  'explore/bold/src/lib/rule.css': 'button { border-bottom-width: 8px }\n',
  'explore/bold/src/Poll.svelte': `<script>
  import Badge from '$lib/Badge.svelte'
  import Option from './Option.svelte'
  import './bold.css'
  let { question, options, onvote, onclose } = $props()
</script>

<Badge />
<h1>{question}</h1>
<ol>{#each options as label (label)}<Option {label} />{/each}</ol>
<button onclick={() => onvote({ option: options[1] })}>Vote now</button>
{#if onclose}<button onclick={() => onclose({})}>Close</button>{/if}

<style>
  @import './list.css';
  @import '$lib/frame.css';
  @import '/src/lib/rule.css';
  button { background: rgb(3, 3, 3) url(./mark.svg) }
</style>
`,
  'explore/bold/src/Admin.svelte': '<script>\n  let { groups } = $props()\n</script>\n\n<p>{groups} groups</p>\n',
  'explore/bold/src/Admin.stories.js':
    "import Admin from './Admin.svelte'\nexport default { component: Admin, title: 'Pages/Admin', id: 'admin' }\nexport const AsDesigned = { args: { groups: 2 } }\nexport const Folded = { args: { groups: 0 } }\n",
  'explore/bold/src/drafts/Idea.svelte': '<p>An idea</p>\n',
  'explore/bold/Poll.svelte': '<h1>Out of its place</h1>\n',
  'explore/calm/src/Poll.svelte': '<h1>Where shall we eat?</h1>\n<p>Pizza or tacos</p>\n',
  'explore/warm/src/app.css': 'h1 { color: rgb(4, 4, 4) }\n',
}

test("an alternative shows though the config names no views, or leaves out what it stands in for, as the project's stories are of that", async () => {
  const stories = "import Poll from './Poll.svelte'\nexport default { component: Poll }\nexport const AsDesigned = {}\n"
  for (const config of ['{}', "{ views: '!src/**' }", "{ views: ['src/**', '!**/*.svelte', '!**/old/**'] }"]) {
    const files = {
      'src/Poll.svelte': '<p>Poll</p>\n',
      'src/Poll.stories.js': stories,
      'explore/bold/src/Poll.svelte': '<p>POLL</p>\n',
      'explore/bold/src/New.svelte': '<p>New</p>\n',
      ...(config.includes('old') ? { 'explore/old/src/Poll.svelte': '<p>Before</p>\n' } : {}),
    }
    const root = await makeProject({ 'melzin.config.js': `export default ${config}\n`, ...files })
    const server = await serve('.', { root })
    try {
      expect(server.index.stories().map(({ file, story }) => `${file}:${story}`)).toEqual(['explore/bold/src/Poll.svelte:AsDesigned', 'src/Poll.stories.js:AsDesigned'])
    } finally {
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  }
})

test("an explore/ of the app's own is left out when stories and views both say so", async () => {
  const stories = (view: string) => `import ${view} from './${view}.svelte'\nexport default { component: ${view} }\nexport const AsDesigned = {}\n`
  const root = await makeProject({
    'Home.svelte': '<p>Home</p>\n',
    'Home.stories.js': stories('Home'),
    'explore/lisbon/Home.svelte': '<p>Lisbon</p>\n',
    'explore/lisbon/Map.svelte': '<p>Map</p>\n',
    'explore/lisbon/Map.stories.js': stories('Map'),
    'melzin.config.js': "export default { stories: ['**/*.stories.js', '!explore/**'], views: '!explore/**' }\n",
  })
  const server = await serve('.', { root })
  try {
    expect(server.index.files().map(({ file }) => file)).toEqual(['Home.stories.js'])
    expect(banner(server)).not.toContain('explore/')
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})

test("the catalog leaves out a direction's stories files, of the project's views too, and what's wrong with them", async () => {
  const stories = (names: string[]) => `import Card from './Card.svelte'\nexport default { component: Card }\n${names.map((name) => `export const ${name} = {}\n`).join('')}`
  const root = await makeProject({
    'src/Card.svelte': '<p>Card</p>\n',
    'src/Card.stories.js': stories(['AsDesigned']),
    // Other stories of the current card, which the direction has no other of
    'explore/bold/src/Card.stories.js': stories(['AsDesigned', 'Folded']),
    // A direction's card, which a stories file of the project's shows
    'explore/cool/src/Card.svelte': '<p>Cool</p>\n',
    'src/Cool.stories.js': stories(['AsDesigned']).replace('./Card.svelte', '../explore/cool/src/Card.svelte'),
    'explore/calm/src/Card.stories.js': 'export default {\n',
    'explore/warm/src/Card.stories.js': 'export const AsDesigned = {}\n',
  })
  const server = await serve('.', { root })
  try {
    const catalog: Catalog = await (await fetch(new URL('/__melzin/catalog.json', server.url))).json()
    expect(catalog.views.map(({ file, stories }) => [file, stories])).toEqual([['src/Card.svelte', ['src/Card.stories.js:AsDesigned']]])
    expect([catalog.stories, catalog.problems]).toEqual([2, []])
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})

test("a component left in explore/ that stands in for nothing, and may not even load, doesn't keep Vite from finding the packages", async () => {
  const stories = (view: string) => `import View from './${view}.svelte'\nexport default { component: View }\nexport const AsDesigned = {}\n`
  const packages = ['dep-a', 'dep-b', 'dep-c'].flatMap((name) => [[`node_modules/${name}/package.json`, `{ "name": "${name}", "version": "1.0.0", "main": "index.js" }\n`], [`node_modules/${name}/index.js`, 'module.exports = 1\n']])
  const root = await makeProject({
    ...Object.fromEntries(packages),
    'melzin.config.js': "export default { views: ['src/Named.svelte'] }\n",
    'src/Poll.svelte': "<script>\n  import a from 'dep-a'\n</script>\n\n<p>{a}</p>\n",
    'src/Poll.stories.js': stories('Poll'),
    // What an alternative alone imports is found too, also of a view that only `views` names
    'explore/bold/src/Poll.svelte': "<script>\n  import b from 'dep-b'\n</script>\n\n<p>{b}</p>\n",
    'explore/bold/src/Named.svelte': "<script>\n  import c from 'dep-c'\n</script>\n\n<p>{c}</p>\n",
    'explore/old/src/Chart.svelte': "<script>\n  import Chart from 'not-installed'\n</script>\n\n<p>{Chart}</p>\n",
  })
  const server = await serve('.', { root })
  try {
    // With no page open that would ask for them
    await eventually(async () => {
      const { discovered, optimized } = server.vite.environments.client.depsOptimizer!.metadata
      expect(Object.keys({ ...discovered, ...optimized })).toEqual(expect.arrayContaining(['dep-a', 'dep-b', 'dep-c']))
    })
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})

/** The story files, views and pages whose designs a change to a file touches. */
async function touchedBy(server: MelzinServer, file: string): Promise<string[]> {
  const body = JSON.stringify({ files: [join(server.config.root, file)] })
  const response = await fetch(new URL(CHANGED_PATH, server.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
  return (await response.json()).storyFiles
}

test("what a page's own script imports from the root is the project's, in a direction too, and so is what touches it", async () => {
  const page = '<!doctype html>\n<title>Home</title>\n<script type="module">\nimport "/js/count.js"\nimport "../js/list.js"\n</script>\n'
  const root = await makeProject({
    'melzin.config.js': "export default { views: ['pages/*.html'] }\n",
    'pages/home.html': page,
    'js/count.js': "import './part.js'\n",
    'js/part.js': '',
    'js/list.js': '',
    'explore/bold/pages/home.html': page,
    'explore/bold/js/count.js': '',
    'explore/bold/js/list.js': '',
  })
  const server = await serve('.', { root })
  try {
    const [current, bold] = ['pages/home.html', 'explore/bold/pages/home.html']
    for (const file of ['js/count.js', 'js/part.js']) expect(await touchedBy(server, file)).toEqual([bold, current])
    expect(await touchedBy(server, 'explore/bold/js/count.js')).toEqual([])
    expect([await touchedBy(server, 'js/list.js'), await touchedBy(server, 'explore/bold/js/list.js')]).toEqual([[current], [bold]])
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})

test("a file that a script points to by its address touches the version whose it is: of the view, and of the stories it takes", async () => {
  const view = `<script>\n  let { lent } = $props()\n  const named = [${['./mark.svg', '$lib/logo.svg', '/src/root.svg'].map((address) => `new URL('${address}', import.meta.url).href`).join(', ')}]\n</script>\n\n<p>{lent} {named.join(' ')}</p>\n`
  const files = ['src/mark.svg', 'src/lent.svg', 'src/lib/logo.svg', 'src/root.svg', 'explore/bold/src/lent.svg', 'explore/bold/src/lib/logo.svg']
  const root = await makeProject({
    'melzin.config.js': "export default { alias: { $lib: 'src/lib' } }\n",
    'src/Card.svelte': view,
    'src/Card.stories.js': "import Card from './Card.svelte'\nexport default { component: Card, args: { lent: new URL('./lent.svg', import.meta.url).href } }\nexport const AsDesigned = {}\n",
    'explore/bold/src/Card.svelte': view,
    ...Object.fromEntries([...files, 'explore/bold/src/root.svg'].map((file) => [file, '<svg xmlns="http://www.w3.org/2000/svg"/>\n'])),
  })
  const server = await serve('.', { root })
  try {
    const [current, bold] = ['src/Card.stories.js', 'explore/bold/src/Card.svelte']
    expect(await Promise.all(files.map((file) => touchedBy(server, file)))).toEqual([[bold, current], [current], [current], [bold, current], [bold], [bold]])
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})

describe('a project with directions', () => {
  let root: string
  let server: MelzinServer
  beforeAll(async () => {
    root = await makeProject(PROJECT)
    server = await serve('.', { root, browser: chromium() })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  const json = async (path: string) => (await fetch(new URL(path, server.url))).json()

  test('lists each version of a story by its own file, and has nothing wrong with the copies of a title or an id', async () => {
    const index = await json('/__melzin/index.json')
    expect(index.stories.map((story: { id: string; file: string; story: string }) => [`${story.file}:${story.story}`, story.id])).toEqual([
      ['explore/bold/src/Admin.stories.js:AsDesigned', 'explore-bold-src-admin--as-designed'],
      ['explore/bold/src/Admin.stories.js:Folded', 'explore-bold-src-admin--folded'],
      ['explore/bold/src/Poll.svelte:AsDesigned', 'explore-bold-src-poll--as-designed'],
      ['explore/bold/src/Poll.svelte:Closed', 'explore-bold-src-poll--closed'],
      ['explore/bold/src/lib/Badge.svelte:AsDesigned', 'explore-bold-src-lib-badge--as-designed'],
      ['explore/calm/src/Poll.svelte:AsDesigned', 'explore-calm-src-poll--as-designed'],
      ['src/Admin.stories.js:AsDesigned', 'admin--as-designed'],
      ['src/Poll.stories.js:AsDesigned', 'poll--as-designed'],
      ['src/Poll.stories.js:Closed', 'poll--closed'],
      ['src/lib/Badge.svelte:AsDesigned', 'src-lib-badge--as-designed'],
    ])
    expect(index.problems).toEqual([])
  })

  test('the board shows each beside the same story of what it stands in for', async () => {
    const board: Board = await json('/__melzin/board.json')
    const columns = board.sections.map((section) => [section.name, ...board.designs.filter((design) => design.section === section.id && design.size === 'mobile').map((design) => design.name)])
    expect(columns).toEqual([
      ['Pages/Admin', 'As Designed · mobile', 'As Designed · bold · mobile', 'Folded · bold · mobile'],
      ['Polls/Poll', 'As Designed · mobile', 'As Designed · bold · mobile', 'As Designed · calm · mobile', 'Closed · mobile', 'Closed · bold · mobile'],
      ['src/lib/Badge', 'As Designed · mobile', 'As Designed · bold · mobile'],
    ])
  })

  test('melzin says which directions there are as it starts, and counts the rest without them', () => {
    expect(banner(server)).toContain('  3 stories in 2 files\n  1 view with no stories file, each as its own AsDesigned\n  2 directions in explore/: bold, calm\n')
  })

  test('a stylesheet asked for as its text is as written', async () => {
    const text = async (address: string) => (await fetch(new URL(address, server.url))).text()
    expect(await text('/explore/bold/src/as-text.css?raw')).toContain("@import './list.css'")
    expect(await text('/explore/bold/src/as-text.css')).toContain('padding-left: 4px')
  })

  test("the catalog leaves the directions out: they aren't what the project's views share yet", async () => {
    const catalog: Catalog = await json('/__melzin/catalog.json')
    expect(catalog.views.map((view) => view.file)).toEqual(['src/Admin.svelte', 'src/Poll.svelte', 'src/lib/Badge.svelte'])
    expect(catalog.stories).toBe(4)
  })

  test('a change to a file touches the versions that load it', async () => {
    const touched = async (file: string) => {
      const response = await fetch(new URL(CHANGED_PATH, server.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files: [join(root, file)] }) })
      const { all, storyFiles } = await response.json()
      expect(all).toBeNull()
      return storyFiles
    }
    const [current, bold, calm] = ['src/Poll.stories.js', 'explore/bold/src/Poll.svelte', 'explore/calm/src/Poll.svelte']
    expect(await touched('src/Poll.stories.js')).toEqual([bold, calm, current])
    expect(await touched('src/Option.svelte')).toEqual([bold, current])
    for (const file of ['src/Poll.svelte', 'src/poll.css']) expect(await touched(file)).toEqual([current])
    // Those that its own styles name too, the project's and its own
    for (const file of ['explore/bold/src/Poll.svelte', 'explore/bold/src/bold.css', 'src/list.css', 'src/mark.svg', 'explore/bold/src/lib/frame.css', 'explore/bold/src/lib/rule.css']) expect(await touched(file)).toEqual([bold])
    // And one that a stylesheet of the project's names, which is the project's though the direction has its own
    expect(await touched('src/marks.css')).toEqual([bold, current])
    expect(await touched('explore/bold/src/lib/Badge.svelte')).toEqual([bold, 'explore/bold/src/lib/Badge.svelte'])
    // One that takes the place of what the preview file loads: every version in its direction
    expect(await touched('explore/bold/src/tokens.css')).toEqual(['explore/bold/src/Admin.stories.js', bold, 'explore/bold/src/lib/Badge.svelte'])
    expect(await touched('src/lib/Badge.svelte')).toEqual([current, 'src/lib/Badge.svelte'])
    expect(await touched('src/Admin.svelte')).toEqual(['src/Admin.stories.js'])
  })

  describe.skipIf(BROWSER_PATH === undefined)('in a browser', () => {
    let browser: Browser
    let page: Page
    beforeAll(async () => {
      browser = await launchBrowser()
      page = await browser.newPage()
    }, HOOK_TIMEOUT)
    afterAll(() => browser?.close(), HOOK_TIMEOUT)

    test("an alternative renders the story it takes, with its own parts, and the project's where it has none", async () => {
      expect(await openFrame(page, server, 'explore/bold/src/Poll.svelte', 'Closed')).toMatchObject({
        status: 'ready',
        title: 'Closed · explore/bold/src/Poll',
        text: 'Bold It is closed Pizza Tacos Vote now',
        story: { id: 'explore-bold-src-poll--closed', file: 'explore/bold/src/Poll.svelte', story: 'Closed' },
      })
      expect((await openFrame(page, server, 'src/Poll.stories.js', 'Closed')).text).toBe('It is closed Sample Pizza Tacos Vote')
    })

    test("its stylesheet comes after the project's global ones, and the current version's isn't there", async () => {
      const styles = async (file: string) => {
        await openFrame(page, server, file, 'AsDesigned')
        return [await styleOf(page, 'h1', 'color'), await styleOf(page, 'h1', 'letter-spacing')]
      }
      for (let time = 0; time < 3; time++) expect(await styles('explore/bold/src/Poll.svelte')).toEqual(['rgb(2, 2, 2)', 'normal'])
      expect(await styles('src/Poll.stories.js')).toEqual(['rgb(1, 1, 1)', '5px'])
      expect(await styles('explore/calm/src/Poll.svelte')).toEqual(['rgb(1, 1, 1)', 'normal'])
    })

    test("a stylesheet that the preview file loads gives way to its own, in its frames alone", async () => {
      const gap = async (file: string) => {
        await openFrame(page, server, file, 'AsDesigned')
        return page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--gap'))
      }
      expect([await gap('explore/bold/src/Poll.svelte'), await gap('explore/bold/src/Admin.stories.js'), await gap('explore/bold/src/lib/Badge.svelte')]).toEqual(['7px', '7px', '7px'])
      expect([await gap('src/Poll.stories.js'), await gap('explore/calm/src/Poll.svelte')]).toEqual(['1px', '1px'])
    })

    test('every version of a story has the same randomness, so what it draws with it differs by the design alone', async () => {
      const random = async (file: string, story = 'AsDesigned') => {
        await openFrame(page, server, file, story)
        return page.evaluate(() => Math.random())
      }
      const poll = await random('src/Poll.stories.js')
      expect([await random('explore/bold/src/Poll.svelte'), await random('explore/calm/src/Poll.svelte')]).toEqual([poll, poll])
      expect(await random('explore/bold/src/Admin.stories.js')).toBe(await random('src/Admin.stories.js'))
      expect(await random('explore/bold/src/Poll.svelte', 'Closed')).not.toBe(poll)
    })

    test("a component's own styles are in it, with the project's files that they name where the direction has none", async () => {
      await openFrame(page, server, 'explore/bold/src/Poll.svelte', 'AsDesigned')
      expect(await styleOf(page, 'button', 'background-color')).toBe('rgb(3, 3, 3)')
      expect([await styleOf(page, 'ol', 'padding-left'), await styleOf(page, 'ol', 'list-style-type')]).toEqual(['4px', 'square'])
      expect(await styleOf(page, 'button', 'background-image')).toContain("width='9'")
      // Its own, by names that would be the project's
      expect([await styleOf(page, 'button', 'border-top-width'), await styleOf(page, 'button', 'border-bottom-width')]).toEqual(['6px', '8px'])
    })

    test("one that takes no props shows as it's written: with no args, and without the story's play", async () => {
      expect(await openFrame(page, server, 'explore/calm/src/Poll.svelte', 'AsDesigned')).toMatchObject({ status: 'ready', text: 'Where shall we eat? Pizza or tacos' })
      expect(await page.evaluate(() => window.__melzin.args!())).toEqual([])
    })

    test("its callbacks are its own: logged when it calls them, and left out when it asks for them", async () => {
      expect((await openFrame(page, server, 'explore/bold/src/Poll.svelte', 'AsDesigned')).text).not.toContain('Close')
      await page.click('button')
      expect((await readFrame(page)).events.filter((event) => event.type === 'call')).toEqual([expect.objectContaining({ name: 'vote', prop: 'onvote', args: [{ option: 'Tacos' }] })])
      expect((await json('/__melzin/takes.json?file=explore/bold/src/Poll.svelte')).keys).toEqual([expect.objectContaining({ list: 'options' })])
    })

    test('the commands take a direction by its folder, and an alternative by its file, as any story', async () => {
      const run = (...argv: string[]) => runCli([...argv, '--port', new URL(server.url).port], { cwd: root })
      const check = async (...args: string[]) => JSON.parse((await run('check', ...args, '--json')).out) as CheckReport
      const { summary, stories, files } = await check('explore/bold')
      expect(summary).toMatchObject({ stories: 5, failing: 0 })
      expect(stories.map((story) => story.story)).toEqual([
        'explore/bold/src/Admin.stories.js:AsDesigned',
        'explore/bold/src/Admin.stories.js:Folded',
        'explore/bold/src/Poll.svelte:AsDesigned',
        'explore/bold/src/Poll.svelte:Closed',
        'explore/bold/src/lib/Badge.svelte:AsDesigned',
      ])
      // Its views break a rule, as their props have no types, and none of the project's is checked with them
      expect(files.map(({ file }) => file)).toEqual(['explore/bold/src/Admin.svelte', 'explore/bold/src/Poll.svelte'])
      expect((await check('src/Poll.svelte')).stories.map((story) => story.story)).toEqual(['src/Poll.stories.js:AsDesigned', 'src/Poll.stories.js:Closed'])
      // The limits its stories say are of props that a static design hasn't
      const [calm] = (await check('explore/calm/src/Poll.svelte')).stories
      expect([calm?.story, calm?.problems]).toEqual(['explore/calm/src/Poll.svelte:AsDesigned', []])

      const inspected = await run('inspect', 'explore/bold/src/Poll.svelte:Closed', 'h1')
      expect([inspected.code, inspected.out]).toEqual([0, expect.stringContaining('"It is closed"')])
      expect((await run('inspect', 'explore/bold/src/Poll.svelte')).err).toContain('explore/bold/src/Poll.svelte has 2 stories: name one, like explore/bold/src/Poll.svelte:AsDesigned')

      // The two to compare, each by its file
      const shots = await run('shot', 'src/Poll.svelte', 'explore/bold/src/Poll.svelte', '-o', 'shots/')
      expect([shots.code, shots.out.split('\n').map((line) => line.replace(/ \(.*/, ''))]).toEqual([
        0,
        [
          'src/Poll.stories.js:AsDesigned at mobile: shots/poll--as-designed.mobile.png',
          'explore/bold/src/Poll.svelte:AsDesigned at mobile: shots/explore-bold-src-poll--as-designed.mobile.png',
          'src/Poll.stories.js:Closed at mobile: shots/poll--closed.mobile.png',
          'explore/bold/src/Poll.svelte:Closed at mobile: shots/explore-bold-src-poll--closed.mobile.png',
        ],
      ])
      expect((await run('inspect', 'src/Admin.svelte', 'p')).out).toContain('"3 people"')

      // What's there and shows nowhere isn't said to be missing, but where it goes
      for (const command of ['check', 'shot', 'inspect']) {
        expect((await run(command, 'explore/bold/Poll.svelte')).err).toContain("has no stories, as there's no Poll.svelte for it to stand in for. Did you mean explore/bold/src/Poll.svelte?")
        expect((await run(command, 'explore/warm')).err).toContain('explore/warm shows nothing: a direction shows the views it has a file for, like explore/<direction>/src/Admin.svelte for src/Admin.svelte')
      }
    })
  })
})

describe.skipIf(BROWSER_PATH === undefined)('while the canvas is open', () => {
  let root: string
  let server: MelzinServer
  let browser: Browser
  let page: Page
  beforeAll(async () => {
    const { 'melzin.config.js': config, ...files } = Object.fromEntries(Object.entries(PROJECT).filter(([file]) => !file.startsWith('explore/')))
    root = await makeProject({ ...files, 'melzin.config.js': config! })
    server = await serve('.', { root })
    browser = await launchBrowser()
    page = await browser.newPage()
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  const write = (file: string, content: string) => writeIn(root, file, content)
  const bold = (file: string) => PROJECT[`explore/bold/${file}` as keyof typeof PROJECT]
  /** The stories in directions, as the server lists them. */
  const listed = () => server.index.stories().flatMap(({ file, story }) => (file.startsWith('explore/') ? [`${file}:${story}`] : []))
  const text = async () => (await readFrame(page)).text
  /** What the server tells the pages open, through Vite, from now until `stop`: not which modules nothing imports any more, for a page that has one. */
  const told = () => {
    const { hot } = server.vite.environments.client
    const send = hot.send as (...args: unknown[]) => void
    const sent: unknown[][] = []
    hot.send = (...args: unknown[]) => {
      if ((args[0] as { type?: string }).type !== 'prune' && (args[1] as ReloadEvent | undefined)?.modules === undefined) sent.push(args)
      send(...args)
    }
    return { sent, stop: () => void (hot.send = send) }
  }
  /**
   * Opens a story's frame, again until it shows: the server hears of a file a moment after it's written, and the page loads
   * again as a file goes that it had, and that nothing imports any more.
   */
  const open = (file: string, story: string) =>
    eventually(async () => {
      const frame = await openFrame(page, server, file, story)
      expect(frame).toMatchObject({ status: 'ready' })
      return frame
    })
  /** Does what has the page load again, and waits until it has: a page hears of no save that comes meanwhile. */
  const loadsAgain = async (act: () => Promise<void>) => {
    await page.evaluate(() => Object.assign(window, { marker: true }))
    await act()
    await eventually(async () => expect([await page.evaluate(() => 'marker' in window), (await readFrame(page)).status]).toEqual([false, 'ready']))
  }

  test('a direction shows from its first file on, and a part of the project\'s gives way to its own once it\'s written', async () => {
    expect(listed()).toEqual([])
    await addFolder(join(root, 'explore'), { 'bold/src/bold.css': bold('src/bold.css'), 'bold/src/Poll.svelte': bold('src/Poll.svelte') })
    await eventually(async () => expect(listed()).toEqual(['explore/bold/src/Poll.svelte:AsDesigned', 'explore/bold/src/Poll.svelte:Closed']))
    expect((await open('explore/bold/src/Poll.svelte', 'Closed')).text).toBe('Sample It is closed Pizza Tacos Vote now')
    const current = await browser.newPage()
    await openFrame(current, server, 'src/Poll.stories.js', 'Closed')
    const started = await current.evaluate(() => performance.timeOrigin)
    const { sent, stop } = told()

    expect(await styleOf(page, 'h1', 'text-indent')).toBe('3px')
    await write('explore/bold/src/lib/Badge.svelte', bold('src/lib/Badge.svelte'))
    await eventually(async () => expect(await text()).toBe('Bold It is closed Pizza Tacos Vote now'))
    expect(await styleOf(page, 'h1', 'text-indent')).toBe('0px')
    await write('explore/bold/src/Option.svelte', '<script>\n  let { label } = $props()\n</script>\n\n<li>{label}!</li>\n')
    await eventually(async () => expect(await text()).toBe('Bold It is closed Pizza! Tacos! Vote now'))
    await rm(join(root, 'explore/bold/src/Option.svelte'))
    await eventually(async () => expect(await text()).toBe('Bold It is closed Pizza Tacos Vote now'))
    // And a stylesheet that the preview file loads, with nothing left of the one before
    const tokens = () => page.evaluate(() => ['--gap', '--edge'].map((name) => getComputedStyle(document.documentElement).getPropertyValue(name)))
    expect(await tokens()).toEqual(['1px', '2px'])
    await write('explore/bold/src/tokens.css', bold('src/tokens.css'))
    await eventually(async () => expect(await tokens()).toEqual(['7px', '']))
    await rm(join(root, 'explore/bold/src/tokens.css'))
    await eventually(async () => expect(await tokens()).toEqual(['1px', '2px']))
    // The current version is as it was all along: the same page, rendered once. The direction's loaded again each
    // time, which is all it was told
    expect((await readFrame(current)).text).toBe('It is closed Sample Pizza Tacos Vote')
    expect(await current.evaluate(() => [window.__melzin.render, performance.timeOrigin])).toEqual([1, started])
    expect(sent).toEqual(Array.from({ length: 5 }, () => [RELOAD_EVENT, { files: ['explore/bold/src/Poll.svelte'] }]))
    stop()
    await current.close()
  })

  test("a file that its styles name gives way to its own too, and is the project's again once that's gone", async () => {
    await open('explore/bold/src/Poll.svelte', 'Closed')
    const padding = (px: string) => eventually(async () => expect(await styleOf(page, 'ol', 'padding-left')).toBe(px))
    await padding('4px')
    await write('explore/bold/src/list.css', 'ol { padding-left: 14px }\n')
    await padding('14px')
    await write('explore/bold/src/list.css', 'ol { padding-left: 15px }\n')
    await padding('15px')
    await rm(join(root, 'explore/bold/src/list.css'))
    await padding('4px')
    await write('src/list.css', 'ol { padding-left: 5px }\n')
    await padding('5px')
  })

  test("and so does one that its script points to by its address", async () => {
    const mark = (width: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="9"></svg>\n`
    const view = '<script>\n  const mark = new URL("./sized.svg", import.meta.url).href\n</script>\n\n<img alt="Mark" src={mark} />\n'
    await write('src/sized.svg', mark(5))
    for (const folder of ['src', 'explore/bold/src']) await write(`${folder}/Marked.svelte`, view)
    await open('explore/bold/src/Marked.svelte', 'AsDesigned')
    const width = (wide: number) => eventually(async () => expect(await page.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(wide))
    await width(5)
    await write('src/sized.svg', mark(6))
    await width(6)
    await write('explore/bold/src/sized.svg', mark(7))
    await width(7)
    await write('explore/bold/src/sized.svg', mark(8))
    await width(8)
    await rm(join(root, 'explore/bold/src/sized.svg'))
    await width(6)
    await page.goto('about:blank') // which would load again as its files go
    for (const file of ['explore/bold/src/Marked.svelte', 'src/Marked.svelte', 'src/sized.svg']) await rm(join(root, file))
  })

  test("one that began as a copy keeps none of the styles of a stylesheet that it stops using, though the current version does", async () => {
    const copied = (stylesheet: string) => `<script>\n  import './${stylesheet}'\n</script>\n\n<p>Copied</p>\n`
    await write('src/copied.css', 'p { text-indent: 9px }\n')
    for (const folder of ['src', 'explore/bold/src']) await write(`${folder}/Copied.svelte`, copied('copied.css'))
    const current = await browser.newPage()
    await eventually(async () => expect((await openFrame(current, server, 'src/Copied.svelte', 'AsDesigned')).text).toBe('Copied'))
    await open('explore/bold/src/Copied.svelte', 'AsDesigned')
    const indents = () => Promise.all([current, page].map((each) => styleOf(each, 'p', 'text-indent')))
    expect(await indents()).toEqual(['9px', '9px'])
    await write('explore/bold/src/Copied.svelte', copied('marks.css'))
    await eventually(async () => expect(await indents()).toEqual(['9px', '0px']))
    await current.close()
    await page.goto('about:blank') // which would load again as its files go
    for (const file of ['explore/bold/src/Copied.svelte', 'src/Copied.svelte', 'src/copied.css']) await rm(join(root, file))
  })

  test('a stories file finds another view once any of the files that its import goes through leads there', async () => {
    const passing = (view: string) => `export { default as Chip } from './${view}.svelte'\n`
    const views = { 'Chip.svelte': '<p>Chip</p>\n', 'NewChip.svelte': '<p>Chip</p>\n' }
    await addFolder(join(root, 'src/chip'), {
      ...views,
      'chips.js': passing('Chip'),
      'index.js': "export { Chip } from './chips.js'\n",
      'Chip.stories.js': "import { Chip } from './index.js'\nexport default { component: Chip }\nexport const Typical = {}\n",
    })
    await addFolder(join(root, 'explore/bold/src/chip'), views)
    const chips = () => listed().flatMap((story) => (story.includes('/chip/') ? story.split('/').slice(-1) : []))
    await eventually(async () => expect(chips()).toEqual(['Chip.svelte:Typical', 'NewChip.svelte:AsDesigned']))
    await write('src/chip/chips.js', passing('NewChip'))
    await eventually(async () => expect(chips()).toEqual(['Chip.svelte:AsDesigned', 'NewChip.svelte:Typical']))
    for (const folder of ['src/chip', 'explore/bold/src/chip']) await rm(join(root, folder), { recursive: true })
  })

  test('a stories file that finds its view through another file shows its own once that leads to it, with the callbacks it asks for left out', async () => {
    const index = "export { default as Card } from './Card.svelte'\n"
    const asking = (text: string, callback: string) => `<script>\n  let { ${callback} } = $props()\n</script>\n\n<p>${text}</p>\n{#if ${callback}}<button>Do it</button>{/if}\n`
    const stories = { 'Card.stories.js': "import { Card } from './index.js'\nexport default { component: Card }\nexport const Typical = {}\n" }
    await addFolder(join(root, 'explore/bold/src/card'), stories)
    await addFolder(join(root, 'src/card'), { ...stories, 'index.js': index, 'Card.svelte': '<p>Card</p>\n' })
    const cards = () => listed().filter((story) => story.startsWith('explore/bold/src/card/'))
    const [own, borrowed] = ['explore/bold/src/card/Card.stories.js:Typical', 'explore/bold/src/card/Card.svelte:Typical']
    await eventually(async () => expect(cards()).toEqual([own!]))
    expect(await open('explore/bold/src/card/Card.stories.js', 'Typical')).toMatchObject({ status: 'ready', text: 'Card' })
    // Its stories file shows the current version until it has the file between them too
    await write('explore/bold/src/card/Card.svelte', asking('Bold card', 'onclose'))
    await eventually(async () => expect(cards()).toEqual([own!, borrowed!]))
    await eventually(async () => expect(await text()).toBe('Card'))
    await write('explore/bold/src/card/index.js', index)
    await eventually(async () => expect(await text()).toBe('Bold card'))
    await eventually(async () => expect(cards()).toEqual([own!]))
    // One that goes and comes back with no frame open is what it is then
    await page.goto('about:blank')
    await rm(join(root, 'explore/bold/src/card/Card.svelte'))
    await Bun.sleep(300)
    await write('explore/bold/src/card/Card.svelte', asking('Another card', 'onopen'))
    await eventually(async () => expect((await open('explore/bold/src/card/Card.stories.js', 'Typical')).text).toBe('Another card'))
    await page.goto('about:blank') // which would load again as its files go
    for (const folder of ['src/card', 'explore/bold/src/card']) await rm(join(root, folder), { recursive: true })
  })

  test('it follows the stories it takes', async () => {
    await open('explore/bold/src/Poll.svelte', 'Closed')
    await write('src/Poll.stories.js', `${PROJECT['src/Poll.stories.js'].replace('It is closed', 'Closed for good')}export const Empty = { args: { options: [] } }\n`)
    await eventually(async () => expect(await text()).toBe('Bold Closed for good Pizza Tacos Vote now'))
    const bolds = () => listed().filter((story) => story.startsWith('explore/bold/src/Poll.svelte:'))
    await eventually(async () => expect(bolds()).toEqual(['AsDesigned', 'Closed', 'Empty'].map((story) => `explore/bold/src/Poll.svelte:${story}`)))
  })

  test('it follows the stories file that lends them, as that gets another name, and as it goes and comes back', async () => {
    const random = () => page.evaluate(() => Math.random())
    const shown = async () => [(await open('explore/bold/src/Poll.svelte', 'Closed')).text, await random()]
    const lender = () => server.index.get('explore/bold/src/Poll.svelte')?.borrows
    const renamed = async (from: string, to: string) => {
      await rename(join(root, from), join(root, to))
      await eventually(async () => expect(lender()).toBe(to))
    }
    const before = await shown()
    await loadsAgain(() => renamed('src/Poll.stories.js', 'src/Lunch.stories.js'))
    const stories = await readFile(join(root, 'src/Lunch.stories.js'), 'utf8')
    await write('src/Lunch.stories.js', stories.replace('Closed for good', 'Closed today'))
    await eventually(async () => expect(await text()).toBe('Bold Closed today Pizza Tacos Vote now'))
    // The page loaded again with it, so it has the randomness of the current version's page
    const here = await random()
    await openFrame(page, server, 'src/Lunch.stories.js', 'Closed')
    expect(here).toBe(await random())

    await shown()
    await rm(join(root, 'src/Lunch.stories.js'))
    await eventually(async () => expect(lender()).toBeUndefined())
    await write('src/Poll.stories.js', stories)
    await eventually(async () => expect(await text()).toBe('Bold Closed for good Pizza Tacos Vote now'))
    expect(await shown()).toEqual(before)

    // Its frames are told once, also when none is open
    await page.goto('about:blank')
    const { sent, stop } = told()
    await renamed('src/Poll.stories.js', 'src/Lunch.stories.js')
    await renamed('src/Lunch.stories.js', 'src/Poll.stories.js')
    await renamed('src/Poll.stories.js', 'src/Lunch.stories.js')
    await renamed('src/Lunch.stories.js', 'src/Poll.stories.js')
    stop()
    expect(sent.filter(([event]) => event === RELOAD_EVENT)).toEqual([[RELOAD_EVENT, { files: ['explore/bold/src/Poll.svelte'] }]])
  })

  test('a static design that comes to take props shows in every story, with their args', async () => {
    await write('explore/calm/src/Poll.svelte', PROJECT['explore/calm/src/Poll.svelte'])
    const calm = () => listed().filter((story) => story.startsWith('explore/calm/'))
    await eventually(async () => expect(calm()).toEqual(['explore/calm/src/Poll.svelte:AsDesigned']))
    expect((await open('explore/calm/src/Poll.svelte', 'AsDesigned')).text).toBe('Where shall we eat? Pizza or tacos')
    // Not while it can't be read, as it's being written
    await write('explore/calm/src/Poll.svelte', '<script>\n  let { question } = $props()\n</script>\n\n<h1>{question</h1>\n')
    await eventually(async () => expect((await readFrame(page)).status).toBe('error'))
    expect(calm()).toEqual(['explore/calm/src/Poll.svelte:AsDesigned'])
    await write('explore/calm/src/Poll.svelte', '<script>\n  let { question } = $props()\n</script>\n\n<h1>{question}</h1>\n<button>Vote</button>\n')
    await eventually(async () => expect(calm()).toEqual(['AsDesigned', 'Closed', 'Empty'].map((story) => `explore/calm/src/Poll.svelte:${story}`)))
    await eventually(async () => expect(await text()).toBe('Lunch? Vote'))
    await write('explore/calm/src/Poll.svelte', '<script>\n  let { question } = $props()\n</script>\n\n<h1>{question</h1>\n')
    await eventually(async () => expect((await openFrame(page, server, 'explore/calm/src/Poll.svelte', 'Closed')).status).toBe('error'))
    expect(calm()).toHaveLength(3)
    await rm(join(root, 'explore/calm'), { recursive: true })
    await eventually(async () => expect(calm()).toEqual([]))
  })

  test("a direction's own stories file, written before its view, has the current one until then", async () => {
    const columns = async () => {
      const board: Board = await (await fetch(new URL('/__melzin/board.json', server.url))).json()
      const { id } = board.sections.find((section) => section.name === 'Pages/Admin')!
      return board.designs.filter((design) => design.section === id && design.size === 'mobile').map((design) => design.ref)
    }
    await write('explore/bold/src/Admin.stories.js', bold('src/Admin.stories.js'))
    const together = ['src/Admin.stories.js:AsDesigned', 'explore/bold/src/Admin.stories.js:AsDesigned', 'explore/bold/src/Admin.stories.js:Folded']
    await eventually(async () => expect(await columns()).toEqual(together))
    expect((await open('explore/bold/src/Admin.stories.js', 'AsDesigned')).text).toBe('people')
    await write('explore/bold/src/Admin.svelte', bold('src/Admin.svelte'))
    await eventually(async () => expect(await text()).toBe('2 groups'))
    // The stories file shows the view, so it doesn't show again in the current version's stories
    expect(await columns()).toEqual(together)
    await page.goto('about:blank') // which would load again as its files go
    await rm(join(root, 'explore/bold/src/Admin.stories.js'))
    await eventually(async () => expect(await columns()).toEqual(['src/Admin.stories.js:AsDesigned', 'explore/bold/src/Admin.svelte:AsDesigned']))
    await rm(join(root, 'explore/bold/src/Admin.svelte'))
    await eventually(async () => expect(await columns()).toEqual(['src/Admin.stories.js:AsDesigned']))
  })

  test("moving a direction's files into place ships it: the project's stories show it as it was, and the direction is gone", async () => {
    const shown = (file: string) =>
      eventually(async () => {
        const { status, text } = await openFrame(page, server, file, 'Closed')
        return { status, text, color: await styleOf(page, 'h1', 'color'), spacing: await styleOf(page, 'h1', 'letter-spacing'), random: await page.evaluate(() => Math.random()) }
      })
    const before = await shown('explore/bold/src/Poll.svelte')
    expect(before).toMatchObject({ status: 'ready', text: 'Bold Closed for good Pizza Tacos Vote now', color: 'rgb(2, 2, 2)', spacing: 'normal' })
    await shown('src/Poll.stories.js')
    for (const file of ['src/bold.css', 'src/lib/Badge.svelte', 'src/Poll.svelte']) await rename(join(root, 'explore/bold', file), join(root, file))
    await eventually(async () => expect(await text()).toBe(before.text))
    await eventually(async () => expect(listed()).toEqual([]))
    expect(await shown('src/Poll.stories.js')).toEqual(before)
    expect(server.problems()).toEqual([])
    // A frame still open on the direction asks for its module again, which loads no stories any more. From then on, a save of
    // what it loaded, as if in the direction, is as any other: each page takes it in place
    const { client } = server.vite.environments
    for (const url of client.moduleGraph.urlToModuleMap.keys()) if (url.includes(encodeURIComponent('explore/bold/src/Poll.svelte'))) await client.transformRequest(url)
    const loaded = () => page.evaluate(() => performance.timeOrigin)
    const started = await loaded()
    const { sent, stop } = told()
    const stories = await readFile(join(root, 'src/Poll.stories.js'), 'utf8')
    await write('src/Poll.stories.js', stories.replace('Closed for good', 'Closed at noon'))
    await eventually(async () => expect(await text()).toBe(before.text.replace('Closed for good', 'Closed at noon')))
    await write('src/Option.svelte', '<script>\n  let { label } = $props()\n</script>\n\n<li>{label}?</li>\n')
    await eventually(async () => expect(await text()).toBe('Bold Closed at noon Pizza? Tacos? Vote now'))
    stop()
    expect(sent.map(([payload]) => (payload as { type?: string }).type)).toEqual(['update', 'update'])
    expect(await loaded()).toBe(started)
  })
})

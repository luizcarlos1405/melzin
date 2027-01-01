// Views with no stories file (view-index.ts): a component that takes no props, and a plain HTML page,
// each shows as its own AsDesigned once the config's `views` names it. What decides which show; then
// the server on a fixture of them (tests/fixtures/views): what it lists and serves, the frames in a
// real browser, `melzin check` on them, and what it notices while it runs.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import type { Design } from '../src/canvas/core/types.ts'
import type { CheckReport } from '../src/commands/check-report.ts'
import { pageUrl, storyAt } from '../src/html.ts'
import type { MelzinServer } from '../src/server.ts'
import { htmlDesigns } from '../src/sources/html.ts'
import { storyDesigns } from '../src/sources/stories.ts'
import { indexStoryFile, ownStories, StoryIndex } from '../src/stories.ts'
import { ownViews, type ViewRead } from '../src/view-index.ts'
import { BROWSER_PATH, FIXTURES, HOOK_TIMEOUT, TEST_TIMEOUT, chromium, eventually, launchBrowser, makeProject, openFrame, runCli, serve, styleOf } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const FIXTURE = join(FIXTURES, 'views')
const SIZES = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
]

describe('which views show', () => {
  test('a component while it takes no props and no stories file shows it, and a page while it is a whole one', () => {
    const read = new Map<string, ViewRead>([
      ['src/Header.svelte', { kind: 'component', takesProps: false }],
      ['src/Card.svelte', { kind: 'component', takesProps: true }],
      ['src/Badge.svelte', { kind: 'component', takesProps: false }],
      ['pages/landing.html', { kind: 'page', whole: true }],
      ['pages/piece.html', { kind: 'page', whole: false }],
    ])
    const own = ownViews(read, new Set(['src/Badge.svelte']))
    expect(own.stories.map((file) => [file.file, file.view, file.stories.map((story) => story.id)])).toEqual([
      ['pages/landing.html', 'page', ['pages-landing--as-designed']],
      ['src/Header.svelte', 'component', ['src-header--as-designed']],
    ])
    expect(own.problems).toEqual([
      { file: 'pages/piece.html', message: "it isn't a whole page, which starts with <!doctype html>, so the canvas doesn't show it: start it with one, or leave it out of views with a ! glob" },
    ])
  })

  test("a view's own story has the id and title that a stories file beside it would give it", () => {
    expect(ownStories('src/ui/Header.svelte', 'component')).toEqual({
      file: 'src/ui/Header.svelte',
      title: 'src/ui/Header',
      view: 'component',
      stories: [{ id: 'src-ui-header--as-designed', file: 'src/ui/Header.svelte', story: 'AsDesigned', name: 'As Designed', title: 'src/ui/Header' }],
      problems: [],
    })
    const beside = indexStoryFile('src/ui/Header.stories.ts', "import Header from './Header.svelte'\nexport default { component: Header }\nexport const AsDesigned = {}\n")
    expect(beside.stories.map((story) => [story.id, story.title])).toEqual([['src-ui-header--as-designed', 'src/ui/Header']])
  })

  test('the index lists them after the story files, and a story file takes its own path', () => {
    const index = new StoryIndex('/app', [], [])
    index.setViews([ownStories('src/Header.svelte', 'component'), ownStories('pages/landing.html', 'page')])
    expect(index.files().map((file) => file.file)).toEqual(['pages/landing.html', 'src/Header.svelte'])
    expect(index.storyFiles()).toEqual([])
    expect(index.get('pages/landing.html')?.view).toBe('page')
    expect(index.stories().map((story) => story.id)).toEqual(['pages-landing--as-designed', 'src-header--as-designed'])
    index.setViews([])
    expect(index.files()).toEqual([])
  })

  test("a page's frame is the page at its own address, with Melzin's query, which reads back as its story", () => {
    expect(pageUrl('pages/landing.html', 'AsDesigned')).toBe('/pages/landing.html?melzin-story=AsDesigned')
    expect(pageUrl('pages/sign up.html', 'AsDesigned', 'dark')).toBe('/pages/sign%20up.html?melzin-story=AsDesigned&melzin-theme=dark')
    expect(pageUrl('pages/q&a, 1+1=2; $5 @home/why? #1 100%.html', 'AsDesigned')).toBe('/pages/q&a,%201+1=2;%20$5%20@home/why%3F%20%231%20100%25.html?melzin-story=AsDesigned')
    for (const file of ['pages/sign up.html', 'pages/q&a, 1+1=2; $5 @home/why? #1 100%.html']) expect(storyAt(pageUrl(file, 'AsDesigned', 'dark'))).toEqual({ file, story: 'AsDesigned', theme: 'dark' })
    expect(storyAt('/__melzin/frame?file=src/Poll.stories.ts&story=Closed')).toEqual({ file: 'src/Poll.stories.ts', story: 'Closed' })
    // An HTML design's page, its variants too, isn't a story's
    for (const url of ['/design/home.html', '/design/home.html?state=empty']) expect(storyAt(url)).toBeUndefined()
  })

  test("a page shows at each size and in each theme, as tall as the size at first, and loads again when it's saved", () => {
    const { designs } = storyDesigns([ownStories('pages/landing.html', 'page'), ownStories('src/Header.svelte', 'component')], { sizes: SIZES, themes: ['light'] })
    expect(designs.map((design) => [design.id, design.url, design.startHeight, design.buildHeight, design.updatesItself])).toEqual([
      ['pages-landing--as-designed:mobile:light', '/pages/landing.html?melzin-story=AsDesigned&melzin-theme=light', 844, undefined, undefined],
      ['pages-landing--as-designed:desktop:light', '/pages/landing.html?melzin-story=AsDesigned&melzin-theme=light', 800, undefined, undefined],
      ['src-header--as-designed:mobile:light', '/__melzin/frame?file=src/Header.svelte&story=AsDesigned&theme=light', 100, 844, true],
      ['src-header--as-designed:desktop:light', '/__melzin/frame?file=src/Header.svelte&story=AsDesigned&theme=light', 100, 800, true],
    ])
    // Named for the commands as `melzin state` names them
    expect(designs.map((design) => design.ref)).toEqual(['pages/landing.html:AsDesigned', 'pages/landing.html:AsDesigned', 'src/Header.svelte:AsDesigned', 'src/Header.svelte:AsDesigned'])
    // The preview's layout is a component's: a page's height is its own
    const fullscreen = storyDesigns([ownStories('pages/landing.html', 'page')], { sizes: SIZES, themes: [], layout: 'fullscreen' }).designs
    expect(fullscreen.map((design) => [design.height, design.startHeight])).toEqual([
      [undefined, 844],
      [undefined, 800],
    ])
  })

  test('a page of an html folder that shows as a view leaves the folder, with its variants', () => {
    const designs = (isView?: (file: string) => boolean) => htmlDesigns(FIXTURES, [join(FIXTURES, 'html', 'design')], new Set(), isView).designs.map((design: Design) => design.url)
    const all = designs()
    expect(all).toContain('/html/design/01-screens/01-dashboard.html')
    // Each is named for the commands by its file, as `melzin state` names it: a component's preview with its query
    const named = htmlDesigns(FIXTURES, [join(FIXTURES, 'html', 'design')]).designs
    expect(named.find((design) => design.url === '/html/design/01-screens/01-dashboard.html')?.ref).toBe('html/design/01-screens/01-dashboard.html')
    expect(named.find((design) => design.url === '/html/design/components/stat-card.html?preview')?.ref).toBe('html/design/components/stat-card.html?preview')
    expect(named.every((design) => design.ref === decodeURI(design.url).slice(1))).toBe(true)
    const left = designs((file) => file === 'html/design/01-screens/01-dashboard.html')
    expect(left).toEqual(all.filter((url) => !url.startsWith('/html/design/01-screens/01-dashboard.html')))
  })
})

describe('a project with views that have no stories file', () => {
  let server: MelzinServer
  let port: string
  beforeAll(async () => {
    server = await serve('views', { browser: chromium() })
    port = new URL(server.url).port
  }, HOOK_TIMEOUT)
  afterAll(() => server?.close(), HOOK_TIMEOUT)

  const json = async (path: string) => (await fetch(new URL(path, server.url))).json()
  const get = (path: string, headers: Record<string, string> = {}) => fetch(new URL(path, server.url), { headers, redirect: 'manual' })

  test("lists the views that show, each with its frame's address, and what keeps one off the canvas", async () => {
    const index = await json('/__melzin/index.json')
    expect(index.stories.map((story: { file: string; story: string; url: string }) => [`${story.file}:${story.story}`, story.url])).toEqual([
      ['board/home.html:AsDesigned', '/board/home.html?melzin-story=AsDesigned'],
      ['pages/broken.html:AsDesigned', '/pages/broken.html?melzin-story=AsDesigned'],
      ['pages/landing.html:AsDesigned', '/pages/landing.html?melzin-story=AsDesigned'],
      // Badge has a stories file, Card takes props, and the drafts are left out
      ['src/Badge.stories.js:Shiny', '/__melzin/frame?file=src/Badge.stories.js&story=Shiny'],
      ['src/Clock.svelte:AsDesigned', '/__melzin/frame?file=src/Clock.svelte&story=AsDesigned'],
      ['src/Header.svelte:AsDesigned', '/__melzin/frame?file=src/Header.svelte&story=AsDesigned'],
    ])
    expect(index.problems).toEqual([
      { file: 'pages/piece.html', message: "it isn't a whole page, which starts with <!doctype html>, so the canvas doesn't show it: start it with one, or leave it out of views with a ! glob" },
    ])
    expect(server.problems()).toEqual(index.problems)
  })

  test('the board shows each at every size and in every theme, and a page that views names leaves its html folder', async () => {
    const board = await json('/__melzin/board.json')
    const ids = board.designs.map((design: Design) => design.id)
    for (const view of ['board-home', 'pages-landing', 'src-header', 'src-clock']) {
      for (const frame of ['mobile:light', 'mobile:dark', 'tablet:light', 'tablet:dark', 'desktop:light', 'desktop:dark']) expect(ids).toContain(`${view}--as-designed:${frame}`)
    }
    expect(board.designs.find((design: Design) => design.id === 'pages-landing--as-designed:tablet:dark').url).toBe('/pages/landing.html?melzin-story=AsDesigned&melzin-theme=dark')
    // The html folder keeps the page views doesn't name
    expect(board.designs.filter((design: Design) => design.section.startsWith('html:')).map((design: Design) => design.url)).toEqual(['/board/about.html'])
  })

  test("a page's frame address takes it to the page's own, and a story it hasn't isn't there", async () => {
    const frame = await get('/__melzin/frame?file=pages/landing.html&story=AsDesigned&theme=dark')
    expect([frame.status, frame.headers.get('location')]).toEqual([302, '/pages/landing.html?melzin-story=AsDesigned&melzin-theme=dark'])
    const none = await get('/pages/landing.html?melzin-story=Closed')
    expect(none.status).toBe(404)
    expect(await none.text()).toContain('pages/landing.html has no story named Closed. Its stories: AsDesigned.')
    // A component's isn't a page
    expect((await get('/__melzin/frame?file=src/Header.svelte&story=AsDesigned')).status).toBe(200)
    // Neither is one that views doesn't show
    const card = await get('/__melzin/frame?file=src/Card.svelte&story=AsDesigned')
    expect(card.status).toBe(404)
    expect(await card.text()).toContain(
      'src/Card.svelte isn&#39;t a story file, nor a view with no stories file. Story files match **/*.stories.{ts,js}. Views with no stories file match src/**/*.svelte, pages/**/*.html, board/home.html, and a component among them shows while it takes no props.',
    )
  })

  test("a page is served as written, with Melzin's setup at the top of its frame, and its stylesheets as written", async () => {
    const written = await Bun.file(join(FIXTURE, 'pages', 'landing.html')).text()
    expect(await (await get('/pages/landing.html')).text()).toBe(written)
    const frame = await (await get('/pages/landing.html?melzin-story=AsDesigned')).text()
    expect(frame).toStartWith('<!doctype html>\n<html lang="en">\n  <head><script>')
    expect(frame).toEndWith(written.slice(written.indexOf('\n    <meta charset')))
    // Its stylesheet, and the one that @imports, as a page and as a stylesheet ask for them
    const asked = { 'sec-fetch-dest': 'style', referer: new URL('/pages/landing.html?melzin-story=AsDesigned', server.url).href }
    const css = await get('/pages/landing.css', asked)
    expect([css.headers.get('content-type'), await css.text()]).toEqual(['text/css; charset=utf-8', await Bun.file(join(FIXTURE, 'pages', 'landing.css')).text()])
    const imported = await get('/pages/tokens.css', { ...asked, referer: new URL('/pages/landing.css', server.url).href })
    expect(await imported.text()).toBe(await Bun.file(join(FIXTURE, 'pages', 'tokens.css')).text())
    // A page can have the browser say nothing of it, or name the server alone
    for (const referer of [undefined, server.url]) {
      const unsaid = await get('/pages/landing.css', { 'sec-fetch-dest': 'style', ...(referer === undefined ? {} : { referer }) })
      expect(await unsaid.text()).toBe(await Bun.file(join(FIXTURE, 'pages', 'landing.css')).text())
    }
    // A view's page isn't one: Vite compiles the stylesheet it links
    const compiled = await get('/pages/landing.css', { ...asked, accept: 'text/css', referer: new URL('/__melzin/frame?file=src/Header.svelte&story=AsDesigned', server.url).href })
    expect(await compiled.text()).toStartWith(await Bun.file(join(FIXTURE, 'pages', 'tokens.css')).text())
    // Asked for by something else, Vite serves it, as a module to import
    expect(await (await get('/pages/landing.css', { 'sec-fetch-dest': 'script', referer: asked.referer })).text()).toContain('import.meta.hot')
  })

  test("a page's stylesheet that Vite's server keeps to itself isn't served, whoever asks", async () => {
    const other = await serve('views', { config: { views: ['pages/**/*.html'], vite: { server: { fs: { deny: ['**/tokens.css'] } } } } })
    try {
      for (const referer of [new URL('/pages/landing.html', other.url).href, undefined, other.url]) {
        const ask = (path: string) => fetch(new URL(path, other.url), { headers: { accept: 'text/css', 'sec-fetch-dest': 'style', ...(referer === undefined ? {} : { referer }) } })
        expect([(await ask('/pages/landing.css')).status, (await ask('/pages/tokens.css')).status]).toEqual([200, 403])
      }
    } finally {
      await other.close()
    }
  })

  test("where no page shows, a stylesheet asked for with nothing said of who asks is a view's, which Vite compiles", async () => {
    const other = await serve('views', { config: { views: ['src/**/*.svelte'] } })
    try {
      for (const referer of [undefined, other.url]) {
        const css = await fetch(new URL('/pages/landing.css', other.url), { headers: { accept: 'text/css', 'sec-fetch-dest': 'style', ...(referer === undefined ? {} : { referer }) } })
        expect(await css.text()).toStartWith(await Bun.file(join(FIXTURE, 'pages', 'tokens.css')).text())
      }
    } finally {
      await other.close()
    }
  })

  describe.skipIf(BROWSER_PATH === undefined)('in a browser', () => {
    let browser: Browser
    let page: Page
    beforeAll(async () => {
      browser = await launchBrowser()
      page = await browser.newPage()
    }, HOOK_TIMEOUT)
    afterAll(() => browser?.close(), HOOK_TIMEOUT)

    const ready = () => page.waitForFunction(() => ['ready', 'error'].includes(document.documentElement.getAttribute('data-melzin-status') ?? ''), null, { timeout: 20_000 })

    test('a component with no stories file renders as it is written, with the frozen clock', async () => {
      expect(await openFrame(page, server, 'src/Header.svelte', 'AsDesigned')).toMatchObject({
        status: 'ready',
        title: 'As Designed · src/Header',
        text: 'Acme Plans Help',
        story: { id: 'src-header--as-designed', file: 'src/Header.svelte', story: 'AsDesigned', name: 'As Designed', title: 'src/Header' },
      })
      expect((await openFrame(page, server, 'src/Clock.svelte', 'AsDesigned')).text).toBe('Today is 2026-01-15')
    })

    test("a page's frame is the page itself, in its theme, with the stylesheets it imports, the frozen clock and seeded randomness", async () => {
      const frame = await openFrame(page, server, 'pages/landing.html', 'AsDesigned')
      expect(page.url()).toBe(new URL('/pages/landing.html?melzin-story=AsDesigned', server.url).href)
      expect(frame).toMatchObject({ status: 'ready', title: 'Landing', story: { id: 'pages-landing--as-designed', file: 'pages/landing.html', story: 'AsDesigned', name: 'As Designed', title: 'pages/landing' } })
      expect(await page.textContent('#today')).toBe('2026-01-15')
      const lucky = await page.textContent('#lucky')
      expect(await styleOf(page, 'body', 'background-color')).toBe('rgb(255, 255, 255)')

      await page.goto(new URL(pageUrl('pages/landing.html', 'AsDesigned', 'dark'), server.url).href)
      await ready()
      expect(await page.getAttribute('html', 'data-theme')).toBe('dark')
      expect(await styleOf(page, 'body', 'background-color')).toBe('rgb(17, 17, 17)')
      expect(await page.textContent('#lucky')).toBe(lucky!)
    })

    test('a page whose script throws before it has loaded is an error that says what threw', async () => {
      const frame = await openFrame(page, server, 'pages/broken.html', 'AsDesigned')
      expect(frame.status).toBe('error')
      expect(frame.error).toStartWith("TypeError: Cannot set properties of null (setting 'textContent')")
      expect(await page.evaluate(() => window.__melzin.failedWhile)).toBe('rendering')
    })

    test('melzin check checks them as it checks stories: a page at each size and in each theme, named by its file', async () => {
      const check = async (...args: string[]) => {
        const { code, out, err } = await runCli(['check', ...args, '--port', port, '--json'], { cwd: FIXTURE })
        expect(err).toBe('')
        return { code, report: JSON.parse(out) as CheckReport }
      }
      const pages = await check('pages')
      expect(pages.code).toBe(1)
      expect(pages.report.summary).toMatchObject({ stories: 2, designs: 0, frames: 12, failing: 1, files: 1 })
      const broken = pages.report.stories.find((story) => story.story === 'pages/broken.html:AsDesigned')!
      expect(broken.frames.map((frame) => frame.status)).toEqual(['error', 'error', 'error', 'error', 'error', 'error'])
      expect(broken.problems).toEqual([expect.objectContaining({ level: 'error', kind: 'story', while: 'rendering' })])
      expect(pages.report.stories.find((story) => story.story === 'pages/landing.html:AsDesigned')!.problems).toEqual([])
      expect(pages.report.files).toEqual([{ file: 'pages/piece.html', problems: [expect.objectContaining({ level: 'error' })] }])

      const views = await check('src/Header.svelte', 'pages/landing.html:AsDesigned', '--size', 'mobile', '--theme', 'dark')
      expect(views.code).toBe(0)
      expect(views.report.summary).toMatchObject({ stories: 2, designs: 0, frames: 2, failing: 0 })
    })
  })
})

describe('while it runs', () => {
  let root: string
  let server: MelzinServer
  beforeAll(async () => {
    root = await makeProject({
      'melzin.config.js': "export default { views: ['src/**/*.svelte', 'pages/**/*.html'] }\n",
      'src/Hello.svelte': '<p>Hello</p>\n',
    })
    server = await serve('.', { root })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  const listed = async () => {
    const index = await (await fetch(new URL('/__melzin/index.json', server.url))).json()
    return index.stories.map((story: { file: string; story: string }) => `${story.file}:${story.story}`)
  }
  /** Saves a file once the save before has been seen: Vite's watcher drops a change that comes within 50 ms of the one before. */
  const save = async (file: string, text: string) => {
    await Bun.sleep(100)
    await writeFile(join(root, file), text)
  }

  test('a view that comes to take props leaves, and comes back once it takes none', async () => {
    expect(await listed()).toEqual(['src/Hello.svelte:AsDesigned'])
    await save('src/Hello.svelte', '<script>let { name } = $props()</script>\n<p>Hello {name}</p>\n')
    await eventually(async () => expect(await listed()).toEqual([]))
    await save('src/Hello.svelte', '<p>Hello again</p>\n')
    await eventually(async () => expect(await listed()).toEqual(['src/Hello.svelte:AsDesigned']))
  })

  test('a stories file that shows a view takes its place, and gives it back when it goes', async () => {
    await save('src/Hello.stories.js', "import Hello from './Hello.svelte'\nexport default { component: Hello }\nexport const Waving = {}\n")
    await eventually(async () => expect(await listed()).toEqual(['src/Hello.stories.js:Waving']))
    // And as it comes to show another
    await save('src/Other.svelte', '<p>Other</p>\n')
    await eventually(async () => expect(await listed()).toEqual(['src/Hello.stories.js:Waving', 'src/Other.svelte:AsDesigned']))
    await save('src/Hello.stories.js', "import Other from './Other.svelte'\nexport default { component: Other }\nexport const Waving = {}\n")
    await eventually(async () => expect(await listed()).toEqual(['src/Hello.stories.js:Waving', 'src/Hello.svelte:AsDesigned']))
    await rm(join(root, 'src', 'Other.svelte'))
    await rm(join(root, 'src', 'Hello.stories.js'))
    await eventually(async () => expect(await listed()).toEqual(['src/Hello.svelte:AsDesigned']))
  })

  test('a page added shows, and one that stops being a whole page is a problem', async () => {
    await mkdir(join(root, 'pages'), { recursive: true })
    await save('pages/about.html', '<!doctype html>\n<title>About</title>\n<p>About us</p>\n')
    await eventually(async () => expect(await listed()).toContain('pages/about.html:AsDesigned'))
    await save('pages/about.html', '<p>About us</p>\n')
    await eventually(async () => {
      expect(await listed()).not.toContain('pages/about.html:AsDesigned')
      expect(server.problems().map((problem) => problem.file)).toEqual(['pages/about.html'])
    })
  })

  test("a page's files are found from its address, in a folder with & or + in its name", async () => {
    const folder = 'pages/q&a, 1+1=2; $5 @home'
    await mkdir(join(root, folder), { recursive: true })
    await save(`${folder}/main.js`, 'export const asked = true\n')
    await save(`${folder}/page.html`, '<!doctype html>\n<title>Page</title>\n<script type="module" src="main.js"></script>\n')
    await eventually(async () => expect(await listed()).toContain(`${folder}/page.html:AsDesigned`))
    const page = new URL(pageUrl(`${folder}/page.html`, 'AsDesigned'), server.url)
    expect((await fetch(page)).status).toBe(200)
    const script = await fetch(new URL('main.js', page))
    expect([script.status, await script.text()]).toEqual([200, expect.stringContaining('asked = true')])
  })
})

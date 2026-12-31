// `melzin state`: what the canvas open in a browser shows, for an agent to know what the person means
// by "this". The whole way in a browser: the canvas opened on a story, an element in it clicked, then
// the command, as text and as JSON, run here and as installed. And how it names and prints what the
// canvas told, which canvas of two Melzins for the project it reads, and why it can't when no Melzin
// or no canvas is open: it never starts one.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { Browser, Page } from 'playwright-core'
import type { StateReport } from '../src/canvas/core/pick.ts'
import type { Board } from '../src/canvas/core/types.ts'
import { BOARD_PATH, EVENTS_PATH, STATE_PATH } from '../src/canvas/paths.ts'
import { knownOf, type IndexJson } from '../src/commands/addresses.ts'
import { formatState, stateResult, type StateResult } from '../src/commands/state.ts'
import { DEFAULT_PORT } from '../src/package.ts'
import { startServer, type MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, eventually, launchBrowser, makeProject, runCli } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const NOTHING: StateReport = { selected: null, element: null, search: '', hidden: { sizes: [], themes: [], sections: [] } }

describe('what it says', () => {
  const AT = 'http://127.0.0.1:4321/'
  const POLL = '/__melzin/frame?file=src%2FPoll.stories.ts&story=LongQuestion'
  const CLOCK = '/__melzin/frame?file=src%2FClock.stories.ts&story=Typical'
  const NEW = '/__melzin/frame?file=explore%2Fbold%2Fsrc%2FNew.svelte&story=AsDesigned'
  const INDEX: IndexJson = {
    stories: [
      { id: 'src-poll--long-question', file: 'src/Poll.stories.ts', story: 'LongQuestion', name: 'Long Question', title: 'src/Poll', url: POLL },
      { id: 'src-clock--typical', file: 'src/Clock.stories.ts', story: 'Typical', name: 'Typical', title: 'src/Clock', url: CLOCK },
      { id: 'explore-bold-src-new--as-designed', file: 'explore/bold/src/New.svelte', story: 'AsDesigned', name: 'As Designed', title: 'explore/bold/src/New', url: NEW },
    ],
  }
  const BOARD: Board = {
    title: 'app',
    sections: [
      { id: 'stories:src/Poll.stories.ts', name: 'src/Poll', description: 'src/Poll.stories.ts' },
      { id: 'stories:src/Clock.stories.ts', name: 'src/Clock', description: 'src/Clock.stories.ts' },
      { id: 'stories:src/New.svelte', name: 'src/New', description: 'explore/*/src/New.svelte' },
      { id: 'html:design:screens', name: 'screens', description: 'design/screens/' },
    ],
    designs: [
      { id: 'src-poll--long-question:mobile', url: POLL, name: 'Long Question · mobile', section: 'stories:src/Poll.stories.ts', width: 390, column: 'src-poll--long-question', size: 'mobile' },
      { id: 'src-clock--typical:mobile', url: CLOCK, name: 'Typical · mobile', section: 'stories:src/Clock.stories.ts', width: 390, column: 'src-clock--typical', size: 'mobile' },
      { id: 'explore-bold-src-new--as-designed:mobile', url: NEW, name: 'As Designed · mobile', section: 'stories:src/New.svelte', width: 390, column: 'explore-bold-src-new--as-designed', size: 'mobile' },
      { id: 'design/screens/home', url: '/design/01-screens/home.html', name: 'Home', section: 'html:design:screens', width: 1280, height: 820 },
    ],
  }
  const KNOWN = knownOf('/project', INDEX, BOARD)

  test('the story selected, at its size, the element picked in it, where that is written, the search and what the menus hide', () => {
    const report: StateReport = {
      selected: { id: 'src-poll--long-question:mobile', url: POLL, name: 'Long Question · mobile', size: 'mobile', width: 390, height: 712 },
      element: { selector: '.question', text: 'What should we have for the team lunch…', source: 'src/Poll.svelte:12:5' },
      search: 'long',
      hidden: { sizes: ['tablet'], themes: [], sections: [] },
    }
    const result = stateResult(AT, 1, report, KNOWN, BOARD)
    expect(result).toEqual({
      url: AT,
      open: 1,
      selected: {
        story: 'src/Poll.stories.ts:LongQuestion',
        file: 'src/Poll.stories.ts',
        design: 'src-poll--long-question:mobile',
        name: 'Long Question · mobile',
        size: 'mobile',
        theme: null,
        width: 390,
        height: 712,
      },
      element: { selector: '.question', text: 'What should we have for the team lunch…', source: 'src/Poll.svelte:12:5' },
      search: 'long',
      hidden: { sizes: ['tablet'], themes: [], sections: [] },
    })
    expect(formatState(result)).toBe(
      [
        'selected: src/Poll.stories.ts:LongQuestion at mobile (390 × 712)',
        'element: .question "What should we have for the team lunch…" (src/Poll.svelte:12:5)',
        'search: "long" · hidden: tablet',
      ].join('\n'),
    )
  })

  test('nothing selected, files hidden by their names, and the tabs open', () => {
    const report = { ...NOTHING, hidden: { sizes: [], themes: ['dark'], sections: ['stories:src/Clock.stories.ts', 'stories:src/New.svelte', 'html:design:screens', 'gone'] } }
    const result = stateResult(AT, 2, report, KNOWN, BOARD)
    expect(result).toEqual({ url: AT, open: 2, selected: null, element: null, search: '', hidden: { sizes: [], themes: ['dark'], sections: ['src/Clock.stories.ts', 'explore/*/src/New.svelte', 'screens', 'gone'] } })
    expect(formatState(result)).toBe('selected: nothing\nhidden: dark, src/Clock.stories.ts, explore/*/src/New.svelte, screens and gone\n(2 tabs have the canvas open: this is the one used last)')
    expect(formatState(stateResult(AT, 1, NOTHING, KNOWN, BOARD))).toBe('selected: nothing')
  })

  test('an HTML design by its file, a story in a theme, and one gone since the canvas told', () => {
    const html = stateResult(AT, 1, { ...NOTHING, selected: { id: 'design/screens/home', url: '/design/01-screens/home.html', name: 'Home', width: 1280, height: 820 }, element: { selector: 'img.logo', text: '' } }, KNOWN, BOARD)
    expect(html.selected).toEqual({ story: null, file: 'design/01-screens/home.html', design: 'design/screens/home', name: 'Home', size: null, theme: null, width: 1280, height: 820 })
    // Its page doesn't say where an element is written
    expect(html.element).toEqual({ selector: 'img.logo', text: '', source: null })
    expect(formatState(html)).toBe('selected: design/01-screens/home.html (1280 × 820)\nelement: img.logo')
    const dark = { id: 'src-clock--typical:mobile:dark', url: CLOCK, name: 'Typical · mobile · dark', size: 'mobile', theme: 'dark', width: 390, height: 300 }
    expect(formatState(stateResult(AT, 1, { ...NOTHING, selected: dark }, KNOWN, BOARD))).toBe('selected: src/Clock.stories.ts:Typical at mobile · dark (390 × 300)')
    const gone = { ...dark, id: 'src-clock--old:mobile', url: '/__melzin/frame?file=src%2FClock.stories.ts&story=Old' }
    expect(stateResult(AT, 1, { ...NOTHING, selected: gone }, KNOWN, BOARD).selected).toMatchObject({ story: null, file: null, design: 'src-clock--old:mobile' })
    expect(formatState(stateResult(AT, 1, { ...NOTHING, selected: gone }, KNOWN, BOARD))).toBe('selected: src-clock--old:mobile (390 × 300)')
  })
})

describe('with two Melzins running for the project', () => {
  // As when `melzin` runs twice for it: each lands on a port of its own, from 4321 on, where state looks
  let root: string
  const servers: MelzinServer[] = []
  const tabs: AbortController[] = []

  beforeAll(async () => {
    root = await makeProject({ 'melzin.config.js': 'export default {}\n' })
    for (const name of ['first', 'second']) {
      servers.push(await startServer({ root, port: DEFAULT_PORT, host: '127.0.0.1', logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', name), browser: null }))
    }
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    for (const tab of tabs) tab.abort()
    for (const server of servers) await server.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  /** A canvas open on a Melzin, as a browser's tab is: it can tell what it shows, with the focus or not, until it closes. */
  async function open(server: MelzinServer, name: string) {
    const closed = new AbortController()
    tabs.push(closed)
    const events = await fetch(new URL(`${EVENTS_PATH}?tab=${name}`, server.url), { signal: closed.signal })
    await events.body!.getReader().read() // connected
    return {
      async tell(search: string, used: boolean) {
        const report: StateReport = { ...NOTHING, search }
        const told = await fetch(new URL(`${STATE_PATH}?tab=${name}${used ? '&used' : ''}`, server.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report) })
        expect(told.status).toBe(204)
      },
      close: () => closed.abort(),
    }
  }
  const state = (...args: string[]) => runCli(['state', ...args], { cwd: root })
  const used = (search: string, open: number) => `selected: nothing\nsearch: "${search}"${open > 1 ? `\n(${open} tabs have the canvas open: this is the one used last)` : ''}`

  test('answers with the canvas used last, whichever Melzin it is on', async () => {
    const [first, second] = servers as [MelzinServer, MelzinServer]
    for (const server of servers) expect(Number(new URL(server.url).port)).toBeWithin(DEFAULT_PORT, DEFAULT_PORT + 20)
    expect(Number(new URL(first.url).port)).toBeLessThan(Number(new URL(second.url).port))
    expect(await state()).toEqual({ code: 2, out: '', err: `melzin state: Melzin runs at ${first.url} and ${second.url}, but no canvas is open: open it in a browser` })

    // The second's canvas is the one open
    const onSecond = await open(second, 'on-second')
    await onSecond.tell('on the second', true)
    const json = await state('--json')
    expect(json).toMatchObject({ code: 0, err: '' })
    expect(JSON.parse(json.out)).toEqual({ url: second.url, open: 1, selected: null, element: null, search: 'on the second', hidden: { sizes: [], themes: [], sections: [] } })

    // The first's, in the background, isn't the one in use; with the focus, it is
    const onFirst = await open(first, 'on-first')
    await onFirst.tell('on the first', false)
    expect(await state()).toEqual({ code: 0, out: used('on the second', 2), err: '' })
    await onFirst.tell('on the first', true)
    expect(await state()).toEqual({ code: 0, out: used('on the first', 2), err: '' })
    // --port asks that one alone
    expect(await state('--port', new URL(second.url).port)).toEqual({ code: 0, out: used('on the second', 1), err: '' })

    // Closed, a tab is forgotten; one that hasn't told yet can't say
    onFirst.close()
    await eventually(async () => expect(await state()).toEqual({ code: 0, out: used('on the second', 1), err: '' }))
    await open(first, 'silent')
    onSecond.close()
    await eventually(async () =>
      expect(await state()).toEqual({ code: 2, out: '', err: `melzin state: Melzin runs at ${first.url}, but the canvas open hasn't said what it shows yet: try again in a moment` }),
    )
  })

  test("from a worktree inside it, with a Melzin of its own, the one used last can be the project's", async () => {
    const worktree = join(root, '.claude', 'worktrees', 'task')
    await mkdir(worktree, { recursive: true })
    await writeFile(join(worktree, 'package.json'), '{ "name": "project" }\n')
    const own = await startServer({ root: worktree, port: DEFAULT_PORT, host: '127.0.0.1', logLevel: 'silent', browser: null })
    servers.push(own)
    const shown = async (cwd: string) => {
      const { out, err } = await runCli(['state', '--json'], { cwd })
      return { ...JSON.parse(out), err }
    }
    // It says when the canvas is of another project than the one it's asked in
    const above = { url: servers[0]!.url, search: "on the project's", err: `melzin: note: this is the canvas of ${root}, which its paths are from, and this project is ${worktree}` }
    const onProject = await open(servers[0]!, 'on-project')
    await onProject.tell("on the project's", true)
    expect(await shown(worktree)).toMatchObject(above)
    const onWorktree = await open(own, 'on-worktree')
    await onWorktree.tell("on the worktree's", true)
    expect(await shown(worktree)).toMatchObject({ url: own.url, search: "on the worktree's", err: '' })
    // The project's own folder isn't in the worktree
    expect(await shown(root)).toMatchObject({ url: servers[0]!.url, search: "on the project's", err: '' })
    await onProject.tell("on the project's", true)
    expect(await shown(worktree)).toMatchObject(above)
  })
})

describe.skipIf(BROWSER_PATH === undefined)('in a browser', () => {
  const PROJECT = {
    'melzin.config.js': 'export default {}\n',
    'src/Note.svelte': '<script>\n  let { title, text } = $props()\n</script>\n\n<article class="note">\n  <h1 class="title">{title}</h1>\n  <p class="text">{text}</p>\n</article>\n',
    'src/Note.stories.js':
      "import Note from './Note.svelte'\n\nexport default { component: Note, args: { title: 'Lunch', text: 'What should we have for the team lunch on Friday?' } }\n\nexport const Typical = {}\n",
  }
  /** As a person opens the canvas: animations are instant, so a click lands where it's aimed. */
  const VIEW = { viewport: { width: 1400, height: 900 }, reducedMotion: 'reduce' } as const
  let root: string
  /** A project no Melzin runs for. */
  let other: string
  let server: MelzinServer
  let port: number
  let board: Board
  let browser: Browser

  beforeAll(async () => {
    root = await makeProject(PROJECT)
    other = await makeProject(PROJECT)
    server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    port = Number(new URL(server.url).port)
    board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
    browser = await launchBrowser()
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    for (const folder of [root, other]) if (folder !== undefined) await rm(folder, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  const state = (...args: string[]) => runCli(['state', '--port', String(port), ...args], { cwd: root })
  const at = () => expect.stringMatching(new RegExp(`^http://(127\\.0\\.0\\.1|\\[::1\\]):${port}/$`))
  const design = (size: string) => board.designs.find((each) => each.size === size)!

  test("says why it can't: no Melzin runs for the project, or no canvas is open; it starts none", async () => {
    expect(await runCli(['state'], { cwd: other })).toEqual({ code: 2, out: '', err: 'melzin state: no Melzin is running for this project: start it with melzin' })
    const free = createServer()
    await new Promise<void>((done) => free.listen(0, '127.0.0.1', done))
    const nothing = (free.address() as AddressInfo).port
    await new Promise<void>((done) => free.close(() => done()))
    expect(await runCli(['state', '--port', String(nothing)], { cwd: root })).toEqual({
      code: 2,
      out: '',
      err: `melzin state: nothing answers as Melzin for this project on port ${nothing}`,
    })
    const none = await state()
    expect(none).toMatchObject({ code: 2, out: '' })
    expect(none.err).toMatch(new RegExp(`^melzin state: Melzin runs at http://(127\\.0\\.0\\.1|\\[::1\\]):${port}/, but no canvas is open: open it in a browser$`))
    expect(await state('extra')).toEqual({ code: 2, out: '', err: "melzin state: it takes no arguments, and got 'extra' (melzin state --help)" })
  })

  test(
    'says what the canvas shows: the story selected, the element clicked in it, the search and what is hidden',
    async () => {
      const mobile = design('mobile')
      const page = await browser.newPage(VIEW)
      let second: Page | undefined
      try {
        // Opened on a link to the story at mobile: selected, nothing picked yet
        await page.goto(`${server.url}#${mobile.id}`)
        await page.locator('#list .item[aria-current="true"]').waitFor()
        await eventually(async () => {
          const answer = await state()
          expect(answer).toMatchObject({ code: 0, err: '' })
          expect(answer.out).toMatch(/^selected: src\/Note\.stories\.js:Typical at mobile \(390 × \d+\)$/)
        })

        // A click on its title, once its page shows, picks it
        const frame = page.frameLocator(`iframe[title="${mobile.name}"]`)
        await frame.locator('html[data-melzin-status="ready"]').waitFor({ state: 'attached' })
        await eventually(async () => {
          const box = (await frame.locator('h1.title').boundingBox())!
          await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
          await page.locator('#picked-name').waitFor({ state: 'visible', timeout: 1000 })
        })
        expect(await page.locator('#picked-name').textContent()).toBe('h1.title')
        // As JSON, and as text: the frame as tall as its page, measured
        const result = await eventually(async () => {
          const json = await state('--json')
          expect(json).toMatchObject({ code: 0, err: '' })
          const told = JSON.parse(json.out) as StateResult
          expect(told.element).toEqual({ selector: 'h1.title', text: 'Lunch', source: 'src/Note.svelte:6:3' })
          return told
        })
        const height = result.selected?.height ?? 0
        expect(result).toEqual({
          url: at(),
          open: 1,
          selected: { story: 'src/Note.stories.js:Typical', file: 'src/Note.stories.js', design: mobile.id, name: mobile.name, size: 'mobile', theme: null, width: 390, height },
          element: { selector: 'h1.title', text: 'Lunch', source: 'src/Note.svelte:6:3' },
          search: '',
          hidden: { sizes: [], themes: [], sections: [] },
        })
        expect(height).toBe(await page.locator(`.frame[data-id="${mobile.id}"]`).evaluate((frame) => Number.parseFloat((frame as HTMLElement).style.height)))
        const picked = `selected: src/Note.stories.js:Typical at mobile (390 × ${height})\nelement: h1.title "Lunch" (src/Note.svelte:6:3)`
        expect(await state()).toEqual({ code: 0, out: picked, err: '' })
        // As installed, on its own: it finds this Melzin and asks it
        if (existsSync(join(import.meta.dir, '..', 'dist', 'cli.js'))) {
          const installed = await promisify(execFile)(Bun.which('node') ?? process.execPath, [join(import.meta.dir, '..', 'bin', 'melzin.js'), 'state', '--port', String(port)], { cwd: root })
          expect(installed).toEqual({ stdout: `${picked}\n`, stderr: '' })
        }

        // The search, and a size hidden; the menu closed with Escape keeps the element
        await page.locator('#search').fill('Typical')
        await page.locator('#sizes').click()
        await page.locator('#sizes-menu input[value="tablet"]').uncheck()
        await page.keyboard.press('Escape')
        await page.locator('#sizes-menu').waitFor({ state: 'hidden' })
        expect(await page.locator('#picked-name').isVisible()).toBe(true)
        const narrowed = 'search: "typical" · hidden: tablet'
        await eventually(async () => expect((await state()).out).toBe(`${picked}\n${narrowed}`))
        // Escape lets go of the element, then of the story
        await page.keyboard.press('Escape')
        await page.locator('#picked-name').waitFor({ state: 'hidden' })
        await eventually(async () => expect((await state()).out).toBe(`selected: src/Note.stories.js:Typical at mobile (390 × ${height})\n${narrowed}`))

        // A second tab: it answers while it's the one used last
        second = await browser.newPage(VIEW)
        await second.goto(server.url)
        await eventually(async () => expect((await state()).out).toBe('selected: nothing\n(2 tabs have the canvas open: this is the one used last)'))
        await page.locator('#list .item', { hasText: design('desktop').name }).click()
        await eventually(async () => expect((await state()).out).toMatch(/^selected: src\/Note\.stories\.js:Typical at desktop \(1280 × \d+\)\nsearch: "typical" · hidden: tablet\n\(2 tabs have/))
        // Closed, a tab is forgotten
        await second.close()
        second = undefined
        await eventually(async () => expect((await state()).out).toMatch(/^selected: src\/Note\.stories\.js:Typical at desktop \(1280 × \d+\)\nsearch: "typical" · hidden: tablet$/))
        await page.close()
        await eventually(async () => expect((await state()).err).toEndWith('but no canvas is open: open it in a browser'))
      } finally {
        await second?.close()
        if (!page.isClosed()) await page.close()
      }
    },
    60_000,
  )
})

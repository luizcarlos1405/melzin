// The page, end to end: the server's own build, in a headless Chrome the test starts itself (never a
// browser of yours), once for the development build and once for the production one. The views mount
// with the server's data and styles; a vote posts the view's payload, and its answer updates the same
// rows and marks it, but a vote that fails shows nothing; a refresh picks up a vote made elsewhere;
// the rows and the mark follow changed options by id; and answers show in the server's order,
// whatever order they arrive in. A build's tests share one server and one page, and run in order.
// Then the stories, in that Chrome, on Melzin's own server, as `bun run canvas` shows them.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { MEETUP_POLL } from '../poll.ts'
import { createPollServer } from '../server.ts'
import type { PollData } from '../src/contract.ts'

/**
 * A Chromium-family browser to drive, found as melzin's own tests find one: MELZIN_TEST_BROWSER, else
 * the first on the PATH. Without one these tests are skipped, except in CI, where they fail.
 */
const BROWSER_PATH: string | undefined = (() => {
  const named = process.env.MELZIN_TEST_BROWSER
  if (named) return named
  for (const name of ['google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge']) {
    const path = Bun.which(name)
    if (path !== null) return path
  }
  const downloaded = chromium.executablePath()
  return existsSync(downloaded) ? downloaded : undefined
})()

if (BROWSER_PATH === undefined && process.env.CI) throw new Error('The page tests need Chrome or Chromium: set MELZIN_TEST_BROWSER to one.')

/** CI is slower, and a fresh browser's first click takes a second. */
const TEST_TIMEOUT = 30_000
const HOOK_TIMEOUT = 60_000

let browser: Browser

beforeAll(async () => {
  if (BROWSER_PATH !== undefined) browser = await chromium.launch({ executablePath: BROWSER_PATH, timeout: 30_000 })
}, HOOK_TIMEOUT)

afterAll(async () => {
  await browser?.close()
})

type Row = [label: string, votes: string, percent: string, yours: boolean]

/** What a vote the server answers with a 500 logs, by first lines: Chrome logs the status, the host the failure. */
const FAILED_VOTE = ['Failed to load resource: the server responded with a status of 500 (Internal Server Error)', '[poll] the vote failed: Error: POST /api/poll/votes: HTTP 500']

/** Each row as a reader sees it: its label, votes and share, and whether it says it's your vote. */
function rows(page: Page): Promise<Row[]> {
  return page.getByRole('listitem').evaluateAll((items) =>
    items.map((item): Row => [
      item.querySelector('.label')?.textContent ?? '',
      item.querySelector('.count')?.textContent ?? '',
      item.querySelector('.percent')?.textContent ?? '',
      item.textContent?.includes('Your vote') ?? false,
    ]),
  )
}

/** Waits until `read` gives `expected`, asking from the test's side, so the page's paused clock doesn't matter. */
async function until<T>(read: () => Promise<T>, expected: T, timeout = 5000): Promise<void> {
  const deadline = Date.now() + timeout
  for (;;) {
    const value = await read()
    if (Bun.deepEquals(value, expected)) return
    if (Date.now() > deadline) {
      expect(value as unknown).toEqual(expected)
      return
    }
    await Bun.sleep(20)
  }
}

/**
 * Holds the first request to `url` in the browser until `release`, then sends it on to the server, so
 * other requests reach the server before it; later ones go straight through. `held` settles once it waits.
 */
async function hold(page: Page, url: string): Promise<{ held: Promise<void>; release: () => void }> {
  let waiting = () => {}
  const held = new Promise<void>((resolve) => (waiting = resolve))
  let release = () => {}
  const released = new Promise<void>((resolve) => (release = resolve))
  let first = true
  await page.route(url, async (route) => {
    if (!first) return route.continue()
    first = false
    waiting()
    await released
    await route.continue()
  })
  return { held, release }
}

for (const development of [true, false]) {
  describe.skipIf(BROWSER_PATH === undefined)(`the page, ${development ? 'development' : 'production'} build`, () => {
    let server: Awaited<ReturnType<typeof createPollServer>>
    let page: Page
    const problems: string[] = []
    /** The problems logged so far, each by its first line, sorted, and forgotten. */
    const takeProblems = () => problems.splice(0).map((problem) => problem.split('\n')[0]).sort()

    beforeAll(async () => {
      server = await createPollServer({ port: 0, hostname: '127.0.0.1', development, counts: { pizza: 2, tacos: 1 } })
      page = await browser.newPage()
      page.on('pageerror', (error) => problems.push(error.message))
      page.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text())
      })
      // The page's timers run on a clock the tests move, so a refresh comes only when a test asks.
      await page.clock.install()
      await page.goto(server.url.href)
      await page.getByRole('listitem').first().waitFor()
      await page.clock.pauseAt(Date.now() + 1000)
    }, HOOK_TIMEOUT)

    afterAll(async () => {
      await page?.close()
      await server?.stop(true)
    })

    test("mounts the views with the server's data, their own styles and the app's", async () => {
      expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe(MEETUP_POLL.question)
      expect(await rows(page)).toEqual([
        ['Pizza', '2', '67%', false],
        ['Tacos', '1', '33%', false],
        ['Sushi', '0', '0%', false],
      ])
      expect(await page.getByText('3 votes', { exact: true }).count()).toBe(1)
      expect(await page.getByRole('banner').textContent()).toContain('Team meetup')
      const styles = await page.evaluate(() => {
        const style = (selector: string) => getComputedStyle(document.querySelector(selector)!)
        const color = (value: string) => {
          const probe = document.body.appendChild(document.createElement('i'))
          probe.style.color = value
          const computed = getComputedStyle(probe).color
          probe.remove()
          return computed
        }
        return {
          // app.css's base rules and tokens:
          bodyMargin: style('body').margin,
          pageColor: style('body').backgroundColor === color('var(--page)'),
          // each view's own <style>, with app.css's tokens:
          pollRadius: style('main section').borderRadius,
          brandButton: style('main button').backgroundColor === color('var(--brand-600)'),
          headerBlur: style('header').backdropFilter,
        }
      })
      expect(styles).toEqual({ bodyMargin: '0px', pageColor: true, pollRadius: '24px', brandButton: true, headerBlur: 'blur(8px)' })
    }, TEST_TIMEOUT)

    test('each Vote button says "Vote for" its option, in its text and in the name Chrome gives it', async () => {
      const texts = await page.getByRole('listitem').getByRole('button').evaluateAll((buttons) => buttons.map((button) => button.textContent))
      expect(texts).toEqual(['Vote for Pizza', 'Vote for Tacos', 'Vote for Sushi'])
      const cdp = await page.context().newCDPSession(page)
      const { nodes } = await cdp.send('Accessibility.getFullAXTree')
      await cdp.detach()
      expect(nodes.filter((node) => node.role?.value === 'button').map((node) => node.name?.value)).toEqual(['Vote for Pizza', 'Vote for Tacos', 'Vote for Sushi'])
    }, TEST_TIMEOUT)

    test('a vote that fails shows no mark and no thanks, not even for a moment', async () => {
      // Everything the page shows from the click on, recorded as it changes.
      await page.evaluate(() => {
        const seen: string[] = []
        const observer = new MutationObserver(() => {
          if (document.querySelector('.yours') !== null) seen.push('Your vote')
          if (document.querySelector('[role="status"]')?.textContent?.includes('Thanks')) seen.push('Thanks')
        })
        observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true })
        Object.assign(window, { seen, observer })
      })
      await page.route('**/api/poll/votes', (route) => route.fulfill({ status: 500, body: 'Internal error' }))
      try {
        await page.getByRole('button', { name: 'Vote for Pizza' }).click()
        await until(async () => problems.some((problem) => problem.startsWith('[poll] the vote failed')), true)
        expect(await rows(page)).toEqual([
          ['Pizza', '2', '67%', false],
          ['Tacos', '1', '33%', false],
          ['Sushi', '0', '0%', false],
        ])
        expect(await page.getByRole('status').textContent()).toContain('Pick one.')
        expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([])
        expect(takeProblems()).toEqual(FAILED_VOTE)
      } finally {
        await page.evaluate(() => (window as unknown as { observer: MutationObserver }).observer.disconnect())
        await page.unroute('**/api/poll/votes')
      }
    }, TEST_TIMEOUT)

    test("a vote posts the view's payload, and its answer updates the same rows, with the focus kept", async () => {
      await page.evaluate(() => Object.assign(window, { rowsBefore: [...document.querySelectorAll('li')] }))
      const posted = page.waitForRequest((request) => request.method() === 'POST')
      await page.getByRole('button', { name: 'Vote for Tacos' }).click()
      const request = await posted
      expect(new URL(request.url()).pathname).toBe('/api/poll/votes')
      expect(request.headers()['content-type']).toBe('application/json')
      expect(request.postDataJSON()).toEqual({ optionId: 'tacos' })
      await until(() => rows(page), [
        ['Pizza', '2', '50%', false],
        ['Tacos', '2', '50%', true],
        ['Sushi', '0', '0%', false],
      ])
      expect(await page.getByText('4 votes', { exact: true }).count()).toBe(1)
      expect(await page.getByRole('status').textContent()).toContain('Thanks for voting for Tacos!')
      const kept = await page.evaluate(() => {
        const before = (window as unknown as { rowsBefore: Element[] }).rowsBefore
        const after = [...document.querySelectorAll('li')]
        return { rows: after.length === before.length && after.every((row, index) => row === before[index]), focus: document.activeElement === before[1]?.querySelector('button') }
      })
      expect(kept).toEqual({ rows: true, focus: true })
    }, TEST_TIMEOUT)

    test('a vote that fails leaves the mark and the thanks on the last vote that counted', async () => {
      await page.route('**/api/poll/votes', (route) => route.fulfill({ status: 500, body: 'Internal error' }))
      try {
        await page.getByRole('button', { name: 'Vote for Sushi' }).click()
        await until(async () => problems.some((problem) => problem.startsWith('[poll] the vote failed')), true)
        expect(await rows(page)).toEqual([
          ['Pizza', '2', '50%', false],
          ['Tacos', '2', '50%', true],
          ['Sushi', '0', '0%', false],
        ])
        expect(await page.getByRole('status').textContent()).toContain('Thanks for voting for Tacos!')
        expect(takeProblems()).toEqual(FAILED_VOTE)
      } finally {
        await page.unroute('**/api/poll/votes')
      }
    }, TEST_TIMEOUT)

    test('a refresh picks up a vote made elsewhere, and "Your vote" stays on Tacos', async () => {
      await fetch(new URL('/api/poll/votes', server.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"optionId":"sushi"}' })
      // Not before the next refresh, 3 s after the last.
      expect((await rows(page))[2]).toEqual(['Sushi', '0', '0%', false])
      await page.clock.runFor(3000)
      await until(() => rows(page), [
        ['Pizza', '2', '40%', false],
        ['Tacos', '2', '40%', true],
        ['Sushi', '1', '20%', false],
      ])
      expect(await page.getByText('5 votes', { exact: true }).count()).toBe(1)
      expect(await page.getByRole('status').textContent()).toContain('Thanks for voting for Tacos!')
    }, TEST_TIMEOUT)

    test("a slow refresh doesn't overwrite a newer vote's answer", async () => {
      // The next refresh gets its answer now, with Sushi at 1 vote, but it arrives only after a vote
      // for Sushi has been answered.
      let intercepted = () => {}
      const refreshing = new Promise<void>((resolve) => (intercepted = resolve))
      let release = () => {}
      const released = new Promise<void>((resolve) => (release = resolve))
      await page.route('**/api/poll', async (route) => {
        const response = await route.fetch()
        intercepted()
        await released
        await route.fulfill({ response })
      })
      try {
        await page.clock.runFor(3000)
        await refreshing
        await page.getByRole('button', { name: 'Vote for Sushi' }).click()
        const answer: Row[] = [
          ['Pizza', '2', '33%', false],
          ['Tacos', '2', '33%', false],
          ['Sushi', '2', '33%', true],
        ]
        await until(() => rows(page), answer)
        const arrived = page.waitForEvent('requestfinished', (request) => request.method() === 'GET' && request.url().endsWith('/api/poll'))
        release()
        await arrived
        // It came, and was dropped: the rows stay as the vote's answer left them.
        for (const end = Date.now() + 300; Date.now() < end; await Bun.sleep(20)) expect(await rows(page)).toEqual(answer)
      } finally {
        release()
        await page.unroute('**/api/poll')
      }
    }, TEST_TIMEOUT)

    test('new options keep the rows they still have, by id, with the focus, and the mark follows its option', async () => {
      // Each refresh's answer has the server's options changed on the way: moved, renamed, one added at
      // the top, one removed (Sushi, the one voted for), then as they are. The move swaps the other two:
      // moving the focused row itself takes it out of the document and back, which loses the focus
      // whatever the keys.
      type Options = PollData['options']
      const pick = (options: Options, ids: string[]) => ids.map((id) => options.find((option) => option.id === id)!)
      const renamed = (options: Options) => pick(options, ['tacos', 'pizza', 'sushi']).map((option) => (option.id === 'sushi' ? { ...option, label: 'Sushi rolls' } : option))
      const nachos = { id: 'nachos', label: 'Nachos', emoji: '🧀', votes: '0', percent: '0%' }
      const steps: { change: (options: Options) => Options; ids: string[]; rows: Row[]; status: string }[] = [
        {
          change: (options) => pick(options, ['tacos', 'pizza', 'sushi']),
          ids: ['tacos', 'pizza', 'sushi'],
          rows: [['Tacos', '2', '33%', false], ['Pizza', '2', '33%', false], ['Sushi', '2', '33%', true]],
          status: 'Thanks for voting for Sushi!',
        },
        {
          change: renamed,
          ids: ['tacos', 'pizza', 'sushi'],
          rows: [['Tacos', '2', '33%', false], ['Pizza', '2', '33%', false], ['Sushi rolls', '2', '33%', true]],
          status: 'Thanks for voting for Sushi rolls!',
        },
        {
          change: (options) => [nachos, ...renamed(options)],
          ids: ['nachos', 'tacos', 'pizza', 'sushi'],
          rows: [['Nachos', '0', '0%', false], ['Tacos', '2', '33%', false], ['Pizza', '2', '33%', false], ['Sushi rolls', '2', '33%', true]],
          status: 'Thanks for voting for Sushi rolls!',
        },
        {
          change: (options) => [nachos, ...pick(options, ['tacos', 'pizza'])],
          ids: ['nachos', 'tacos', 'pizza'],
          rows: [['Nachos', '0', '0%', false], ['Tacos', '2', '33%', false], ['Pizza', '2', '33%', false]],
          status: 'Pick one.',
        },
        {
          change: (options) => options,
          ids: ['pizza', 'tacos', 'sushi'],
          rows: [['Pizza', '2', '33%', false], ['Tacos', '2', '33%', false], ['Sushi', '2', '33%', true]],
          status: 'Thanks for voting for Sushi!',
        },
      ]
      let change = (options: Options) => options
      await page.route('**/api/poll', async (route) => {
        const response = await route.fetch()
        const data = (await response.json()) as PollData
        await route.fulfill({ response, json: { ...data, options: change(data.options) } })
      })
      // Each row's element is tagged with the id it shows, so after the next answer a row that kept its
      // element still has its own id, and a new element has none.
      const tag = (ids: string[]) => page.evaluate((ids) => document.querySelectorAll('li').forEach((row, index) => Object.assign(row, { shows: ids[index] })), ids)
      const tags = () => page.evaluate(() => [...document.querySelectorAll('li')].map((row) => (row as Element & { shows?: string }).shows ?? null))
      // The row whose Vote button has the focus, by its tag, or null when no row has it.
      const focused = () => page.evaluate(() => (document.activeElement?.closest('li') as (Element & { shows?: string }) | null | undefined)?.shows ?? null)
      try {
        let ids = ['pizza', 'tacos', 'sushi']
        await tag(ids)
        await page.getByRole('button', { name: 'Vote for Sushi' }).focus()
        for (const step of steps) {
          change = step.change
          await page.clock.runFor(3000)
          await until(() => rows(page), step.rows)
          const before = ids
          expect({ tags: await tags(), focused: await focused(), status: await page.getByRole('status').textContent() }).toEqual({
            tags: step.ids.map((id) => (before.includes(id) ? id : null)),
            // On Sushi's button while its row is there; once the row has gone, on no row's button.
            focused: before.includes('sushi') && step.ids.includes('sushi') ? 'sushi' : null,
            status: expect.stringContaining(step.status),
          })
          ids = step.ids
          await tag(ids)
        }
      } finally {
        await page.unroute('**/api/poll')
      }
    }, TEST_TIMEOUT)

    test("a vote's answer shows even when a refresh sent after the vote came back first", async () => {
      // The vote for Pizza waits in the browser while a refresh goes and comes back, so the server
      // answers the refresh before it counts the vote, and the vote's answer, with the vote, comes last.
      const vote = await hold(page, '**/api/poll/votes')
      try {
        await page.getByRole('button', { name: 'Vote for Pizza' }).click()
        await vote.held
        const refreshed = page.waitForEvent('requestfinished', (request) => request.method() === 'GET' && request.url().endsWith('/api/poll'))
        await page.clock.runFor(3000)
        await refreshed
        vote.release()
        await until(() => rows(page), [
          ['Pizza', '3', '43%', true],
          ['Tacos', '2', '29%', false],
          ['Sushi', '2', '29%', false],
        ])
        expect(await page.getByText('7 votes', { exact: true }).count()).toBe(1)
      } finally {
        vote.release()
        await page.unroute('**/api/poll/votes')
      }
    }, TEST_TIMEOUT)

    test("a late answer to an older vote doesn't move the mark off a newer one", async () => {
      // The vote for Tacos waits in the browser while a vote for Sushi goes through, then comes back
      // with the newest counts, both votes in them. Sushi was the last vote, so it stays marked.
      const first = await hold(page, '**/api/poll/votes')
      try {
        await page.getByRole('button', { name: 'Vote for Tacos' }).click()
        await first.held
        await page.getByRole('button', { name: 'Vote for Sushi' }).click()
        await until(() => rows(page), [
          ['Pizza', '3', '38%', false],
          ['Tacos', '2', '25%', false],
          ['Sushi', '3', '38%', true],
        ])
        first.release()
        await until(() => rows(page), [
          ['Pizza', '3', '33%', false],
          ['Tacos', '3', '33%', false],
          ['Sushi', '3', '33%', true],
        ])
        expect(await page.getByRole('status').textContent()).toContain('Thanks for voting for Sushi!')
      } finally {
        first.release()
        await page.unroute('**/api/poll/votes')
      }
    }, TEST_TIMEOUT)

    test('a server that started again is newer, though it counted fewer votes: its counts show, and the mark goes', async () => {
      // On the same port, with the votes forgotten, as after a restart. The page's next refresh finds it.
      const { port } = server
      await server.stop(true)
      server = await createPollServer({ port, hostname: '127.0.0.1', development, counts: { pizza: 1 } })
      await page.clock.runFor(3000)
      await until(() => rows(page), [
        ['Pizza', '1', '100%', false],
        ['Tacos', '0', '0%', false],
        ['Sushi', '0', '0%', false],
      ])
      expect(await page.getByRole('status').textContent()).toContain('Pick one.')
    }, TEST_TIMEOUT)

    test(`runs Svelte's ${development ? 'development' : 'production'} build`, async () => {
      const svelte = await page.evaluate(() => ({
        // Svelte's development runtime, from esm-env's `development` condition:
        runtime: Object.hasOwn(Element.prototype, '__svelte_meta'),
        // the components compiled for development, each element knowing its place in its file (from
        // the folder the server runs in):
        compiled: (document.querySelector('main') as Element & { __svelte_meta?: { loc: { file: string } } }).__svelte_meta?.loc.file.endsWith('src/Poll.svelte') ?? false,
      }))
      expect(svelte).toEqual({ runtime: development, compiled: development })
    }, TEST_TIMEOUT)

    test("says so when the poll can't load, under the header", async () => {
      const broken = await browser.newPage()
      try {
        await broken.route('**/api/poll', (route) => route.fulfill({ status: 500, body: 'Internal error' }))
        await broken.goto(server.url.href)
        expect(await broken.getByRole('alert').textContent()).toBe("The poll couldn't load: GET /api/poll: HTTP 500")
        expect(await broken.getByRole('banner').count()).toBe(1)
        expect(await broken.getByRole('main').count()).toBe(0)
      } finally {
        await broken.close()
      }
    }, TEST_TIMEOUT)

    test('the page logged no errors or warnings', () => {
      expect(problems).toEqual([])
    })
  })
}

/** The example's folder, where Melzin runs, as `bun run canvas` does. */
const EXAMPLE = join(import.meta.dir, '..')

/** What a story's frame says about itself on `window.__melzin`, the parts read here. */
interface FrameState {
  status: 'loading' | 'rendering' | 'playing' | 'ready' | 'error'
  error?: string
  errors: string[]
  events: { name: string; prop: string; args: unknown[] }[]
}

describe.skipIf(BROWSER_PATH === undefined)("the stories, on Melzin's own server", () => {
  let melzin: ChildProcess | undefined
  let base: URL

  beforeAll(async () => {
    // The melzin the example depends on, run with this runtime: CI installs before it builds, so
    // node_modules/.bin/melzin may not be linked, and an npx or bunx would fetch npm's old melzin.
    const manifest = Bun.resolveSync('melzin/package.json', EXAMPLE)
    const { bin } = (await Bun.file(manifest).json()) as { bin: { melzin: string } }
    const command = join(dirname(manifest), bin.melzin)
    if (!existsSync(command)) throw new Error(`melzin isn't built: run \`bun run build\` at the repository's root (${command} is missing)`)
    // In a process group of its own, so stopping the group stops whatever it started too. No browser
    // for pictures: nothing here opens the canvas.
    const child = spawn(process.execPath, [command, '--port', '0'], {
      cwd: EXAMPLE,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, MELZIN_BROWSER: 'none', NO_COLOR: '1' },
    })
    melzin = child
    base = await new Promise<URL>((resolve, reject) => {
      let output = ''
      const timer = setTimeout(() => reject(new Error(`melzin gave no URL in 45 s:\n${output}`)), 45_000)
      child.stdout.on('data', (chunk: Buffer) => {
        output += chunk
        const url = /http:\/\/\S+\//.exec(output)?.[0]
        if (url === undefined) return
        clearTimeout(timer)
        resolve(new URL(url))
      })
      child.stderr.on('data', (chunk: Buffer) => (output += chunk))
      child.on('exit', (code, signal) => {
        clearTimeout(timer)
        reject(new Error(`melzin stopped (${code ?? signal}) before it listened:\n${output}`))
      })
    })
  }, HOOK_TIMEOUT)

  afterAll(async () => {
    const child = melzin
    if (child?.pid === undefined || child.exitCode !== null || child.signalCode !== null) return
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
    process.kill(-child.pid, 'SIGTERM')
    const stopped = await Promise.race([exited.then(() => true), Bun.sleep(10_000).then(() => false)])
    if (!stopped) process.kill(-child.pid, 'SIGKILL')
  }, HOOK_TIMEOUT)

  /** Melzin's list of the stories, with each frame's URL, and what's wrong in the story files. */
  async function index(): Promise<{ stories: { id: string; file: string; story: string; url: string }[]; problems: unknown[] }> {
    return (await (await fetch(new URL('/__melzin/index.json', base))).json()) as Awaited<ReturnType<typeof index>>
  }

  test('lists every story the stories files export, and the header as its own AsDesigned, with no problems', async () => {
    // The header takes no props, and melzin.config.ts names it in views, so it needs no stories file
    const exported = ['src/Header.svelte AsDesigned']
    for await (const file of new Bun.Glob('src/**/*.stories.ts').scan(EXAMPLE)) {
      const source = await Bun.file(join(EXAMPLE, file)).text()
      for (const [, name] of source.matchAll(/^export const (\w+)/gm)) exported.push(`${file} ${name}`)
    }
    const { stories, problems } = await index()
    expect(problems).toEqual([])
    expect(stories.map(({ file, story }) => `${file} ${story}`).sort()).toEqual(exported.sort())
    expect(exported).toContain('src/Poll.stories.ts AfterVoting')
  }, TEST_TIMEOUT)

  test('renders every story in its frame, ready, with no error and no callback called', async () => {
    const page = await browser.newPage()
    try {
      for (const { id, url } of (await index()).stories) {
        await page.goto(new URL(url, base).href)
        await page.waitForFunction(() => ['ready', 'error'].includes(document.documentElement.getAttribute('data-melzin-status') ?? ''), null, { timeout: 30_000 })
        const frame = await page.evaluate(() => {
          const { status, error, errors, events } = (window as unknown as { __melzin: FrameState }).__melzin
          return { status, error, errors, events }
        })
        // No story has a play step now, so no frame calls a callback: a story that plays lists here
        // the ones its play calls.
        expect({ id, ...frame }).toEqual({ id, status: 'ready', error: undefined, errors: [], events: [] })
      }
    } finally {
      await page.close()
    }
  }, 120_000)
})

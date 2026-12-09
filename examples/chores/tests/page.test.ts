// The page, end to end: the server's own build, in a headless Chrome the test starts itself (never a
// browser of yours), once for the development build and once for the production one. What the view
// keeps itself (the filter, the form and what's typed in it) and what it sends out work together with
// the server's answers, whether the server says yes, says no, takes its time or starts again. A
// build's tests share one server and one page, and run in order.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { chromium, type Browser, type Page, type Route } from 'playwright-core'
import { createChoresServer } from '../server.ts'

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

/** Waits until `read` gives `expected`. */
async function until<T>(read: () => Promise<T>, expected: T, timeout = 5000): Promise<void> {
  const deadline = Date.now() + timeout
  while (!Bun.deepEquals(await read(), expected) && Date.now() < deadline) await Bun.sleep(20)
  expect((await read()) as unknown).toEqual(expected)
}

for (const development of [true, false]) {
  describe.skipIf(BROWSER_PATH === undefined)(`the page, ${development ? 'development' : 'production'} build`, () => {
    let server: Awaited<ReturnType<typeof createChoresServer>>
    let page: Page
    /** What the page has posted, by path, and logged as errors and warnings, since a test last took it. */
    const posted: [path: string, body: unknown][] = []
    const problems: string[] = []

    beforeAll(async () => {
      server = await createChoresServer({ port: 0, hostname: '127.0.0.1', development })
      page = await browser.newPage()
      page.on('request', (request) => {
        if (request.method() === 'POST') posted.push([new URL(request.url()).pathname, request.postDataJSON()])
      })
      page.on('pageerror', (error) => problems.push(error.message))
      page.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text())
      })
      await page.goto(server.url.href)
      await page.getByRole('listitem').first().waitFor()
    }, HOOK_TIMEOUT)

    afterAll(async () => {
      await page?.close()
      await server?.stop(true)
    })

    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const title = () => page.getByLabel('What needs doing?')
    /** The rows as a reader sees them: ticked or not, the title, the priority, and what went wrong. */
    const rows = () =>
      page.getByRole('listitem').evaluateAll((items) =>
        items.map((item) => [item.querySelector('button')?.getAttribute('aria-pressed') === 'true' ? '✓' : '·', ...[...item.children].map((part) => part.textContent?.trim())].join(' ')),
      )
    const status = () => page.getByRole('status').textContent()
    /** The week's dots, done or not, whatever the list shows. */
    const dots = () => page.locator('.dot').evaluateAll((all) => all.map((dot) => (dot.classList.contains('done') ? '●' : '○')).join(''))
    /** The filter pressed. */
    const showing = () => page.getByRole('group', { name: 'Show' }).locator('[aria-pressed=true]').allTextContents()
    /** Answers the next posts to `path` with `answer` while `run` does. */
    const answering = async (path: string, answer: (route: Route) => Promise<void>, run: () => Promise<void>) => {
      await page.route(`**${path}`, (route) => (route.request().method() === 'POST' ? answer(route) : route.continue()))
      try {
        await run()
      } finally {
        await page.unroute(`**${path}`)
      }
    }
    const fails = (route: Route) => route.fulfill({ status: 500, body: 'Internal error' })
    /** What a post that fails logs: Chrome the status, the host the failure. */
    const failure = (path: string) => ['Failed to load resource: the server responded with a status of 500 (Internal Server Error)', `[chores] Error: POST ${path}: HTTP 500`]
    const takeProblems = () => problems.splice(0).map((problem) => problem.split('\n')[0]!)

    test("mounts the view with the server's chores, its own styles and the app's", async () => {
      expect(await rows()).toEqual(['✓ Water the plants This week', '· Take the bins out Today', '✓ Do the laundry This week', '· Clean the bathroom This week', '· Buy groceries Whenever'])
      expect([await status(), await dots(), await showing()]).toEqual(['2 of 5 done', '●○●○○', ['All']])
      const styles = await page.evaluate(() => {
        const style = (selector: string) => getComputedStyle(document.querySelector(selector)!)
        const tick = document.querySelector('[aria-pressed=true] .tick') as HTMLElement
        tick.style.color = 'var(--brand-600)'
        const brand = getComputedStyle(tick).color
        tick.style.color = ''
        return { bodyMargin: style('body').margin, rowRadius: style('li').borderRadius, ticked: style('[aria-pressed=true] .tick').backgroundColor === brand }
      })
      expect(styles).toEqual({ bodyMargin: '0px', rowRadius: '12px', ticked: true })
    }, TEST_TIMEOUT)

    test('a tick posts what it should become, and the answer updates the same row, with the focus kept', async () => {
      await page.evaluate(() => Object.assign(window, { row: document.querySelectorAll('li')[1] }))
      await button('Take the bins out').click()
      await until(async () => (await rows())[1], '✓ Take the bins out Today')
      expect(posted.splice(0)).toEqual([['/api/chores/toggle', { choreId: 'bins', done: true }]])
      expect(await status()).toBe('3 of 5 done')
      const kept = await page.evaluate(() => {
        const { row } = window as unknown as { row: Element }
        return { row: document.querySelectorAll('li')[1] === row, focus: document.activeElement === row.querySelector('button') }
      })
      expect(kept).toEqual({ row: true, focus: true })
      await page.keyboard.press('Space')
      await until(async () => (await rows())[1], '· Take the bins out Today')
      expect(posted.splice(0)).toEqual([['/api/chores/toggle', { choreId: 'bins', done: false }]])
    }, TEST_TIMEOUT)

    test('the filters are the view’s own: they ask the server for nothing, and stay through its answers', async () => {
      await button('Open').click()
      expect([await rows(), await showing()]).toEqual([['· Take the bins out Today', '· Clean the bathroom This week', '· Buy groceries Whenever'], ['Open']])
      expect(posted).toEqual([])
      // Ticked off under Open, a chore leaves the list, until none is left. A double click ticks off
      // one, not the chore that takes its place before the second click.
      const { x, y, width, height } = (await button('Take the bins out').boundingBox())!
      await page.mouse.click(x + width / 2, y + height / 2)
      await button('Take the bins out').waitFor({ state: 'detached' })
      // The second click, where the first was
      await page.mouse.down({ clickCount: 2 })
      await page.mouse.up({ clickCount: 2 })
      // The focus goes with it too, not to the chore that takes its place, which another press would tick off.
      for (const name of ['Clean the bathroom', 'Buy groceries']) {
        await button(name).press('Space')
        await button(name).waitFor({ state: 'detached' })
        expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
      }
      expect(posted.splice(0).map(([, body]) => (body as { choreId: string }).choreId)).toEqual(['bins', 'bathroom', 'groceries'])
      expect([await page.getByText('Nothing left to do').count(), await status(), await dots(), await showing()]).toEqual([1, 'All done', '●●●●●', ['Open']])
      await button('Done').click()
      expect((await rows()).length).toBe(5)
      await button('Buy groceries').click()
      await button('Buy groceries').waitFor({ state: 'detached' })
      expect([(await rows()).length, await status()]).toEqual([4, '4 of 5 done'])
      posted.length = 0
    }, TEST_TIMEOUT)

    test("the form's controls are what it posts, and it's ready for the next chore", async () => {
      // Under Done, where a new chore wouldn't show: the list goes back to all of them.
      expect(await showing()).toEqual(['Done'])
      await button('Add a chore').click()
      await page.keyboard.type('  Mop the kitchen ')
      await page.getByText('Today', { exact: true }).last().click()
      await button('Add chore').click()
      await until(async () => (await rows()).slice(4), ['· Buy groceries Whenever', '· Mop the kitchen Today'])
      expect([await status(), await showing()]).toEqual(['4 of 6 done', ['All']])
      // Cleared, with the focus in the title and the priority back where it starts.
      expect([await title().inputValue(), await title().evaluate((field) => field === document.activeElement)]).toEqual(['', true])
      // Under Open, where a new chore shows: the list stays as it is.
      await button('Open').click()
      await title().fill('Sweep the balcony')
      await page.keyboard.press('Enter')
      await until(rows, ['· Buy groceries Whenever', '· Mop the kitchen Today', '· Sweep the balcony This week'])
      expect([await title().inputValue(), await showing()]).toEqual(['', ['Open']])
      await button('All').click()
      expect(posted.splice(0)).toEqual([
        ['/api/chores', { title: 'Mop the kitchen', priority: 'high' }],
        ['/api/chores', { title: 'Sweep the balcony', priority: 'normal' }],
      ])
    }, TEST_TIMEOUT)

    test('a chore with no title stays in the form, which says what is missing until it isn’t', async () => {
      await title().fill('  ')
      await button('Add chore').click()
      const alert = page.getByRole('alert')
      expect(await alert.textContent()).toBe('Say what needs doing first.')
      // The focus goes to the title, from the button
      expect(await title().evaluate((field) => [field === document.activeElement, field.getAttribute('aria-invalid'), document.getElementById(field.getAttribute('aria-describedby') ?? '')?.textContent])).toEqual([
        true,
        'true',
        'Say what needs doing first.',
      ])
      await page.keyboard.type('Dust')
      expect(await alert.count()).toBe(0)
      await button('Cancel').click()
      expect(await button('Add a chore').evaluate((opener) => opener === document.activeElement)).toBe(true)
      expect(posted).toEqual([])
      // Cancelled, what was typed is gone, and so is what was missing.
      await button('Add a chore').click()
      expect(await title().inputValue()).toBe('')
      await page.keyboard.press('Enter')
      expect(await alert.count()).toBe(1)
      await button('Cancel').click()
      await button('Add a chore').click()
      expect(await alert.count()).toBe(0)
    }, TEST_TIMEOUT)

    test('a tick that fails leaves the row as it was, and it says so until a try works', async () => {
      await answering('/api/chores/toggle', fails, async () => {
        await button('Buy groceries').click()
        await until(async () => (await rows())[4], "· Buy groceries Whenever That didn't save. Try again.")
      })
      expect([await page.getByRole('alert').count(), await status()]).toEqual([1, '4 of 7 done'])
      expect(takeProblems()).toEqual(failure('/api/chores/toggle'))
      // Once one has worked, nothing of it is left, even when the chore is open again.
      for (const row of ['✓ Buy groceries Whenever', '· Buy groceries Whenever']) {
        await button('Buy groceries').click()
        await until(async () => (await rows())[4], row)
      }
      posted.length = 0
    }, TEST_TIMEOUT)

    test('clicked twice, with only the first click failing, the chore is done and the row says nothing', async () => {
      let tries = 0
      let clicked = () => {}
      const bothClicked = new Promise<void>((resolve) => (clicked = resolve))
      let answer = () => {}
      const released = new Promise<void>((resolve) => (answer = resolve))
      const busy = () => button('Buy groceries').getAttribute('aria-busy')
      await answering('/api/chores/toggle', async (route) => (++tries === 1 ? bothClicked.then(() => fails(route)) : released.then(() => route.continue())), async () => {
        await button('Buy groceries').click()
        await button('Buy groceries').click()
        clicked()
        // The first has failed, and the second is on its way
        await until(async () => [tries, (await rows())[4], await busy()], [2, "· Buy groceries Whenever That didn't save. Try again.", 'true'])
        answer()
        await until(async () => [(await rows())[4], await busy()], ['✓ Buy groceries Whenever', 'false'])
      })
      const tick = ['/api/chores/toggle', { choreId: 'groceries', done: true }]
      expect(posted.splice(0) as unknown[]).toEqual([tick, tick])
      expect(takeProblems()).toEqual(failure('/api/chores/toggle'))
    }, TEST_TIMEOUT)

    test('a chore that fails stays in the form, as it was typed, to try again', async () => {
      await title().fill('Water the neighbour’s plants')
      await page.getByText('Whenever', { exact: true }).last().click()
      await answering('/api/chores', fails, async () => {
        await button('Add chore').click()
        await page.getByRole('alert').waitFor()
      })
      expect([await page.getByRole('alert').textContent(), await title().inputValue(), (await rows()).length]).toEqual(["That didn't get added. Try again.", 'Water the neighbour’s plants', 7])
      expect(takeProblems()).toEqual(failure('/api/chores'))
      await button('Add chore').click()
      await until(async () => (await rows()).at(-1), '· Water the neighbour’s plants Whenever')
      expect([await page.getByRole('alert').count(), posted.splice(0).length]).toEqual([0, 2])
    }, TEST_TIMEOUT)

    test('while the server takes its time, the form waits and sends once, and a tick made meanwhile goes next', async () => {
      let answer = () => {}
      const released = new Promise<void>((resolve) => (answer = resolve))
      const slow = async (route: Route) => {
        await released
        await route.continue()
      }
      await answering('/api/chores', slow, async () => {
        await title().fill('Clean the oven')
        await page.keyboard.press('Enter')
        await button('Adding…').waitFor()
        await page.keyboard.press('Enter')
        await button('Sweep the balcony').click()
        const disabled = async (name: string) => page.getByRole(name === 'Today' ? 'radio' : 'button', { name, exact: true }).isDisabled()
        expect([await title().isEditable(), await disabled('Adding…'), await disabled('Cancel'), await disabled('Today'), await title().inputValue()]).toEqual([false, true, true, true, 'Clean the oven'])
        await Bun.sleep(200) // a second chore, or the tick, would have gone out by now
        expect(posted).toEqual([['/api/chores', { title: 'Clean the oven', priority: 'normal' }]])
        // The tick waits, and its row shows it's on its way.
        expect(await button('Sweep the balcony').getAttribute('aria-busy')).toBe('true')
        answer()
        await until(async () => (await rows()).slice(6), ['✓ Sweep the balcony This week', '· Water the neighbour’s plants Whenever', '· Clean the oven This week'])
      })
      expect(await button('Sweep the balcony').getAttribute('aria-busy')).toBe('false')
      expect(posted.splice(0).map(([path]) => path)).toEqual(['/api/chores', '/api/chores/toggle'])
      expect([await title().inputValue(), await title().isEditable()]).toEqual(['', true])
    }, TEST_TIMEOUT)

    test("a tick the server doesn't answer fails after 10 seconds, and says so", async () => {
      const waiting = await browser.newPage()
      try {
        await waiting.clock.install()
        await waiting.goto(server.url.href)
        await waiting.route('**/api/chores/toggle', () => {}) // never answered
        await waiting.getByRole('button', { name: 'Water the plants', exact: true }).click()
        await waiting.clock.runFor(9_000)
        expect(await waiting.getByRole('alert').count()).toBe(0)
        await waiting.clock.runFor(1_000)
        expect(await waiting.getByRole('alert').textContent()).toBe("That didn't save. Try again.")
      } finally {
        await waiting.close()
      }
    }, TEST_TIMEOUT)

    test('after the server starts again, with the chores it starts with, a change it refuses brings them', async () => {
      const { port } = server
      await server.stop(true)
      server = await createChoresServer({ port, hostname: '127.0.0.1', development })
      // A chore the server no longer has
      await button('Mop the kitchen').click()
      await until(rows, ['✓ Water the plants This week', '· Take the bins out Today', '✓ Do the laundry This week', '· Clean the bathroom This week', '· Buy groceries Whenever'])
      expect([await page.getByRole('alert').count(), await status()]).toEqual([0, '2 of 5 done'])
      expect(takeProblems()).toEqual(['Failed to load resource: the server responded with a status of 400 (Bad Request)', '[chores] Error: POST /api/chores/toggle: HTTP 400'])
      posted.length = 0
    }, TEST_TIMEOUT)

    test(`runs Svelte's ${development ? 'development' : 'production'} build`, async () => {
      expect(await page.evaluate(() => Object.hasOwn(Element.prototype, '__svelte_meta'))).toBe(development)
    }, TEST_TIMEOUT)

    test("says so when the chores can't load", async () => {
      const broken = await browser.newPage()
      try {
        await broken.route('**/api/chores', fails)
        await broken.goto(server.url.href)
        expect(await broken.getByRole('alert').textContent()).toBe("The chores couldn't load: GET /api/chores: HTTP 500")
      } finally {
        await broken.close()
      }
    }, TEST_TIMEOUT)

    test('the page logged no other errors or warnings', () => {
      expect(problems).toEqual([])
    })
  })
}

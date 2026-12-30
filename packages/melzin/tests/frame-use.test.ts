// A frame in use, in a real browser: its log of what happens in it (the callbacks its view calls, the
// links, forms and pages it would go to, its errors and its renders), its args, which a panel edits
// while the view is shown, through the <iframe>'s `data-args` or `setEdits`, and the changes to them that
// the check renders the story with.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import type { FrameArg, FrameEvent } from '../src/frame-state.ts'
import type { Change } from '../src/hostile/change.ts'
import { startServer, type MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, eventually, launchBrowser, makeProject, openFrame, readFrame } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const LINKS = (polls: string) => `<script>
  let handled = $state('')
</script>

<nav>
  <a href="/polls?page=2">${polls}</a>
  <a href="https://example.com/help" target="_blank"><span>Help</span></a>
  <a href="#end">To the end</a>
  <a href="/export.csv" download>Export</a>
  <a href="/handled" onclick={(event) => { event.preventDefault(); handled = 'Handled by the view' }}>Handled</a>
  <a href="javascript:void 0">Nothing</a>
  <svg width="60" height="20" role="img" aria-label="Drawn"><a href="/drawn"><text x="0" y="15">Drawn</text></a></svg>
</nav>
<form action="/api/suggestions" method="post">
  <input name="option" value="Ramen" aria-label="Option" />
  <input type="file" name="photo" aria-label="Photo" />
  <button name="via" value="button">Suggest</button>
</form>
<form>
  <input name="q" value="tacos" aria-label="Search for" />
  <button formaction="/search">Search</button>
</form>
<dialog open>
  <form method="dialog"><button>Close</button></form>
</dialog>
<button onclick={() => (location.href = '/thanks')}>Go by script</button>
<button onclick={() => window.open('/popup', 'help')}>Open a window</button>
<button onclick={() => history.pushState(null, '', '/moved?step=2')}>Move</button>
<button onclick={() => { throw new Error('Clicked to fail') }}>Fail</button>
<p id="end">{handled}</p>
`

const LIST = `<script>
  let { title, items = $bindable([]), done = $bindable(false), when, onlyChecked = false, onadd } = $props()
  let clicks = $state(0)
</script>

<h1>{title}</h1>
<button onclick={() => clicks++}>Clicked {clicks}</button>
<ul>
  {#each items.filter((item) => item.checked || !onlyChecked) as item}<li class:checked={item.checked}><button onclick={() => (item.checked = !item.checked)}>{item.name}</button></li>{/each}
</ul>
<button onclick={() => { items.push({ name: \`Item \${items.length + 1}\`, checked: false }); onadd?.(items.length) }}>Add</button>
<label><input type="checkbox" bind:checked={done} /> Done</label>
<time>{when instanceof Date ? when.toISOString() : \`not a Date: \${when}\`}</time>
`

const MENU = `<script>
  let { title, when, groups = [] } = $props()
</script>

<h1>{title}</h1>
<time>{when instanceof Date ? when.toISOString() : 'no date'}</time>
{#each groups as group (group.name)}
  <h2>{group.name}</h2>
  <ul>{#each group.dishes as dish (dish.title)}<li>{dish.title}, {dish.price}</li>{/each}</ul>
{/each}
<div hidden>A hidden text</div>
<p style="visibility: hidden">An unseen one <b style="visibility: visible">Seen</b></p>
<textarea>In a field</textarea>
<select><option>An option</option></select>
`

/** A decorator that reads the args, around every story: an edit runs it again, and what it wraps stays. */
const TONE = `<script>\n  let { tone, children } = $props()\n</script>\n\n<div class="tone" data-tone={tone}>{@render children()}</div>\n`

const PROJECT = {
  'melzin.config.js': "export default { views: ['design/*.html'] }\n",
  'melzin.preview.js': "import Tone from './src/Tone.svelte'\nexport default { decorators: [(story, { args }) => ({ Component: Tone, props: { tone: args.title ?? 'none' } })] }\n",
  'src/Tone.svelte': TONE,
  'src/Links.svelte': LINKS('All polls'),
  'src/Links.stories.js': [
    "import Links from './Links.svelte'",
    'export default { component: Links }',
    'export const Typical = {}',
    "export const Followed = { play: async ({ canvas, userEvent }) => { await userEvent.click(canvas.getByRole('link', { name: 'All polls' })) } }",
    '',
  ].join('\n'),
  'src/List.svelte': LIST,
  'src/List.stories.js': [
    "import List from './List.svelte'",
    "export default { component: List, args: { title: 'Groceries', items: [{ name: 'Milk', checked: false }], done: false, when: new Date('2026-02-01T00:00:00Z') } }",
    'export const Typical = {}',
    'export const Answered = { args: { onadd: (count) => Promise.resolve(count) } }',
    'export const OnlyChecked = { args: { onlyChecked: true, onadd: undefined } }',
    'export const Updated = {',
    '  play: async ({ canvas, updateArgs, resetArgs }) => {',
    "    await updateArgs({ title: 'From play' })",
    "    if (canvas.getByRole('heading').textContent !== 'From play') throw new Error('updateArgs showed nothing')",
    "    await resetArgs(['title'])",
    "    if (canvas.getByRole('heading').textContent !== 'Groceries') throw new Error('resetArgs showed nothing')",
    "    await updateArgs({ title: 'Played' })",
    '  },',
    '}',
    '',
  ].join('\n'),
  'src/Menu.svelte': MENU,
  'src/Menu.stories.js': [
    "import Menu from './Menu.svelte'",
    "export const DISHES = [{ title: 'Pizza', price: 3 }]",
    "export default { component: Menu, excludeStories: ['DISHES'], limits: { title: 25 }, args: { title: 'Lunch', when: new Date('2026-02-01T00:00:00Z'), groups: [{ name: 'Mains', dishes: DISHES }, { name: 'Sides', dishes: [] }] } }",
    "export const AsDesigned = { limits: { groups: [1, 9] } }",
    "export const Dinner = { args: { title: 'Dinner', groups: [] } }",
    'export const Wrong = { args: [] }',
    '',
  ].join('\n'),
  'design/landing.html': [
    '<!doctype html>',
    '<title>Landing</title>',
    '<a href="/pricing.html">Pricing</a>',
    '<form action="/signup"><input name="email" value="ana@example.com" aria-label="Email"><button>Sign up</button></form>',
    '<button onclick="null.open()">Break</button>',
    '',
  ].join('\n'),
}

/** Saves a file in one step. Written in place, a busy machine's watcher may find it empty first, and the story then renders twice. */
async function save(path: string, content: string): Promise<void> {
  await writeFile(`${path}.new`, content)
  await rename(`${path}.new`, path)
}

/** The events of a frame, without when they happened, which no test can know. */
function said(events: FrameEvent[]): Record<string, unknown>[] {
  return events.map(({ time, ...event }) => {
    expect(time).toBeGreaterThan(Date.UTC(2026, 0, 1))
    return event
  })
}

describe.skipIf(BROWSER_PATH === undefined)('a frame in use', () => {
  let root: string
  let server: MelzinServer
  let browser: Browser
  let page: Page

  beforeAll(async () => {
    root = await makeProject(PROJECT)
    server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    browser = await launchBrowser()
    page = await browser.newPage()
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  describe('its log', () => {
    test('a link clicked is logged instead of followed, and one to a place on the page or that the view handles works as written', async () => {
      await openFrame(page, server, 'src/Links.stories.js', 'Typical')
      const address = page.url()
      const polls = page.getByRole('link', { name: 'All polls' })
      await polls.click()
      await page.getByRole('link', { name: 'Help' }).click()
      await page.getByRole('link', { name: 'Export' }).click()
      await page.getByText('Drawn').click()
      await polls.click({ modifiers: ['ControlOrMeta'] })
      await polls.click({ button: 'middle' })
      await page.getByRole('link', { name: 'Handled' }).click()
      await page.getByRole('link', { name: 'Nothing' }).click()
      expect(page.url()).toBe(address)
      await page.getByRole('link', { name: 'To the end' }).click()
      expect(page.url()).toBe(`${address}#end`)
      expect(page.context().pages()).toHaveLength(1)

      const frame = await readFrame(page)
      expect(frame.status).toBe('ready')
      expect(frame.text).toContain('Handled by the view')
      const link = { type: 'link', render: 1, play: false, url: '/polls?page=2', label: 'All polls' }
      expect(said(frame.events)).toEqual([
        { ...link, seq: 1 },
        { type: 'link', seq: 2, render: 1, play: false, url: 'https://example.com/help', label: 'Help', target: '_blank' },
        { type: 'link', seq: 3, render: 1, play: false, url: '/export.csv', label: 'Export' },
        { type: 'link', seq: 4, render: 1, play: false, url: '/drawn', label: 'Drawn' },
        { ...link, seq: 5 },
        { ...link, seq: 6 },
      ])
    })

    test("a form sent is logged with its fields instead of sent, and a dialog's form still closes it", async () => {
      await openFrame(page, server, 'src/Links.stories.js', 'Typical')
      const address = page.url()
      await page.getByRole('button', { name: 'Suggest' }).click()
      await page.getByRole('button', { name: 'Search' }).click()
      await page.getByRole('button', { name: 'Close' }).click()
      expect(page.url()).toBe(address)
      expect(await page.locator('dialog').evaluate((dialog: HTMLDialogElement) => dialog.open)).toBe(false)
      expect(said((await readFrame(page)).events)).toEqual([
        { type: 'form', seq: 1, render: 1, play: false, url: '/api/suggestions', method: 'POST', fields: [['option', 'Ramen'], ['photo', ''], ['via', 'button']] },
        { type: 'form', seq: 2, render: 1, play: false, url: '/search', method: 'GET', fields: [['q', 'tacos']] },
      ])
    })

    test("a script's way to another page is logged and stopped, a move within the page isn't, and an error after the story is ready is logged", async () => {
      await openFrame(page, server, 'src/Links.stories.js', 'Typical')
      const address = page.url()
      await page.getByRole('button', { name: 'Go by script' }).click()
      await page.getByRole('button', { name: 'Open a window' }).click()
      expect(page.url()).toBe(address)
      expect(page.context().pages()).toHaveLength(1)
      await page.getByRole('button', { name: 'Fail' }).click()
      await page.getByRole('button', { name: 'Move' }).click()
      expect(new URL(page.url()).pathname).toBe('/moved')

      const frame = await readFrame(page)
      expect(frame.status).toBe('ready')
      const [navigation, popup, error, ...rest] = said(frame.events)
      expect([navigation, popup, rest]).toEqual([
        { type: 'navigation', seq: 1, render: 1, play: false, url: '/thanks' },
        { type: 'navigation', seq: 2, render: 1, play: false, url: '/popup', target: 'help' },
        [],
      ])
      expect(error).toMatchObject({ type: 'error', seq: 3, render: 1, play: false })
      expect(error?.message).toStartWith('Error: Clicked to fail')
    })

    test("what play does is logged as play's", async () => {
      const frame = await openFrame(page, server, 'src/Links.stories.js', 'Followed')
      expect(frame.status).toBe('ready')
      expect(said(frame.events)).toEqual([{ type: 'link', seq: 1, render: 1, play: true, url: '/polls?page=2', label: 'All polls' }])
    })

    test("a plain HTML page's links and forms are logged too", async () => {
      const frame = await openFrame(page, server, 'design/landing.html', 'AsDesigned')
      expect(frame.status).toBe('ready')
      const address = page.url()
      await page.getByRole('link', { name: 'Pricing' }).click()
      await page.getByRole('button', { name: 'Sign up' }).click()
      await page.getByRole('button', { name: 'Break' }).click()
      expect(page.url()).toBe(address)
      const [link, form, error, ...rest] = said((await readFrame(page)).events)
      expect([link, form, rest]).toEqual([
        { type: 'link', seq: 1, render: 1, play: false, url: '/pricing.html', label: 'Pricing' },
        { type: 'form', seq: 2, render: 1, play: false, url: '/signup', method: 'GET', fields: [['email', 'ana@example.com']] },
        [],
      ])
      expect(error).toMatchObject({ type: 'error', seq: 3, render: 1, play: false })
      expect(error?.message).toStartWith('TypeError: Cannot read properties of null')
    })

    test('a save renders the story again in place, after a move within the page too, and the log goes on, marked', async () => {
      await openFrame(page, server, 'src/Links.stories.js', 'Typical')
      await page.getByRole('link', { name: 'All polls' }).click()
      await page.getByRole('button', { name: 'Move' }).click()
      await page.evaluate(() => Object.assign(window, { marker: true }))
      try {
        await save(join(root, 'src', 'Links.svelte'), LINKS('Every poll'))
        await eventually(async () => expect((await readFrame(page)).text).toStartWith('Every poll'))
        const frame = await readFrame(page)
        expect(frame.status).toBe('ready')
        expect(await page.evaluate(() => 'marker' in window)).toBe(true) // in place, not loaded again
        expect(said(frame.events)).toEqual([
          { type: 'link', seq: 1, render: 1, play: false, url: '/polls?page=2', label: 'All polls' },
          { type: 'render', seq: 2, render: 2, play: false },
        ])
        await page.getByRole('link', { name: 'Every poll' }).click()
        expect(said((await readFrame(page)).events).at(-1)).toEqual({ type: 'link', seq: 3, render: 2, play: false, url: '/polls?page=2', label: 'Every poll' })
      } finally {
        await save(join(root, 'src', 'Links.svelte'), LINKS('All polls'))
      }
    })
  })

  describe('its args', () => {
    const args = () => page.evaluate(() => window.__melzin.args?.())
    const setEdits = (edits: Record<string, unknown>) => page.evaluate((edits) => window.__melzin.setEdits?.(edits), edits)
    const heading = () => page.getByRole('heading').textContent()

    test('an edit shows in place, so the view keeps its state, and a Date comes back as a Date', async () => {
      await openFrame(page, server, 'src/List.stories.js', 'Typical')
      const clicked = page.getByRole('button', { name: /^Clicked/ })
      for (let click = 0; click < 3; click++) await clicked.click()
      expect(await args()).toEqual<FrameArg[]>([
        { name: 'title', json: '"Groceries"', edited: false },
        { name: 'items', json: '[\n  {\n    "name": "Milk",\n    "checked": false\n  }\n]', edited: false },
        { name: 'done', json: 'false', edited: false },
        { name: 'when', json: '"2026-02-01T00:00:00.000Z"', edited: false },
      ])

      await setEdits({ title: 'Weekend' })
      expect(await heading()).toBe('Weekend')
      expect(await clicked.textContent()).toBe('Clicked 3')
      expect(await page.locator('.tone').getAttribute('data-tone')).toBe('Weekend')
      expect((await args())?.[0]).toEqual({ name: 'title', json: '"Weekend"', edited: true })

      await setEdits({ when: '2030-05-01T08:00:00.000Z' })
      expect(await heading()).toBe('Groceries')
      expect(await page.locator('time').textContent()).toBe('2030-05-01T08:00:00.000Z')
      await setEdits({})
      expect(await page.locator('time').textContent()).toBe('2026-02-01T00:00:00.000Z')
      expect(await clicked.textContent()).toBe('Clicked 3')
      expect((await args())?.every((arg) => !arg.edited)).toBe(true)
    })

    test('a view that changes a $bindable prop, or part of one, shows it, keeps it through edits of other args, and Svelte has no warning for it', async () => {
      const warnings: string[] = []
      const listener = (message: { type(): string; text(): string }) => void (message.type() === 'warning' && warnings.push(message.text()))
      page.on('console', listener)
      try {
        await openFrame(page, server, 'src/List.stories.js', 'Typical')
        // An edit that stays as it was doesn't undo what the view did since
        const items = [{ name: 'Milk', checked: false }]
        await setEdits({ items })
        await page.getByRole('button', { name: 'Milk' }).click()
        await page.getByRole('button', { name: 'Add' }).click()
        await page.getByRole('checkbox', { name: 'Done' }).check()
        expect(await page.locator('li').evaluateAll((items) => items.map((item) => `${item.textContent} ${item.className.includes('checked')}`))).toEqual(['Milk true', 'Item 2 false'])
        await setEdits({ items, title: 'Weekend' })
        expect(await page.locator('li').count()).toBe(2)
        const now = await args()
        expect(now?.find((arg) => arg.name === 'done')).toEqual({ name: 'done', json: 'true', edited: false })
        expect(now?.find((arg) => arg.name === 'items')?.edited).toBe(true)
        expect(JSON.parse(now?.find((arg) => arg.name === 'items')?.json ?? '')).toEqual([
          { name: 'Milk', checked: true },
          { name: 'Item 2', checked: false },
        ])
        expect(said((await readFrame(page)).events)).toEqual([{ type: 'call', seq: 1, render: 1, play: false, name: 'add', prop: 'onadd', args: [2], shown: '2' }])
      } finally {
        page.off('console', listener)
      }
      expect(warnings).toEqual([])
    })

    test("a callback the story sets is logged, can't be edited, and play can give the view new args", async () => {
      await openFrame(page, server, 'src/List.stories.js', 'Answered')
      await page.getByRole('button', { name: 'Add' }).click()
      expect(said((await readFrame(page)).events)).toEqual([{ type: 'call', seq: 1, render: 1, play: false, name: 'add', prop: 'onadd', args: [2], shown: '2' }])
      expect((await args())?.find((arg) => arg.name === 'onadd')).toEqual({ name: 'onadd', fixed: 'a function', edited: false })
      await setEdits({ onadd: 'not a function' })
      await page.getByRole('button', { name: 'Add' }).click()
      expect((await readFrame(page)).events.map((event) => event.type)).toEqual(['call', 'call'])

      const played = await openFrame(page, server, 'src/List.stories.js', 'Updated')
      expect(played.status).toBe('ready')
      expect(await heading()).toBe('Played')
      expect(await page.locator('.tone').getAttribute('data-tone')).toBe('Played')
    })

    test("an `on…` prop the story sets to no function is edited as any other, and a callback it leaves out by hand can't be", async () => {
      await openFrame(page, server, 'src/List.stories.js', 'OnlyChecked')
      const items = page.locator('li')
      expect(await items.count()).toBe(0)
      await setEdits({ onlyChecked: false, onadd: 'not a function' })
      expect(await items.count()).toBe(1)
      expect((await args())?.slice(-2)).toEqual([
        { name: 'onlyChecked', json: 'false', edited: true },
        { name: 'onadd', fixed: 'undefined', edited: false },
      ])
      // As it renders, too
      await page.evaluate((url) => {
        const iframe = document.createElement('iframe')
        iframe.setAttribute('data-args', JSON.stringify({ onlyChecked: false }))
        iframe.src = url
        document.body.append(iframe)
      }, page.url())
      const nested = page.frameLocator('iframe')
      await eventually(async () => expect(await nested.locator('html').getAttribute('data-melzin-status')).toBe('ready'))
      expect(await nested.locator('li').count()).toBe(1)
      await setEdits({})
      expect(await items.count()).toBe(0)
    })

    test("the <iframe>'s data-args edits the args as the story renders, and as it changes", async () => {
      await openFrame(page, server, 'src/List.stories.js', 'Typical')
      const url = page.url()
      await page.evaluate((url) => {
        const iframe = document.createElement('iframe')
        iframe.setAttribute('data-args', JSON.stringify({ title: 'Nested', when: '2031-01-01T00:00:00.000Z', onadd: 'not a function' }))
        iframe.src = url
        document.body.append(iframe)
      }, url)
      const nested = page.frameLocator('iframe')
      await eventually(async () => expect(await nested.locator('html').getAttribute('data-melzin-status')).toBe('ready'))
      expect(await nested.getByRole('heading').textContent()).toBe('Nested')
      expect(await nested.locator('time').textContent()).toBe('2031-01-01T00:00:00.000Z')
      // A callback can't be edited: JSON can't hold one
      await nested.getByRole('button', { name: 'Add' }).click()
      expect(await page.evaluate(() => document.querySelector('iframe')!.contentWindow!.__melzin.events.map((event) => event.type))).toEqual(['call'])

      const setAttribute = (value: string | null) =>
        page.evaluate((value) => {
          const iframe = document.querySelector('iframe')!
          if (value === null) iframe.removeAttribute('data-args')
          else iframe.setAttribute('data-args', value)
        }, value)
      await setAttribute(JSON.stringify({ title: 'Changed' }))
      await eventually(async () => expect(await nested.getByRole('heading').textContent()).toBe('Changed'))
      expect(await nested.locator('time').textContent()).toBe('2026-02-01T00:00:00.000Z')
      await setAttribute(null)
      await eventually(async () => expect(await nested.getByRole('heading').textContent()).toBe('Groceries'))
      // Not JSON: the story's args, and a warning
      await setAttribute(JSON.stringify({ title: 'Changed' }))
      await eventually(async () => expect(await nested.getByRole('heading').textContent()).toBe('Changed'))
      await setAttribute('{ title: nope')
      await eventually(async () => expect(await nested.getByRole('heading').textContent()).toBe('Groceries'))
    })
  })

  describe('with changes to its args, for the check', () => {
    const outline = (main = 'AsDesigned') => page.evaluate((main) => window.__melzin.outline?.(main), main)
    const renderWith = (...changes: Change[]) => page.evaluate((changes) => window.__melzin.renderWith?.(changes), changes)
    const texts = (selector: string) => page.locator(selector).allTextContents()

    test("says what the story has and shows, what the file's others have, and the limits", async () => {
      await openFrame(page, server, 'src/Menu.stories.js', 'AsDesigned')
      const when = { $date: '2026-02-01T00:00:00.000Z' }
      const groups = [{ name: 'Mains', dishes: [{ title: 'Pizza', price: 3 }] }, { name: 'Sides', dishes: [] }]
      expect(await outline()).toEqual({
        args: { title: 'Lunch', when, groups },
        // Neither what isn't a story, nor one that can't be shown
        others: [{ title: 'Dinner', when, groups: [] }],
        // Neither what's hidden, nor what a field holds: it scrolls that, or the system draws it
        shown: 'Lunch\n2026-02-01T00:00:00.000Z\nMains\nPizza, 3\nSides\nSeen',
        limits: { title: 25, groups: [1, 9] },
        nowhere: [],
      })
      // As one that isn't the main one, it's held to its own limits alone
      expect(await outline('Dinner')).toEqual({ args: { title: 'Lunch', when, groups }, others: [], shown: '', limits: { groups: [1, 9] }, nowhere: [] })
    })

    test('has nothing to say of another story with nothing of its own to hold it to', async () => {
      await openFrame(page, server, 'src/Menu.stories.js', 'Dinner')
      expect(await outline()).toBeNull()
      expect((await outline('Dinner'))?.limits).toEqual({ title: 25 })
    })

    test('renders again in place with them, each time from what the story sets, and says so', async () => {
      await openFrame(page, server, 'src/Menu.stories.js', 'AsDesigned')
      expect(await renderWith({ at: ['title'], text: 12 }, { at: ['groups', 0, 'dishes', 0, 'price'], is: 40 })).toBe(true)
      expect(await texts('h1, li, time')).toEqual(['Lunch LunchL', '2026-02-01T00:00:00.000Z', 'Pizza, 40'])
      expect((await readFrame(page)).status).toBe('ready')
      // An edit goes over them, and back to them
      await page.evaluate(() => window.__melzin.setEdits?.({ title: 'Edited' }))
      expect(await texts('h1')).toEqual(['Edited'])
      await page.evaluate(() => window.__melzin.setEdits?.({}))
      expect(await texts('h1')).toEqual(['Lunch LunchL'])

      expect(await renderWith({ at: ['when'], without: true })).toBe(true)
      expect(await texts('h1, li, time')).toEqual(['Lunch', 'no date', 'Pizza, 3'])
      expect(await renderWith()).toBe(true)
      expect(await texts('h1, li, time')).toEqual(['Lunch', '2026-02-01T00:00:00.000Z', 'Pizza, 3'])
    })

    test('gives the copies in a list keys of their own, whatever the view tells them apart by', async () => {
      await openFrame(page, server, 'src/Menu.stories.js', 'AsDesigned')
      expect(await renderWith({ at: ['groups', 0, 'dishes'], items: 3 }, { at: ['groups'], items: 5 })).toBe(true)
      expect(await texts('h2')).toEqual(['Mains', 'Sides', 'Main2', 'Side2', 'Main3'])
      expect(await texts('ul:first-of-type li')).toEqual(['Pizza, 3', 'Pizz2, 3', 'Pizz3, 3'])
      // Two that a change makes the same aren't data that an app has: it says nothing of the view, once their copies can't help it
      expect(await renderWith({ at: ['groups', 1, 'name'], is: 'Mains' })).toBe(false)
      const renders = () => page.evaluate(() => window.__melzin.render)
      const before = await renders()
      expect(await renderWith({ at: ['groups', 1, 'name'], is: 'Mains' }, { at: ['groups'], items: 5 })).toBe(false)
      expect(await renders()).toBe(before + 2)
      expect(await renderWith()).toBe(true)
      expect(await texts('h2')).toEqual(['Mains', 'Sides'])
    })

    test("has nothing to say of a story that can't be shown", async () => {
      expect((await openFrame(page, server, 'src/Menu.stories.js', 'Wrong')).status).toBe('error')
      expect(await outline()).toBeNull()
      expect(await renderWith()).toBe(false)
    })
  })
})

// A frame in use, in a real browser: its log of what happens in it (the callbacks its view calls, the
// links, forms and pages it would go to, its errors and its renders), its args, which a panel edits
// while the view is shown, through the <iframe>'s `data-args` or `setEdits`, what it says for the panel's
// controls, and the changes to the args that the check renders the story with.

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

const PLAN = `<script lang="ts">
  import { Tasks } from './parts/index.ts'
  import type { Task } from './task.ts'
  interface Props {
    title: string
    note?: string
    due?: Date
    tasks?: Task[]
    ondone?: () => void
  }
  let { title, note = 'No note', due, tasks = [], ondone }: Props = $props()
  let opened = $state(0)
</script>

<h1>{title.trim()}</h1>
<button onclick={() => opened++}>Opened {opened}</button>
<p>{note}</p>
<time>{due === undefined ? 'no date' : due.toISOString()}</time>
<Tasks {tasks} />
<datalist id="names">{#each tasks as { name } (name)}<option value={name}></option>{/each}</datalist>
{#if ondone}<button onclick={() => ondone()}>Done</button>{/if}
`

const TASKS = `<script lang="ts">
  import type { Task } from '../task.ts'
  let { tasks }: { tasks: Task[] } = $props()
  const dated = $derived(tasks.filter((task) => task.by !== undefined))
</script>

<ul>{#each tasks as task (task.name)}<li>{task.name}{task.by === undefined ? '' : \`, \${task.by.toISOString()}\`}</li>{/each}</ul>
<datalist id="dates">{#each dated as { by } (by)}<option value={by?.toISOString()}></option>{/each}</datalist>
`

const HOURS = (timeZone: string) => `import Hours from './Hours.svelte'\nexport default { component: Hours, timeZone: '${timeZone}' }\nexport const AsDesigned = {}\n`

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
    // Its play finds what it uses by the story's own texts, and stops for the test to go on
    'export const Used = {',
    '  play: async ({ canvas, userEvent, updateArgs }) => {',
    "    await updateArgs({ items: [{ name: 'Milk', checked: false }, { name: 'Eggs', checked: true }] })",
    "    await userEvent.click(canvas.getByRole('button', { name: 'Milk' }))",
    "    await userEvent.click(canvas.getByRole('checkbox', { name: 'Done' }))",
    '    await new Promise((resolve) => Object.assign(window, { goOn: resolve }))',
    '  },',
    '}',
    "export const Checked = { play: ({ canvas, userEvent }) => userEvent.click(canvas.getByRole('button', { name: 'Milk' })) }",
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
  'src/task.ts': "export type Task = { name: string; by?: Date; state: 'open' | 'done' }\n",
  'src/parts/Tasks.svelte': TASKS,
  'src/parts/Marks.svelte': '<script>let { marks } = $props()</script>\n{#each marks as mark (mark.color)}<i>{mark.color}</i>{/each}\n',
  'src/parts/index.ts': "export { default as Marks } from './Marks.svelte'\nexport { default as Tasks } from './Tasks.svelte'\n",
  'src/Plan.svelte': PLAN,
  'src/Plan.stories.js': [
    "import Plan from './Plan.svelte'",
    'export default { component: Plan }',
    "export const AsDesigned = { args: { title: 'Lunch today', note: 'Bring drinks', tasks: [{ name: 'Shop', state: 'open' }, { name: 'cook', state: 'done' }] } }",
    'export const Untitled = { args: {} }',
    "export const Framed = { args: { title: 'Lunch today' }, decorators: [(story, { args }) => story({ args: { ...args, note: args.note.toUpperCase() } })] }",
    // It sets the callback, and a function in a list
    "export const Called = { args: { title: 'Lunch today', note: 'Bring drinks', tasks: [{ name: 'Shop', state: 'open', ask: () => 'Who?' }], ondone: () => {} } }",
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
  // It takes the page to another address as it shows, as a router does
  'src/Hours.svelte': "<script>history.pushState(null, '', '/polls')</script>\n\n<p>{Intl.DateTimeFormat().resolvedOptions().timeZone}</p>\n",
  'src/Hours.stories.js': HOURS('UTC'),
  // Each takes itself to an address of its own as it loads, and loads itself again there
  'design/language.html': [
    '<!doctype html>',
    '<title>Prices</title>',
    '<h1>Prices</h1>',
    '<script>',
    "  if (new URLSearchParams(location.search).get('lang') === 'de') document.querySelector('h1').textContent = 'Preise'",
    '  else {',
    "    history.replaceState(null, '', '?lang=de')",
    '    location.reload()',
    '  }',
    '</script>',
    '',
  ].join('\n'),
  'design/login.html': "<!doctype html>\n<title>Account</title>\n<script>if (location.pathname !== '/login') { history.replaceState(null, '', '/login'); location.reload() }</script>\n",
  'design/tidy.html':
    "<!doctype html>\n<title>Tidy</title>\n<p>Tidy</p>\n<script>if (location.search !== '') { history.replaceState(null, '', location.pathname); setTimeout(() => location.reload()) }</script>\n",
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

    test("a page that a script took to another address loads again at its frame's, and at its own path with the query that the script wrote", async () => {
      /** Loads the page again, as Vite's client does after a save. Gives its address once it shows, and the state it has there. */
      const loadedAgain = async () => {
        await page.evaluate(() => {
          Object.assign(window, { marker: true })
          ;(0, eval)('location.reload()\n//# sourceURL=/@vite/client')
        })
        await page.waitForFunction(() => !('marker' in window) && document.readyState === 'complete')
        await page.waitForFunction(() => document.documentElement.dataset.melzinStatus === 'ready', null, { timeout: 5000 })
        return [page.url(), await page.evaluate(() => history.state)]
      }
      for (const [file, story, others, own] of [
        ['src/Links.stories.js', 'Typical', '?story=Other&theme=dark&step=9', '?story=Typical&step=9&file=src%2FLinks.stories.js'],
        ['design/landing.html', 'AsDesigned', '?melzin-theme=dark&melzin-story=Other&step=9', '?melzin-story=AsDesigned&step=9'],
      ] as const) {
        await openFrame(page, server, file, story)
        const address = page.url()
        const [path, names] = address.split('?')
        await page.evaluate(() => {
          history.pushState({ step: 2 }, '', '/moved?step=2')
          history.replaceState = () => {} // as a router puts its own in place
        })
        expect(await loadedAgain()).toEqual([address, null])
        // At its own path, its query is its own, with its story's names put back when they're gone, or others
        const queries = [
          [`?${names}&step=4&step=5#end`, `?${names}&step=4&step=5#end`],
          ['?step=6&step=7#end', `?step=6&step=7&${names}#end`],
          [others, own],
        ] as const
        for (const [query, kept] of queries) {
          await page.evaluate((query) => history.replaceState({ query }, '', query), query)
          expect(await loadedAgain()).toEqual([`${path}${kept}`, { query }])
        }
      }
    })

    test("a view that takes its page to another address as it shows is its story's still when Vite loads the page again, and when its frame does", async () => {
      /** What the view says, where its page is, and whether that's another than the one marked. */
      const shown = async () => [await page.locator('p').innerText({ timeout: 1000 }), new URL(page.url()).pathname, await page.evaluate(() => !('marker' in window))]
      const mark = () => page.evaluate(() => Object.assign(window, { marker: true }) && undefined)
      await openFrame(page, server, 'src/Hours.stories.js', 'AsDesigned')
      await mark()
      expect(await shown()).toEqual(['UTC', '/polls', false])
      server.vite.environments.client.hot.send({ type: 'full-reload', path: '*' }) // as once the preview file is another
      await eventually(async () => expect(await shown()).toEqual(['UTC', '/polls', true]))
      await mark()
      // Its modules made their times in the time zone before
      await save(join(root, 'src/Hours.stories.js'), HOURS('Asia/Tokyo'))
      await eventually(async () => expect(await shown()).toEqual(['Asia/Tokyo', '/polls', true]))
      expect((await readFrame(page)).status).toBe('ready')
    })

    test('a page that takes itself to another address as it loads, and loads itself again there, does so once', async () => {
      /** How many pages it loads, where it is in the end, and what it says. */
      const settled = async (file: string) => {
        const page = await browser.newPage()
        try {
          let loads = 0
          page.on('response', (response) => void (response.request().isNavigationRequest() && !response.headers().location && loads++))
          await page.goto(new URL(`/__melzin/frame?file=${encodeURIComponent(file)}&story=AsDesigned`, server.url).href, { waitUntil: 'commit' })
          await Bun.sleep(1000)
          const { pathname, search } = new URL(page.url())
          return [loads, `${pathname}${search}`, await page.evaluate(() => `${document.body.innerText} ${document.documentElement.dataset.melzinStatus}`)]
        } finally {
          await page.close()
        }
      }
      // At its own path, it's the frame of its story still
      expect(await settled('design/language.html')).toEqual([2, '/design/language.html?lang=de&melzin-story=AsDesigned', 'Preise ready'])
      // At another, or with no query, it isn't. Taken back by its frame, it would go there again, for good
      expect(await settled('design/login.html')).toEqual([2, '/login', 'Cannot GET /login undefined'])
      expect(await settled('design/tidy.html')).toEqual([2, '/design/tidy.html', 'Tidy undefined'])
    })

    test('a page that writes more addresses than the browser takes stays where it is when it loads again, and still answers', async () => {
      // Playwright turns off the browser's limit: 200 in ten seconds
      const limited = await launchBrowser({ ignoreDefaultArgs: ['--disable-ipc-flooding-protection'] })
      try {
        const page = await limited.newPage()
        await openFrame(page, server, 'src/Links.stories.js', 'Typical')
        await page.evaluate(() => {
          for (let step = 0; step < 300; step++) history.replaceState(null, '', `/moved?step=${step}`)
        })
        await page.evaluate(() => (0, eval)('location.reload()\n//# sourceURL=/@vite/client'))
        expect(await Promise.race([page.evaluate(() => location.pathname), Bun.sleep(5000).then(() => 'no answer')])).toBe('/moved')
      } finally {
        await limited.close()
      }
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
        { name: 'when', json: '{\n  "$date": "2026-02-01T00:00:00.000Z"\n}', edited: false },
      ])

      await setEdits({ title: 'Weekend' })
      expect(await heading()).toBe('Weekend')
      expect(await clicked.textContent()).toBe('Clicked 3')
      expect(await page.locator('.tone').getAttribute('data-tone')).toBe('Weekend')
      expect((await args())?.[0]).toEqual({ name: 'title', json: '"Weekend"', edited: true })

      await setEdits({ when: { $date: '2030-05-01T08:00:00.000Z' } })
      expect(await heading()).toBe('Groceries')
      expect(await page.locator('time').textContent()).toBe('2030-05-01T08:00:00.000Z')
      // Written by hand
      await setEdits({ when: '2030-05-02' })
      expect(await page.locator('time').textContent()).toBe('2030-05-02T00:00:00.000Z')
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
      // One that isn't a callback is as any other where the story leaves it out too
      await openFrame(page, server, 'src/List.stories.js', 'Typical')
      expect(await items.count()).toBe(1)
      await setEdits({ onlyChecked: true })
      expect(await items.count()).toBe(0)
      await openFrame(page, server, 'src/List.stories.js', 'OnlyChecked')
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

  describe("for a panel's controls", () => {
    const setEdits = (edits: Record<string, unknown>) => page.evaluate((edits) => window.__melzin.setEdits?.(edits), edits)
    const names = () => page.evaluate(() => window.__melzin.args?.().map((arg) => arg.name))
    const texts = (selector: string) => page.locator(selector).allTextContents()
    const INSTANT = '2030-05-01T08:00:00.000Z'

    test('says what the view takes, by its types, and what it keys its lists by, in whichever file they are', async () => {
      await openFrame(page, server, 'src/Plan.stories.js', 'AsDesigned')
      const text = { shape: { is: 'text' } }
      const tasks = { is: 'list', of: { is: 'object', has: { name: text, by: { shape: { is: 'date' }, optional: true }, state: { shape: { is: 'choice', of: ['open', 'done'] } } } } }
      const props = {
        title: text,
        note: { ...text, optional: true, default: 'No note' },
        due: { shape: { is: 'date' }, optional: true },
        tasks: { shape: tasks, optional: true },
        ondone: { shape: { is: 'unknown' }, optional: true },
      }
      // Each once: the view and the one that shows its tasks key them by the same, and the other one that its index has isn't used.
      // The tasks with a date are its `dated`, and are still the tasks
      expect(await page.evaluate(() => window.__melzin.takes?.())).toEqual({ props, keys: [{ list: 'tasks', by: ['name'] }, { list: 'tasks', by: ['by'] }] } as never)
      // Whatever a story puts in the place of fetch, and in a view with no types
      await openFrame(page, server, 'src/Menu.stories.js', 'AsDesigned')
      await page.evaluate(() => Object.assign(window, { fetch: () => Promise.reject(new Error('No network here')) }))
      const takes = await page.evaluate(() => window.__melzin.takes?.())
      expect([Object.keys(takes?.props ?? {}), takes?.keys]).toEqual([['title', 'when', 'groups'], [{ list: 'groups', by: ['name'] }, { list: 'dishes', by: ['title'] }]])
    })

    test('an edit leaves an arg out, and its default shows', async () => {
      await openFrame(page, server, 'src/Plan.stories.js', 'AsDesigned')
      await page.getByRole('button', { name: /^Opened/ }).click()
      await setEdits({ note: undefined })
      expect(await texts('h1, button, p')).toEqual(['Lunch today', 'Opened 1', 'No note'])
      expect(await names()).toEqual(['title', 'tasks'])
      await setEdits({ note: undefined, title: 'Dinner' })
      expect(await texts('h1, p')).toEqual(['Dinner', 'No note'])
      await setEdits({ note: 'Bring food' })
      expect(await texts('h1, button, p')).toEqual(['Lunch today', 'Opened 1', 'Bring food'])
      await setEdits({})
      expect(await texts('p')).toEqual(['Bring drinks'])
    })

    test("the <iframe>'s data-without leaves args out, as the story renders and as it changes", async () => {
      await openFrame(page, server, 'src/Plan.stories.js', 'AsDesigned')
      await page.evaluate((url) => {
        const iframe = document.createElement('iframe')
        iframe.setAttribute('data-without', '["note"]')
        iframe.src = url
        document.body.append(iframe)
      }, page.url())
      const nested = page.frameLocator('iframe')
      await eventually(async () => expect(await nested.locator('html').getAttribute('data-melzin-status')).toBe('ready'))
      const shown = () => nested.locator('h1, p, li').allTextContents()
      expect(await shown()).toEqual(['Lunch today', 'No note', 'Shop', 'cook'])
      const set = (name: string, value: string) => page.evaluate(([name, value]) => document.querySelector('iframe')!.setAttribute(name!, value!), [name, value])
      await set('data-without', '["tasks"]')
      await eventually(async () => expect(await shown()).toEqual(['Lunch today', 'Bring drinks']))
      await set('data-args', '{"title":"Dinner"}')
      await eventually(async () => expect(await shown()).toEqual(['Dinner', 'Bring drinks']))
      // Not a list of names: none is left out
      await set('data-without', '"tasks"')
      await eventually(async () => expect(await shown()).toEqual(['Dinner', 'Bring drinks', 'Shop', 'cook']))
      await set('data-without', '["tasks"]')
      await eventually(async () => expect(await shown()).toEqual(['Dinner', 'Bring drinks']))
      await set('data-without', '["tasks", 3]')
      await eventually(async () => expect(await shown()).toEqual(['Dinner', 'Bring drinks', 'Shop', 'cook']))
    })

    test('an edit sets a Date that the story leaves out, at any depth', async () => {
      await openFrame(page, server, 'src/Plan.stories.js', 'AsDesigned')
      const times = () => texts('time, li')
      const due = { $date: INSTANT }
      await setEdits({ due, tasks: [{ name: 'Shop', state: 'open', by: due }] })
      expect(await times()).toEqual([INSTANT, `Shop, ${INSTANT}`])
      await setEdits({ due })
      expect(await times()).toEqual([INSTANT, 'Shop', 'cook'])
      // The story doesn't set it, so without its edit it isn't there
      const arg = await page.evaluate(() => window.__melzin.args?.().find(({ name }) => name === 'due'))
      expect(arg).toEqual({ name: 'due', json: JSON.stringify(due, null, 2), edited: true, added: true })
      await setEdits({})
      expect([await names(), await texts('time')]).toEqual([['title', 'note', 'tasks'], ['no date']])
      // As it renders, too
      await page.evaluate(
        ([url, due]) => {
          const iframe = document.createElement('iframe')
          iframe.setAttribute('data-args', JSON.stringify({ due: { $date: due } }))
          iframe.src = url!
          document.body.append(iframe)
        },
        [page.url(), INSTANT],
      )
      const nested = page.frameLocator('iframe')
      await eventually(async () => expect(await nested.locator('html').getAttribute('data-melzin-status')).toBe('ready'))
      expect(await nested.locator('time').textContent()).toBe(INSTANT)
    })

    test('an edit set again brings its value back, after the view has changed the arg', async () => {
      await openFrame(page, server, 'src/List.stories.js', 'Typical')
      const done = page.getByRole('checkbox', { name: 'Done' })
      const milk = () => page.locator('li').evaluateAll((items) => items.map(({ className }) => className.includes('checked')))
      const edits = { done: true, items: [{ name: 'Milk', checked: true }] }
      await setEdits(edits)
      expect([await done.isChecked(), await milk()]).toEqual([true, [true]])
      await done.uncheck()
      await page.getByRole('button', { name: 'Milk' }).click()
      expect([await done.isChecked(), await milk()]).toEqual([false, [false]])
      await setEdits(edits)
      expect([await done.isChecked(), await milk()]).toEqual([true, [true]])
      // One set with another that's new leaves it as the view has it
      await done.uncheck()
      await setEdits({ ...edits, title: 'Weekend' })
      expect(await done.isChecked()).toBe(false)
    })

    test("a story's play runs with what the story sets, and the edits show once it's done", async () => {
      await openFrame(page, server, 'src/List.stories.js', 'Typical')
      await page.evaluate((url) => {
        const iframe = document.createElement('iframe')
        iframe.setAttribute('data-args', JSON.stringify({ title: 'Weekend', items: [{ name: 'Bread', checked: false }] }))
        iframe.src = url
        document.body.append(iframe)
      }, page.url().replace('Typical', 'Used'))
      const nested = page.frameLocator('iframe')
      const status = () => nested.locator('html').getAttribute('data-melzin-status')
      const shown = async () => [await nested.getByRole('heading').textContent(), await nested.locator('li').evaluateAll((items) => items.map((item) => `${item.textContent} ${item.className.includes('checked')}`)), await nested.getByRole('checkbox').isChecked()]
      await eventually(async () => expect([await status(), await shown()]).toEqual(['playing', ['Groceries', ['Milk true', 'Eggs true'], true]]))
      // One that comes as it plays waits too
      const setArgs = (args: object) => page.evaluate((args) => document.querySelector('iframe')!.setAttribute('data-args', args), JSON.stringify(args))
      const items = [{ name: 'Bread', checked: false }]
      await setArgs({ items, title: 'Weekend', done: false })
      await Bun.sleep(200)
      expect(await shown()).toEqual(['Groceries', ['Milk true', 'Eggs true'], true])
      await nested.locator('html').evaluate(() => (window as unknown as { goOn(): void }).goOn())
      await eventually(async () => expect(await status()).toBe('ready'))
      expect(await shown()).toEqual(['Weekend', ['Bread false'], false])
      // Without its edit, one is what the play made of it, but for what its view did in a list
      await setArgs({ title: 'Weekend' })
      await eventually(async () => expect(await shown()).toEqual(['Weekend', ['Milk false', 'Eggs true'], true]))
      // As in one that only the story sets
      await openFrame(page, server, 'src/List.stories.js', 'Checked')
      const checked = () => page.locator('li.checked').allTextContents()
      expect(await checked()).toEqual(['Milk'])
      await setEdits({ items })
      await setEdits({})
      expect([await texts('li'), await checked()]).toEqual([['Milk'], []])
    })

    test('says what to try the view with, as edits', async () => {
      await openFrame(page, server, 'src/Plan.stories.js', 'AsDesigned')
      const tries = (await page.evaluate(() => window.__melzin.tries?.()))!
      expect(tries.map((each) => each.label)).toEqual(['Long texts', 'Long words', 'No items', 'One item', 'Many items', 'Nothing optional'])
      const shown: Record<string, string[]> = {}
      for (const { label, edits } of tries) {
        await setEdits(edits)
        shown[label] = await texts('h1, p, li')
      }
      expect(shown['Long texts']).toEqual(['Lunch today Lunch today Lunch tod', 'Bring drinks Bring drinks Bring drin', 'Shop Shop Sh', 'cook cook co'])
      expect(shown['No items']).toEqual(['Lunch today', 'Bring drinks'])
      expect(shown['One item']).toEqual(['Lunch today', 'Bring drinks', 'Shop'])
      expect(shown['Many items']!.slice(0, 6)).toEqual(['Lunch today', 'Bring drinks', 'Shop', 'cook', 'Shop 2', 'cook 2'])
      expect(shown['Nothing optional']).toEqual(['Lunch today', 'No note'])
      // The same with edits over the story, though the page shows less of it
      expect(tries.map((each) => each.edits)).toEqual((await page.evaluate(() => window.__melzin.tries?.()))!.map((each) => each.edits))
      expect((await readFrame(page)).status).toBe('ready')
      // Neither a callback nor what JSON can't hold: that list with more items isn't there to try
      await openFrame(page, server, 'src/Plan.stories.js', 'Called')
      expect((await page.evaluate(() => window.__melzin.tries?.()))!.map(({ label, edits }) => [label, ...Object.keys(edits)])).toEqual([
        ['Long texts', 'title', 'note'],
        ['Long words', 'title', 'note'],
        ['No items', 'tasks'],
        ['Nothing optional', 'note', 'tasks'],
      ])
      // A story with nothing to try, and one that can't be shown
      await openFrame(page, server, 'src/Links.stories.js', 'Typical')
      expect(await page.evaluate(() => window.__melzin.tries?.())).toEqual([])
      await openFrame(page, server, 'src/Menu.stories.js', 'Wrong')
      expect(await page.evaluate(() => window.__melzin.tries?.())).toEqual([])
    })

    test("an edit the view can't show says why in the frame, and the next one brings the view back", async () => {
      await openFrame(page, server, 'src/Plan.stories.js', 'AsDesigned')
      const failure = page.locator('melzin-error')
      await setEdits({ title: null })
      expect(await failure.locator('strong').textContent()).toBe("This story couldn't render")
      expect(await failure.locator('pre').textContent()).toContain('null')
      expect(await texts('h1')).toEqual([])
      // The same again has nothing to render
      await setEdits({ title: null })
      await setEdits({ title: 'Dinner' })
      await eventually(async () => expect(await texts('h1, p')).toEqual(['Dinner', 'Bring drinks']))
      await eventually(async () => expect((await readFrame(page)).status).toBe('ready'))
      expect(await failure.count()).toBe(0)
      const events = said((await readFrame(page)).events)
      expect(events.map(({ type, edit }) => [type, edit])).toEqual([['error', undefined], ['render', true]])
      // And in place again from then on
      await page.getByRole('button', { name: /^Opened/ }).click()
      await setEdits({ title: 'Supper' })
      expect(await texts('h1, button')).toEqual(['Supper', 'Opened 1'])

      // One that couldn't be shown as it is
      expect((await openFrame(page, server, 'src/Plan.stories.js', 'Untitled')).status).toBe('error')
      await setEdits({ title: 'Titled' })
      await eventually(async () => expect((await readFrame(page)).status).toBe('ready'))
      expect(await texts('h1')).toEqual(['Titled'])
      // And one with a decorator that couldn't, before there was a view
      expect((await openFrame(page, server, 'src/Plan.stories.js', 'Framed')).status).toBe('error')
      await setEdits({ note: 'Bring drinks' })
      await eventually(async () => expect((await readFrame(page)).status).toBe('ready'))
      expect(await texts('h1, p')).toEqual(['Lunch today', 'BRING DRINKS'])
    })

    test('a save changes what the view takes, and the render after it is no edit’s', async () => {
      await openFrame(page, server, 'src/Plan.stories.js', 'AsDesigned')
      await setEdits({ title: null })
      await setEdits({ title: 'Dinner' })
      await eventually(async () => expect((await readFrame(page)).status).toBe('ready'))
      const props = () => page.evaluate(async () => Object.keys((await window.__melzin.takes?.())?.props ?? {}))
      expect(await props()).toEqual(['title', 'note', 'due', 'tasks', 'ondone'])
      try {
        await save(join(root, 'src/Plan.svelte'), PLAN.replace('due?: Date', 'due?: Date\n    place?: string'))
        await eventually(async () => expect(await page.evaluate(() => window.__melzin.render)).toBe(3))
        await eventually(async () => expect((await readFrame(page)).status).toBe('ready'))
        expect(await props()).toEqual(['title', 'note', 'due', 'place', 'tasks', 'ondone'])
        expect(said((await readFrame(page)).events).map(({ type, edit }) => [type, edit])).toEqual([['error', undefined], ['render', true], ['render', undefined]])
        expect(await texts('h1')).toEqual(['Dinner'])
      } finally {
        await save(join(root, 'src/Plan.svelte'), PLAN)
      }
    })

    test('so does a save of the types alone, which renders nothing', async () => {
      await openFrame(page, server, 'src/Plan.stories.js', 'AsDesigned')
      const states = () => page.evaluate(async () => JSON.stringify((await window.__melzin.takes?.())?.props?.tasks).match(/"of":(\[[^\]]*\])/)?.[1])
      expect(await states()).toBe('["open","done"]')
      const types = PROJECT['src/task.ts']
      try {
        await save(join(root, 'src/task.ts'), types.replace("'done'", "'done' | 'late'"))
        await eventually(async () => expect(await states()).toBe('["open","done","late"]'))
        expect(await page.evaluate(() => window.__melzin.render)).toBe(1)
      } finally {
        await save(join(root, 'src/task.ts'), types)
      }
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

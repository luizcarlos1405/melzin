// What a save changes while Melzin runs: a story's frames render it again in place, through Vite's hot
// reload, and only the frames that use what changed.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { startServer, type MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, eventually, launchBrowser, makeProject, openFrame, readFrame } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const NOTE = (text: string) => `<script>let { text } = $props(); let clicks = $state(0)</script>\n<button onclick={() => clicks++}>${text}</button>\n`
const NOTE_STORIES = (text: string) =>
  `import Note from './Note.svelte'\nexport default { component: Note, args: { text: '${text}' } }\nexport const Typical = {}\n` +
  "export const Clicked = { play: async ({ canvas, userEvent }) => { await userEvent.click(canvas.getByRole('button')) } }\n"

/** Stories of a note (one clicked by its `play`) and of another component, and htmlboard's designs at one size. */
const PROJECT = {
  'melzin.config.js': "export default { html: 'design', sizes: { tablet: false, desktop: false } }\n",
  'melzin.preview.js': "import './src/app.css'\nexport default {}\n",
  'src/app.css': 'body { margin: 0 }\n',
  'src/Note.svelte': NOTE('{text} {clicks}'),
  'src/Note.stories.js': NOTE_STORIES('First'),
  'src/Other.svelte': '<p class="other">Other</p>\n',
  'src/Other.stories.js': "import Other from './Other.svelte'\nexport default { component: Other }\nexport const Plain = {}\n",
  'design/home.html': '<title>Home</title>\n<meta name="htmlboard" content="width=390, height=300">\n<link rel="stylesheet" href="styles.css">\n<p>Home</p>\n',
  'design/about.html': '<title>About</title>\n<meta name="htmlboard" content="width=390, height=300">\n<p>About</p>\n',
  'design/styles.css': 'p { color: rgb(255, 0, 0) }\n',
}

const serveProject = (root: string) => startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })

describe.skipIf(BROWSER_PATH === undefined)('a story, as its files are saved', () => {
  let root: string
  let server: MelzinServer
  let browser: Browser
  /** Frames of Note's two stories, and of Other's. */
  const pages: Record<'typical' | 'clicked' | 'other', Page> = {} as never

  beforeAll(async () => {
    root = await makeProject(PROJECT)
    server = await serveProject(root)
    browser = await launchBrowser()
    for (const [name, file, story] of [
      ['typical', 'src/Note.stories.js', 'Typical'],
      ['clicked', 'src/Note.stories.js', 'Clicked'],
      ['other', 'src/Other.stories.js', 'Plain'],
    ] as const) {
      pages[name] = await browser.newPage()
      await openFrame(pages[name], server, file, story)
      // Gone if the page loads again
      await pages[name].evaluate(() => Object.assign(window, { marker: true }))
    }
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  /** Each frame's text, status, and whether it's the page it was. */
  const looks = async () =>
    Object.fromEntries(
      await Promise.all(
        Object.entries(pages).map(async ([name, page]) => {
          const frame = await readFrame(page)
          return [name, `${frame.status}: ${frame.text}${(await page.evaluate(() => 'marker' in window)) ? '' : ' (loaded again)'}`]
        }),
      ),
    )

  test('a component saved renders its stories again in place, `play` and all, and no other', async () => {
    await writeFile(join(root, 'src', 'Note.svelte'), NOTE('{text}! {clicks}'))
    await eventually(async () => expect(await looks()).toEqual({ typical: 'ready: First! 0', clicked: 'ready: First! 1', other: 'ready: Other' }))
  })

  test('a story file saved renders its stories again in place, and no other', async () => {
    const renders = () => pages.other.evaluate(() => performance.getEntriesByType('resource').filter((entry) => entry.name.includes('Other.svelte')).length)
    const before = await renders()
    await writeFile(join(root, 'src', 'Note.stories.js'), NOTE_STORIES('Second'))
    await eventually(async () => expect(await looks()).toEqual({ typical: 'ready: Second! 0', clicked: 'ready: Second! 1', other: 'ready: Other' }))
    // And the component saved again after it: Svelte's own swap wouldn't reach a story file loaded again
    await writeFile(join(root, 'src', 'Note.svelte'), NOTE('{text}? {clicks}'))
    await eventually(async () => expect(await looks()).toEqual({ typical: 'ready: Second? 0', clicked: 'ready: Second? 1', other: 'ready: Other' }))
    expect(await renders()).toBe(before)
  })

  test('a save that breaks a story shows its error, and the next shows the story again', async () => {
    await writeFile(join(root, 'src', 'Note.svelte'), "<script>throw new Error('Broken on purpose')</script>\n")
    await eventually(async () => expect((await readFrame(pages.typical)).error).toStartWith('Error: Broken on purpose'))
    expect(await pages.typical.locator('melzin-error').count()).toBe(1)
    await writeFile(join(root, 'src', 'Note.stories.js'), "import Note from './Note.svelte'\nexport default { component: Note \n") // doesn't parse
    await eventually(async () => expect((await readFrame(pages.typical)).error).toStartWith('TypeError: Failed to fetch dynamically imported module'))
    await writeFile(join(root, 'src', 'Note.svelte'), NOTE('{text}. {clicks}'))
    await writeFile(join(root, 'src', 'Note.stories.js'), NOTE_STORIES('Third'))
    await eventually(async () => expect(await looks()).toEqual({ typical: 'ready: Third. 0', clicked: 'ready: Third. 1', other: 'ready: Other' }))
    expect(await pages.typical.locator('melzin-error').count()).toBe(0)
    expect((await readFrame(pages.typical)).error).toBeUndefined()
  })

  test('a stylesheet saved changes the frames in place, without rendering their stories again', async () => {
    const status = () => pages.clicked.evaluate(() => Object.assign(window, { statuses: [] as string[] }))
    await status()
    await pages.clicked.evaluate(() =>
      new MutationObserver(() => (window as unknown as { statuses: string[] }).statuses.push(document.documentElement.dataset.melzinStatus ?? '')).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-melzin-status'],
      }),
    )
    await writeFile(join(root, 'src', 'app.css'), 'body { margin: 0; background: rgb(1, 2, 3) }\n')
    await eventually(async () => expect(await pages.clicked.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(1, 2, 3)'))
    expect(await pages.clicked.evaluate(() => (window as unknown as { statuses: string[] }).statuses)).toEqual([])
    expect(await looks()).toEqual({ typical: 'ready: Third. 0', clicked: 'ready: Third. 1', other: 'ready: Other' })
  })
})

describe.skipIf(BROWSER_PATH === undefined)("a story, with the app's own Vite config", () => {
  let root: string
  let server: MelzinServer
  let browser: Browser

  beforeAll(async () => {
    root = await makeProject({
      'vite.config.js': "import { svelte } from '@sveltejs/vite-plugin-svelte'\nexport default { plugins: [svelte()] }\n",
      'melzin.config.js': 'export default { viteConfig: true }\n',
      'src/Note.svelte': NOTE('{text} {clicks}'),
      'src/Note.stories.js': NOTE_STORIES('First'),
    })
    await mkdir(join(root, 'node_modules', '@sveltejs'))
    const plugin = join('node_modules', '@sveltejs', 'vite-plugin-svelte')
    await symlink(await realpath(join(import.meta.dir, '..', plugin)), join(root, plugin))
    server = await serveProject(root)
    browser = await launchBrowser()
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('a component its Svelte swaps in place loads the frames that use it again, so their stories render from the start', async () => {
    const page = await browser.newPage()
    await openFrame(page, server, 'src/Note.stories.js', 'Clicked')
    await page.evaluate(() => Object.assign(window, { marker: true }))
    await writeFile(join(root, 'src', 'Note.svelte'), NOTE('{text}! {clicks}'))
    await eventually(async () => expect(await page.evaluate(() => 'marker' in window)).toBe(false))
    await eventually(async () => expect(await readFrame(page)).toMatchObject({ status: 'ready', text: 'First! 1' }))
  })
})

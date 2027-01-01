// The page a design opens on by itself, in a real browser: Enter on the canvas goes there in the same
// tab, where the design's page shows at its size and takes clicks and keys, beside the panel. An edit
// changes the page and lasts for the tab, on the canvas too, until the tab reloads; R loads the page
// again, P hides the panel; the Canvas button and Back come back to the canvas on the view it had; and
// a save or a change to the board shows there as it does on the canvas. canvas-opened.test.ts has
// the core's side.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Browser, FrameLocator, Page } from 'playwright-core'
import { hashOf } from '../src/canvas/core/links.ts'
import type { Board } from '../src/canvas/core/types.ts'
import { BOARD_PATH, DESIGN_PATH } from '../src/canvas/paths.ts'
import { startServer, type MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, eventually, launchBrowser, makeProject, selectDesign } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const NOTE = `<script>
  let { title, note = $bindable(''), onsend } = $props()
</script>

<h1>{title}</h1>
<input aria-label="Note" bind:value={note} />
<button onclick={() => onsend?.({ note })}>Send</button>
<a href="/elsewhere">Elsewhere</a>
`

const STORIES = (name: string) => ["import Note from './Note.svelte'", "export default { component: Note, args: { title: 'Lunch', note: '' } }", `export const ${name} = {}`, ''].join('\n')
const ABOUT = (text: string) => `<!doctype html>\n<html lang="en">\n<head><title>About</title></head>\n<body><h1>${text}</h1></body>\n</html>\n`

const PROJECT = {
  // Two frames of one story, and a page, which doesn't take a change itself
  'melzin.config.js': "export default { sizes: { tablet: false }, views: ['pages/*.html'] }\n",
  'src/Note.svelte': NOTE,
  'src/Note.stories.js': STORIES('Typical'),
  'pages/about.html': ABOUT('About us'),
}

/** A window wide enough for the panel to show at first. */
const VIEWPORT = { width: 1600, height: 1000 }

describe.skipIf(BROWSER_PATH === undefined)('the page a design opens on by itself', () => {
  let root: string
  let server: MelzinServer
  let browser: Browser
  let board: Board
  let mobile: string
  let about: string

  beforeAll(async () => {
    root = await makeProject(PROJECT)
    server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    browser = await launchBrowser()
    board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
    mobile = board.designs.find((design) => design.ref === 'src/Note.stories.js:Typical' && design.size === 'mobile')!.id
    about = board.designs.find((design) => design.ref?.startsWith('pages/about.html') && design.size === 'mobile')!.id
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  const newPage = async () => (await browser.newContext({ viewport: VIEWPORT })).newPage()
  const close = (page: Page) => page.context().close()
  const openedAt = (id: string) => new URL(DESIGN_PATH + hashOf(id), server.url).href

  /** The canvas, once both frames of the story are ready; with a design selected, if one is named. */
  async function openCanvas(page: Page, selected?: string): Promise<void> {
    await page.goto(server.url)
    await canvasReady(page)
    if (selected !== undefined) await selectDesign(page, selected)
  }
  const canvasReady = (page: Page) =>
    page.waitForFunction(() => {
      const frames = [...document.querySelectorAll('.frame')].filter((frame) => frame.querySelector('iframe') !== null)
      return frames.length >= 2 && frames.every((frame) => frame.querySelector('iframe')?.contentDocument?.documentElement?.dataset.melzinStatus === 'ready')
    })
  /** Enter, on the canvas: the design selected on its own page, once it's ready. */
  async function enter(page: Page): Promise<void> {
    await Promise.all([page.waitForURL((url) => url.pathname === DESIGN_PATH), page.keyboard.press('Enter')])
    await ready(page)
  }
  /** The design's page shown, built. */
  const ready = (page: Page) => page.waitForFunction(() => document.querySelector<HTMLIFrameElement>('#screen iframe')?.contentDocument?.documentElement?.dataset.melzinStatus === 'ready')
  const shown = (page: Page): FrameLocator => page.frameLocator('#screen iframe')
  const heading = (page: Page) => shown(page).locator('h1').innerText()
  /** The headings of the story's frames on the canvas. */
  const canvasHeadings = (page: Page) =>
    page.locator('.frame[data-id^="src-note--"] iframe').evaluateAll((frames) => frames.map((frame) => (frame as HTMLIFrameElement).contentDocument?.querySelector('h1')?.textContent ?? null))
  const mark = (page: Page) => shown(page).locator('html').evaluate(() => Object.assign(window, { marker: true }))
  const marked = (page: Page) => shown(page).locator('html').evaluate(() => 'marker' in window)
  const transform = (page: Page) => page.locator('#world').evaluate((world) => world.style.transform)

  test('Enter opens the design selected on its own page, in this tab, where its page takes clicks and keys, and the panel shows what happens', async () => {
    const page = await newPage()
    await openCanvas(page, mobile)
    await enter(page)
    expect(page.url()).toBe(openedAt(mobile))
    expect(await page.title()).toBe(`Typical · mobile · ${board.title} · Melzin`)
    // At its size: a screen as tall as it builds in, since it grows on the canvas
    expect(await page.locator('.shown-size').innerText()).toBe('390 × 844')
    expect(await page.locator('#screen iframe').evaluate((frame) => [frame.clientWidth, frame.clientHeight])).toEqual([390, 844])
    const panel = page.locator('#panel')
    await panel.getByRole('heading', { name: 'Typical', exact: true }).waitFor()
    await eventually(async () => expect(await panel.getByLabel('title', { exact: true }).inputValue()).toBe('Lunch'))
    // No use to start: the page always takes them
    expect(await panel.getByRole('button', { name: 'Use', exact: true }).count()).toBe(0)

    // Typed in the page, R and P are the page's own
    await mark(page)
    const note = shown(page).getByLabel('Note')
    await note.click()
    await page.keyboard.type('Hi pr')
    expect(await note.inputValue()).toBe('Hi pr')
    await eventually(async () => expect(await panel.getByLabel('note', { exact: true }).inputValue()).toBe('Hi pr'))
    expect(await marked(page)).toBe(true)
    expect(await panel.count()).toBe(1)
    await shown(page).getByRole('button', { name: 'Send' }).click()
    await shown(page).getByRole('link', { name: 'Elsewhere' }).click()
    const log = panel.getByRole('log')
    await eventually(async () => expect(await log.innerText()).toContain('onsend({ note: "Hi pr" })'))
    expect(await log.innerText()).toMatch(/Link\s+\/elsewhere\s+“Elsewhere”/)
    expect(await heading(page)).toBe('Lunch') // the link went nowhere
    await close(page)
  })

  test('an edit lasts for the tab: the page has the canvas’s, R loads it again with them, the canvas has its own back, until the tab reloads', async () => {
    const page = await newPage()
    await openCanvas(page, mobile)
    // Edited on the canvas: the page opens with it
    const title = page.locator('#panel').getByLabel('title', { exact: true })
    await eventually(async () => expect(await title.inputValue()).toBe('Lunch'))
    await title.fill('Tea')
    await eventually(async () => expect(await canvasHeadings(page)).toEqual(['Tea', 'Tea']))
    await page.locator('#viewport').focus()
    await enter(page)
    expect(await heading(page)).toBe('Tea')
    await page.locator('#panel').getByRole('button', { name: 'Put title back as the story sets it' }).waitFor()

    // Edited here, and loaded again with R, the page's own focus elsewhere
    await page.locator('#panel').getByLabel('title', { exact: true }).fill('Soup')
    await eventually(async () => expect(await heading(page)).toBe('Soup'))
    await mark(page)
    await page.locator('#viewport').click({ position: { x: 8, y: 8 } })
    await page.keyboard.press('r')
    await eventually(async () => expect(await marked(page)).toBe(false))
    await ready(page)
    expect(await heading(page)).toBe('Soup')

    // The canvas has it, in every frame of the story, and so does the page again, by Back
    await Promise.all([page.waitForURL((url) => url.pathname === '/'), page.locator('#to-canvas').click()])
    await eventually(async () => expect(await canvasHeadings(page)).toEqual(['Soup', 'Soup']))
    await page.goBack()
    await ready(page)
    expect(await heading(page)).toBe('Soup')

    // The tab reloaded: the story as it's written, here and on the canvas
    await page.reload()
    await ready(page)
    expect(await heading(page)).toBe('Lunch')
    expect(await page.locator('#screen iframe').getAttribute('data-args')).toBeNull()
    await Promise.all([page.waitForURL((url) => url.pathname === '/'), page.locator('#to-canvas').click()])
    await canvasReady(page)
    expect(await canvasHeadings(page)).toEqual(['Lunch', 'Lunch'])
    await close(page)
  })

  test('the canvas drops the edits as the tab reloads it, and the page then has none', async () => {
    const page = await newPage()
    await openCanvas(page, mobile)
    const title = page.locator('#panel').getByLabel('title', { exact: true })
    await eventually(async () => expect(await title.inputValue()).toBe('Lunch'))
    await title.fill('Tea')
    await eventually(async () => expect(await canvasHeadings(page)).toEqual(['Tea', 'Tea']))
    await page.reload()
    await canvasReady(page)
    expect(await canvasHeadings(page)).toEqual(['Lunch', 'Lunch'])
    // Still selected, from the address: Enter opens it, as the story is written
    await eventually(async () => expect(await page.locator('#list .item[aria-current="true"]').count()).toBe(1))
    await enter(page)
    expect(await heading(page)).toBe('Lunch')
    await close(page)
  })

  test('P hides the panel, as the page opens next time too; the Canvas button and Back come back to the canvas on the view it had', async () => {
    const page = await newPage()
    await openCanvas(page, mobile)
    // Moved by hand, so the canvas wouldn't be there if it fitted the design
    const fitted = await transform(page)
    await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2)
    await page.mouse.wheel(0, 120)
    await page.waitForFunction((was) => document.getElementById('world')!.style.transform !== was, fitted)
    const view = await transform(page)
    await page.locator('#viewport').focus()
    await enter(page)

    await page.keyboard.press('p')
    expect(await page.locator('#panel').count()).toBe(0)
    expect(await page.locator('#toggle-panel').getAttribute('aria-pressed')).toBe('false')
    await page.reload()
    await ready(page)
    expect(await page.locator('#panel').count()).toBe(0)
    await page.locator('#toggle-panel').click()
    await page.locator('#panel').waitFor()
    // The panel's own choice: the canvas's stays
    expect(await page.evaluate((title) => localStorage.getItem(`melzin:${title}:panel`), board.title)).toBeNull()

    // Back: on the view it had, with the design selected
    await page.goBack()
    await page.waitForURL((url) => url.pathname === '/')
    await canvasReady(page)
    expect(await transform(page)).toBe(view)
    expect(await page.locator('#list .item[aria-current="true"]').innerText()).toContain('Typical · mobile')
    // The Canvas button: the same
    await page.locator('#viewport').focus()
    await enter(page)
    await Promise.all([page.waitForURL((url) => url.pathname === '/'), page.locator('#to-canvas').click()])
    await canvasReady(page)
    expect(await transform(page)).toBe(view)
    // A link opened anew fits the design, as ever
    await page.goto('about:blank')
    await page.goto(new URL(`/${hashOf(mobile)}`, server.url).href)
    await canvasReady(page)
    await eventually(async () => expect(await transform(page)).not.toBe(view))
    await close(page)
  })

  test('an address that names no design says so; a hash changed by hand names another', async () => {
    const page = await newPage()
    await page.goto(openedAt('src-note--gone:mobile'))
    await page.locator('#notice').waitFor()
    expect(await page.locator('#notice').innerText()).toBe('The canvas has no design “src-note--gone:mobile”. Its story may have been renamed or removed.')
    expect(await page.locator('#reload').isDisabled()).toBe(true)
    expect(await page.locator('#toggle-panel').isDisabled()).toBe(true)
    expect(await page.locator('#open-page').getAttribute('aria-disabled')).toBe('true')
    expect(await page.locator('#panel').count()).toBe(0)
    expect(await page.locator('#to-canvas').getAttribute('href')).toBe('/')
    await page.evaluate((id) => (location.hash = id), mobile)
    await ready(page)
    expect(await page.locator('#notice').isHidden()).toBe(true)
    expect(await page.locator('#to-canvas').getAttribute('href')).toBe(`/${hashOf(mobile)}`)
    expect(await page.locator('#open-page').getAttribute('href')).toBe(board.designs.find((design) => design.id === mobile)!.url)
    await close(page)
  })

  test('a page loads again when its file is saved, and a story renamed or put back shows so', async () => {
    const page = await newPage()
    await page.goto(openedAt(about))
    await ready(page)
    expect(await heading(page)).toBe('About us')
    await mark(page)
    await writeFile(join(root, 'pages/about.html'), ABOUT('About them'))
    await eventually(async () => expect(await heading(page)).toBe('About them'), 10_000)
    expect(await marked(page)).toBe(false)
    // And one that its script took to an address of its own, here as on the canvas
    const canvas = await newPage()
    await openCanvas(canvas)
    const frames = [shown(page), canvas.frameLocator(`.frame[data-id="${about}"] iframe`)]
    for (const frame of frames) await frame.locator('h1').evaluate(() => history.pushState(null, '', '/people'))
    await writeFile(join(root, 'pages/about.html'), ABOUT('About me'))
    await eventually(async () => expect(await Promise.all(frames.map((frame) => frame.locator('h1').innerText()))).toEqual(['About me', 'About me']), 10_000)
    await close(canvas)

    // The story renamed: the page says its design is gone; put back, it shows again
    await page.goto(openedAt(mobile))
    await ready(page)
    try {
      await writeFile(join(root, 'src/Note.stories.js'), STORIES('Renamed'))
      await page.locator('#notice').waitFor({ timeout: 10_000 })
      expect(await page.locator('#notice').innerText()).toContain(`“${mobile}”`)
      expect(await page.locator('#screen').count()).toBe(0)
    } finally {
      await Bun.sleep(100) // Vite's watcher drops a second change to a file within 50 ms
      await writeFile(join(root, 'src/Note.stories.js'), STORIES('Typical'))
    }
    await page.locator('#notice').waitFor({ state: 'hidden', timeout: 10_000 })
    await ready(page)
    expect(await heading(page)).toBe('Lunch')

    // A page that loaded while its story was away, as when another branch is checked out and left again at once
    const gone = { status: 404, contentType: 'text/html', body: '<h1>Gone</h1>' }
    await page.route(/__melzin\/frame\?file=src\/Note/, (route) => route.fulfill(gone), { times: 1 })
    await shown(page).locator('body').evaluate(() => location.reload())
    await eventually(async () => expect(await heading(page)).toBe('Gone'))
    await writeFile(join(root, 'notes.txt'), 'A note\n')
    await eventually(async () => expect(await heading(page)).toBe('Lunch'), 10_000)
    await close(page)
  })
})

// The panel and the use mode on the canvas, in a real browser: the panel shows the selected design's
// story's args and what happens in its frame, an edit changes every frame of the story, and the
// design in use takes clicks and keys until Escape or a click outside it, while the wheel still moves
// the canvas over it. canvas-panel.test.ts has the core's side, and arg-controls.test.ts the args' controls.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { Browser, FrameLocator, Page } from 'playwright-core'
import type { Board } from '../src/canvas/core/types.ts'
import { BOARD_PATH } from '../src/canvas/paths.ts'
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
<div class="scroller" style="height: 80px; overflow: auto"><p style="height: 600px; margin: 0">Tall</p></div>
<button onclick={() => document.querySelector('dialog').showModal()}>Open the dialog</button>
<dialog><p>Open</p></dialog>
`

const PROJECT = {
  // Two frames of one story: an edit changes both
  'melzin.config.js': 'export default { sizes: { tablet: false } }\n',
  'src/Note.svelte': NOTE,
  'src/Note.stories.js': ["import Note from './Note.svelte'", "export default { component: Note, args: { title: 'Lunch', note: '' } }", 'export const Typical = {}', ''].join('\n'),
}

/** A window wide enough for the panel to show at first, in which the canvas fits both frames with their pages. */
const VIEWPORT = { width: 1600, height: 1000 }

describe.skipIf(BROWSER_PATH === undefined)('the panel and the design in use', () => {
  let root: string
  let server: MelzinServer
  let browser: Browser
  let mobile: string
  let desktop: string

  beforeAll(async () => {
    root = await makeProject(PROJECT)
    server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    browser = await launchBrowser()
    const board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
    mobile = board.designs.find((design) => design.size === 'mobile')!.id
    desktop = board.designs.find((design) => design.size === 'desktop')!.id
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  /** The canvas in a new window, which fits both frames, once their stories are ready; with a design selected, if one is named. */
  async function openCanvas(selected?: string): Promise<Page> {
    const page = await (await browser.newContext({ viewport: VIEWPORT })).newPage()
    await page.goto(server.url)
    await page.waitForFunction(() => {
      const frames = [...document.querySelectorAll('.frame')]
      return frames.length === 2 && frames.every((frame) => frame.querySelector('iframe')?.contentDocument?.documentElement?.dataset.melzinStatus === 'ready')
    })
    if (selected !== undefined) await selectDesign(page, selected)
    return page
  }

  const close = (page: Page) => page.context().close()
  const frameBox = async (page: Page, id: string) => (await page.locator(`.frame[data-id="${id}"]`).boundingBox())!
  /** A click on a design, which selects it, or stops the use of another. */
  async function clickOn(page: Page, id: string): Promise<void> {
    const box = await frameBox(page, id)
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }

  const frameOf = (page: Page, id: string): FrameLocator => page.frameLocator(`.frame[data-id="${id}"] iframe`)
  const live = (page: Page) => page.locator('.frame.is-live').count()
  const focus = (page: Page) => page.evaluate(() => (document.activeElement === null ? null : `${document.activeElement.tagName.toLowerCase()}#${document.activeElement.id}`))
  const selected = (page: Page) => page.locator('#list .item[aria-current="true"]').innerText()
  const transform = (page: Page) => page.locator('#world').evaluate((world) => world.style.transform)

  test("shows the design selected, its story's args, and what happens in its frame while it's in use", async () => {
    const page = await openCanvas(mobile)
    const panel = page.locator('#panel')
    await panel.getByRole('heading', { name: 'Typical', exact: true }).waitFor()
    expect(await panel.innerText()).toContain('src/Note.stories.js:Typical')
    expect(await panel.innerText()).toContain('mobile')
    await eventually(async () => expect(await panel.getByLabel('title', { exact: true }).inputValue()).toBe('Lunch'))
    expect(await panel.getByText('Nothing yet.').count()).toBe(1)

    // U: its page takes clicks and keys, and has the focus
    await page.keyboard.press('u')
    await eventually(async () => expect(await live(page)).toBe(1))
    expect(await panel.getByRole('button', { name: 'Use', exact: true }).getAttribute('aria-pressed')).toBe('true')
    await eventually(async () => expect(await focus(page)).toBe('iframe#'))
    const note = frameOf(page, mobile).getByLabel('Note')
    await note.click()
    await page.keyboard.type('Hi')
    expect(await note.inputValue()).toBe('Hi')
    // The view set its bound prop: the panel says the args as they are
    await eventually(async () => expect(await panel.getByLabel('note', { exact: true }).inputValue()).toBe('Hi'))
    await frameOf(page, mobile).getByRole('button', { name: 'Send' }).click()
    await frameOf(page, mobile).getByRole('link', { name: 'Elsewhere' }).click()
    const log = panel.getByRole('log')
    await eventually(async () => expect(await log.innerText()).toContain('onsend({ note: "Hi" })'))
    expect(await log.innerText()).toMatch(/Link\s+\/elsewhere\s+“Elsewhere”/)
    expect(await frameOf(page, mobile).locator('h1').innerText()).toBe('Lunch') // the link went nowhere
    // The canvas's keys are the page's meanwhile: R typed in its field doesn't load the pages again
    await frameOf(page, mobile).locator('html').evaluate(() => Object.assign(window, { marker: true }))
    await note.click()
    await page.keyboard.type('r')
    expect(await note.inputValue()).toBe('Hir')
    await page.waitForTimeout(500)
    expect(await frameOf(page, mobile).locator('html').evaluate(() => 'marker' in window)).toBe(true)

    // Escape: the keyboard is the canvas's again, and the design stays selected; its page's own focus stays in its field
    await page.keyboard.press('Escape')
    await eventually(async () => expect(await live(page)).toBe(0))
    await eventually(async () => expect(await focus(page)).toBe('main#viewport'))
    expect(await frameOf(page, mobile).locator('html').evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Note')
    expect(await panel.getByRole('button', { name: 'Use', exact: true }).getAttribute('aria-pressed')).toBe('false')
    expect(await selected(page)).toContain('Typical · mobile')

    // The panel's Use, pressed, uses it; pressed again, stops
    await panel.getByRole('button', { name: 'Use', exact: true }).click()
    await eventually(async () => expect(await live(page)).toBe(1))
    await panel.getByRole('button', { name: 'Use', exact: true }).click()
    await eventually(async () => expect(await live(page)).toBe(0))
    await close(page)
  })

  test("an edit changes every frame of the story, until it's put back; what isn't JSON says why and changes nothing", async () => {
    const page = await openCanvas(mobile)
    const panel = page.locator('#panel')
    const title = panel.getByLabel('title', { exact: true })
    const putBack = panel.getByRole('button', { name: 'Put title back as the story sets it' })
    const headings = () => Promise.all([mobile, desktop].map((id) => frameOf(page, id).locator('h1').innerText()))
    await panel.getByRole('button', { name: 'JSON' }).click()
    await eventually(async () => expect(await title.inputValue()).toBe('"Lunch"'))
    await title.fill('"Tea"')
    await eventually(async () => expect(await headings()).toEqual(['Tea', 'Tea']))
    expect(await page.locator('.frame iframe[data-args]').count()).toBe(2)
    await eventually(async () => expect(await putBack.count()).toBe(1))

    // Not JSON: the frames keep the last that was
    await title.fill('"Tea')
    await panel.getByText(/^Not JSON:/).waitFor()
    expect(await title.getAttribute('aria-invalid')).toBe('true')
    await page.waitForTimeout(300)
    expect(await headings()).toEqual(['Tea', 'Tea'])

    // Put back as the story sets it, by itself or with every one
    await putBack.click()
    await eventually(async () => expect(await headings()).toEqual(['Lunch', 'Lunch']))
    expect(await page.locator('.frame iframe[data-args]').count()).toBe(0)
    await eventually(async () => expect(await title.inputValue()).toBe('"Lunch"'))
    expect(await panel.getByText(/^Not JSON:/).count()).toBe(0)
    expect(await putBack.count()).toBe(0)
    await title.fill('"Tea"')
    await title.fill('Tea')
    await panel.getByText(/^Not JSON:/).waitFor()
    await panel.getByRole('button', { name: 'Reset', exact: true }).click()
    await eventually(async () => expect(await title.inputValue()).toBe('"Lunch"'))
    expect(await panel.getByText(/^Not JSON:/).count()).toBe(0)

    // The story's other frame, selected, has the edit too, and says so, in its control as in JSON. Left, a field has its arg as its frame writes it
    await title.fill('  "Soup"')
    await eventually(async () => expect(await headings()).toEqual(['Soup', 'Soup']))
    expect(await title.inputValue()).toBe('  "Soup"')
    await title.blur()
    expect(await title.inputValue()).toBe('"Soup"')
    await clickOn(page, desktop)
    await eventually(async () => expect(await selected(page)).toContain('Typical · desktop'))
    await eventually(async () => expect(await title.inputValue()).toBe('"Soup"'))
    await panel.getByRole('button', { name: 'JSON' }).click()
    expect(await title.inputValue()).toBe('Soup')
    expect(await putBack.count()).toBe(1)

    // R loads every page again: each renders its story with the edits
    const marked = () => Promise.all([mobile, desktop].map((id) => frameOf(page, id).locator('html').evaluate(() => 'marker' in window)))
    for (const id of [mobile, desktop]) await frameOf(page, id).locator('html').evaluate(() => Object.assign(window, { marker: true }))
    await page.locator('#viewport').focus()
    await page.keyboard.press('r')
    await eventually(async () => expect(await marked()).toEqual([false, false]))
    await eventually(async () => expect(await headings()).toEqual(['Soup', 'Soup']))

    // A frame whose page loads after an edit renders the story with it: the desktop one, hidden and shown again
    const desktopPage = page.locator(`.frame[data-id="${desktop}"] iframe`)
    await clickOn(page, mobile)
    await page.locator('#sizes').click()
    await page.locator('#sizes-menu input[value="desktop"]').uncheck()
    await eventually(async () => expect(await desktopPage.count()).toBe(0))
    await page.keyboard.press('Escape')
    await title.fill('Stew')
    await eventually(async () => expect(await frameOf(page, mobile).locator('h1').innerText()).toBe('Stew'))
    await page.locator('#sizes').click()
    await page.locator('#sizes-menu input[value="desktop"]').check()
    await page.keyboard.press('Escape')
    await eventually(async () => expect(await frameOf(page, desktop).locator('html').getAttribute('data-melzin-status')).toBe('ready'))
    expect(await headings()).toEqual(['Stew', 'Stew'])
    await close(page)
  })

  test('the wheel over the design in use scrolls what scrolls in it, else moves the canvas; a click outside stops the use', async () => {
    const page = await openCanvas(mobile)
    await page.keyboard.press('u')
    await eventually(async () => expect(await live(page)).toBe(1))
    const frame = frameOf(page, mobile)

    // Over its scroller, the scroller scrolls, and the canvas stays
    const before = await transform(page)
    const scroller = (await frame.locator('.scroller').boundingBox())!
    await page.mouse.move(scroller.x + scroller.width / 2, scroller.y + scroller.height / 2)
    await page.mouse.wheel(0, 100)
    await eventually(async () => expect(await frame.locator('.scroller').evaluate((element) => element.scrollTop)).toBeGreaterThan(0))
    await page.waitForTimeout(300)
    expect(await transform(page)).toBe(before)

    // Elsewhere on it, the canvas moves, and Ctrl + the wheel zooms it
    const heading = (await frame.locator('h1').boundingBox())!
    await page.mouse.move(heading.x + 5, heading.y + 5)
    await page.mouse.wheel(0, 100)
    await eventually(async () => expect(await transform(page)).not.toBe(before))
    const zoom = await page.locator('#zoom').inputValue()
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, -60)
    await page.keyboard.up('Control')
    await eventually(async () => expect(await page.locator('#zoom').inputValue()).not.toBe(zoom))
    expect(await live(page)).toBe(1)

    // A click on the canvas outside it, right of it, where no design is, stops the use; it stays selected
    const box = await frameBox(page, mobile)
    await page.mouse.click(box.x + box.width + 40, box.y + 10)
    await eventually(async () => expect(await live(page)).toBe(0))
    expect(await selected(page)).toContain('Typical · mobile')
    await close(page)
  })

  test("Escape closes what the page has open first, then stops the use; the buttons over a design use it too", async () => {
    const page = await openCanvas()
    // Over the design, its buttons: Use selects it and uses it
    const box = await frameBox(page, mobile)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.locator('#use-design').click()
    await eventually(async () => expect(await live(page)).toBe(1))
    expect(await page.locator('#use-design').getAttribute('aria-pressed')).toBe('true')
    expect(await selected(page)).toContain('Typical · mobile')

    await frameOf(page, mobile).getByRole('button', { name: 'Open the dialog' }).click()
    const dialog = frameOf(page, mobile).locator('dialog')
    await eventually(async () => expect(await dialog.evaluate((element: HTMLDialogElement) => element.open)).toBe(true))
    await page.keyboard.press('Escape')
    await eventually(async () => expect(await dialog.evaluate((element: HTMLDialogElement) => element.open)).toBe(false))
    await page.waitForTimeout(300)
    expect(await live(page)).toBe(1)

    // Its page loads again in its frame, as after a save Vite can't show in place: it's still in use once it shows, and heard
    const html = frameOf(page, mobile).locator('html')
    await html.evaluate(() => Object.assign(window, { marker: true }))
    await html.evaluate(() => location.reload()).catch(() => {})
    await eventually(async () => expect(await html.evaluate(() => !('marker' in window) && document.documentElement.dataset.melzinStatus)).toBe('ready'))
    await eventually(async () => expect(await live(page)).toBe(1))
    await frameOf(page, mobile).getByLabel('Note').click()
    await page.keyboard.press('Escape')
    await eventually(async () => expect(await live(page)).toBe(0))
    await close(page)
  })

  test('with no design selected it shows none, and the next one selected shows in it', async () => {
    const page = await openCanvas(mobile)
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    const panel = page.locator('#panel')
    await panel.getByRole('heading', { name: 'Typical', exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await panel.getByRole('heading', { name: 'No design selected' }).waitFor()
    expect(await panel.getByRole('log').count()).toBe(0)
    await clickOn(page, desktop)
    await panel.getByLabel('title', { exact: true }).waitFor()
    expect(await panel.innerText()).toContain('desktop')
    // Its events too: the log is another one
    await page.keyboard.press('u')
    await eventually(async () => expect(await live(page)).toBe(1))
    await frameOf(page, desktop).getByRole('button', { name: 'Send' }).click()
    await eventually(async () => expect(await panel.getByRole('log').innerText()).toContain('onsend({ note: "" })'))
    expect(errors).toEqual([])
    await close(page)
  })

  test('the log marks where the page loaded again, and Clear empties it; P shows or hides the panel, as on the next visit', async () => {
    const page = await openCanvas(mobile)
    const panel = page.locator('#panel')
    await page.keyboard.press('u')
    await eventually(async () => expect(await live(page)).toBe(1))
    await frameOf(page, mobile).getByRole('button', { name: 'Send' }).click()
    await page.keyboard.press('Escape')
    await eventually(async () => expect(await live(page)).toBe(0))

    // R loads every page again: the log goes on, marked
    await page.keyboard.press('r')
    const log = panel.getByRole('log')
    await eventually(async () => expect(await log.innerText()).toMatch(/onsend\(\{ note: "" \}\)[\s\S]*Loaded again · \d\d:\d\d:\d\d/))
    await panel.getByRole('button', { name: 'Clear' }).click()
    await panel.getByText('Nothing yet.').waitFor()

    await page.keyboard.press('p')
    await panel.waitFor({ state: 'detached' })
    expect(await page.locator('#toggle-panel').getAttribute('aria-pressed')).toBe('false')
    await page.reload()
    await page.locator('.frame').first().waitFor()
    await page.waitForTimeout(500)
    expect(await page.locator('#panel').count()).toBe(0)
    await page.keyboard.press('p')
    await page.locator('#panel').waitFor()
    expect(await page.locator('#toggle-panel').getAttribute('aria-pressed')).toBe('true')
    await close(page)
  })
})

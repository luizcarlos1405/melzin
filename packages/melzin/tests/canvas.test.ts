// The canvas in a browser: htmlboard's designs and the stories, each in its frame, laid out and named
// as the core says, measured as their pages build, and moved with the wheel.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { Browser, Page } from 'playwright-core'
import { SETTLE_MS } from '../src/canvas/core/state.ts'
import type { MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, launchBrowser, serve } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

/** Each frame's design name and its box on the canvas, as the stage placed it. */
function frames(page: Page): Promise<{ name: string; left: number; top: number; width: number; height: number }[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.frame')].map((frame) => ({
      name: frame.querySelector('iframe')?.title ?? '',
      left: Number.parseFloat(frame.style.left),
      top: Number.parseFloat(frame.style.top),
      width: Number.parseFloat(frame.style.width),
      height: Number.parseFloat(frame.style.height),
    })),
  )
}

/** Opens the canvas, which fits every design, and waits until every page in it has loaded. */
async function openCanvas(page: Page, server: MelzinServer): Promise<void> {
  await page.goto(server.url)
  await page.waitForFunction(() => {
    const frames = [...document.querySelectorAll('.frame')]
    return frames.length > 0 && frames.every((frame) => frame.querySelector('iframe')?.contentDocument?.readyState === 'complete')
  })
}

describe.skipIf(BROWSER_PATH === undefined)('the canvas', () => {
  let browser: Browser
  let page: Page

  beforeAll(async () => {
    browser = await launchBrowser()
    page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  }, HOOK_TIMEOUT)
  afterAll(() => browser?.close(), HOOK_TIMEOUT)

  describe("htmlboard's designs", () => {
    let server: MelzinServer
    beforeAll(async () => {
      server = await serve('html')
    }, HOOK_TIMEOUT)
    afterAll(() => server?.close(), HOOK_TIMEOUT)

    test("shows every design in a frame, as htmlboard lays them out, with htmlboard's components", async () => {
      await openCanvas(page, server)
      expect(await page.title()).toBe('fixture-html · Melzin')
      const placed = await frames(page)
      expect(placed.map((frame) => frame.name)).toEqual([
        'Dashboard',
        'Customers',
        'Mobile Feed Screen',
        'Component Library Preview',
        '<app-sidebar>',
        '<app-topbar>',
        '<stat-card>',
        '<tx-item>',
      ])
      expect(placed.slice(0, 3)).toEqual([
        { name: 'Dashboard', left: 0, top: 0, width: 1280, height: 820 },
        { name: 'Customers', left: 1400, top: 0, width: 1280, height: 820 },
        { name: 'Mobile Feed Screen', left: 2800, top: 0, width: 390, height: 844 },
      ])
      expect(await page.locator('.section-title:not([hidden])').allTextContents()).toEqual(['screens', 'ui kit', 'components'])
      // components.js defined the elements: the sidebar's links are in it
      const sidebar = page.frameLocator('iframe[title="<app-sidebar>"]')
      expect(await sidebar.locator('app-sidebar a').count()).toBeGreaterThan(2)
    })

    test('a page without a height grows to fit it, once, and a component fits however short', async () => {
      await openCanvas(page, server)
      const height = async (name: string) => (await frames(page)).find((frame) => frame.name === name)!.height
      // Both measured: off the heights they start at
      await page.waitForFunction(() => {
        const height = (title: string) => {
          const frame = document.querySelector(`iframe[title="${title}"]`)?.closest<HTMLElement>('.frame')
          return frame === null || frame === undefined ? NaN : Number.parseFloat(frame.style.height)
        }
        return height('Component Library Preview') !== 800 && height('<app-topbar>') !== 100
      })
      const overview = await height('Component Library Preview')
      const topbar = await height('<app-topbar>')
      expect(overview).toBeGreaterThan(800)
      expect(topbar).toBeLessThan(200)
      // A page always a bit taller than its frame doesn't grow forever
      await page.waitForTimeout(800)
      expect(await height('Component Library Preview')).toBe(overview)
      expect(await height('<app-topbar>')).toBe(topbar)
    })

    test('the pages in frames get the probe first; a page opened on its own is as it is', async () => {
      await openCanvas(page, server)
      const first = await page
        .frameLocator('iframe[title="Dashboard"]')
        .locator('head > script')
        .first()
        .evaluate((script) => script.textContent)
      expect(first).toContain('setResourceTimingBufferSize')
      const alone = await (await fetch(new URL('/design/01-screens/01-dashboard.html', server.url))).text()
      expect(alone).not.toContain('setResourceTimingBufferSize')
      expect(alone).toContain('<title>Dashboard</title>')
      // Scripts and stylesheets as they are, not through Vite
      const script = await (await fetch(new URL('/design/components.js', server.url))).text()
      expect(script).toContain("new URL('components/', import.meta.url)")
    })

    test('the wheel moves the canvas as one layer, which settles SETTLE_MS after it stops', async () => {
      await openCanvas(page, server)
      const world = page.locator('#world')
      const before = await world.evaluate((node) => node.style.transform)
      await page.mouse.move(700, 450)
      await page.mouse.wheel(120, 80)
      await page.waitForFunction((was) => document.getElementById('world')!.style.transform !== was, before)
      expect(await world.evaluate((node) => node.classList.contains('is-moving'))).toBe(true)
      await page.waitForTimeout(SETTLE_MS + 200)
      expect(await world.evaluate((node) => node.classList.contains('is-moving'))).toBe(false)
      expect(await world.evaluate((node) => getComputedStyle(node).willChange)).toBe('auto')
    })

    test('Ctrl + the wheel zooms where the pointer is, and the toolbar says the zoom', async () => {
      await openCanvas(page, server)
      const zoom = page.locator('#zoom')
      const before = await zoom.textContent()
      await page.mouse.move(700, 450)
      await page.keyboard.down('Control')
      await page.mouse.wheel(0, -100)
      await page.keyboard.up('Control')
      await page.waitForFunction((was) => document.getElementById('zoom')!.textContent !== was, before)
      expect(Number.parseInt((await zoom.textContent())!, 10)).toBeGreaterThan(Number.parseInt(before!, 10))
    })

    test("zoomed in, only the pages on or near the screen load, and designs away aren't drawn", async () => {
      await page.goto(server.url)
      await page.evaluate(() => localStorage.setItem('melzin:fixture-html:view', JSON.stringify({ x: 0, y: 0, z: 1 })))
      await page.reload()
      await page.locator('iframe[title="Customers"]').waitFor({ state: 'attached' })
      await page.waitForTimeout(600)
      expect(await page.locator('iframe').evaluateAll((iframes) => iframes.map((iframe) => (iframe as HTMLIFrameElement).title))).toEqual(['Dashboard', 'Customers'])
      const away = await page.locator('.frame.is-away').count()
      expect(away).toBe(6)
      expect(await page.locator('.frame.is-away').first().evaluate((frame) => getComputedStyle(frame).contentVisibility)).toBe('hidden')
      await page.evaluate(() => localStorage.clear())
    })

    test('a click selects a design and shows its size; a double-click fits it', async () => {
      await openCanvas(page, server)
      await page.locator('#fit-all').click()
      await page.waitForTimeout(400)
      const box = (await page.locator('iframe[title="Dashboard"]').boundingBox())!
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      expect(await page.locator('#size').textContent()).toBe('1280 × 820')
      await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)
      await page.waitForTimeout(500)
      const fitted = (await page.locator('iframe[title="Dashboard"]').boundingBox())!
      expect(fitted.width).toBeGreaterThan(box.width)
    })
  })

  describe('stories', () => {
    let server: MelzinServer
    beforeAll(async () => {
      server = await serve('app')
    }, HOOK_TIMEOUT)
    afterAll(() => server?.close(), HOOK_TIMEOUT)

    test('every story in its frame, a section per story file, broken ones showing their errors', async () => {
      await openCanvas(page, server)
      const stories = (await (await fetch(new URL('/__melzin/index.json', server.url))).json()).stories as { name: string }[]
      expect((await frames(page)).map((frame) => frame.name)).toEqual(stories.map((story) => story.name))
      expect(await page.locator('.section-title:not([hidden])').first().textContent()).toBe('src/Broken')
      // Its frame grows to show the whole error
      const broken = page.frameLocator('iframe[title="Missing Props"]')
      await broken.locator('html[data-melzin-status="error"]').waitFor({ state: 'attached' })
      expect(await broken.locator('melzin-error pre').textContent()).toStartWith("TypeError: Cannot read properties of undefined (reading 'length')")
      await page.waitForFunction(() => {
        const iframe = document.querySelector<HTMLIFrameElement>('iframe[title="Missing Props"]')!
        const error = iframe.contentDocument!.querySelector('melzin-error')!
        return error.getBoundingClientRect().height > 100 && iframe.getBoundingClientRect().height > 0 && iframe.offsetHeight === Math.ceil(error.getBoundingClientRect().height)
      })
    })
  })
})

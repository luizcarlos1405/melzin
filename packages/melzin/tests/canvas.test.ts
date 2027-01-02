// The canvas in a browser: htmlboard's designs and the stories, each in its frame, laid out and named
// as the core says, measured as their pages build, and moved with the wheel. Zoomed out, pictures of
// them show instead, made out of sight or by the canvas, and kept for the next visit.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { chmod, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Browser, FrameLocator, Locator, Page, Request } from 'playwright-core'
import { MAX_ZOOM } from '../src/canvas/core/camera.ts'
import { hashOf } from '../src/canvas/core/links.ts'
import { PICTURE_ZOOM, designKey } from '../src/canvas/core/pictures.ts'
import { ACTIONS_SIZE, SETTLE_MS } from '../src/canvas/core/state.ts'
import type { Board, Design } from '../src/canvas/core/types.ts'
import { BOARD_PATH, DESIGN_PATH, PICTURES_PATH } from '../src/canvas/paths.ts'
import { startServer, type MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, chromium, eventually, keepHeight, launchBrowser, makeProject, serve } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

/** A window in which the canvas fits htmlboard's designs above PICTURE_ZOOM: each shows its page. */
const LARGE = { width: 2000, height: 1300 }
/** One in which it fits them below: each shows its picture. */
const SMALL = { width: 1400, height: 900 }

const VIEW_KEY = 'melzin:fixture-html:view'
/** Where the canvas keeps whether its panel shows, which takes room from the designs on a wide screen. */
const PANEL_KEY = 'melzin:fixture-html:panel'

/** Each frame's design name and its box on the canvas, as the stage placed it. */
function frames(page: Page): Promise<{ name: string; left: number; top: number; width: number; height: number }[]> {
  return page.evaluate(async (boardPath) => {
    const board = (await (await fetch(boardPath)).json()) as Board
    const names = new Map(board.designs.map((design) => [design.id, design.name]))
    return [...document.querySelectorAll<HTMLElement>('.frame')].map((frame) => ({
      name: names.get(frame.dataset.id ?? '') ?? '',
      left: Number.parseFloat(frame.style.left),
      top: Number.parseFloat(frame.style.top),
      width: Number.parseFloat(frame.style.width),
      height: Number.parseFloat(frame.style.height),
    }))
  }, BOARD_PATH)
}

/** A design's frame, by the design's name. */
async function frameOf(page: Page, server: MelzinServer, name: string): Promise<Locator> {
  const board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
  const design = board.designs.find((each) => each.name === name)
  if (design === undefined) throw new Error(`No design is named ${name}`)
  return page.locator(`.frame[data-id=${JSON.stringify(design.id)}]`)
}

/** Opens the canvas, which fits every design, and waits until every page in it has loaded. */
async function openCanvas(page: Page, server: MelzinServer): Promise<void> {
  await page.goto(server.url)
  await page.waitForFunction(() => {
    const frames = [...document.querySelectorAll('.frame')]
    return frames.length > 0 && frames.every((frame) => frame.querySelector('iframe')?.contentDocument?.readyState === 'complete')
  })
}

/** Whether every design shows its picture, and how many there are. */
const pictured = (page: Page, count: number, timeout = 20_000) =>
  page.waitForFunction(
    (count) => {
      const frames = [...document.querySelectorAll('.frame')]
      return frames.length === count && frames.every((frame) => frame.classList.contains('is-picture'))
    },
    count,
    { timeout },
  )

interface Listed {
  maker: { name: string; engine: string } | null
  pictures: Record<string, { url: string; height: number; fresh: boolean }>
  progress: { done: number; total: number }
}

// The tests' browser hides its scrollbars, so its canvases ask for pictures with none taking room
const listPictures = async (server: MelzinServer, scheme = 'light'): Promise<Listed> =>
  (await fetch(new URL(`${PICTURES_PATH}?scheme=${scheme}&scale=0.25&scrollbars=overlay`, server.url))).json() as Promise<Listed>

/** The color in the middle of a picture the server keeps, read in a page of the server's. */
const middleOf = (page: Page, url: string): Promise<number[]> =>
  page.evaluate(async (url) => {
    const bitmap = await createImageBitmap(await (await fetch(url)).blob())
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    return [...context.getImageData(bitmap.width / 2, bitmap.height / 2, 1, 1).data.slice(0, 3)]
  }, url)

describe.skipIf(BROWSER_PATH === undefined)('the canvas', () => {
  let browser: Browser
  let large: Page
  let small: Page

  beforeAll(async () => {
    browser = await launchBrowser()
    large = await browser.newPage({ viewport: LARGE })
    small = await browser.newPage({ viewport: SMALL })
  }, HOOK_TIMEOUT)
  afterAll(() => browser?.close(), HOOK_TIMEOUT)

  describe("htmlboard's designs", () => {
    let server: MelzinServer
    beforeAll(async () => {
      server = await serve('html')
    }, HOOK_TIMEOUT)
    afterAll(() => server?.close(), HOOK_TIMEOUT)

    test("shows every design in a frame, as htmlboard lays them out, with htmlboard's components", async () => {
      await openCanvas(large, server)
      expect(await large.title()).toBe('fixture-html · Melzin')
      const placed = await frames(large)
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
      expect(await large.locator('.section-title:not([hidden])').allTextContents()).toEqual(['screens', 'ui kit', 'components'])
      // components.js defined the elements: the sidebar's links are in it
      const sidebar = large.frameLocator('iframe[title="<app-sidebar>"]')
      expect(await sidebar.locator('app-sidebar a').count()).toBeGreaterThan(2)
    })

    test('a page without a height grows to fit it, once, and a component fits however short', async () => {
      await openCanvas(large, server)
      const height = async (name: string) => (await frames(large)).find((frame) => frame.name === name)!.height
      // Both measured: off the heights they start at
      await large.waitForFunction(() => {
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
      await large.waitForTimeout(800)
      expect(await height('Component Library Preview')).toBe(overview)
      expect(await height('<app-topbar>')).toBe(topbar)
    })

    test('the pages in frames get the probe first; a page opened on its own is as it is', async () => {
      await openCanvas(large, server)
      const first = await large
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
      await openCanvas(large, server)
      const world = large.locator('#world')
      const before = await world.evaluate((node) => node.style.transform)
      await large.mouse.move(700, 450)
      await large.mouse.wheel(120, 80)
      await large.waitForFunction((was) => document.getElementById('world')!.style.transform !== was, before)
      expect(await world.evaluate((node) => node.classList.contains('is-moving'))).toBe(true)
      await large.waitForTimeout(SETTLE_MS + 200)
      expect(await world.evaluate((node) => node.classList.contains('is-moving'))).toBe(false)
      expect(await world.evaluate((node) => getComputedStyle(node).willChange)).toBe('auto')
    })

    test('Ctrl + the wheel zooms where the pointer is, and the toolbar says the zoom', async () => {
      await openCanvas(large, server)
      const zoom = large.locator('#zoom')
      const before = await zoom.inputValue()
      await large.mouse.move(700, 450)
      await large.keyboard.down('Control')
      await large.mouse.wheel(0, -100)
      await large.keyboard.up('Control')
      await large.waitForFunction((was) => (document.getElementById('zoom') as HTMLInputElement).value !== was, before)
      expect(Number.parseInt(await zoom.inputValue(), 10)).toBeGreaterThan(Number.parseInt(before, 10))
    })

    test('a zoom typed in the toolbar: Enter or a click elsewhere zooms there, Escape and what isn\'t a zoom change nothing', async () => {
      await openCanvas(large, server)
      const zoom = large.locator('#zoom')
      const scale = () => large.locator('#world').evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).a)
      const zoomed = (percent: number) => large.waitForFunction((percent) => (document.getElementById('zoom') as HTMLInputElement).value === `${percent}%`, percent)
      // A click selects it all, so what's typed replaces it
      await zoom.click()
      expect(await zoom.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd, input.value.length])).toEqual([0, (await zoom.inputValue()).length, (await zoom.inputValue()).length])
      // Its 0 is the field's, not the canvas's key for actual size
      await large.keyboard.type('150')
      await large.waitForTimeout(100)
      expect(await zoom.inputValue()).toBe('150')
      // Enter zooms there, and gives the keyboard back to the canvas
      await large.keyboard.press('Enter')
      await zoomed(150)
      await large.waitForTimeout(400)
      expect(await scale()).toBeCloseTo(1.5)
      expect(await large.evaluate(() => document.activeElement === document.body)).toBe(true)
      // Escape puts it back, and the canvas stays where it was
      await zoom.click()
      await large.keyboard.type('40')
      await large.keyboard.press('Escape')
      await large.waitForTimeout(400)
      expect(await zoom.inputValue()).toBe('150%')
      expect(await scale()).toBeCloseTo(1.5)
      // What's typed stays while the canvas zooms meanwhile, as it does while it fits pages that grow
      await zoom.click()
      await large.keyboard.type('60')
      await large.mouse.move(700, 450)
      await large.keyboard.down('Control')
      await large.mouse.wheel(0, -100)
      await large.keyboard.up('Control')
      await large.waitForTimeout(300)
      expect(await scale()).toBeGreaterThan(1.5)
      expect(await zoom.inputValue()).toBe('60')
      await large.keyboard.press('Enter')
      await zoomed(60)
      // A click elsewhere ends it too, and a % typed is fine
      await zoom.click()
      await large.keyboard.type('37.5%')
      await large.locator('#viewport').click({ position: { x: 5, y: 5 } })
      await zoomed(38)
      await large.waitForTimeout(400)
      expect(await scale()).toBeCloseTo(0.375)
      // What isn't a zoom changes nothing; past the canvas's zooms, it stops at the last one
      await zoom.click()
      await large.keyboard.type('big')
      await large.keyboard.press('Enter')
      expect(await zoom.inputValue()).toBe('38%')
      await zoom.click()
      await large.keyboard.type('5000')
      await large.keyboard.press('Enter')
      await zoomed(MAX_ZOOM * 100)
    })

    test("the wheel moves the canvas over a design's buttons too, which can come under the pointer as it moves", async () => {
      await openCanvas(large, server)
      const design = (await large.locator('iframe[title="Dashboard"]').boundingBox())!
      await large.mouse.move(design.x + design.width / 2, design.y + design.height / 2)
      await large.locator('#copy-image').hover()
      const before = await large.locator('#world').evaluate((node) => node.style.transform)
      await large.mouse.wheel(0, 80)
      await large.waitForFunction((was) => document.getElementById('world')!.style.transform !== was, before, { timeout: 5000 })
    })

    test("zoomed in, only the pages on or near the screen load, and designs away aren't drawn", async () => {
      await small.goto(server.url)
      // The canvas as wide as the window less the list
      await small.evaluate(
        ({ view, panel }) => {
          localStorage.setItem(view, JSON.stringify({ x: 0, y: 0, z: 1 }))
          localStorage.setItem(panel, 'false')
        },
        { view: VIEW_KEY, panel: PANEL_KEY },
      )
      await small.reload()
      await small.locator('iframe[title="Customers"]').waitFor({ state: 'attached' })
      await small.waitForTimeout(600)
      expect(await small.locator('iframe').evaluateAll((iframes) => iframes.map((iframe) => (iframe as HTMLIFrameElement).title))).toEqual(['Dashboard', 'Customers'])
      const away = await small.locator('.frame.is-away').count()
      expect(away).toBe(6)
      expect(await small.locator('.frame.is-away').first().evaluate((frame) => getComputedStyle(frame).contentVisibility)).toBe('hidden')
      await small.evaluate(() => localStorage.clear())
    })

    test('a click selects a design and shows its size; a double-click fits it', async () => {
      await openCanvas(large, server)
      await large.locator('#fit-all').click()
      await large.waitForTimeout(400)
      const box = (await large.locator('iframe[title="Dashboard"]').boundingBox())!
      await large.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      expect(await large.locator('#size').textContent()).toBe('1280 × 820')
      await large.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)
      await large.waitForTimeout(500)
      const fitted = (await large.locator('iframe[title="Dashboard"]').boundingBox())!
      expect(fitted.width).toBeGreaterThan(box.width)
    })
  })

  describe(`below ${PICTURE_ZOOM * 100}%, pictures`, () => {
    let server: MelzinServer
    let page: Page
    beforeAll(async () => {
      server = await serve('html', { browser: { path: BROWSER_PATH!, name: 'Chromium', engine: 'chromium' } })
      page = await browser.newPage({ viewport: SMALL })
      // What the toolbar says of the pictures, each time it changes
      await page.addInitScript(() => {
        const said: string[] = ((window as unknown as { said: string[] }).said = [])
        document.addEventListener('DOMContentLoaded', () => {
          const note = document.getElementById('pictures-note')!
          new MutationObserver(() => {
            if (!note.hidden) said.push(note.textContent ?? '')
          }).observe(note, { attributes: true, childList: true, characterData: true, subtree: true })
        })
      })
    }, HOOK_TIMEOUT)
    afterAll(async () => {
      await page?.close()
      await server?.close()
    }, HOOK_TIMEOUT)

    const said = () => page.evaluate(() => (window as unknown as { said: string[] }).said)

    test('made out of sight, nearest the middle first, while no page loads; a picture sizes a design that grows', async () => {
      await page.goto(server.url)
      await pictured(page, 8)
      expect(await page.locator('iframe').count()).toBe(0)
      expect((await said()).some((note) => /^Pictures \d of 8$/.test(note))).toBe(true)
      await page.locator('#pictures-note').waitFor({ state: 'hidden' }) // all made
      // Its page measured out of sight: the overview is as tall as its page, and the canvas fits it
      const overview = (await frames(page)).find((frame) => frame.name === 'Component Library Preview')!
      expect(overview.height).toBeGreaterThan(800)
      const listed = await listPictures(server)
      expect(listed.maker).toEqual({ name: 'Chromium', engine: 'chromium' })
      expect(Object.values(listed.pictures).map((picture) => picture.fresh)).toEqual(Array(8).fill(true))
    })

    test('kept: the canvas opened again shows them at once, with none to make', async () => {
      await page.reload()
      await pictured(page, 8, 5000)
      expect(await page.locator('iframe').count()).toBe(0)
      expect(await said()).toEqual([])
      const overview = (await frames(page)).find((frame) => frame.name === 'Component Library Preview')!
      expect(overview.height).toBeGreaterThan(800)
    })

    test('zoomed in, a page takes its picture’s place once it has been drawn a moment', async () => {
      await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ x: 0, y: 0, z: 1 })), VIEW_KEY)
      await page.reload()
      const dashboard = await frameOf(page, server, 'Dashboard')
      await page.locator('iframe[title="Dashboard"]').waitFor({ state: 'attached' })
      await page.waitForFunction(
        (frame) => frame !== null && !frame.classList.contains('is-picture') && !frame.classList.contains('is-still'),
        await dashboard.elementHandle(),
      )
      // Zoomed out again, its picture at once; its page, still loaded, isn't drawn
      await page.locator('#fit-all').click()
      await page.waitForFunction((frame) => frame !== null && frame.classList.contains('is-picture') && frame.classList.contains('is-still'), await dashboard.elementHandle())
      expect(await page.locator('iframe[title="Dashboard"]').count()).toBe(1)
      await page.evaluate(() => localStorage.clear())
    })
  })

  test('without a browser out of sight, the canvas makes the pictures, and the server keeps them', async () => {
    const server = await serve('html', { browser: null })
    const page = await browser.newPage({ viewport: SMALL })
    try {
      await page.goto(server.url)
      await pictured(page, 8)
      // Made of the pages it loaded, nearest the middle first, a few at once
      expect(await page.locator('iframe').count()).toBeGreaterThan(0)
      for (let tries = 0; tries < 50 && Object.keys((await listPictures(server)).pictures).length < 8; tries++) await page.waitForTimeout(100)
      const listed = await listPictures(server)
      expect(listed.maker).toBeNull()
      expect(Object.values(listed.pictures).map((picture) => picture.fresh)).toEqual(Array(8).fill(true))
      // The next visit shows the ones kept: no page loads, not even while their images decode
      await page.reload()
      await pictured(page, 8, 5000)
      expect(await page.locator('iframe').count()).toBe(0)
    } finally {
      await page.close()
      await server.close()
    }
  })

  test("a picture the canvas makes isn't kept when its page loads again as it's drawn: it's of the page before", async () => {
    const card = (color: string, image: string) =>
      `<!doctype html>\n<html lang="en">\n<head><title>Card</title><style>body { background: ${color} }</style></head>\n<body><img src="${image}" alt=""></body>\n</html>\n`
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>\n'
    const root = await makeProject({
      'melzin.config.js': "export default { html: 'design' }\n",
      'design/card.html': card('red', 'before.svg'),
      'design/before.svg': svg,
      'design/after.svg': svg,
    })
    const server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    const page = await browser.newPage({ viewport: SMALL })
    const isFetch = (request: Request) => request.resourceType() === 'fetch'
    const [drawn, loaded] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
    try {
      await page.addInitScript(() => localStorage.setItem('melzin:project:view', JSON.stringify({ x: 0, y: 0, z: 0.2 })))
      // The drawing of the page reads its image itself
      await page.route('**/before.svg', async (route) => {
        if (isFetch(route.request())) await drawn.promise
        await route.continue()
      })
      await page.route('**/after.svg', async (route) => {
        if (!isFetch(route.request())) await loaded.promise
        await route.continue()
      })
      const drawing = page.waitForRequest((request) => request.url().endsWith('/before.svg') && isFetch(request))
      await page.goto(server.url)
      await drawing
      const loading = page.waitForRequest('**/after.svg')
      await writeFile(join(root, 'design/card.html'), card('green', 'after.svg'))
      await loading // the page saved is in its frame, but hasn't loaded
      drawn.resolve()
      await page.waitForTimeout(500)
      expect((await listPictures(server)).pictures).toEqual({})
      loaded.resolve()
      await eventually(async () => {
        const [picture] = Object.values((await listPictures(server)).pictures)
        expect(picture).toMatchObject({ fresh: true })
        const [red, green] = await middleOf(page, picture!.url)
        expect(green! > 100 && red! < 60).toBe(true)
      })
    } finally {
      drawn.resolve()
      loaded.resolve()
      await page.close()
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  test('a save of a story, whose page takes it while it stays open, has the canvas make a few pictures, the last up to date', async () => {
    const card = (color: string) => `<div style="height: 400px; background: ${color}"></div>\n`
    const root = await makeProject({
      'melzin.config.js': "export default { html: 'design', views: ['src/Card.svelte'], themes: false, sizes: { tablet: false, desktop: false } }\n",
      'src/Card.svelte': card('red'),
      'design/page.html': '<!doctype html>\n<html lang="en">\n<head><title>Page</title></head>\n<body></body>\n</html>\n',
    })
    const server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    const page = await browser.newPage({ viewport: SMALL })
    const ofDesign = async (name: string, scheme?: string) =>
      Object.entries((await listPictures(server, scheme)).pictures).find(([key]) => key.includes(name))?.[1]
    /** From when on a save makes each picture sent out of date. */
    const since: number[] = []
    page.on('request', (request) => {
      if (request.method() !== 'POST' || new URL(request.url()).pathname !== PICTURES_PATH) return
      const picture = request.postDataJSON() as { design: string; since: number }
      if (picture.design.includes('Card')) since.push(picture.since)
    })
    try {
      await page.addInitScript(() => localStorage.setItem('melzin:project:view', JSON.stringify({ x: 0, y: 0, z: 0.2 })))
      await page.goto(server.url)
      await eventually(async () => {
        for (const name of ['Card', 'page']) expect(await ofDesign(name)).toMatchObject({ fresh: true })
      })
      since.length = 0
      const saved = Date.now()
      await writeFile(join(root, 'src/Card.svelte'), card('green'))
      // No save, and nothing tells of it: its page isn't loaded again
      await chmod(join(root, 'design/page.html'), 0o600)
      await eventually(async () => expect(await ofDesign('Card')).toMatchObject({ fresh: true }))
      const [red, green] = await middleOf(page, (await ofDesign('Card'))!.url)
      expect(green! > 100 && red! < 60).toBe(true)
      expect(since.length).toBeLessThan(6)
      expect(since[0]).toBeLessThan(saved) // the page may not have had the save yet
      // Pictures of the page as it's open since before its file changed so
      await page.emulateMedia({ colorScheme: 'dark' })
      await eventually(async () => expect(await ofDesign('page', 'dark')).toMatchObject({ fresh: true }))
    } finally {
      await page.close()
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  test("a picture lays its page out with the scrollbars of the canvas's browser, so it wraps as the page does there", async () => {
    const server = await serve('scrollbars', { browser: { path: BROWSER_PATH!, name: 'Chromium', engine: 'chromium' } })
    // A browser whose scrollbars take room from the page: Chromium's own, which Playwright hides
    const classic = await launchBrowser({ ignoreDefaultArgs: ['--hide-scrollbars'] })
    try {
      /** The color in the middle of the box's picture, on a canvas zoomed out in a browser. */
      const pictureOf = async (shown: Browser) => {
        const page = await shown.newPage({ viewport: SMALL })
        try {
          await page.goto(server.url)
          await page.evaluate(() => localStorage.setItem('melzin:fixture-scrollbars:view', JSON.stringify({ x: 0, y: 0, z: 0.2 })))
          await page.reload()
          await pictured(page, 1)
          return await page.locator('.frame img').evaluate(async (image) => {
            const bitmap = await createImageBitmap(await (await fetch((image as HTMLImageElement).src)).blob())
            const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
            const context = canvas.getContext('2d')!
            context.drawImage(bitmap, 0, 0)
            return [...context.getImageData(bitmap.width / 2, bitmap.height / 2, 1, 1).data.slice(0, 3)]
          })
        } finally {
          await page.close()
        }
      }
      const isGreen = ([red, green]: number[]) => green! > 120 && red! < 60
      // The tests' browser draws none: no room taken, in the picture too
      expect(isGreen(await pictureOf(browser))).toBe(true)
      expect(isGreen(await pictureOf(classic))).toBe(false)
    } finally {
      await classic.close()
      await server.close()
    }
  })

  test("a picture holds only its page, to its edges, when the page isn't a whole number of the picture's pixels", async () => {
    const server = await serve('edges', { browser: { path: BROWSER_PATH!, name: 'Chromium', engine: 'chromium' } })
    const page = await browser.newPage({ viewport: SMALL })
    try {
      await page.goto(server.url)
      await page.evaluate(() => localStorage.setItem('melzin:fixture-edges:view', JSON.stringify({ x: 0, y: 0, z: 0.2 })))
      await page.reload()
      await pictured(page, 1)
      const picture = await page.locator('.frame img').evaluate(async (image) => {
        const bitmap = await createImageBitmap(await (await fetch((image as HTMLImageElement).src)).blob())
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
        const context = canvas.getContext('2d')!
        context.drawImage(bitmap, 0, 0)
        /** How light a strip of the picture is: the lightest channel of its lightest pixel. */
        const lightest = (x: number, y: number, across: number, down: number) =>
          Math.max(...context.getImageData(x, y, across, down).data.filter((_, index) => index % 4 !== 3))
        const { width, height } = bitmap
        return { width, height, right: lightest(width - 1, 0, 1, height), bottom: lightest(0, height - 1, width, 1) }
      })
      // 390 × 802 px is 97.5 × 200.5 at 0.25: shot whole, the tab's white beside the page would be a light
      // line down its right edge and along its bottom
      expect([picture.width, picture.height]).toEqual([97, 200])
      expect(picture.right).toBeLessThan(40)
      expect(picture.bottom).toBeLessThan(40)
    } finally {
      await page.close()
      await server.close()
    }
  })

  test('a picture is of the page its design has in the end: one that loads again while it is made, or goes on to another, is opened again', async () => {
    /**
     * A page 1200 px tall, red, whose frame starts at 800. A moment after it has loaded again in the same tab it's green,
     * but for one that took 8 s to. `first`: when it first loaded there, or 0.
     */
    const page = (script: string, html = '', height = 1200) =>
      `<!doctype html>\n<html lang="en"${html}>\n<head><title>Page</title><style>body { margin: 0; height: ${height}px; background: red }</style></head>\n<body><script>
const first = Number(sessionStorage.getItem(location.pathname))
if (first === 0) sessionStorage.setItem(location.pathname, Date.now())
else if (Date.now() - first < 8000) setTimeout(() => (document.body.style.background = 'green'), 100)
${script}
</script></body>\n</html>\n`
    const root = await makeProject({
      'melzin.config.js': "export default { html: 'design' }\n",
      // While it settles, as Vite has the pages load again when some files change
      'design/settling.html': page('if (first === 0) setTimeout(() => location.reload(), 100)'),
      // While it says it's building: as it never says it's done, it would be waited for 10 s
      'design/building.html': page("if (first === 0) setTimeout(() => location.reload(), 100)\nelse document.documentElement.dataset.melzinStatus = 'ready'", ' data-melzin-status="loading"'),
      // As its tab takes its size, to be shot: busy until the page that takes its place is ready, which is then what's shot.
      // No other page is as tall, as a tab that has made a picture that size doesn't take it again
      'design/shot.html': page(
        "if (first === 0) parent.addEventListener('resize', () => {\n  location.reload()\n  for (const until = performance.now() + 300; performance.now() < until; );\n}, { once: true })",
        '',
        1300,
      ),
      'design/moved.html': '<!doctype html>\n<html lang="en">\n<head><title>Moved</title><meta http-equiv="refresh" content="0; url=there.html"></head>\n<body></body>\n</html>\n',
      'design/there.html': page("document.body.style.background = 'green'"),
      'design/endless.html': page('setTimeout(() => location.reload(), 100)'),
    })
    const server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: chromium() })
    let shots = 0
    server.vite.httpServer!.on('request', ({ url }) => void (url?.startsWith(`${PICTURES_PATH}?shoot`) && shots++))
    const reader = await browser.newPage()
    try {
      const { designs } = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
      const wanted = { scheme: 'light', scale: 0.25, scrollbars: 'overlay', designs: designs.map(designKey) }
      await fetch(new URL(`${PICTURES_PATH}/wanted`, server.url), { method: 'POST', body: JSON.stringify(wanted) })
      const { pictures } = await eventually(async () => {
        const listed = await listPictures(server)
        expect(listed.progress).toEqual({ done: 0, total: 0 }) // each one made, or given up on
        return listed
      }, 25_000)
      await reader.goto(new URL(BOARD_PATH, server.url).href)
      const shown = designs.map(async ({ id, ...design }) => {
        const picture = pictures[designKey(design)]
        if (picture === undefined) return `${id}: no picture`
        const [red, green] = await middleOf(reader, picture.url)
        return `${id}: ${picture.height} px, ${green! > 100 && red! < 60 ? 'green' : 'not green'}`
      })
      expect(await Promise.all(shown)).toEqual(designs.map(({ id }) => (id === 'endless' ? `${id}: no picture` : `${id}: ${id === 'shot' ? 1300 : 1200} px, green`)))
      // Only a page that had settled: one each of the five pictured, and that of the page that went as it was shot
      expect(shots).toBe(6)
    } finally {
      await reader.close()
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  test.each(['chromium', 'firefox'] as const)("a design that opens a dialog of the browser has its picture, as if told no, and holds up no other: %s's way", async (engine) => {
    // One more than the tabs that make pictures, each of which would stop at the first it's given
    const calls = ["confirm('Delete it?')", "alert('Welcome')", "prompt('Its name?', 'Row')", "confirm('Leave?')", "confirm('Sure?')"]
    const asking = (call: string) => `<!doctype html>\n<html lang="en">\n<head><title>Asks</title></head>\n<body><script>document.body.style.background = ${call} ? 'red' : 'green'</script></body>\n</html>\n`
    const root = await makeProject({
      'melzin.config.js': "export default { html: 'design' }\n",
      ...Object.fromEntries(calls.map((call, index) => [`design/asks-${index}.html`, asking(call)])),
      // The tests' browser, opened as Firefox is, so that its page draws the designs and no one drives it
      firefox: `#!/bin/sh\nexec '${BROWSER_PATH}' --headless=new --no-sandbox --no-first-run --user-data-dir="$4" "$5"\n`,
    })
    await chmod(join(root, 'firefox'), 0o755)
    const hidden = engine === 'chromium' ? chromium() : { path: join(root, 'firefox'), name: 'Firefox', engine }
    const server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: hidden })
    const reader = await browser.newPage()
    try {
      const { designs } = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
      const wanted = { scheme: 'light', scale: 0.25, scrollbars: 'overlay', designs: designs.map(designKey) }
      await fetch(new URL(`${PICTURES_PATH}/wanted`, server.url), { method: 'POST', body: JSON.stringify(wanted) })
      const { pictures } = await eventually(async () => {
        const listed = await listPictures(server)
        expect(listed.progress).toEqual({ done: 0, total: 0 })
        return listed
      }, 25_000)
      await reader.goto(new URL(BOARD_PATH, server.url).href)
      const isGreen = designs.map(async (design) => {
        const [red, green] = await middleOf(reader, pictures[designKey(design)]!.url)
        return green! > 100 && red! < 60
      })
      expect(await Promise.all(isGreen)).toEqual(calls.map(() => true))
    } finally {
      await reader.close()
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  test('live, a plain page that shows itself once it has loaded is as tall as its picture says from then on, however often it loads', async () => {
    const root = await makeProject({
      'melzin.config.js': "export default { html: 'design' }\n",
      // As with a class that hides the page until its fonts or its script are ready
      'design/01-pages/01-cloak.html':
        '<!doctype html>\n<html lang="en" class="cloak">\n<head><title>Cloak</title><style>body { margin: 0 } .cloak main { display: none }</style></head>\n<body><main style="height: 2000px">Shown late</main><script>setTimeout(() => document.documentElement.classList.remove("cloak"), 250)</script></body>\n</html>\n',
    })
    const server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    const page = await browser.newPage({ viewport: LARGE })
    try {
      const [design] = ((await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board).designs
      await keepHeight(server, design!, 2000, { scheme: 'light', scale: 0.25, scrollbars: 'overlay' })
      await page.goto(`${server.url}#${design!.id}`)
      await page.locator('.frame.is-picture').waitFor()
      await page.keyboard.press('0') // at 100 %, it shows its page
      const shown = page.frameLocator('.frame iframe').locator('html:not(.cloak)')
      for (const again of [false, true]) {
        if (again) await page.locator('.frame iframe').evaluate((iframe) => (iframe as HTMLIFrameElement).contentWindow!.location.reload())
        await shown.waitFor({ state: 'attached' })
        await page.waitForTimeout(500)
        expect((await frames(page)).map((frame) => frame.height)).toEqual([2000])
      }
    } finally {
      await page.close()
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  describe('stories', () => {
    let server: MelzinServer
    /** How many stories the fixture app has. */
    let stories: number
    beforeAll(async () => {
      server = await serve('app')
      stories = (await (await fetch(new URL('/__melzin/index.json', server.url))).json()).stories.length
    }, HOOK_TIMEOUT)
    afterAll(() => server?.close(), HOOK_TIMEOUT)

    /** Opens the canvas on the stories afresh, fitting them all with nothing filtered, once every frame is made. */
    async function openStories(page: Page): Promise<Board> {
      const board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
      await page.goto(server.url)
      await page.evaluate(() => {
        localStorage.clear()
        sessionStorage.clear()
      })
      // Not a reload: the address took the filters the tab had
      await page.goto(server.url)
      await page.waitForFunction((count) => document.querySelectorAll('.frame').length === count, board.designs.length)
      return board
    }

    /** Fits a design, by its name, so its page loads, and waits until its story is ready or has failed. */
    async function fitted(page: Page, name: string): Promise<FrameLocator> {
      const box = (await (await frameOf(page, server, name)).boundingBox())!
      await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)
      const frame = page.frameLocator(`iframe[title="${name}"]`)
      await frame.locator('html:is([data-melzin-status="ready"], [data-melzin-status="error"])').waitFor({ state: 'attached' })
      return frame
    }

    /**
     * Opens the canvas on a link to a design, which selects it, and waits until its frame is fitted: its page
     * is ready, and then the frame stays as tall. The link keeps it in place while the frames above it are
     * fitted too; gone to from the list, it would move with them, from under the test's pointer.
     */
    async function openOn(page: Page, design: Design): Promise<void> {
      await page.goto('about:blank')
      await page.goto(`${server.url}#${design.id}`)
      await page.waitForFunction((id) => {
        const frame = document.querySelector<HTMLElement>(`.frame[data-id="${id}"]`)
        const isReady = frame?.querySelector('iframe')?.contentDocument?.documentElement?.dataset.melzinStatus === 'ready'
        const height = isReady ? frame!.style.height : ''
        const seen = ((window as { seen?: { height: string; at: number } }).seen ??= { height: '', at: 0 })
        if (height !== seen.height) Object.assign(seen, { height, at: performance.now() })
        return height !== '' && performance.now() - seen.at > 300
      }, design.id)
    }

    test('every story at three sizes in both themes, in rows grouped by size, a section per story file', async () => {
      const board = await openStories(large)
      // One story shows only in light
      expect(board.designs.length).toBe(stories * 6 - 3)
      expect(board.sizes?.map((size) => size.name)).toEqual(['mobile', 'tablet', 'desktop'])
      expect(board.themes).toEqual(['light', 'dark'])
      expect(await large.locator('.section-title:not([hidden])').first().textContent()).toBe('src/Broken')
      // Broken's one story, a row each, top to bottom; a story as tall as it renders, a page as tall as its size
      const broken = (await frames(large)).filter((frame) => frame.name.startsWith('Missing Props'))
      expect(broken.map((frame) => `${frame.name} ${frame.width}`)).toEqual(
        ['mobile 390', 'tablet 768', 'desktop 1280'].flatMap((size) => ['light', 'dark'].map((theme) => `Missing Props · ${size.replace(' ', ` · ${theme} `)}`)),
      )
      expect(broken.every((frame, index) => index === 0 || frame.top > broken[index - 1]!.top)).toBe(true)
      const page = (await frames(large)).find((frame) => frame.name === 'As Designed · tablet · dark')!
      expect([page.width, page.height]).toEqual([768, 1024])
      // A story that skips the dark theme leaves its place empty there: the next one keeps its column
      const greetings = (await frames(large)).filter((frame) => frame.name.startsWith('From P') && frame.name.includes('· mobile ·'))
      expect(greetings.map((frame) => [frame.name, frame.left])).toEqual([
        ['From Preview · mobile · light', 0],
        ['From Preview · mobile · dark', 0],
        ['From Parameters · mobile · light', 390 + 120],
      ])
    })

    describe('as tall as they were last time', () => {
      let server: MelzinServer
      /** Each design's name and how tall it is to open: a story a bit taller than the one before, and the rest as they always are. */
      let expected: [name: string, height: number][]
      beforeAll(async () => {
        server = await serve('app')
        const board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
        expected = board.designs.map((design, index) => [design.name, design.height ?? 150 + index])
        for (const [index, design] of board.designs.entries()) if (design.height === undefined) await keepHeight(server, design, 150 + index)
      }, HOOK_TIMEOUT)
      afterAll(() => server?.close(), HOOK_TIMEOUT)

      test('they open so, before any picture or page comes, in a mode never opened too', async () => {
        for (const colorScheme of ['light', 'dark'] as const) {
          const opened = await browser.newPage({ viewport: SMALL, colorScheme })
          try {
            // The list of its pictures held back: it has only the board
            await opened.route((url) => url.pathname === PICTURES_PATH, () => {})
            await opened.goto(server.url)
            await opened.waitForFunction((count) => document.querySelectorAll('.frame').length === count, expected.length)
            expect((await frames(opened)).map((frame) => [frame.name, frame.height])).toEqual(expected)
            expect(await opened.locator('.frame.is-picture, .frame iframe').count()).toBe(0)
          } finally {
            await opened.close()
          }
        }
      })

      test("the board is still the one a canvas shows when they're another height since", async () => {
        const opened = await browser.newPage({ viewport: SMALL })
        try {
          // The canvas makes no pictures while it hears of none, so it asks for them only when it's told to
          let asked = 0
          await opened.route((url) => url.pathname === PICTURES_PATH, async (route) => {
            asked++
            await route.fulfill({ json: { maker: { name: 'Chromium', engine: 'chromium' }, pictures: {}, progress: { done: 0, total: 0 } } })
          })
          await opened.route((url) => url.pathname === `${PICTURES_PATH}/wanted`, (route) => route.fulfill({ json: { maker: true, queued: 0 } }))
          await opened.goto(server.url)
          await opened.waitForFunction((count) => document.querySelectorAll('.frame').length === count, expected.length)
          await eventually(async () => expect(asked).toBe(1))
          const board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
          await keepHeight(server, board.designs.find((design) => design.height === undefined)!, 900)
          await opened.locator('#reload').click()
          await opened.getByText('Designs reloaded').waitFor()
          await opened.waitForTimeout(300)
          expect(asked).toBe(2) // for the pictures its designs have now; a new board would ask for its own too
        } finally {
          await opened.close()
        }
      })
    })

    test("each frame in its theme from the start: on <html>, and the frame's color-scheme for light and dark", async () => {
      await openStories(large)
      for (const [theme, background] of [
        ['dark', 'rgb(28, 16, 7)'],
        ['light', 'rgb(255, 248, 235)'],
      ] as const) {
        const frame = await fitted(large, `From Preview · desktop · ${theme}`)
        expect(await frame.locator('html').getAttribute('data-theme')).toBe(theme)
        expect(await frame.locator('body').evaluate((body) => getComputedStyle(body).backgroundColor)).toBe(background)
      }
      expect(await large.locator('iframe[title="From Preview · desktop · dark"]').evaluate((iframe) => (iframe as HTMLIFrameElement).style.colorScheme)).toBe('dark')
    })

    test('a broken story shows its error in its frame, which grows to show the whole error', async () => {
      await openStories(large)
      const name = 'Missing Props · desktop · light'
      const broken = await fitted(large, name)
      await broken.locator('html[data-melzin-status="error"]').waitFor({ state: 'attached' })
      expect(await broken.locator('melzin-error pre').textContent()).toStartWith("TypeError: Cannot read properties of undefined (reading 'length')")
      await large.waitForFunction((name) => {
        const iframe = document.querySelector<HTMLIFrameElement>(`iframe[title="${name}"]`)!
        const error = iframe.contentDocument!.querySelector('melzin-error')!
        return error.getBoundingClientRect().height > 100 && iframe.getBoundingClientRect().height > 0 && iframe.offsetHeight === Math.ceil(error.getBoundingClientRect().height)
      }, name)
    })

    test('the size and theme filters, under the search, show and hide their rows, which close up, kept for the tab', async () => {
      await openStories(large)
      const out = () => large.locator('.frame.is-out').count()
      const top = async (name: string) => (await frames(large)).find((frame) => frame.name === name)!.top
      expect(await out()).toBe(0)
      // In the list, under its search, rather than in the toolbar
      expect(await large.locator('.search + .filters > .filter').evaluateAll((buttons) => buttons.map((button) => button.id))).toEqual(['sizes', 'themes'])
      expect(await large.locator('.toolbar .filter, .toolbar .menu').count()).toBe(0)
      // Dark hidden: its rows close up, and light, the last theme shown, can't be hidden
      await large.locator('#themes').click()
      // The menu opens below its button
      const button = (await large.locator('#themes').boundingBox())!
      const menu = (await large.locator('#themes-menu').boundingBox())!
      expect(menu.y).toBeGreaterThanOrEqual(button.y + button.height)
      expect(Math.abs(menu.x - button.x)).toBeLessThanOrEqual(1) // in whole px
      await large.locator('#themes-menu input[value="dark"]').uncheck()
      await large.waitForFunction((count) => document.querySelectorAll('.frame.is-out').length === count, (stories - 1) * 3)
      expect(await large.locator('#themes-menu input[value="light"]').isDisabled()).toBe(true)
      expect(await large.locator('#themes .filter-label').textContent()).toBe('Themes 1/2')
      const mobile = await top('Missing Props · mobile · light')
      expect(await top('Missing Props · tablet · light')).toBe(mobile + (await frames(large)).find((frame) => frame.name === 'Missing Props · mobile · light')!.height + 160)
      await large.keyboard.press('Escape')
      // Kept for the tab
      await large.reload()
      await large.waitForFunction((count) => document.querySelectorAll('.frame.is-out').length === count, (stories - 1) * 3)
      // Tablet hidden too, then everything shown again
      await large.locator('#sizes').click()
      expect(await large.locator('#sizes-menu .menu-item').allTextContents()).toEqual(['mobile390 × 844', 'tablet768 × 1024', 'desktop1280 × 800'])
      await large.locator('#sizes-menu input[value="tablet"]').uncheck()
      await large.waitForFunction((count) => document.querySelectorAll('.frame.is-out').length === count, (stories - 1) * 3 + stories)
      await large.locator('#sizes-menu input[value="tablet"]').check()
      await large.keyboard.press('Escape')
      await large.locator('#themes').click()
      await large.locator('#themes-menu input[value="dark"]').check()
      await large.waitForFunction(() => document.querySelectorAll('.frame.is-out').length === 0)
      expect(await large.evaluate(() => sessionStorage.getItem('melzin:fixture-app:filters'))).toBe('{"sizes":[],"themes":[]}')
    })

    test('the list beside the canvas: each story file with its designs, searched, gone to, and hidden from the canvas, kept', async () => {
      const board = await openStories(large)
      const total = board.designs.length
      const items = (count: number) => large.waitForFunction((count) => document.querySelectorAll('#list .item').length === count, count)
      const out = (count: number) => large.waitForFunction((count) => document.querySelectorAll('.frame.is-out').length === count, count)
      await items(total)
      expect(await large.locator('#title').textContent()).toBe('fixture-app')
      expect(await large.locator('#count').textContent()).toBe(String(total))
      expect(await large.locator('#list .group-name').allTextContents()).toEqual(board.sections.map((section) => section.name))
      // What the search finds is listed; on the canvas, the rest fade
      await large.locator('#search').fill('missing DARK')
      await items(3)
      expect(await large.locator('#list .item .name').allTextContents()).toEqual(['mobile', 'tablet', 'desktop'].map((size) => `Missing Props · ${size} · dark`))
      expect(await large.locator('#count').textContent()).toBe(`3 of ${total}`)
      expect(await large.locator('.frame.is-dimmed').count()).toBe(total - 3)
      // Enter goes to the first it finds, Escape clears it
      await large.locator('#search').press('Enter')
      await large.waitForFunction(() => document.querySelector('#list .item[aria-current="true"] .name')?.textContent === 'Missing Props · mobile · dark')
      expect(await large.locator('#size').textContent()).toStartWith('390 × ')
      await large.locator('#search').press('Escape')
      await items(total)
      expect(await large.locator('.frame.is-dimmed').count()).toBe(0)
      // A section's eye hides it from the canvas, for good
      const broken = large.locator('#list .group').first()
      await broken.locator('.group-head').hover()
      await broken.locator('.group-eye').click()
      await out(6)
      expect(await broken.getAttribute('class')).toContain('is-hidden')
      expect(await large.locator('#count').textContent()).toBe(`${total - 6} of ${total}`)
      await large.reload()
      await out(6)
      expect(await large.evaluate(() => localStorage.getItem('melzin:fixture-app:hidden'))).toBe(JSON.stringify([board.sections[0]!.id]))
      // A design of a hidden section, gone to from the list, shows it again
      await large.locator('#list .item', { hasText: 'Missing Props · tablet · light' }).click()
      await out(0)
      expect(await large.locator('#size').textContent()).toStartWith('768 × ')
    })

    test("the list's sections, folded, shown alone and all hidden; and the list scrolls to the design selected", async () => {
      const board = await openStories(large)
      const total = board.designs.length
      const out = (count: number) => large.waitForFunction((count) => document.querySelectorAll('.frame.is-out').length === count, count)
      const folded = (count: number) => large.waitForFunction((count) => document.querySelectorAll('#list .group.is-folded').length === count, count)
      const groups = large.locator('#list .group')
      // A section's title folds it, kept for good, and the buttons for every section fold and unfold them all
      await groups.first().locator('.group-toggle').click()
      await folded(1)
      expect(await groups.first().locator('.group-toggle').getAttribute('aria-expanded')).toBe('false')
      expect(await large.evaluate(() => localStorage.getItem('melzin:fixture-app:folded'))).toBe(JSON.stringify([board.sections[0]!.id]))
      await large.locator('#fold-all').click()
      await folded(board.sections.length)
      expect(await large.locator('#fold-all').isDisabled()).toBe(true)
      await large.locator('#unfold-all').click()
      await folded(0)
      expect(await large.locator('#unfold-all').isDisabled()).toBe(true)
      // Alt + a section's eye shows it alone on the canvas, and again shows every section
      const second = board.designs.filter((design) => design.section === board.sections[1]!.id).length
      await groups.nth(1).locator('.group-head').hover()
      await groups.nth(1).locator('.group-eye').click({ modifiers: ['Alt'] })
      await out(total - second)
      expect(await large.locator('#count').textContent()).toBe(`${second} of ${total}`)
      await groups.nth(1).locator('.group-eye').click({ modifiers: ['Alt'] })
      await out(0)
      // Every section hidden, the canvas says why it shows nothing, and its button shows them again
      await large.locator('#hide-all').click()
      await out(total)
      expect(await large.locator('#empty').isVisible()).toBe(true)
      expect(await large.locator('#empty-text').textContent()).toBe('Every section is hidden.')
      expect(await large.locator('#hide-all').isDisabled()).toBe(true)
      await large.locator('#empty-show').click()
      await out(0)
      expect(await large.locator('#empty').isVisible()).toBe(false)
      // A design selected from outside the list scrolls the list to it: to its row, or to its section's title while that's
      // folded. The list scrolls by whole pixels, so what it scrolls to can end a fraction of one past its edge.
      const shown = (selector: string) =>
        large.waitForFunction((selector) => {
          const element = document.querySelector(selector)
          const list = document.getElementById('list')!.getBoundingClientRect()
          const box = element?.getBoundingClientRect()
          return box !== undefined && box.top > list.top - 1 && box.bottom < list.bottom + 1
        }, selector)
      const last = board.designs.filter((design) => design.section === board.sections.at(-1)!.id)
      await large.evaluate((id) => (location.hash = id), last.at(-1)!.id)
      await shown('#list .item[aria-current="true"]')
      expect(await large.locator('#list').evaluate((list) => list.scrollTop)).toBeGreaterThan(0)
      await groups.last().locator('.group-toggle').click()
      await folded(1)
      await large.locator('#list').evaluate((list) => (list.scrollTop = 0))
      await large.evaluate((id) => (location.hash = id), last[0]!.id)
      await shown('#list .group.has-selection .group-toggle')
    })

    test('the list put away and shown again leaves the designs where they are, and a narrow window opens without it', async () => {
      const board = await openStories(large)
      const frame = large.locator(`.frame[data-id=${JSON.stringify(board.designs[0]!.id)}]`)
      const left = async () => (await frame.boundingBox())!.x
      // Moved by hand, so the canvas no longer fits everything again when its room changes
      const before = await large.locator('#world').evaluate((node) => node.style.transform)
      await large.mouse.move(1200, 650)
      await large.mouse.wheel(0, 120)
      await large.waitForFunction((was) => document.getElementById('world')!.style.transform !== was, before)
      await large.waitForTimeout(SETTLE_MS + 200)
      const at = await left()
      await large.keyboard.press('\\')
      await large.waitForSelector('#app.is-collapsed')
      expect(await left()).toBeCloseTo(at, 0)
      await large.keyboard.press('\\')
      await large.waitForSelector('#app:not(.is-collapsed)')
      expect(await left()).toBeCloseTo(at, 0)
      // A phone's window: the canvas takes the whole width from the start
      const narrow = await browser.newPage({ viewport: { width: 600, height: 800 } })
      try {
        await narrow.goto(server.url)
        await narrow.waitForFunction((count) => document.querySelectorAll('.frame').length === count, board.designs.length)
        expect(await narrow.locator('#app').getAttribute('class')).toContain('is-collapsed')
        expect((await narrow.locator('#viewport').boundingBox())!.width).toBe(600)
        const world = await narrow.evaluate(() => {
          const boxes = [...document.querySelectorAll('.frame')].map((each) => each.getBoundingClientRect())
          return { left: Math.min(...boxes.map((box) => box.left)), right: Math.max(...boxes.map((box) => box.right)) }
        })
        // Fitted to the whole width, in the middle
        expect(world.left + world.right).toBeCloseTo(600, -1)
      } finally {
        await narrow.close()
      }
    })

    test("the list and the toolbar show before the designs come, and the canvas says when they can't", async () => {
      await large.route(`**${BOARD_PATH}`, (route) => route.fulfill({ status: 503 }))
      try {
        await large.goto(server.url)
        await large.locator('#notice').waitFor()
        expect(await large.locator('#notice').textContent()).toBe(`The designs couldn't load: ${BOARD_PATH} answered 503. Is Melzin still running?`)
        expect(await large.locator('#title').textContent()).toBe('Designs')
        expect(await large.locator('#count').textContent()).toBe('')
        expect(await large.locator('#zoom').inputValue()).toBe('100%')
      } finally {
        await large.unroute(`**${BOARD_PATH}`)
      }
    })

    test('the address links to what the canvas shows: the design selected, and the sizes and themes shown', async () => {
      const board = await openStories(large)
      const idOf = (name: string) => board.designs.find((design) => design.name === name)!.id
      const selected = (name: string) => large.waitForFunction((name) => document.querySelector('#list .item[aria-current="true"] .name')?.textContent === name, name)
      const address = () => large.evaluate(() => location.search + location.hash)
      // Opened on a link: its design selected and fitted, with the sizes and themes it says
      await large.goto(`${server.url}?sizes=tablet&themes=dark#${idOf('Missing Props · tablet · dark')}`)
      await selected('Missing Props · tablet · dark')
      await large.waitForFunction((count) => document.querySelectorAll('.frame:not(.is-out)').length === count, stories - 1)
      const box = (await large.locator('iframe[title="Missing Props · tablet · dark"]').boundingBox())!
      const viewport = (await large.locator('#viewport').boundingBox())!
      expect(box.x).toBeGreaterThan(viewport.x)
      expect(box.x + box.width).toBeLessThan(viewport.x + viewport.width)
      expect(box.width).toBeGreaterThan(viewport.width / 3)
      expect(await address()).toBe(`?sizes=tablet&themes=dark#${idOf('Missing Props · tablet · dark')}`)
      // It follows the selection and the filters
      await large.locator('#list .item', { hasText: 'As Designed · tablet · dark' }).click()
      await selected('As Designed · tablet · dark')
      expect(await address()).toBe(`?sizes=tablet&themes=dark#${idOf('As Designed · tablet · dark')}`)
      await large.locator('#sizes').click()
      await large.locator('#sizes-menu input[value="mobile"]').check()
      await large.keyboard.press('Escape')
      expect(await address()).toBe(`?sizes=mobile,tablet&themes=dark#${idOf('As Designed · tablet · dark')}`)
      // A hash changed by hand goes to what it names: a story, by its first design shown
      const story = board.designs.find((design) => design.name === 'From Preview · mobile · dark')!
      await large.evaluate((hash) => {
        location.hash = hash
      }, story.column!)
      await selected('From Preview · mobile · dark')
      expect(await address()).toBe(`?sizes=mobile,tablet&themes=dark#${story.id}`)
    })

    test('keys: the arrows go from design to design, Enter opens one, ? lists them, and Escape lets go of one thing at a time', async () => {
      const board = await openStories(large)
      const selected = (name: string | null) =>
        large.waitForFunction((name) => (document.querySelector('#list .item[aria-current="true"] .name')?.textContent ?? null) === name, name)
      await large.keyboard.press('ArrowRight')
      await selected('Missing Props · mobile · light')
      await large.keyboard.press('ArrowDown')
      await selected('Missing Props · mobile · dark')
      await large.keyboard.press('ArrowLeft')
      await selected('Missing Props · mobile · light')
      // Enter opens it on its own, beside its panel, in this tab, as the Open link over a design does; Back comes back to it
      const design = board.designs.find((each) => each.name === 'Missing Props · mobile · light')!
      await Promise.all([large.waitForURL((url) => url.pathname === DESIGN_PATH), large.keyboard.press('Enter')])
      expect(large.url()).toBe(new URL(DESIGN_PATH + hashOf(design.id), server.url).href)
      await large.goBack()
      await selected('Missing Props · mobile · light')
      // ? lists the shortcuts; Escape closes them, then deselects
      await large.keyboard.press('?')
      expect(await large.locator('#help').isVisible()).toBe(true)
      expect(await large.locator('#help-toggle').getAttribute('aria-expanded')).toBe('true')
      await large.keyboard.press('Escape')
      expect(await large.locator('#help').isHidden()).toBe(true)
      await selected('Missing Props · mobile · light')
      await large.keyboard.press('Escape')
      await selected(null)
      // \\ hides the list, / shows it again to search
      await large.keyboard.press('\\')
      expect(await large.locator('#app').getAttribute('class')).toContain('is-collapsed')
      await large.keyboard.press('/')
      expect(await large.locator('#app').getAttribute('class')).not.toContain('is-collapsed')
      expect(await large.evaluate(() => document.activeElement?.id)).toBe('search')
      await large.keyboard.type('poll')
      await large.keyboard.press('Tab')
      await large.keyboard.press('Escape')
      expect(await large.locator('#search').inputValue()).toBe('')
      // R loads every design again
      await large.keyboard.press('r')
      await large.locator('#toast.is-on', { hasText: 'Designs reloaded' }).waitFor()
    })

    test('a design copied and saved as an image, from the buttons over it or with C and S', async () => {
      const board = await openStories(large)
      const name = 'From Preview · desktop · light'
      const design = board.designs.find((each) => each.name === name)!
      const toast = (text: string) => large.locator('#toast.is-on', { hasText: text }).waitFor()
      await large.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: server.url })
      await openOn(large, design)
      // The buttons show over the design under the pointer, at its top right corner
      const frame = (await large.locator(`iframe[title="${name}"]`).boundingBox())!
      await large.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2)
      const actions = (await large.locator('#actions').boundingBox())!
      expect(actions.x + actions.width).toBeCloseTo(frame.x + frame.width, -1)
      expect(actions.y + actions.height).toBeLessThan(frame.y)
      // Copied: a PNG of the whole page, at the screen's density
      await large.locator('#copy-image').click()
      await toast(`Copied ${name} (1280 × `)
      const copied = await large.evaluate(async () => {
        const [item] = await navigator.clipboard.read()
        const blob = await item!.getType('image/png')
        const image = await createImageBitmap(blob)
        return [blob.type, image.width, image.height]
      })
      expect(copied).toEqual(['image/png', 1280, Math.round(frame.height / (frame.width / 1280))])
      // Saved in the folder chosen, never over an image there. Here the folder is the page's private
      // one, which headless Chromium can't keep for the next save: it's chosen again.
      await large.evaluate(() => {
        const showDirectoryPicker = async () => {
          const folder = await navigator.storage.getDirectory()
          return { name: 'images', getFileHandle: (name: string, options?: FileSystemGetFileOptions) => folder.getFileHandle(name, options) }
        }
        Object.assign(window, { showDirectoryPicker })
      })
      const file = `${design.id.replaceAll(':', '-')}.png`
      await large.keyboard.press('s')
      await toast(`Saved ${file} in images`)
      await large.keyboard.press('s')
      await toast(`Saved ${file.replace('.png', '-2.png')} in images`)
      const saved = await large.evaluate(async () => {
        const folder = (await navigator.storage.getDirectory()) as unknown as { keys(): AsyncIterable<string> }
        const names: string[] = []
        for await (const each of folder.keys()) names.push(each)
        return names.sort()
      })
      expect(saved).toEqual([file, file.replace('.png', '-2.png')].sort())
      // Where a page can't write in a folder, downloaded
      await large.evaluate(() => {
        delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker
      })
      const [downloaded] = await Promise.all([large.waitForEvent('download'), large.keyboard.press('s')])
      expect(downloaded.suggestedFilename()).toBe(file)
    })

    test('the Open link over a design opens the one under the pointer on its own, beside its panel', async () => {
      const board = await openStories(large)
      const url = (name: string) => DESIGN_PATH + hashOf(board.designs.find((each) => each.name === name)!.id)
      const hover = async (name: string) => {
        const frame = (await (await frameOf(large, server, name)).boundingBox())!
        await large.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2)
        await large.waitForFunction((url) => document.querySelector('#actions:not([hidden]) #open')?.getAttribute('href') === url, url(name))
      }
      // Whatever is selected: here nothing
      await hover('From Preview · desktop · light')
      await hover('From Preview · desktop · dark')
      // Four buttons, as wide as the core leaves room for
      expect((await large.locator('#actions').boundingBox())!.width).toBe(ACTIONS_SIZE.width)
      expect(await large.locator('#actions > :is(button, a)').evaluateAll((each) => each.map((one) => one.id))).toEqual(['use-design', 'copy-image', 'save-image', 'open'])
      // In this tab: a link, which Ctrl or the middle button opens in another
      expect(await large.locator('#open').getAttribute('target')).toBeNull()
      await Promise.all([large.waitForURL((address) => address.pathname === DESIGN_PATH), large.locator('#open').click()])
      expect(large.url()).toBe(new URL(url('From Preview · desktop · dark'), server.url).href)
      await large.goBack()
      await large.waitForURL((address) => address.pathname === '/')
    })

    test('Ctrl + C copies a reference to the element picked, else the design selected, for an AI agent', async () => {
      const board = await openStories(large)
      const name = 'Very long question · mobile · light'
      const id = board.designs.find((each) => each.name === name)!.id
      const design = 'src/Poll.stories.ts:LongQuestion at mobile · light'
      const element = `h1 "What should we eat, keeping in mind tha…" in ${design} (src/Poll.svelte:19:3)`
      await large.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: server.url })

      // With nothing selected, nothing: not the design under the pointer either
      const box = (await (await frameOf(large, server, name)).boundingBox())!
      await large.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await large.evaluate(() => navigator.clipboard.writeText('before'))
      await large.keyboard.press('Control+c')
      await large.waitForTimeout(300)
      expect(await large.evaluate(() => navigator.clipboard.readText())).toBe('before')

      // Opened on a link to the design, which selects it and keeps it fitted while the pages above it load
      // and grow: a design fitted once can be pushed off the screen by them
      await large.goto('about:blank')
      await large.goto(`${server.url}#${id}`)
      await large.locator('#list .item[aria-current="true"]').waitFor()
      const frame = large.frameLocator(`iframe[title="${name}"]`)
      await frame.locator('html[data-melzin-status="ready"]').waitFor({ state: 'attached' })
      // The page's clipboard, read and written even while the test takes the API away from the canvas
      const clipboard = await large.evaluateHandle(() => navigator.clipboard)
      const copied = () => clipboard.evaluate((clipboard) => clipboard.readText())
      /** Presses Ctrl + C on a clipboard that holds something else, and waits for what it copies. */
      const copy = async (expected: string, keys = 'Control+c') => {
        await clipboard.evaluate((clipboard) => Clipboard.prototype.writeText.call(clipboard, 'before'))
        await large.keyboard.press(keys)
        await eventually(async () => expect(await copied()).toBe(expected))
      }
      /** Picks the design's title, once its page shows. */
      const pickTitle = () =>
        eventually(async () => {
          const title = (await frame.locator('h1').boundingBox())!
          await large.mouse.click(title.x + title.width / 2, title.y + title.height / 2)
          await large.locator('#picked-name').waitFor({ state: 'visible', timeout: 2000 })
        })

      // The design selected, as the commands name it
      await copy(design)
      await large.locator('#toast.is-on', { hasText: `Copied ${design}` }).waitFor()
      // The element picked in it, with where it's written
      await pickTitle()
      await copy(element)

      // Text selected on the canvas's page is the browser's to copy, as anywhere
      const title = large.locator('.section-title:not([hidden])').first()
      await title.evaluate((title) => document.getSelection()!.selectAllChildren(title))
      await copy((await title.textContent())!)
      // A click on the canvas lets go of it. ⌘ + C, on a Mac, copies the same
      await pickTitle()
      await copy(element, 'Meta+c')

      // Where the page has no Clipboard API, as over plain http, or the API refuses, the old way copies
      // it, and gives the keyboard back to the canvas
      await large.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }))
      await copy(element)
      // The field it copied from is gone (the panel's are the args')
      expect(await large.evaluate(() => [document.activeElement?.id, document.querySelectorAll('body > textarea').length])).toEqual(['viewport', 0])
      await large.evaluate(() => delete (navigator as { clipboard?: unknown }).clipboard)
      await large.evaluate(() => {
        navigator.clipboard.writeText = () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'))
      })
      await copy(element)
      await large.evaluate(() => delete (navigator.clipboard as { writeText?: unknown }).writeText)

      // In a field, Ctrl + C copies what's selected in it
      await large.locator('#search').fill('Very long')
      await large.locator('#search').selectText()
      await copy('Very long')
      await large.locator('#search').fill('')
    })

    test('the save button over a design saves it as an image', async () => {
      const board = await openStories(large)
      const name = 'From Preview · desktop · dark'
      const design = board.designs.find((each) => each.name === name)!
      await openOn(large, design)
      const frame = (await large.locator(`iframe[title="${name}"]`).boundingBox())!
      await large.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2)
      // The folder is the page's private one, as in the test before. Shift + click chooses the folder again, which
      // no test can tell from a click: headless Chromium closes the page when it reads a kept folder back.
      await large.evaluate(() => {
        const showDirectoryPicker = async () => {
          const folder = await navigator.storage.getDirectory()
          return { name: 'images', getFileHandle: (name: string, options?: FileSystemGetFileOptions) => folder.getFileHandle(name, options) }
        }
        Object.assign(window, { showDirectoryPicker })
      })
      await large.locator('#save-image').click()
      await large.locator('#toast.is-on', { hasText: `Saved ${design.id.replaceAll(':', '-')}.png in images` }).waitFor()
      await large.evaluate(() => {
        delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker
      })
    })
  })
})

// The page checks, which the inspector runs in a design's page (canvas/client/checks.ts): Playwright
// loads the layout fixture's frames as the server's pages do, at the frame's size and in its system
// mode, grown to the page's height when the design has no height of its own, adds the built inspector
// (dist/canvas/client/inspector.js) and calls its check. What needs no story (a page that shows
// nothing, custom elements, fonts, icons, the rules of contrast) is checked on pages written here.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import type { InPageProblem } from '../src/canvas/core/checks.ts'
import { INSPECTOR_GLOBAL, type Inspector } from '../src/canvas/core/inspector.ts'
import type { Design } from '../src/canvas/core/types.ts'
import { BOARD_PATH } from '../src/canvas/paths.ts'
import type { MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, launchBrowser, serve } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const INSPECTOR = join(import.meta.dir, '..', 'dist', 'canvas', 'client', 'inspector.js')
/** A story's frame starts this short, as on the canvas, and grows to its page. */
const START_HEIGHT = 100

/** Calls one of the inspector's functions in the page, awaited. */
function call<K extends keyof Inspector>(page: Page, name: K, ...args: Parameters<Inspector[K]>): Promise<Awaited<ReturnType<Inspector[K]>>> {
  return page.evaluate(
    ([global, name, args]) => (window as unknown as Record<string, Record<string, (...args: unknown[]) => unknown>>)[global]![name]!(...args),
    [INSPECTOR_GLOBAL, name, args as unknown[]] as const,
  ) as Promise<Awaited<ReturnType<Inspector[K]>>>
}

describe.skipIf(BROWSER_PATH === undefined)('the page checks', () => {
  let server: MelzinServer
  let browser: Browser
  let designs: Design[]

  beforeAll(async () => {
    ;[server, browser] = await Promise.all([serve('layout'), launchBrowser()])
    designs = ((await (await fetch(new URL(BOARD_PATH, server.url))).json()) as { designs: Design[] }).designs
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
  }, HOOK_TIMEOUT)

  /** Opens a design as the server's pages do, with the inspector in it, runs `use` on it, and closes it. */
  async function inDesign<T>(id: string, use: (page: Page, design: Design) => Promise<T>): Promise<T> {
    const design = designs.find((each) => each.id === id)
    if (design === undefined) throw new Error(`no design ${id}: ${designs.map((each) => each.id).join(', ')}`)
    const page = await browser.newPage({ viewport: { width: design.width, height: design.height ?? START_HEIGHT }, colorScheme: design.scheme ?? 'light' })
    try {
      await page.goto(new URL(design.url, server.url).href)
      await page.waitForFunction(() => ['ready', 'error'].includes(document.documentElement.getAttribute('data-melzin-status') ?? ''), null, { timeout: 20_000 })
      await page.addScriptTag({ path: INSPECTOR })
      await call(page, 'settle')
      if (design.height === undefined) {
        await page.setViewportSize({ width: design.width, height: await call(page, 'contentHeight') })
        await call(page, 'settle')
      }
      expect(await call(page, 'said')).toMatchObject({ status: 'ready' })
      return await use(page, design)
    } finally {
      await page.close()
    }
  }

  /** Runs the page checks in a design's page. */
  const check = (id: string) => inDesign(id, (page, design) => call(page, 'check', { fixedHeight: design.height !== undefined }))

  test("text that spills out of its box, and text cut off by a box that hides its overflow; not an ellipsis, a clamp or a box that scrolls", async () => {
    const found: InPageProblem[] = [
      { level: 'layout', kind: 'cut', selector: 'p.label', overflow: 'hidden', text: 'Pepperoni with extra cheese' },
      { level: 'layout', kind: 'spill', selector: '.tile', text: 'Supercalifragilisticexpialidocious' },
    ]
    expect(await check('src-spill--default:mobile:light')).toEqual(found)
    expect(await check('src-spill--default:desktop:dark')).toEqual(found)
  })

  test("content cut at the frame's right edge, at the size it doesn't fit", async () => {
    expect(await check('src-beyond--default:mobile:light')).toEqual([{ level: 'layout', kind: 'beyond', frame: 390, elements: [{ selector: '.row', right: 480 }] }])
    expect(await check('src-beyond--default:desktop:light')).toEqual([])
  })

  test('text too close in color to its background is a note, in the theme it is in, measured in sRGB', async () => {
    // The hint's oklch(0.5 0 0) is #636363 in sRGB
    expect(await check('src-faint--default:mobile:dark')).toEqual([
      { level: 'note', kind: 'contrast', ratio: 2.6, needs: 4.5, color: '#636363', background: '#222222', selector: 'p.hint', text: 'Results show after you vote' },
    ])
    expect(await check('src-faint--default:mobile:light')).toEqual([])
  })

  test('content below a frame with a height of its own is a note', async () => {
    expect(await check('src-tall--default:mobile:light')).toEqual([{ level: 'note', kind: 'below', bottom: 1200, frame: 844 }])
    expect(await check('src-tall--default:desktop:dark')).toEqual([{ level: 'note', kind: 'below', bottom: 1200, frame: 800 }])
  })

  test('a story with nothing wrong, in every frame', async () => {
    for (const id of ['src-list--default:mobile:light', 'src-list--default:mobile:dark', 'src-list--default:desktop:light', 'src-list--default:desktop:dark']) {
      expect([id, await check(id)]).toEqual([id, []])
    }
  })

  describe('on pages written here', () => {
    const ORIGIN = 'http://melzin.test'

    /** Opens a page of these files (by path; a missing one answers 404) at 390 × 600, with the inspector in it, and runs `use` on it. */
    async function inPage<T>(files: Record<string, string>, use: (page: Page) => Promise<T>): Promise<T> {
      const page = await browser.newPage({ viewport: { width: 390, height: 600 } })
      try {
        await page.route(`${ORIGIN}/**`, (route) => {
          const path = new URL(route.request().url()).pathname
          const body = files[path]
          const type = path.endsWith('.svg') ? 'image/svg+xml' : path.endsWith('.html') || path === '/' ? 'text/html' : 'application/octet-stream'
          return body === undefined ? route.fulfill({ status: 404, body: 'Not found' }) : route.fulfill({ status: 200, contentType: type, body })
        })
        await page.goto(`${ORIGIN}/`)
        await page.addScriptTag({ path: INSPECTOR })
        await call(page, 'settle')
        return await use(page)
      } finally {
        await page.close()
      }
    }

    /** Runs the page checks in a page of these files. */
    const checkPage = (files: Record<string, string>, options: { most?: number } = {}) => inPage(files, (page) => call(page, 'check', { fixedHeight: true, ...options }))

    test('a page that shows nothing, which skips the layout and contrast checks', async () => {
      expect(await checkPage({ '/': '<body><div></div><p style="visibility: hidden">Hidden</p></body>' })).toEqual([{ level: 'error', kind: 'blank' }])
      expect(await checkPage({ '/': '<body style="margin: 0"><div style="width: 40px; height: 40px; background: teal"></div></body>' })).toEqual([])
    })

    test("custom elements nothing defines, but Melzin's error box and Vite's overlay", async () => {
      const page = `<body>
        <my-widget>Hi</my-widget><my-widget>again</my-widget>
        <defined-one>Fine</defined-one>
        <melzin-error></melzin-error>
        <script>customElements.define('defined-one', class extends HTMLElement {})</script>
      </body>`
      expect(await checkPage({ '/': page })).toEqual([{ level: 'error', kind: 'element', tag: 'my-widget' }])
    })

    test("fonts that didn't load", async () => {
      const page = `<style>
          @font-face { font-family: 'Gone'; src: url(/gone.woff2) format('woff2'); }
          @font-face { font-family: 'Unused'; src: url(/unused.woff2) format('woff2'); }
          p { font-family: 'Gone', sans-serif; }
        </style>
        <p>Hello</p>`
      expect(await checkPage({ '/': page })).toEqual([{ level: 'error', kind: 'font', family: 'Gone' }])
    })

    test("icons a sprite doesn't have: in the page, and in a file; a file that isn't there is its request's to say", async () => {
      const page = `<body>
        <p>Icons</p>
        <svg style="display: none"><symbol id="here" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></symbol></svg>
        <svg width="24" height="24"><use href="#here"/></svg>
        <svg width="24" height="24"><use href="#nowhere"/></svg>
        <svg width="24" height="24"><use href="/icons.svg#star"/></svg>
        <svg width="24" height="24"><use href="/icons.svg#moon"/></svg>
        <svg width="24" height="24"><use xlink:href="/icons.svg#moon"/></svg>
        <svg width="24" height="24"><use href="/gone.svg#star"/></svg>
      </body>`
      const sprite = '<svg xmlns="http://www.w3.org/2000/svg"><symbol id="star" viewBox="0 0 24 24"><path d="M12 2l3 7h7l-6 5 2 8-6-4-6 4 2-8-6-5h7z"/></symbol></svg>'
      expect(await checkPage({ '/': page, '/icons.svg': sprite })).toEqual([
        { level: 'error', kind: 'icon', id: 'nowhere' },
        { level: 'error', kind: 'icon', path: '/icons.svg', id: 'moon', count: 2 },
      ])
    })

    test('contrast: the large-text rule, a gradient, text over a picture, and text left alone', async () => {
      // #949494 on white is 3.0: enough for large text, not for the rest
      const page = `<body style="margin: 0; background: #ffffff; font: 16px/24px sans-serif">
        <p class="small" style="color: #949494">Small and faint</p>
        <p class="large" style="color: #949494; font-size: 24px">Large and faint</p>
        <p class="bold" style="color: #949494; font-size: 19px; font-weight: 700">Bold and faint</p>
        <div style="background: linear-gradient(#ffffff, #000000)"><p class="graded" style="color: #777777">On a gradient</p></div>
        <div style="background: url(/photo.png)"><p class="photo" style="color: #ffffff">Over a photo</p></div>
        <p aria-hidden="true" style="color: #eeeeee">Hidden from readers</p>
        <button disabled style="color: #eeeeee">Disabled</button>
        <span style="position: absolute; width: 1px; height: 1px; overflow: hidden; color: #eeeeee">Read aloud only</span>
        <p style="color: transparent">Transparent</p>
      </body>`
      expect(await checkPage({ '/': page })).toEqual([
        { level: 'note', kind: 'contrast', ratio: 3, needs: 4.5, color: '#949494', background: '#ffffff', selector: 'p.small', text: 'Small and faint' },
        { level: 'note', kind: 'contrast', ratio: 4.4, needs: 4.5, color: '#777777', background: '#ffffff', selector: 'p.graded', text: 'On a gradient' },
        { level: 'note', kind: 'contrast', unmeasured: true, selector: 'p.photo', text: 'Over a photo' },
      ])
    })

    test('the boxes listed for a problem are at most `most`, and the rest are counted', async () => {
      const tiles = Array.from({ length: 7 }, (_, index) => `<div class="tile" style="width: 20px">Tile${index}withalongname</div>`).join('')
      expect(await checkPage({ '/': `<body>${tiles}</body>` }, { most: 2 })).toEqual([
        { level: 'layout', kind: 'spill', selector: '.tile:nth-child(1)', text: 'Tile0withalongname' },
        { level: 'layout', kind: 'spill', selector: '.tile:nth-child(2)', text: 'Tile1withalongname' },
        { level: 'layout', kind: 'spill', more: 5 },
      ])
    })
  })
})

// What the inspector measures in a design's page: the page checks (canvas/client/checks.ts), inspect's
// rows and shot's box. Playwright loads the layout fixture's frames as the server's pages do, at the
// frame's size and in its system mode, grown to the page's height when the design has no height of
// its own, adds the built inspector (dist/canvas/client/inspector.js) and calls it. What needs no
// story (a page that shows nothing, custom elements, fonts, icons, the rules of contrast, animations)
// is measured on pages written here.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { snippet } from '../src/canvas/client/checks.ts'
import { textOf } from '../src/canvas/client/elements.ts'
import type { InPageProblem } from '../src/canvas/core/checks.ts'
import { INSPECTOR_GLOBAL, type Inspector, type Served } from '../src/canvas/core/inspector.ts'
import type { Board, Design } from '../src/canvas/core/types.ts'
import { BOARD_PATH } from '../src/canvas/paths.ts'
import { servedOf } from '../src/routes/served.ts'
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

test('a bit of text is cut at 40 characters, never through an emoji', () => {
  const long = `${'x'.repeat(38)}🍕🍕🍕`
  expect(snippet(`  ${long}\n`)).toBe(`${'x'.repeat(38)}🍕…`)
  expect(textOf({ innerText: long } as unknown as Element)).toBe(`${'x'.repeat(38)}🍕…`)
  expect(snippet('🍕 Pizza')).toBe('🍕 Pizza')
})

describe.skipIf(BROWSER_PATH === undefined)('the page checks', () => {
  let server: MelzinServer
  let browser: Browser
  let board: Board
  let designs: Design[]

  beforeAll(async () => {
    ;[server, browser] = await Promise.all([serve('layout'), launchBrowser()])
    board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
    designs = board.designs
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

  test('content that goes past its box on purpose: a count on a bell, an open dropdown, a tooltip, a carousel, chips in a row that scrolls', async () => {
    const found: Record<string, InPageProblem[]> = {}
    for (const story of ['badge', 'dropdown', 'tooltip', 'carousel', 'chips']) {
      for (const frame of ['mobile:light', 'desktop:dark']) {
        const problems = await check(`src-meant--${story}:${frame}`)
        if (problems.length > 0) found[`${story}:${frame}`] = problems
      }
    }
    expect(found).toEqual({})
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

    test("past a box positioned absolutely or fixed, only the boxes that hide what goes past them cut it, from its containing block out", async () => {
      const page = `<body style="margin: 0; font: 16px/24px sans-serif">
        <main style="height: 100px; overflow: hidden">
          <p class="toast" style="position: fixed; top: 90px; left: 8px; margin: 0">Saved</p>
        </main>
        <div style="position: relative; height: 40px">
          <p class="tip" style="position: absolute; top: 0; left: 0; width: 40px; margin: 0">Supercalifragilistic</p>
        </div>
        <div style="position: relative">
          <div class="frame" style="overflow: hidden; height: 40px">
            <span class="flag" style="position: absolute; top: 28px; left: 0">New</span>
          </div>
        </div>
        <div class="card" style="position: relative; overflow: hidden; height: 60px">
          <ul class="menu" style="position: absolute; top: 48px; left: 0; margin: 0; padding: 0; list-style: none"><li>Newest first</li><li>Oldest first</li></ul>
        </div>
      </body>`
      // The toast is fixed to the window, and the flag placed by a box outside the frame: neither is
      // cut. The tip's word spills out of the tip, and the card cuts its menu off: the first item in
      // part, the other whole.
      expect(await checkPage({ '/': page })).toEqual([
        { level: 'layout', kind: 'cut', selector: '.card', overflow: 'hidden', text: 'Newest first', count: 2 },
        { level: 'layout', kind: 'spill', selector: 'p.tip', text: 'Supercalifragilistic' },
      ])
    })

    test('a box that scrolls shows what goes past it its way, and one that hides it cuts off what it shows in part', async () => {
      const page = `<body style="margin: 0; font: 16px/24px sans-serif">
        <main style="height: 60px; overflow-y: auto">
          <div style="height: 80px"></div>
          <div class="card" style="width: 60px">Supercalifragilistic</div>
        </main>
        <div class="peek" style="overflow: hidden; width: 300px">
          <div style="display: flex"><p style="flex: 0 0 260px; margin: 0">Pizza</p><p style="flex: 0 0 260px; margin: 0">Tacos and more</p></div>
        </div>
      </body>`
      // The card is below the main's fold, which scrolls down to it, and its word spills sideways all
      // the same. The carousel shows the start of its next slide, cut off.
      expect(await checkPage({ '/': page })).toEqual([
        { level: 'layout', kind: 'cut', selector: '.peek', overflow: 'hidden', text: 'Tacos and more' },
        { level: 'layout', kind: 'spill', selector: '.card', text: 'Supercalifragilistic' },
      ])
    })

    test('a box cuts off what it has no room for, also when none of it shows', async () => {
      const lines = '<div>Design Systems</div><div>$249.00</div><div>One-time payment</div>'
      const page = `<style>
          body { margin: 0; font: 16px/24px sans-serif }
          .card, .overlaid, .viewport { height: 48px; overflow: hidden }
          .overlaid { position: relative }
          .toolbar { display: flex; width: 210px; overflow: hidden }
          .toolbar button { flex: none; width: 100px }
        </style>
        <div class="card">${lines}</div>
        <div class="toolbar"><button>Save</button><button>Share</button><button>Delete</button></div>
        <div class="overlaid"><div style="position: absolute; inset: 0">${lines}</div></div>
        <div class="viewport"><div style="display: flex; transform: translateX(0)"><div style="flex: 0 0 100%">${lines}</div></div></div>`
      // The edge falls between two lines, or two buttons: the last one is gone. In the carousel, the
      // track moves sideways, not down to the line.
      expect(await checkPage({ '/': page })).toEqual([
        { level: 'layout', kind: 'cut', selector: '.card', overflow: 'hidden', text: 'One-time payment' },
        { level: 'layout', kind: 'cut', selector: '.toolbar', overflow: 'hidden', text: 'Delete' },
        { level: 'layout', kind: 'cut', selector: '.overlaid', overflow: 'hidden', text: 'One-time payment' },
        { level: 'layout', kind: 'cut', selector: '.viewport', overflow: 'hidden', text: 'One-time payment' },
      ])
    })

    test("text that something put outside the box that hides it: a carousel's other cards, a counter's other digits, a closed drawer", async () => {
      const cards = ['Pizza', 'Tacos', 'Sushi', 'Pasta', 'Salad'].map((card) => `<div class="item">${card}</div>`).join('')
      const page = `<style>
          body { margin: 0; font: 16px/24px sans-serif }
          .viewport { width: 270px; overflow: hidden }
          .track { display: flex }
          .item { flex: none; width: 90px }
          .digit { width: 16px; height: 24px; overflow: hidden }
          .app { position: relative; height: 120px; border: 4px solid; overflow: hidden }
          .drawer { position: absolute; top: 0; left: 100%; width: 160px }
        </style>
        <div class="viewport"><div class="track" style="transform: translateX(-90px)">${cards}</div></div>
        <div class="digit"><div style="transform: translateY(-48px)"><div>0</div><div>1</div><div>2</div><div>3</div></div></div>
        <div class="app"><p>Votes</p><nav class="drawer">Settings</nav></div>`
      // The carousel has moved by a card, so it shows cards past its track's own edge too
      expect(await checkPage({ '/': page })).toEqual([])
    })

    test("text that an endless animation shows in turn: a ticker's words, words that share a line, a long title that slides to its end; not a label that wiggles", async () => {
      const words = ['Pizza', 'Tacos', 'Sushi'].map((word) => `<div class="item">${word}</div>`).join('')
      const page = `<style>
          @keyframes pass { to { transform: translateX(-50%) } }
          @keyframes turn { 0%, 30% { translate: 0 0 } 35%, 65% { translate: 0 -24px } 70%, 100% { translate: 0 -48px } }
          @keyframes reveal { to { transform: translateX(calc(120px - 100%)) } }
          @keyframes wiggle { 50% { transform: translateX(4px) } }
          body { margin: 0; font: 16px/24px sans-serif }
          .viewport, .label { overflow: hidden }
          .track { display: flex; width: max-content }
          .track .item { flex: none; width: 185px }
          .ticker { animation: pass 20s linear infinite }
          .line { height: 24px }
          .words { animation: turn 6s infinite }
          .short, .label { width: 120px }
          .title { width: max-content; margin: 0; animation: reveal 4s infinite alternate }
          .label .title { animation: wiggle 1s infinite }
        </style>
        <div class="viewport"><div class="track ticker">${words}${words}</div></div>
        <div class="viewport"><div class="track scripted">${words}${words}</div></div>
        <div class="viewport line"><div class="words">${words}</div></div>
        <div class="viewport short"><p class="title">Pepperoni with extra cheese</p></div>
        <div class="label"><p class="title">Pepperoni with extra cheese</p></div>
        <script>document.querySelector('.scripted').animate([{ transform: 'none' }, { transform: 'translateX(-50%)' }], { duration: 20_000, iterations: Infinity })</script>`
      // At rest, the frame's edge crosses the tickers' third word
      expect(await checkPage({ '/': page })).toEqual([{ level: 'layout', kind: 'cut', selector: '.label', overflow: 'hidden', text: 'Pepperoni with extra cheese' }])
    })

    test('letters on a path: the empty space above them may go past their box, the letters may not', async () => {
      const seal = (name: string, radius: number, size: number) => `<svg class="${name}" style="display: block" width="200" viewBox="0 0 200 200">
          <path id="${name}" fill="none" d="M100 100m-${radius} 0a${radius} ${radius} 0 1 1 ${2 * radius} 0a${radius} ${radius} 0 1 1-${2 * radius} 0"/>
          <text font-size="${size}"><textPath href="#${name}" textLength="${Math.floor(2 * Math.PI * radius) - 8}">Put your event on the calendar</textPath></text>
        </svg>`
      const page = `<body style="margin: 0; font: 16px/24px sans-serif">${seal('fits', 85, 20)}${seal('tight', 96, 18)}</body>`
      expect(await checkPage({ '/': page })).toEqual([{ level: 'layout', kind: 'cut', selector: 'svg.tight', overflow: 'hidden', text: 'Put your event on the calendar' }])
    })

    test('what a closed <details> holds is hidden, and an open one is checked', async () => {
      const page = `<body style="margin: 0; background: #ffffff; font: 16px/24px sans-serif">
        <details><summary>When does voting end?</summary>On Friday.<p style="color: #eeeeee">At noon.</p><svg width="900" height="900"></svg></details>
        <div hidden="until-found">On Saturday.<p>At night.</p></div>
        <details open><summary>What is it?</summary><p class="answer" style="width: 60px">Supercalifragilistic</p></details>
      </body>`
      expect(await checkPage({ '/': page })).toEqual([{ level: 'layout', kind: 'spill', selector: 'p.answer', text: 'Supercalifragilistic' }])
    })

    test('the boxes listed for a problem are at most `most`, and the rest are counted', async () => {
      const tiles = Array.from({ length: 7 }, (_, index) => `<div class="tile" style="width: 20px">Tile${index}withalongname</div>`).join('')
      expect(await checkPage({ '/': `<body>${tiles}</body>` }, { most: 2 })).toEqual([
        { level: 'layout', kind: 'spill', selector: '.tile:nth-child(1)', text: 'Tile0withalongname' },
        { level: 'layout', kind: 'spill', selector: '.tile:nth-child(2)', text: 'Tile1withalongname' },
        { level: 'layout', kind: 'spill', more: 5 },
      ])
    })

    test("shot's box: an element with no size, and the page at rest, its animations finished or stopped and its caret hidden", async () => {
      const page = `<style>
          @keyframes spin { to { transform: rotate(360deg) } }
          @keyframes appear { from { opacity: 0 } }
          .spinner { width: 20px; height: 20px; animation: spin 1s linear infinite; }
          .card { animation: appear 60s both; }
        </style>
        <div class="spinner"></div><p class="card">Hello</p><div class="empty"></div><input value="Typed" autofocus>`
      const after = await inPage({ '/': page }, async (page) => {
        expect(await call(page, 'shootBox', { selector: '.empty' })).toEqual({ error: 'empty', matches: 1 })
        return page.evaluate(() => ({
          running: document.getAnimations().filter((animation) => animation.playState === 'running').length,
          opacity: getComputedStyle(document.querySelector('.card')!).opacity,
          caret: getComputedStyle(document.querySelector('input')!).caretColor,
        }))
      })
      expect(after).toEqual({ running: 0, opacity: '1', caret: 'rgba(0, 0, 0, 0)' })
    })

    test("inspect's outline is of the whole body: what a story portals out of its root shows, Melzin's own boxes don't", async () => {
      // A frame's root, as Melzin's frames have it (html.ts), and its error box
      const frame = (portaled: string) => `<body style="margin: 0; font: 16px/24px sans-serif">
        <div id="melzin-root"><main class="page"><h1 class="title">Settings</h1></main></div>
        ${portaled}
        <melzin-error>This story couldn't render</melzin-error>
      </body>`
      const dialog = '<div class="modal" role="dialog" aria-label="Saved"><p>Saved</p><button type="button">Close</button></div>'
      const outline = await inPage({ '/': frame(dialog) }, (page) => call(page, 'inspect', {}))
      expect(outline).toMatchObject({ kind: 'outline', more: 0 })
      expect('rows' in outline ? outline.rows.map((row) => [row.depth, row.selector]) : outline).toEqual([
        [0, 'main.page'],
        [1, 'h1.title'],
        [0, '.modal'],
        [1, 'button'],
      ])
      // With too little to outline, the first levels: the root's, and the body's beside it
      const levels = await inPage({ '/': frame('<div class="toast"><p>Saved</p></div>') }, (page) => call(page, 'inspect', {}))
      expect(levels).toMatchObject({ kind: 'levels', more: 0 })
      expect('rows' in levels ? levels.rows.map((row) => [row.depth, row.selector]) : levels).toEqual([
        [0, 'main.page'],
        [1, 'h1.title'],
        [0, '.toast'],
        [1, 'p'],
      ])
    })

    test("check and inspect leave out what the routes say isn't the page's: the class names the board's build makes up, and the server's overlays", async () => {
      const page = '<body><p class="note svelte-qweyia">Saved</p><vite-error-overlay></vite-error-overlay></body>'
      const measured = (served: Served) =>
        inPage({ '/': page }, async (page) => {
          const problems = await call(page, 'check', { fixedHeight: true, ...served })
          const inspection = await call(page, 'inspect', { selector: 'p', depth: 0, ...served })
          return { problems, selector: 'rows' in inspection ? inspection.rows[0]?.selector : inspection }
        })
      // Told nothing, the canvas knows neither Svelte's scoping class nor Vite's overlay
      expect(await measured({})).toEqual({ problems: [{ level: 'error', kind: 'element', tag: 'vite-error-overlay' }], selector: 'p.note.svelte-qweyia' })
      expect(await measured(servedOf(board))).toEqual({ problems: [], selector: 'p.note' })
    })

    test('check and inspect measure the page at rest too, where its animations end', async () => {
      const page = `<style>
          @keyframes slide { from { transform: translateX(300px) } }
          .card { width: 200px; margin: 0; font: 16px/24px sans-serif; animation: slide 60s both; }
        </style>
        <body style="margin: 0"><p class="card">Hello</p></body>`
      // Sliding in, the card starts across the frame's right edge
      expect(await checkPage({ '/': page })).toEqual([])
      expect(await inPage({ '/': page }, (page) => call(page, 'inspect', { selector: '.card' }))).toEqual({
        kind: 'element',
        selector: '.card',
        matches: 1,
        rows: [{ depth: 0, selector: 'p.card', x: 0, y: 0, width: 200, height: 24, text: 'Hello' }],
        more: 0,
      })
    })
  })

  describe("inspect's rows", () => {
    const LIST = 'src-list--default:mobile:light'

    test("the story's outline: its landmarks, headings, lists and buttons, from the story's root, each as deep as those around it", async () => {
      expect(await inDesign(LIST, (page) => call(page, 'inspect', {}))).toEqual({
        kind: 'outline',
        rows: [
          { depth: 0, selector: 'main.page', x: 0, y: 0, width: 390, height: 272, text: 'Lunch P Pizza Vote T Tacos Vote S Sushi…' },
          { depth: 1, selector: 'h1.title', x: 16, y: 16, width: 358, height: 40, text: 'Lunch' },
          { depth: 1, selector: 'ul.options', x: 16, y: 72, width: 358, height: 184, text: 'P Pizza Vote T Tacos Vote S Sushi Vote' },
          { depth: 2, selector: 'li.option:nth-child(1) button.vote', x: 298, y: 84, width: 64, height: 32, text: 'Vote' },
          { depth: 2, selector: 'li.option:nth-child(2) button.vote', x: 298, y: 148, width: 64, height: 32, text: 'Vote' },
          { depth: 2, selector: 'li.option:nth-child(3) button.vote', x: 298, y: 212, width: 64, height: 32, text: 'Vote' },
        ],
        more: 0,
      })
    })

    test('an element and what is in it, with the styles asked for, as deep as asked, and at most `most` rows', async () => {
      const [all, shallow, most] = await inDesign(LIST, (page) =>
        Promise.all([
          call(page, 'inspect', { selector: '.option', styles: ['gap', 'height'] }),
          call(page, 'inspect', { selector: '.option', depth: 0 }),
          call(page, 'inspect', { selector: 'main', most: 2 }),
        ]),
      )
      expect(all).toEqual({
        kind: 'element',
        selector: '.option',
        matches: 3,
        rows: [
          { depth: 0, selector: 'li.option:nth-child(1)', x: 16, y: 72, width: 358, height: 56, text: 'P Pizza Vote', styles: { gap: '8px', height: '56px' } },
          { depth: 1, selector: 'li.option:nth-child(1) .initial', x: 28, y: 84, width: 32, height: 32, text: 'P', styles: { gap: 'normal', height: '32px' } },
          { depth: 1, selector: 'li.option:nth-child(1) .name', x: 68, y: 88, width: 222, height: 24, text: 'Pizza', styles: { gap: 'normal', height: '24px' } },
          { depth: 1, selector: 'li.option:nth-child(1) button.vote', x: 298, y: 84, width: 64, height: 32, text: 'Vote', styles: { gap: 'normal', height: '32px' } },
        ],
        more: 0,
      })
      expect(shallow).toMatchObject({ kind: 'element', matches: 3, rows: [{ depth: 0, selector: 'li.option:nth-child(1)' }], more: 0 })
      // main, its title and list, the list's 3 options and their 9 children: 15 rows
      expect(most).toMatchObject({ kind: 'element', matches: 1, rows: [{ selector: 'main.page' }, { selector: 'h1.title' }], more: 13 })
    })

    test("a selector that matches nothing, or isn't one", async () => {
      expect(await inDesign(LIST, (page) => Promise.all([call(page, 'inspect', { selector: '.nope' }), call(page, 'inspect', { selector: 'li[' })]))).toEqual([
        { error: 'selector', matches: 0 },
        { error: 'selector', matches: 0, invalid: true },
      ])
    })

    test('a page with no outline to speak of: its first levels', async () => {
      expect(await inDesign('src-faint--default:mobile:dark', (page) => call(page, 'inspect', {}))).toMatchObject({
        kind: 'levels',
        rows: [
          { depth: 0, selector: '.card', text: 'What should we eat? Results show after …' },
          { depth: 1, selector: 'p.question', text: 'What should we eat?' },
          // What the check finds wrong with an element is on its row
          { depth: 1, selector: 'p.hint', problems: ['contrast 2.6:1, needs 4.5 (#636363 on #222222)'] },
        ],
        more: 0,
      })
    })

    test('what the check finds wrong with each element', async () => {
      const problemsOf = (inspection: Awaited<ReturnType<Inspector['inspect']>>) => ('rows' in inspection ? Object.fromEntries(inspection.rows.map((row) => [row.selector, row.problems ?? []])) : inspection)
      expect(problemsOf(await inDesign('src-spill--default:mobile:light', (page) => call(page, 'inspect', { selector: '.stack', depth: 1 })))).toEqual({
        '.stack': [],
        '.tile': ['text spills out of it'],
        'p.label': ['cuts text off (overflow: hidden)'],
        'p.ellipsis': [],
        'p.clamped': [],
        '.scroller': [],
      })
      expect(await inDesign('src-beyond--default:mobile:light', (page) => call(page, 'inspect', { selector: '.row', depth: 0 }))).toMatchObject({
        rows: [{ selector: '.row', x: 0, width: 480, problems: ['cut at the right edge: it reaches 480 (the frame is 390 px wide)'] }],
      })
    })
  })

  describe("shot's box", () => {
    test("the whole page, or the first element a selector finds, in whole px from the page's top left", async () => {
      const boxes = await inDesign('src-list--default:mobile:light', (page) =>
        Promise.all([call(page, 'shootBox', {}), call(page, 'shootBox', { selector: '.option' }), call(page, 'shootBox', { selector: '.nope' }), call(page, 'shootBox', { selector: 'li[' })]),
      )
      expect(boxes).toEqual([
        { box: { x: 0, y: 0, width: 390, height: 272 }, matches: 1 },
        { box: { x: 16, y: 72, width: 358, height: 56 }, matches: 3 },
        { error: 'selector', matches: 0 },
        { error: 'selector', matches: 0, invalid: true },
      ])
    })
  })
})

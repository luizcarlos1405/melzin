// What the inspector measures in a design's page: the page checks (canvas/client/checks.ts), inspect's
// rows and shot's box. Playwright loads the layout fixture's frames as the server's pages do, at the
// frame's size and in its system mode, a story's window as tall as its size while it builds itself,
// then fitted to its page (canvas/server/fit.ts) when the design has no height of its own, adds the
// built inspector (dist/canvas/client/inspector.js) and calls it. What needs no story (a page that
// shows nothing, custom elements, fonts, icons, the rules of contrast, animations, what's open in the
// top layer) is measured on pages written here.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { snippet } from '../src/canvas/client/checks.ts'
import { textOf } from '../src/canvas/client/elements.ts'
import type { InPageProblem } from '../src/canvas/core/checks.ts'
import { buildHeightOf, startHeightOf } from '../src/canvas/core/fit.ts'
import { INSPECTOR_GLOBAL, type Inspector, type Served } from '../src/canvas/core/inspector.ts'
import type { Board, Design } from '../src/canvas/core/types.ts'
import { BOARD_PATH } from '../src/canvas/paths.ts'
import { fitWindow } from '../src/canvas/server/fit.ts'
import { servedOf } from '../src/routes/served.ts'
import type { MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, launchBrowser, serve } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const INSPECTOR = join(import.meta.dir, '..', 'dist', 'canvas', 'client', 'inspector.js')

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
    const page = await browser.newPage({ viewport: { width: design.width, height: buildHeightOf(design) }, colorScheme: design.scheme ?? 'light' })
    try {
      await page.goto(new URL(design.url, server.url).href)
      await page.waitForFunction(() => ['ready', 'error'].includes(document.documentElement.getAttribute('data-melzin-status') ?? ''), null, { timeout: 20_000 })
      await page.addScriptTag({ path: INSPECTOR })
      await call(page, 'settle')
      if (design.height === undefined) {
        const tab = {
          call: <K extends keyof Inspector>(name: K, ...args: Parameters<Inspector[K]>) => call(page, name, ...args),
          resize: (height: number) => page.setViewportSize({ width: design.width, height }),
          settle: () => call(page, 'settle'),
        }
        await fitWindow(tab, startHeightOf(design), buildHeightOf(design), 16_384)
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

  test('content that goes past its box on purpose: a count on a bell, an open dropdown, a tooltip, a carousel, chips in a row that scrolls, a status line tucked under its title', async () => {
    const found: Record<string, InPageProblem[]> = {}
    for (const story of ['badge', 'dropdown', 'tooltip', 'carousel', 'chips', 'tucked']) {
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
    const checkPage = (files: Record<string, string>, options: { most?: number; layoutOnly?: boolean } = {}) => inPage(files, (page) => call(page, 'check', { fixedHeight: true, ...options }))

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

    test("only what's broken in its layout, when that's all that's asked for", async () => {
      const page = `<body style="margin: 0; background: #ffffff; font: 16px/24px monospace">
        <my-widget>Hi</my-widget>
        <svg width="24" height="24"><use href="#nowhere"/></svg>
        <p style="color: #cccccc">Pale</p>
        <p class="line" style="width: 4ch; white-space: nowrap">Longer than that</p>
        <div class="wide" style="width: 500px">Wide</div>
      </body>`
      const layout = [
        { level: 'layout', kind: 'beyond', frame: 390, elements: [{ selector: '.wide', right: 500 }] },
        { level: 'layout', kind: 'spill', selector: 'p.line', text: 'Longer than that' },
      ]
      const all = await checkPage({ '/': page })
      expect(all.filter(({ level }) => level === 'layout')).toEqual(layout as typeof all)
      expect(all.map(({ kind }) => kind)).toEqual(['element', 'icon', 'beyond', 'spill', 'contrast'])
      expect(await checkPage({ '/': page }, { layoutOnly: true })).toEqual(layout as typeof all)
      // A page that shows nothing says so either way
      expect(await checkPage({ '/': '<body><my-widget></my-widget></body>' }, { layoutOnly: true })).toEqual([{ level: 'error', kind: 'blank' }])
    })

    test('contrast: the large-text rule, a gradient, text over a picture, and text left alone', async () => {
      // #949494 on white is 3.0: enough for large text, not for the rest
      const page = `<body style="margin: 0; background: #ffffff; font: 16px/24px sans-serif">
        <p class="small" style="color: #949494">Small and faint</p>
        <p class="large" style="color: #949494; font-size: 24px">Large and faint</p>
        <p class="bold" style="color: #949494; font-size: 19px; font-weight: 700">Bold and faint</p>
        <div style="background: linear-gradient(#ffffff, #dddddd)"><p class="graded" style="color: #777777">On a gradient</p></div>
        <div style="background: linear-gradient(#ffffff, #000000)"><p style="color: #777777">Maybe on its dark end</p></div>
        <div style="border: 2px solid transparent; background: linear-gradient(#ffffff, #ffffff) padding-box, linear-gradient(#000000, #0000ff) border-box">
          <p style="color: #111111">In a gradient border</p>
          <p class="bordered" style="color: #999999">In a gradient border, faint</p>
        </div>
        <div style="background: url(/photo.png)"><p class="photo" style="color: #ffffff">Over a photo</p></div>
        <p aria-hidden="true" style="color: #eeeeee">Hidden from readers</p>
        <button disabled style="color: #eeeeee">Disabled</button>
        <span style="position: absolute; width: 1px; height: 1px; overflow: hidden; color: #eeeeee">Read aloud only</span>
        <p style="color: transparent">Transparent</p>
      </body>`
      expect(await checkPage({ '/': page })).toEqual([
        { level: 'note', kind: 'contrast', ratio: 2.8, needs: 4.5, color: '#999999', background: '#ffffff', selector: 'p.bordered', text: 'In a gradient border, faint' },
        { level: 'note', kind: 'contrast', ratio: 3, needs: 4.5, color: '#949494', background: '#ffffff', selector: 'p.small', text: 'Small and faint' },
        { level: 'note', kind: 'contrast', ratio: 4.4, needs: 4.5, color: '#777777', background: '#ffffff', selector: 'p.graded', text: 'On a gradient' },
        { level: 'note', kind: 'contrast', unmeasured: true, selector: 'p.photo', text: 'Over a photo' },
      ])
    })

    describe('contrast, on a page whose dark color is a layer fixed behind it, around none of its text', () => {
      /** A page: what it's about, its styles, its body, and the contrast notes it gets. */
      type Case = [about: string, css: string, body: string, ...notes: string[]]

      const onPage = (css: string, body: string) => `<!doctype html><meta charset="utf-8"><style>
          body { margin: 0; font: 16px/24px sans-serif; color: #e4e4e7 }
          p { margin: 0 }
          .page { position: fixed; inset: 0; background: #1f2937 }
          main { position: relative }
          .faint { color: #4b5563 }
          .pale { color: #cccccc }
          ${css}
        </style>
        <div class="page"></div><main>${body}</main>`
      const FAINT = 'Faint: 1.9, #4b5563 on #1f2937'
      const PALE = 'Pale: 1.6, #cccccc on #ffffff'

      /** Checks each page's contrast notes, one page after another in one tab: each is done once it has loaded. */
      async function expectNotes(...cases: Case[]): Promise<void> {
        const files = Object.fromEntries(cases.map(([, css, body], i) => [`/${i}.html`, onPage(css, body)]))
        const found = await inPage({ '/': '', ...files }, async (page) => {
          const notes: [string, string[]][] = []
          for (const [i, [about]] of cases.entries()) {
            await page.goto(`${ORIGIN}/${i}.html`)
            await page.addScriptTag({ path: INSPECTOR })
            const problems = await call(page, 'check', { fixedHeight: true, most: 20 })
            notes.push([about, problems.flatMap((each) => (each.kind === 'contrast' ? [`${each.text}: ${each.unmeasured ? 'over a picture' : `${each.ratio}, ${each.color} on ${each.background}`}`] : []))])
          }
          return notes
        })
        expect(Object.fromEntries(found)).toEqual(Object.fromEntries(cases.map(([about, , , ...notes]) => [about, notes])))
      }

      test("text outside an open modal dialog is left alone, and the text in the topmost one is measured", async () => {
        const css = 'dialog, [popover] { border: 0; background: #ffffff; color: #111111 }'
        await expectNotes(
          ['one', css, '<h1>Fine</h1><p class="faint">Faint</p><dialog id="a"><p>Fine</p><p class="pale">Pale</p></dialog><script>a.showModal()</script>', PALE],
          ['two, the second on top', css, '<dialog id="a"><p class="pale">First</p></dialog><dialog id="b"><p class="pale">Pale</p></dialog><script>a.showModal(); b.showModal()</script>', PALE],
          ['two, the first on top', css, '<dialog id="a"><p class="pale">Pale</p></dialog><dialog id="b"><p class="pale">Second</p></dialog><script>b.showModal(); a.showModal()</script>', PALE],
          ['one in another', css, '<dialog id="a" style="height: 400px"><p class="pale">First</p><dialog id="b"><p class="pale">Pale</p></dialog></dialog><script>a.showModal(); b.showModal()</script>', PALE],
          ['a popover in one', css, '<dialog id="a"><p>Fine</p><div popover id="b"><p class="pale">Pale</p></div></dialog><script>a.showModal(); b.showPopover()</script>', PALE],
          // Neither of these makes the page inert
          ["one that isn't modal", css, '<p>Fine</p><p class="faint">Faint</p><dialog open style="top: 200px"><p class="pale">Pale</p></dialog>', PALE, FAINT],
          ['a popover', css, '<p>Fine</p><p class="faint">Faint</p><div popover id="a" style="top: 200px"><p class="pale">Pale</p></div><script>a.showPopover()</script>', PALE, FAINT],
          // The page shows through these, and its color can't be read: a text is too faint only when it is on black and on white
          ['a see-through one', 'body { background: #ffffff } dialog { border: 0; background: rgb(255 255 255 / 0.1); color: #e4e4e7 }', '<dialog id="a"><p>Fine</p></dialog><script>a.showModal()</script>'],
          ['a see-through one over a dark backdrop', 'dialog { border: 0; background: none; color: #e4e4e7 } dialog::backdrop { background: rgb(0 0 0 / 0.9) }', '<dialog id="a"><p>Fine</p><p style="color: #222222">Dark</p></dialog><script>a.showModal()</script>', 'Dark: 1.3, #222222 on #000000'],
        )
      })

      test('text cut off by its box, or by the window, is measured in the part of its first line that shows', async () => {
        const css = '.cut { width: 6rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }'
        const long = 'someone.with.a.long.address@example.com'
        const cut = `${long}: 1.9, #4b5563 on #1f2937`
        await expectNotes(
          ['an ellipsis', css, `<p class="cut">${long}</p>`],
          ['an ellipsis, faint', css, `<p class="cut faint">${long}</p>`, cut],
          ['a span in the box that cuts it', css, `<p class="cut"><span>${long}</span></p><p class="cut"><span class="faint">${long}</span></p>`, cut],
          ['right to left', css, `<div dir="rtl"><p class="cut">${long}</p><p class="cut faint">${long}</p></div>`, cut],
          ['a wider box in the one that cuts it', `${css} .wide { width: 20rem; overflow: hidden }`, `<div class="cut"><p class="wide faint">${long}</p></div>`, cut],
          ['one way only', '.cut { width: 6rem; height: 2px; overflow-x: clip; white-space: nowrap }', `<p class="cut faint">${long}</p>`, cut],
          ['across the middle', 'p { height: 10px; overflow: hidden }', '<p>Fine</p><p class="faint">Faint</p>', FAINT],
          ["inside the box's borders", '.thick { width: 20px; height: 4px; border: 60px solid #ffffff; overflow: hidden; white-space: nowrap }', `<div class="thick" id="a"><p class="faint">${long}</p></div><script>a.scrollTo(100, 10)</script>`, cut],
          // Its middle is under another box where the border is, and not in the part that shows
          ["beside the box's border", '.thick { width: 60px; border-right: 90px solid #1f2937; overflow: hidden; white-space: nowrap } i { position: absolute; left: 70px; top: 0; width: 90px; height: 24px; background: #1f2937 }', `<div class="thick"><p class="faint">${long}</p></div><i></i>`, cut],
          ["the window's edge", 'p { padding-left: 340px; white-space: nowrap }', `<p>${long}</p><p class="faint">${long}</p>`, cut],
          ['a first line scrolled away', '.list { width: 100px; height: 24px; margin-top: 100px; overflow: hidden }', '<div class="list faint" id="a">First line, then the second line</div><script>a.scrollTop = 24</script>', 'First line, then the second line: 1.9, #4b5563 on #1f2937'],
          ['a box placed out of the one that cuts it', '.short { width: 6rem; height: 24px; overflow: hidden } .out { position: absolute; top: 100px; left: 150px }', '<div class="short"><span class="out">Fine</span><span class="out faint" style="top: 140px">Faint</span></div>', FAINT],
          // These cut nothing
          ['a page that does not scroll', 'body { height: 20px; overflow: hidden } p { margin-top: 40px }', '<p>Fine</p><p class="faint">Faint</p>', FAINT],
          ['an inline box', 'span { overflow: hidden; background: #111827 } b { position: relative; top: 40px }', '<span><b class="faint">Faint</b></span>', FAINT],
          ['an element with no box', 'div { overflow: hidden } .none { display: contents }', '<div class="none"><p class="faint">Faint</p></div>', FAINT],
          // Nothing left of these to see
          ['a box placed in the one that cuts it', '.short { position: relative; width: 6rem; height: 24px; overflow: hidden } .out { position: absolute; top: 100px; left: 150px }', '<div class="short"><span class="out faint">Faint</span></div>'],
          ['a closed panel', '.closed { height: 0; overflow: hidden }', '<div class="closed faint">Faint</div>'],
          ['scrolled out of a list', '.list { height: 24px; overflow: auto }', '<div class="list faint"><p>Faint</p><p style="color: #475569">Below</p></div>', FAINT],
          ['read aloud only', '.aloud { position: absolute; width: 1px; height: 1px; overflow: hidden }', '<span class="aloud faint">Faint</span>'],
        )
      })

      test('text that takes no pointer is measured on what it is painted on, and a layer that takes none counts behind text and not over it', async () => {
        const css = '.none { pointer-events: none } .layer { position: absolute; inset: 0; pointer-events: none }'
        const both = '<p class="over">Fine</p><p class="over faint">Faint</p>'
        const over = '.over { position: relative }'
        const fill = 'button { display: flex; isolation: isolate; border: 0; padding: 0; background: none; color: #ffffff } i { flex: none; width: 100%; margin-right: -100%; z-index: -1; background: #e0e7ff }'
        await expectNotes(
          ['the text', css, '<p class="none">Fine</p><p class="none faint">Faint</p>', FAINT],
          ['around the text', css, '<div class="none"><p>Fine</p><p class="faint">Faint</p></div>', FAINT],
          ['by an !important class', '.none { pointer-events: none !important; background: #ffffff; color: #111111 }', '<div class="none"><p>Fine</p><p class="pale">Pale</p></div>', PALE],
          ['a gradient around the text', `${css} .none { background: linear-gradient(#ffffff, #e4e4e7) }`, '<div class="none"><p>Light</p></div>', 'Light: 1.2, #e4e4e7 on #ffffff'],
          ['the body, and not what is in it', 'html { background: #1f2937 } body { background: #ffffff; color: #111111; pointer-events: none } body > * { pointer-events: auto } .page { display: none }', '<p>Fine</p><p class="pale">Pale</p>', PALE],
          ['the layer that draws the page', '.page { pointer-events: none }', '<p>Fine</p><p class="faint">Faint</p>', FAINT],
          ['a gradient over the text', `${css} .layer { background: linear-gradient(transparent, #000000) }`, '<p>Fine</p><p class="faint">Faint</p><div class="layer"></div>', FAINT],
          ['a faded layer behind the text', `${css} ${over} .layer { background: #ffffff; opacity: 0.05 }`, `<div class="layer"></div>${both}`, 'Faint: 1.6, #4b5563 on #2a3441'],
          ['a blended layer behind the text', `${css} ${over} .layer { background: #ffffff; mix-blend-mode: multiply }`, `<div class="layer"></div><p class="over">Fine</p>`],
          // The text may be on any part of a gradient, so it's too faint only when it is on every part
          ['a gradient behind the text', `${css} ${over} .layer { background: linear-gradient(#ffffff, #1f2937) }`, `<div class="layer"></div><p class="over">Fine</p>`],
          ['a gradient behind the text, dark all over', `${css} ${over} .layer { background: linear-gradient(#374151, #111827) }`, `<div class="layer"></div>${both}`, 'Faint: 2.3, #4b5563 on #111827'],
          // A picture there says nothing of a text that reads well without it
          ['a picture behind the text', `${css} ${over} .layer { background: url(/photo.png) }`, `<div class="layer"></div>${both}`, 'Faint: over a picture'],
          ['a picture that takes it, behind the text', '.over { position: relative } img { position: absolute; inset: 0; width: 100%; height: 100% }', '<img src="/photo.png" alt=""><p class="over">Fine</p>', 'Fine: over a picture'],
          ["a picture that takes it, in the text's element", 'main { z-index: 0 } img { position: absolute; inset: 0; z-index: -1; width: 100%; height: 100% }', '<p>Fine<img src="/photo.png" alt=""></p>', 'Fine: over a picture'],
          ['a drawing behind the text, not shown', `${css} ${over} .layer { opacity: 0 }`, `<div class="layer"><svg width="390" height="100"></svg></div>${both}`, FAINT],
          ['a line behind the text', `${css} ${over} .layer { inset: 11px 0 auto; height: 2px; background: #ffffff }`, `<div class="layer"></div>${both}`, FAINT],
          ["a button's fill, light at one end, that takes the pointer", 'button { position: relative; isolation: isolate; border: 0; background: none; color: #ffffff } i { position: absolute; inset: 0; z-index: -1; background: linear-gradient(#ffffff, #1d4ed8) }', '<button><i></i>Fine</button>'],
          ["a button's fill, in a row with its label", fill, '<button><i></i>Pale</button>', 'Pale: 1.2, #ffffff on #e0e7ff'],
          ['the same fill, in an element with no box', `${fill} b { display: contents }`, '<button><b><i></i></b>Pale</button>', 'Pale: 1.2, #ffffff on #e0e7ff'],
          ["a button's fill", `button { position: relative; isolation: isolate; border: 0; padding: 8px; background: none; color: #ffffff; font: inherit } ${css} .layer { z-index: -1; background: #e0e7ff }`, '<button><i class="layer"></i>Pale</button> <button style="color: #111111"><i class="layer"></i>Fine</button>', 'Pale: 1.2, #ffffff on #e0e7ff'],
        )
      })

      test('a background drawn by ::before or ::after counts when it is behind the text', async () => {
        const tag = ".row { isolation: isolate } .tag { position: relative; padding: 2px 8px; color: #17140a } .tag::before { content: ''; position: absolute; inset: 0; z-index: -1; background: #ffffff; clip-path: polygon(0 0, 100% 0, 96% 100%, 2% 100%) }"
        const tags = '<div class="row"><span class="tag">Fine</span> <span class="tag pale">Pale</span></div>'
        const card = ".card { position: relative; isolation: isolate; padding: 8px } .card::before { content: ''; position: absolute; inset: 0; z-index: -1 }"
        const cards = '<div class="card"><p>Fine</p><p class="faint">Faint</p></div>'
        const paper = (selector: string) => `.card { position: relative } ${selector} { content: ''; position: absolute; inset: 0; background: #ffffff }`
        const fill = (kind: string) => `a { position: relative; z-index: 1 } a${kind} { content: ''; position: absolute; inset: 0; z-index: -1; background: #1f2937 }`
        const onPaper = '<div class="card"><a>Fine</a> <a style="color: #3f3f46">Dim</a></div>'
        await expectNotes(
          ['a tag cut out of paper', `${tag} .tag.pale { color: #cccccc }`, tags, PALE],
          // Nothing keeps its ::before over the row, which hides it
          ['a tag behind its row', `${tag} main { isolation: isolate } .row { isolation: auto; background: #1f2937 }`, '<div class="row"><span class="tag">Dark</span></div>', 'Dark: 1.2, #17140a on #1f2937'],
          ['a tag with an ellipsis', `${tag} .tag { display: block; width: 6rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #cccccc }`, '<div class="row"><p class="tag">someone.with.a.long.address@example.com</p></div>', 'someone.with.a.long.address@example.com: 1.6, #cccccc on #ffffff'],
          ['a card under its text', ".card { position: relative; color: #111111 } .card::before { content: ''; position: absolute; inset: 0; background: #ffffff } .card p { position: relative }", '<div class="card"><p>Fine</p><p class="pale">Pale</p></div>', PALE],
          ['a card that stands on a shadow', ".card { position: relative; background: #ffffff; color: #111111 } .card::before { content: ''; position: absolute; inset: 4px -4px -4px 4px; z-index: -1; background: #111111 }", '<div class="card"><p>Fine</p><p class="pale">Pale</p></div>', PALE],
          ["a card that keeps it over its own color", `${card} .card { background: #ffffff } .card::before { background: #1f2937 }`, cards, FAINT],
          ["an inline one, whose own color is painted over it", ".tag { position: relative; isolation: isolate; background: #ffffff; color: #111111 } .tag::before { content: ''; position: absolute; inset: 0; z-index: -1; background: #111111 }", '<span class="tag">Fine</span> <span class="tag"><span class="pale">Pale</span></span>', PALE],
          ['paper over its shadow, one of each kind', `${card} .card { color: #111111 } .card::after { content: ''; position: absolute; inset: 0; z-index: -1; background: #ffffff } .card::before { z-index: -2; background: #111111 }`, '<div class="card"><p>Fine</p><p class="pale">Pale</p></div>', PALE],
          ['cells of a grid', ".stack { display: grid; color: #111111 } .stack::before { content: ''; grid-area: 1 / 1; background: #ffffff } .stack p { grid-area: 1 / 1 }", '<div class="stack"><p>Fine</p></div><div class="stack"><p class="pale">Pale</p></div>', PALE],
          // Which of two elements' is on top the page says: their z-indexes count in contexts of their own
          ["a link's fill on its card's paper", `${paper('.card::before')} ${fill('::after')}`, onPaper, 'Dim: 1.4, #3f3f46 on #1f2937'],
          ["a link's fill on its card's paper, the other way round", `${paper('.card::after')} ${fill('::before')}`, onPaper, 'Dim: 1.4, #3f3f46 on #1f2937'],
          ["a button's fill, in a box of its own", "button { position: relative; isolation: isolate; border: 0; padding: 8px; background: #ffffff; color: #ffffff; font: inherit } .in { position: absolute; inset: 0 } .in::before { content: ''; position: absolute; inset: 0; z-index: -1; background: #1d4ed8 }", '<button><i class="in"></i>Fine</button> <button style="color: #1e40af"><i class="in"></i>Dark</button>', 'Dark: 1.3, #1e40af on #1d4ed8'],
          ['the whole page, by the body', "body { background: #ffffff } .page { display: none } body::before { content: ''; position: fixed; inset: 0; z-index: -1; background: #1f2937 }", '<p>Fine</p><p class="faint">Faint</p>', FAINT],
          ['the whole page, by the body, and a tag on it', `${tag} .page { display: none } .row { isolation: auto } body::after { content: ''; position: fixed; inset: 0; z-index: -10; background: #1f2937 }`, '<div class="row"><span class="tag">Fine</span></div>'],
          ["the whole page, by the body, over a tag's", `${tag} .page { display: none } .row { isolation: auto } .tag::before { z-index: -20 } body::after { content: ''; position: fixed; inset: 0; z-index: -10; background: #1f2937 }`, '<div class="row"><span class="tag">Dark</span></div>', 'Dark: 1.2, #17140a on #1f2937'],
          ['the whole page, by its root', ".page { display: none } html::before { content: ''; position: fixed; inset: 0; z-index: -1; background: #1f2937 }", '<p>Fine</p>'],
          ['a gradient, light at one end', `${card} .card::before { background: linear-gradient(#ffffff, #1f2937) }`, '<div class="card"><p>Fine</p></div>'],
          ['a gradient, light all over', `${card} .card::before { background: linear-gradient(#ffffff, #eeeeee) }`, '<div class="card"><p>Light</p></div>', 'Light: 1.2, #e4e4e7 on #ffffff'],
          // A glow fades out, and nobody can tell where
          ['a glow', `${card} .card::before { background: #ffffff; filter: blur(40px) }`, '<div class="card"><p>Fine</p></div>'],
          ['a glow, too faint with it and without it', `${card} .card::before { background: #374151; filter: blur(40px) }`, cards, FAINT],
          ['a picture', `${card} .card::before { background: url(/photo.png) center / cover }`, cards, 'Faint: over a picture'],
          ['a picture, as its content', `${card} .card::before { content: url(/photo.png) }`, cards, 'Faint: over a picture'],
          ['a picture for each density, as its content', `${card} .card::before { content: image-set(url(/photo.png) 1x) }`, cards, 'Faint: over a picture'],
          // In the flow or in the line of its element's own text, it may be under the text or not
          ['a band under its own text', "p::before { content: ''; display: block; height: 24px; margin-bottom: -24px; background: #374151 }", '<p>Fine</p><p class="faint">Faint</p>', FAINT],
          ['a mark in its line, under its own text', "p::before { content: ''; margin-right: -80px; padding: 0 40px; background: #ffffff }", '<p style="color: #111111">Fine</p>'],
          ['a shade on a picture of the card', `${card} .card { background: url(/photo.png) } .card::before { background: rgb(0 0 0 / 0.5) }`, '<div class="card"><p>Fine</p></div>', 'Fine: over a picture'],
        )
      })

      test('a ::before or ::after that is not behind the text, or is smaller than a letter, does not matter', async () => {
        const css = ".at { position: relative; isolation: isolate } .at::after { content: ''; position: absolute }"
        const both = '<p class="at">Fine</p><p class="at faint">Faint</p>'
        await expectNotes(
          ['an underline', `${css} .at::after { inset: auto 0 0; height: 2px; background: #e4e4e7 }`, both, FAINT],
          ['a line through it', `${css} .at::after { inset: 50% 0 auto; height: 2px; background: #ffffff }`, both, FAINT],
          ['a line behind it', `${css} .at::after { inset: 11px 0 auto; z-index: -1; height: 2px; background: #e4e4e7 }`, both, FAINT],
          ['a line behind it, on paper drawn the same way', `${css} .at::after { inset: 11px 0 auto; z-index: -1; height: 2px; background: #e4e4e7 } main { isolation: isolate } main::after { content: ''; position: absolute; inset: 0; z-index: -1; background: #1f2937 }`, both, FAINT],
          ['a line down behind it', `${css} .at::after { inset: 0 auto 0 16px; z-index: -1; width: 4px; background: #e4e4e7 }`, both, FAINT],
          ['a band at the top of the page, by its root', ".page { display: none } html::before { content: ''; position: absolute; inset: 0 0 auto; height: 40px; background: #1f2937 }", '<p style="margin-top: 100px; color: #111111">Fine</p>'],
          ['a badge at its end', `${css} .at::after { inset: 0 0 auto auto; z-index: -1; width: 24px; height: 24px; background: #ffffff }`, both, FAINT],
          // It may be behind a letter or two, and not the others
          ['a mark under its middle', `${css} .at::after { inset: 0 auto 0 12px; z-index: -1; width: 12px; background: #e4e4e7 }`, '<p class="at">Fine</p>'],
          ['a mark in its line, under its middle', "p::before { content: ''; margin: 0 -24px 0 12px; padding: 0 6px; background: #e4e4e7 }", '<p>Fine</p><p><span>Fine</span></p>'],
          ["a link that covers its card", ".card { position: relative; background: #1f2937 } a { color: inherit } a::after { content: ''; position: absolute; inset: 0 }", '<div class="card"><a href="#a">Fine</a><p class="faint">Faint</p></div>', FAINT],
          ['a tint on its card', `${css} .at { background: #1f2937 } .at::after { inset: 0; background: rgb(255 255 255 / 0.05) }`, both, FAINT],
          ["a tint on its card, not shown", `${css} .at { background: #1f2937 } .at::after { inset: 0; background: #ffffff; opacity: 0 }`, both, FAINT],
          ["a gradient around its card's edge", `${css} .at { background: #1f2937 } .at::after { inset: 0; padding: 1px; background: linear-gradient(red, blue); mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0) }`, both, FAINT],
          ['a quote mark', "p::before { content: '\\201C'; background: #ffffff }", '<p>Fine</p><p class="faint">Faint</p>', FAINT],
        )
      })

      test("a ::before at a z-index below 0 goes over its element's own color when that is a stacking context, and under it when it isn't", async () => {
        const css = ".card { position: relative; background: #ffffff } .card::before { content: ''; position: absolute; inset: 0; z-index: -1; background: #1f2937 }"
        const card = (style: string) => `<div class="card" style="${style}"><p>Light</p></div>`
        const transforms = ['transform: translate(0)', 'translate: 0', 'rotate: 1deg', 'scale: 1.01', 'perspective: 10px', 'transform-style: preserve-3d', 'will-change: top, transform']
        const paints = ['opacity: 0.99', 'isolation: isolate', 'mix-blend-mode: multiply', 'filter: blur(0)', 'backdrop-filter: blur(1px)', 'clip-path: inset(0)', 'mask-image: linear-gradient(#000, #000)', 'contain: paint']
        await expectNotes(
          ['stacking contexts', css, ['z-index: 0', 'position: sticky; top: 0', 'position: fixed; top: 500px', ...transforms, ...paints].map(card).join('')],
          ...['z-index: auto', 'overflow: hidden', 'contain: style', 'will-change: contents', 'will-change: top'].map((style): Case => [style, css, card(style), 'Light: 1.2, #e4e4e7 on #ffffff']),
          // The root is one, and a z-index makes none of a box that isn't placed
          ['the root', "html { background: #ffffff } html::before { content: ''; position: fixed; inset: 0; z-index: -1; background: #1f2937 } .page { display: none }", '<p>Light</p>'],
          ["a z-index that doesn't count", `main { isolation: isolate } ${css} .card { position: static; background: #1f2937 } .card::before { background: #ffffff }`, card('z-index: 1')],
        )
      })

      test("a table's row, and the group it's in, are behind their cells and over the table", async () => {
        const css = 'table { background: #1f2937; color: #111111 }'
        const table = '<table><tr><td>Fine</td><td class="pale">Pale</td></tr></table>'
        const before = "content: ''; position: absolute; inset: 0"
        // A layer in each cell, behind its text
        const fill = 'td { position: relative } i { position: absolute; inset: 0; z-index: -1 }'
        const filled = '<table><tr><td><i></i>Fine</td><td class="pale"><i></i>Pale</td></tr></table>'
        // Rows that are no tr, on the page's own dark color
        const rows = '.rows { display: table-row-group } .row { display: table-row } .row span { display: table-cell } .on { background: #ffffff; color: #111111 }'
        await expectNotes(
          ['a row', `${css} tr { background: #ffffff }`, table, PALE],
          ['a head and a foot', `${css} thead { background: #ffffff } tfoot { background: #eeeeee }`, '<table><thead><tr><th>Fine</th><th class="pale">Pale</th></tr></thead><tfoot><tr><td>Fine</td><td class="pale">Pale</td></tr></tfoot></table>', 'Pale: 1.3, #cccccc on #eeeeee', PALE],
          ['a row on its group', `${css} tbody { background: #1f2937 } tr { background: #ffffff }`, table, PALE],
          ['a cell on its row', `${css} tr { background: #1f2937 } td { background: #ffffff }`, table, PALE],
          ['cells that take no pointer', `${css} tr { background: #ffffff } td { pointer-events: none }`, table, PALE],
          ['cells that go on into the next row', `${css} .on { background: #ffffff } .on + tr { color: #ffffff }`, '<table><tr class="on"><td rowspan="2">Fine</td><td rowspan="2" class="pale">Pale</td><td>Fine</td></tr><tr><td>Fine</td></tr></table>', PALE],
          ['elements with no box between them', `${rows} .none { display: contents }`, '<div class="rows on"><div class="none"><div class="row"><div class="none"><span>Fine</span><span class="pale">Pale</span></div></div></div></div>', PALE],
          ['a block right in a row, with no cell', rows, '<div class="row on"><p>Fine</p></div><div class="row on"><p class="pale">Pale</p></div>', PALE],
          ['a text right in a row, under a tint', `${rows} main::after { ${before}; background: rgb(255 255 255 / 0.8); pointer-events: none }`, '<div class="on"><div class="row on">Fine</div><div class="row on"><b class="pale" style="display: contents">Pale</b></div></div><div class="row">Fine</div><div class="row faint">Faint</div>', PALE, FAINT],
          // A row that's moved takes its color along, over the next one, and not its group's
          ['a row over another', `${css} table { border-spacing: 0 } .on { background: #ffffff; transform: translateY(26px) } .on + tr td { background: #1f2937 }`, '<table><tr class="on"><td>Fine</td><td class="pale">Pale</td></tr><tr><td>Hidden</td><td>Hidden</td></tr></table>', PALE],
          ["a row moved off its group's color", 'table { background: #ffffff; color: #111111; border-spacing: 0 } tbody { background: #1f2937 } tbody tr { transform: translateY(26px) } tfoot { color: transparent }', '<table><tbody><tr><td>Fine</td><td class="pale">Pale</td></tr></tbody><tfoot><tr><td>Under</td><td>Under</td></tr></tfoot></table>', PALE],
          ['two rows on their group', `${css} table { border-spacing: 0 } tbody { background: rgb(255 255 255 / 0.5) } .on { transform: translateY(26px) } .on + tr { color: transparent }`, '<table><tr class="on"><td>Fine</td><td class="faint">Faint</td></tr><tr><td>Under</td><td>Under</td></tr></table>', 'Faint: 2.4, #4b5563 on #8f949b'],
          ['a layer at a z-index below 0, that the row keeps over its color', `${css} tr { background: #1f2937; isolation: isolate } ${fill} i { background: #ffffff }`, filled, PALE],
          ['one that the row hides', `${css} table { isolation: isolate } tr { background: #ffffff } ${fill} i { background: #1f2937 }`, filled, PALE],
          ['one over the whole table, that the row hides', `${css} table { position: relative; isolation: isolate } tr { background: #ffffff } i { position: absolute; inset: 0; z-index: -1; background: #1f2937 }`, filled, PALE],
          ['a row with a ::before over its color', `${css} tr { position: relative; isolation: isolate; background: #1f2937 } tr::before { ${before}; z-index: -1; background: #ffffff }`, table, PALE],
          ['a row with a ::before over the color of its group', `${css} tbody { background: #1f2937 } tr { position: relative; isolation: isolate } tr::before { ${before}; z-index: -1; background: #ffffff }`, table, PALE],
          ['a row with a ::before under its cells only', `${css} tbody { background: #1f2937 } tr, td { position: relative } tr::before { ${before}; background: #ffffff }`, table, PALE],
          ['a row with a ::before under it', `${css} tr { position: relative; background: #ffffff } tr::before { ${before}; z-index: -1; background: #1f2937 }`, table, PALE],
        )
      })

      test('text under a layer is left alone when the layer hides it, or paints something and takes the pointer', async () => {
        const css = '.over { position: absolute; inset: 0; width: 200px; height: 100px }'
        const under = '<p class="faint">Faint</p><div class="over"></div>'
        await expectNotes(
          ['a shade that takes the pointer', `${css} .over { background: rgb(0 0 0 / 0.1) }`, under],
          ['a gradient that takes the pointer', `${css} .over { background: linear-gradient(transparent, #000000) }`, under],
          ['a layer that paints nothing', css, under, FAINT],
          ['a shade not shown', `${css} .over { background: #000000; opacity: 0 }`, under, FAINT],
          ['a tooltip that takes no pointer', `${css} .over { background: #000000; pointer-events: none }`, under],
          ['a tooltip over a part of it', `${css} .over { width: 24px; background: #000000; pointer-events: none }`, under, FAINT],
          ["a button's label under its spinner", 'button { position: relative; border: 0; background: #1f2937; font: inherit } .over { position: absolute; inset: 0; background: #1f2937 }', '<button class="faint">Faint<i class="over"></i></button>'],
          ["a button's label under a shine", 'button { position: relative; border: 0; background: #1f2937; font: inherit } .over { position: absolute; inset: 0; background: rgb(255 255 255 / 0.05) }', '<button class="faint">Faint<i class="over"></i></button>', FAINT],
          ["a cover whose z-index doesn't count", '.over { height: 24px; margin-top: -24px; transform: translate(0); z-index: -1; background: #374151 }', '<div class="faint">Faint<div class="over"></div></div>'],
          ['a cover drawn by ::after', ".closed { position: relative } .closed::after { content: ''; position: absolute; inset: 0; background: #374151 }", '<p class="closed faint">Faint</p>'],
        )
      })

      test("a layer behind the text that is faded, or not shown, isn't taken as solid", async () => {
        const css = '.layer { position: absolute; inset: 0; width: 100%; height: 100% } .over { position: relative }'
        await expectNotes(
          ["a card's gradient on hover, not shown", `${css} main { background: #ffffff; color: #111827 } .layer { background: linear-gradient(90deg, #4f46e5, #9333ea); opacity: 0 }`, '<div class="layer"></div><p class="over">Fine</p><p class="over pale">Pale</p>', PALE],
          ['a sheen', `${css} .layer { background: #ffffff; opacity: 0.05 }`, '<div class="layer"></div><p class="over">Fine</p><p class="over faint">Faint</p>', 'Faint: 1.6, #4b5563 on #2a3441'],
          ['a glow', `${css} .layer { background: #e4e4e7; filter: blur(40px) }`, '<div class="layer"></div><p class="over">Fine</p>'],
          // It's put on the picture for the text to be read on
          ['a shade on a picture', `${css} .layer { opacity: 0.5 } div.layer { background: #000000 } img { opacity: 1 }`, '<img class="layer" src="/photo.png" alt=""><div class="layer"></div><p class="over">Fine</p><p class="over" style="color: #333333">Dark</p>', 'Dark: over a picture'],
          ['a faded picture', `${css} .layer { opacity: 0.3 }`, '<img class="layer" src="/photo.png" alt=""><p class="over">Fine</p>', 'Fine: over a picture'],
        )
      })

      test("an emoji has colors of its own, and the text around it doesn't", async () => {
        const css = '.white { background: #ffffff }'
        await expectNotes(
          ['alone', css, '<span class="white">🏡</span> <span class="white">❤️ 👩‍💻</span>'],
          ['with a word', css, '<span class="white">🏡 Home</span>', '🏡 Home: 1.2, #e4e4e7 on #ffffff'],
          ['before a word, in the same element', css, '<p class="white">🏡<br>Home</p>', 'Home: 1.2, #e4e4e7 on #ffffff'],
          ["a check mark, drawn in the text's color", css, '<span class="white">✓</span>', '✓: 1.2, #e4e4e7 on #ffffff'],
        )
      })

      test("text outside its element's box, and a page's color wherever it is set", async () => {
        const own = (css: string) => `.page { display: none } ${css}`
        const endAtMiddle = `for (const p of document.querySelectorAll('p')) {
          const range = document.createRange()
          range.selectNodeContents(p)
          const { top, height } = range.getBoundingClientRect()
          p.style.height = top + height / 2 - p.getBoundingClientRect().top + 'px'
        }`
        const long = '<p>Supercalifragilisticexpialidocious</p><p class="faint">Supercalifragilisticexpialidocious</p>'
        await expectNotes(
          ['past its side', 'p { width: 60px; background: #ffffff }', long, 'Supercalifragilisticexpialidocious: 1.9, #4b5563 on #1f2937'],
          ['past its side, with no pointer', 'p { width: 60px; background: #ffffff; pointer-events: none }', long, 'Supercalifragilisticexpialidocious: 1.9, #4b5563 on #1f2937'],
          ['past its side, under a layer with no pointer', 'p { width: 60px; background: #ffffff } .over { position: absolute; inset: 0; pointer-events: none }', `${long}<div class="over"></div>`, 'Supercalifragilisticexpialidocious: 1.9, #4b5563 on #1f2937'],
          ['below it', 'p { height: 4px; margin-bottom: 80px; background: #ffffff; line-height: 60px }', '<p>Fine</p><p class="faint">Faint</p>', FAINT],
          ['below it, with padding', 'p { height: 4px; padding: 6px; margin-bottom: 80px; background: #ffffff }', '<p>Fine</p><p class="faint">Faint</p>', FAINT],
          ["below it, from the line's middle", 'p { box-sizing: border-box; padding: 6px; margin-bottom: 80px; background: #ffffff }', `<p>Fine</p><p class="faint">Faint</p><script>${endAtMiddle}</script>`, FAINT],
          ['in an element with no box', '.none { display: contents }', '<div class="none">Fine</div><div class="none faint">Faint</div>', FAINT],
          ['in an element with no box, under a layer that paints nothing', '.none { display: contents } .over { position: absolute; inset: 0 }', '<div class="none">Fine</div><div class="none faint">Faint</div><div class="over"></div>', FAINT],
          ["in place of a picture that isn't there", '', '<object data="/gone.svg" type="image/svg+xml">Fine <p class="faint">Faint</p></object>', FAINT],
          ['on a color written another way', 'p { background: oklch(1 0 0) }', '<p>Light</p>', 'Light: 1.2, #e4e4e7 on #ffffff'],
          // The body's color is the page's, under a layer at a negative z-index and past the body's own box
          ["a layer over the body's color", own('body { background: #ffffff } .low { position: fixed; inset: 0; z-index: -10; background: #1f2937 }'), '<div class="low"></div><p>Fine</p><p class="faint">Faint</p>', FAINT],
          ["a layer under the body's own color", own('html { background: #eeeeee } body { background: #ffffff; color: #111111 } .low { position: fixed; inset: 0; z-index: -10; background: #1f2937 }'), '<div class="low"></div><p>Fine</p><p class="pale">Pale</p>', PALE],
          ["below the body's box", own('body { height: 20px; background: #1f2937 } p { position: absolute; top: 200px }'), '<p>Fine</p><p class="faint" style="top: 240px">Faint</p>', FAINT],
          // Its opacity fades the text over the page, but not over a background in the same box
          ['in a faded box', '.faded { opacity: 0.3 }', '<p class="faded">Dim</p>', 'Dim: 2.3, #5a616c on #1f2937'],
          ['in a faded card', ".card { position: relative; isolation: isolate; opacity: 0.55; color: #111111 } .card::before { content: ''; position: absolute; inset: 0; z-index: -1; background: #ffffff }", '<div class="card">Fine</div>'],
        )
      })

      test('the page is asked once at each text, and again only for pseudo-elements that may be behind one', async () => {
        const css = "p { position: relative; isolation: isolate } p::before { content: ''; position: absolute; inset: 0; z-index: -1 }"
        const body = '<p>One</p><p class="two">Two</p>'
        /** How many times a page is asked what's at a point, and whether it wears a sheet then. */
        const asked = (css: string) =>
          inPage({ '/': onPage(css, body) }, async (page) => {
            await page.evaluate(() => {
              const heard = Object.assign(window, { times: 0, sheet: false })
              document.elementsFromPoint = (x, y) => {
                heard.times++
                heard.sheet ||= document.adoptedStyleSheets.length > 0
                return Document.prototype.elementsFromPoint.call(document, x, y)
              }
            })
            await call(page, 'check', { fixedHeight: true })
            return page.evaluate(() => {
              const { times, sheet } = window as unknown as { times: number; sheet: boolean }
              return { times, sheet }
            })
          })
        expect(await asked('')).toEqual({ times: 2, sheet: false })
        // They're listed as their element, but paint nothing, or aren't shown
        expect(await asked(css)).toEqual({ times: 2, sheet: true })
        expect(await asked(`${css} p::before { background: #ffffff; opacity: 0 }`)).toEqual({ times: 2, sheet: true })
        // Which texts one is at, then what is around it there
        expect(await asked(`${css} .two::before { background: #1f2937 }`)).toEqual({ times: 5, sheet: true })
      })

      test('a page that is long to answer is asked about the texts there is time for', async () => {
        /** How many of 20 faint texts are noted on a page that takes `ms` for each answer, by its clock. */
        const noted = async (ms: number, css = '') => {
          const found = await inPage({ '/': onPage(css, '<p class="faint">Faint</p>'.repeat(20)) }, async (page) => {
            await page.evaluate((ms) => {
              let late = 0
              performance.now = () => Performance.prototype.now.call(performance) + late
              document.elementsFromPoint = (x, y) => {
                late += ms
                return Document.prototype.elementsFromPoint.call(document, x, y)
              }
            }, ms)
            return call(page, 'check', { fixedHeight: true })
          })
          expect(found).toMatchObject([{ kind: 'contrast', text: 'Faint' }])
          return (found as { count: number }[])[0]!.count
        }
        expect(await noted(1100)).toBe(5)
        // With a kind of pseudo-element there it's asked three times at each, and with both, six
        const paper = (kind: string) => `p { position: relative; isolation: isolate } p${kind} { content: ''; position: absolute; inset: 0; z-index: -1; background: #1f2937 }`
        expect(await noted(1100, paper('::before'))).toBe(2)
        expect(await noted(450, `${paper('::before')} ${paper('::after')}`)).toBe(2)
      })

      test('the page is as it was, and heard nothing, also when it could not be asked', async () => {
        const body = `<p id="none" style="pointer-events: none">Fine</p><p id="some">Fine</p><p class="tag">Fine</p><dialog id="modal">Fine</dialog>
          <script>
            const sheet = new CSSStyleSheet()
            sheet.replaceSync('.tag { letter-spacing: 1px }')
            document.adoptedStyleSheets = [sheet]
            modal.showModal()
            window.heard = []
            for (const type of ['transitionrun', 'transitionstart', 'transitionend', 'transitioncancel']) document.addEventListener(type, ({ propertyName }) => heard.push(type + ' ' + propertyName))
            new MutationObserver((records) => heard.push(...records.map(({ type }) => type))).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
          </script>`
        const css = "*, ::backdrop { transition: all 0.2s allow-discrete } #modal { transition: none } .tag { position: relative } .tag::before { content: ''; position: absolute; inset: 0; background: #1f2937 }"
        const state = () => ({
          sheets: document.adoptedStyleSheets.map((sheet) => sheet.cssRules[0]?.cssText),
          pointer: ['#none', '#some'].map((selector) => getComputedStyle(document.querySelector(selector)!).pointerEvents),
          heard: (window as unknown as { heard: string[] }).heard,
        })
        const before = { sheets: ['.tag { letter-spacing: 1px; }'], pointer: ['none', 'auto'], heard: [] }
        await inPage({ '/': onPage(css, body) }, async (page) => {
          expect(await page.evaluate(state)).toEqual(before)
          await call(page, 'check', { fixedHeight: true })
          await page.waitForTimeout(300)
          expect(await page.evaluate(state)).toEqual(before)
          await page.evaluate(() => {
            document.elementsFromPoint = () => {
              throw new Error('No answer')
            }
          })
          expect(await call(page, 'check', { fixedHeight: true }).catch((error: Error) => error.message)).toContain('No answer')
          await page.waitForTimeout(300)
          expect(await page.evaluate(state)).toEqual(before)
        })
      })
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

    test('text a box takes past the boxes around it when it moves on purpose: a status line tucked under its title by a negative margin, a relative offset or a translation', async () => {
      const page = `<style>
          body { display: grid; grid-template-columns: 1fr 1fr; margin: 0; font: 16px/24px sans-serif }
          section { padding: 8px 16px }
          h2 { margin: 0 0 12px; font-size: 20px; line-height: 28px }
          .column { display: flex; flex-direction: column; gap: 8px }
          .stack { display: flow-root }
          .status { margin: 0; font-size: 13px; line-height: 16px }
          .roomy { padding-top: 4px }
          .far h2 { margin-bottom: 20px }
          .close h2 { margin-bottom: 8px }
          .spinner { display: block; visibility: hidden }
        </style>
        <section><h2>Checkout</h2><div class="column"><p class="status" style="margin-top: -8px">Loading checkout</p><button type="button">Pay</button></div></section>
        <section><h2>Checkout</h2><div class="column"><p class="status" style="position: relative; top: -8px">Loading checkout</p></div></section>
        <section><h2>Checkout</h2><div class="column"><p class="status" style="transform: translateY(-8px)">Loading checkout</p></div></section>
        <section><h2>Checkout</h2><div class="column"><p class="status" style="translate: 0 -8px">Loading checkout</p></div></section>
        <section><h2>Checkout</h2><div class="column"><p class="status" style="position: relative; top: -4px; margin-top: -8px">Loading checkout</p></div></section>
        <section><h2>Checkout</h2><div class="stack"><a href="#pay"><p class="status" style="margin-top: -8px">Loading checkout</p></a></div></section>
        <section><h2>Checkout</h2><div class="column"><p class="status" style="margin-top: -8px">Loading <strong>checkout</strong></p></div></section>
        <section><h2>Checkout</h2><div class="column"><p class="status" style="margin-top: -0.6em">Loading checkout</p></div></section>
        <section><h2>Checkout</h2><div class="column"><p class="status" style="translate: 0 -8px; rotate: -2deg">Loading checkout</p></div></section>
        <section class="far"><h2>Checkout</h2><div class="column"><div class="column" style="position: relative; top: -8px"><p class="status" style="margin-top: -8px">Loading checkout</p></div></div></section>
        <section><h2>Checkout</h2><div class="column"><div class="column roomy"><p class="status" style="margin-top: -16px">Loading checkout</p></div></div></section>
        <section class="close"><h2>Checkout</h2><div class="column"><p class="status" style="margin-top: -12px">Loading checkout</p></div></section>
        <section><h2>Checkout</h2><div class="column"><div style="display: contents"><p class="status" style="margin-top: -8px">Loading checkout</p></div></div></section>
        <section><h2>Checkout</h2><svg class="spinner" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" /></svg><div class="column"><p class="status" style="margin-top: -8px">Loading checkout</p></div></section>`
      // Each status line is tucked into the space under its title, past the top of the box it's in,
      // which draws no edge: by a negative margin, a relative offset, a transform, translate, a margin
      // and an offset, in a link, with a word in bold, by a margin in em, which rounds, and by translate
      // on a line rotate tilts. Two boxes move the next line, half each, and the one after it goes past
      // a box with padding, which its margin takes it across. The next is tucked so close under its
      // title that their lines' boxes overlap a little, though their letters don't. One is in a box
      // that's only its children's, as Svelte wraps a component it gives CSS variables, and the last is
      // tucked over an icon kept hidden till it's needed.
      expect(await checkPage({ '/': page })).toEqual([])
    })

    test("a badge moved onto a card's corner, or a count onto a tab's or a button's, goes over the edge on purpose", async () => {
      const page = `<style>
          body { margin: 0; font: 16px/24px sans-serif }
          section { padding: 16px }
          .card { display: flex; justify-content: space-between; align-items: start; width: 240px; padding-left: 16px; border: 1px solid }
          .card p { margin: 8px 0 }
          .sale, .hot, .flag { padding: 2px 6px; border-radius: 10px; background: #b00020; color: #ffffff; font-size: 12px; line-height: 16px }
          .sale { translate: 50% -50% }
          .hot { transform: translate(8px, -10px) rotate(-6deg) }
          .flag { position: relative; top: -10px; left: 10px }
          .tab { display: inline-block; padding: 8px 4px; border: 1px solid }
          .bell { padding: 8px 12px; border: 0; border-radius: 4px; background: #dddddd; font: inherit }
          .count { position: relative; top: -18px; left: 23px; margin-left: 2px; padding: 0 4px; border-radius: 8px; background: #b00020; color: #ffffff; font-size: 12px; line-height: 16px }
        </style>
        <section><div class="card"><p>Burritos</p><span class="sale">Sale</span></div></section>
        <section><div class="card"><p>Nachos</p><span class="hot">Hot</span></div></section>
        <section><div class="card"><p>Quesadillas</p><span class="flag">New</span></div></section>
        <section><nav><a class="tab" href="#inbox">Inbox<span class="count">12</span></a></nav></section>
        <section><button class="bell" type="button">Inbox<span class="count">12</span></button></section>`
      // The badges sit on their cards' top right corners, over the border, each with a background of
      // its own: one moved by half its size with translate, as Tailwind writes it, one by a transform
      // that tilts it too, one by a relative offset. The counts are nudged onto the corners of the tab
      // and the button they're in, still over them in part: a box doesn't count as what's moved onto it
      // when it's around the box that moved.
      expect(await checkPage({ '/': page })).toEqual([])
    })

    test('a quote mark that hangs, a caption that bleeds to the edges of the page, and a status line tucked under its title, right to left and top to bottom', async () => {
      const page = `<style>
          body { margin: 0; font: 16px/24px sans-serif }
          p { margin: 0 }
          .quote { margin: 16px; font-size: 20px; line-height: 28px }
          .hang { margin-inline-start: -0.25em }
          .vertical { display: flex; flex-direction: column; height: 120px; margin: 16px; writing-mode: vertical-rl }
          .vertical.left { writing-mode: vertical-lr }
          .vertical h2 { margin: 0; margin-block-end: 12px; font-size: 20px; line-height: 28px }
          .vertical .column { display: flex; flex-direction: column }
          .vertical .status { margin-block-start: -8px; font-size: 13px; line-height: 16px }
          main { padding: 0 32px }
          figure { margin: 16px -32px; padding: 16px; background: #eeeeee }
          figcaption { font-size: 14px; line-height: 20px; text-align: justify }
        </style>
        <blockquote class="quote"><p><span class="hang">&ldquo;</span>Fresh every morning.&rdquo;</p></blockquote>
        <blockquote class="quote" dir="rtl"><p><span class="hang">&raquo;</span>Fresh every morning.&laquo;</p></blockquote>
        <div class="vertical"><h2>Checkout</h2><div class="column"><p class="status">Loading checkout</p><button type="button">Pay</button></div></div>
        <div class="vertical left"><h2>Checkout</h2><div class="column"><p class="status">Loading checkout</p><button type="button">Pay</button></div></div>
        <main><article><p>The kitchen opens at noon.</p><figure><figcaption>A caption that runs from one edge of the page to the other, set flush on both sides, as a magazine sets its captions</figcaption></figure><p>Tables are first come.</p></article></main>`
      // The quote marks hang past the start of their lines, the left and then the right; the status
      // lines are tucked under their titles, before a button, in columns whose blocks go right to left
      // and left to right; the figure's margins take its caption past both of the article's sides, to
      // the page's edges.
      expect(await checkPage({ '/': page })).toEqual([])
    })

    test('a negative margin at the bottom moves nothing, but shortens the box around or pulls up what follows: a card too short for its lines spills all the same', async () => {
      const page = `<style>
          body { margin: 0; font: 16px/24px sans-serif }
          p { margin: 0 }
          .card, .profile { width: 200px; height: 40px; margin: 16px; padding: 0 8px; border: 1px solid transparent }
          .tall { height: 52px }
          .bar { display: flex; justify-content: space-between; align-items: end; padding: 0 16px; border-bottom: 1px solid transparent }
          .bar h1 { margin: 8px 0; font-size: 20px; line-height: 28px }
          .live { margin-bottom: -16px; padding: 2px 8px; border-radius: 10px; background: #b00020; color: #ffffff; font-size: 12px; line-height: 16px }
          .feed, .list { box-sizing: border-box; width: 240px; height: 80px; margin: 32px 16px 16px; padding: 24px; border: 1px solid transparent; border-radius: 8px }
          .list { padding: 20px 16px }
          .feed div, .list div { display: flow-root }
          ul { padding: 0; list-style: none }
          .feed ul { margin: 0 0 -32px }
          .feed li { padding-bottom: 32px }
          .list ul { margin: -20px 0 }
          .list li { padding: 16px 0 }
          .list li + li { border-top: 1px solid #dddddd }
        </style>
        <div class="card"><p>Ana Souza</p><p>Designer</p><p style="margin-bottom: -24px">Lisbon</p></div>
        <div class="card tall"><p>Di Alves</p><p>Founder</p><p style="margin-bottom: -24px">Faro</p></div>
        <div class="profile"><a href="#bo"><p>Bo Lima</p><p>Developer</p><p style="margin-bottom: -24px">Porto</p></a></div>
        <header class="bar"><h1>Votes</h1><span class="live">Live</span></header>
        <div class="feed"><div><ul><li>Ana voted</li><li>Bo voted</li></ul></div></div>
        <div class="list"><div><ul><li><p>Leslie Alexander</p></li><li><p>Bo Lima</p></li></ul></div></div>`
      // The boxes draw no edge, so only the margins decide. The cards' last lines go past them, the
      // second's wholly, though their margins below would hold them. The last card's lines are in a
      // link, an inline box, and the box around them is the card all the same. The bar's label hangs
      // below it, its margin edge on the bar's bottom. The feed and the list cancel their items'
      // spacing with a margin, as Tailwind UI's do, its edge on the bottom of the box around too, in
      // boxes of a height of their own too short for them: their last lines go past by less than the
      // margin.
      expect(await checkPage({ '/': page }, { most: 10 })).toEqual([
        { level: 'layout', kind: 'spill', selector: '.card:nth-child(1)', text: 'Lisbon' },
        { level: 'layout', kind: 'spill', selector: '.card.tall', text: 'Faro' },
        { level: 'layout', kind: 'spill', selector: '.profile', text: 'Porto' },
        { level: 'layout', kind: 'spill', selector: 'header.bar', text: 'Live' },
        { level: 'layout', kind: 'spill', selector: '.feed', text: 'Bo voted' },
        { level: 'layout', kind: 'spill', selector: '.list', text: 'Bo Lima' },
      ])
    })

    test("a negative margin moves nothing on a side the box isn't packed against, nor above an inline box: a chat's first message, packed to its end, the last of tags packed to their start, a badge pulled past a card's side and a big initial spill all the same", async () => {
      const page = `<style>
          body { margin: 0; font: 16px/24px sans-serif }
          p { margin: 0 }
          .chat, .thread, .inbox { display: flex; flex-direction: column; justify-content: flex-end; width: 200px; height: 72px; margin: 32px 16px 8px; border: 1px solid }
          .feed { display: flex; flex-direction: column; justify-content: flex-end; height: 54px; margin: 24px 16px 8px; font-size: 13px; line-height: 1.2 }
          .inbox { border-color: transparent }
          .lifted { margin-top: -8px }
          .nudged { margin-top: -24px; transform: translateY(-24px) }
          .tags { width: calc(24ch + 22px); margin: 16px; border: 1px solid; font: 16px/24px monospace }
          .row { display: flex; gap: 4px }
          .tag { flex: none; padding: 0 4px; border-radius: 4px; background: #e5e7eb }
          .tag:last-child { margin-right: -16px }
          .card { display: flex; justify-content: space-between; align-items: start; width: 240px; margin: 24px 16px; padding-left: 16px; border: 1px solid }
          .card p { margin: 8px 0 }
          .badge { margin: -10px -10px 0 0; padding: 2px 6px; border-radius: 10px; background: #b00020; color: #ffffff; font-size: 12px; line-height: 16px }
          .initial { width: 200px; margin: 56px 16px 16px; padding-bottom: 36px; line-height: 8px }
          .big { font-size: 80px }
        </style>
        <div class="chat"><p class="lifted">Hi there</p><p>How are you</p><p>Fine, thanks</p><p>See you</p></div>
        <div class="thread"><div style="display: contents"><p class="lifted">Hi there</p><p>How are you</p><p>Fine, thanks</p><p>See you</p></div></div>
        <div class="inbox"><p><span class="nudged">Hi there</span></p><p>How are you</p><p>Fine, thanks</p><p>See you</p></div>
        <div class="feed"><p class="lifted">Today</p><p>Ana voted</p><p>Bo voted</p><p>Cy voted</p></div>
        <div class="tags"><div class="row"><span class="tag">Svelte</span><span class="tag">Tailwind</span><span class="tag">TypeScript</span></div></div>
        <div class="card"><p>Tacos</p><span class="badge">New</span></div>
        <p class="initial"><span class="big">W</span>elcome back</p>
        <script>
          const big = document.querySelector('.big')
          big.style.marginTop = big.getBoundingClientRect().top - big.parentElement.getBoundingClientRect().top + 'px'
        </script>`
      // The chats and the feed are packed to their ends, and too short for their messages: the first
      // goes past the top with its margin or without it. The second chat's messages are in a box
      // that's only its children's (display: contents), as Svelte wraps a component it gives CSS
      // variables, and the third's first message in a span, inline, where a margin above and a
      // transform do nothing, as far up as it goes past, in a chat that draws no edge. The feed's first
      // line goes past by 0.4 px more than its margin, a rounding: 13 px text at a line-height of 1.2
      // makes lines 15.6 px tall. The tags are packed to the start of a row too short for them, so the
      // last one's margin moves nothing, and it goes past the card's border. The badge's margin takes
      // it up onto its card's corner, but at the end of a line only a box that fills it is moved by its
      // margin, so it goes past the side. The big initial is too tall for its line, and goes past the
      // top of its paragraph, which draws no edge. Its margin above, set to reach the top of the line
      // as a block's packed against it would, does nothing, since it's inline.
      expect(await checkPage({ '/': page }, { most: 10 })).toEqual([
        { level: 'layout', kind: 'spill', selector: '.chat', text: 'Hi there' },
        { level: 'layout', kind: 'spill', selector: '.thread', text: 'Hi there' },
        { level: 'layout', kind: 'spill', selector: '.inbox', text: 'Hi there' },
        { level: 'layout', kind: 'spill', selector: '.feed', text: 'Today' },
        { level: 'layout', kind: 'spill', selector: '.row', text: 'TypeScript' },
        { level: 'layout', kind: 'spill', selector: '.card', text: 'New' },
        { level: 'layout', kind: 'spill', selector: 'p.initial', text: 'W' },
      ])
    })

    test('text that runs out of a card, or into the next column, spills, also from a box that moved: only as far as it moved is meant', async () => {
      const page = `<style>
          body { margin: 0; font: 16px/24px sans-serif }
          p { margin: 0 }
          .card { width: 200px; height: 48px; margin: 16px; padding: 0 8px; border: 1px solid transparent }
          .short { height: 24px }
          .columns { display: grid; grid-template-columns: 80px 80px; gap: 8px; margin: 16px }
          .nudged { position: relative; top: 2px }
          .lifted { margin-top: -12px }
          .unplaced { top: 24px; left: 24px }
          .merged { display: contents; position: relative; top: 24px }
          .dropped { position: relative; top: 24px }
          .stub { height: 24px; margin: 16px }
          .stub div { height: 24px }
          .raised { position: relative; top: -12px }
        </style>
        <div class="card member"><p>Ana Souza</p><p>Designer</p><p class="nudged">Lisbon</p></div>
        <div class="card dropped"><p>Di Alves</p><p>Founder</p><p>Braga</p></div>
        <div class="columns"><p class="name lifted">Supercalifragilistic</p><p>Tacos</p></div>
        <div class="card short"><p class="lifted">Pepperoni, mushrooms, olives, onions, peppers and extra cheese</p></div>
        <div class="card wide"><p class="lifted" style="width: 300px">Pepperoni with extra cheese and mushrooms</p></div>
        <div class="card still"><div class="unplaced"><p>Bo Lima</p><p>Developer</p><p>Porto</p></div></div>
        <div class="card flat"><div class="merged"><p>Cy Rocha</p><p>Writer</p><p>Faro</p></div></div>
        <div class="stub"><div></div><p class="raised">Evora</p></div>`
      // The cards draw no edge, so how far their boxes moved alone decides. The first card's last line
      // falls out of it, 2 px further for its nudge, and the dropped card's just as far as if it hadn't
      // moved, since its lines move with it. The name's word runs out of its column into the next one.
      // The lifted lines go past their cards' tops on purpose, and past their bottom or their side
      // because the cards can't hold them. The next two cards' lines are in boxes whose offsets do
      // nothing: one isn't positioned, and the other is only its children's. The last line is raised
      // 12 px, and still goes past the bottom of its box: a move up is no reason to go past the bottom.
      expect(await checkPage({ '/': page }, { most: 10 })).toEqual([
        { level: 'layout', kind: 'spill', selector: '.card.member', text: 'Lisbon' },
        { level: 'layout', kind: 'spill', selector: '.card.dropped', text: 'Braga' },
        { level: 'layout', kind: 'spill', selector: 'p.name.lifted', text: 'Supercalifragilistic' },
        { level: 'layout', kind: 'spill', selector: '.card.short', text: 'Pepperoni, mushrooms, olives, onions, p…' },
        { level: 'layout', kind: 'spill', selector: '.card.wide', text: 'Pepperoni with extra cheese and mushroo…' },
        { level: 'layout', kind: 'spill', selector: '.card.still', text: 'Porto' },
        { level: 'layout', kind: 'spill', selector: '.card.flat', text: 'Faro' },
        { level: 'layout', kind: 'spill', selector: '.stub', text: 'Evora' },
      ])
    })

    test('text moved onto other text, a field or a picture spills: a label moved into the next card or column, or onto its field, a status line tucked onto an icon or onto its title', async () => {
      const page = `<style>
          body { margin: 0; font: 16px/24px sans-serif }
          p { margin: 0 }
          .stats { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; width: 320px; margin: 12px 16px }
          .stat { padding: 8px; border: 1px solid; border-radius: 4px }
          .label { font-size: 14px; line-height: 20px }
          .plain .stat { padding: 0; border: 0 }
          .pushed { position: relative; left: 96px }
          .slid { translate: 96px 0 }
          .bled { margin-right: -96px; white-space: nowrap; text-align: right }
          form { display: grid; grid-template-columns: 100px 1fr; align-items: center; gap: 8px; width: 320px; margin: 12px 16px; font-size: 14px }
          form label { position: relative; left: 24px }
          section { padding: 8px 16px }
          h2 { margin: 0 0 12px; font-size: 20px; line-height: 28px }
          .column { display: flex; flex-direction: column; gap: 8px }
          .status { font-size: 13px; line-height: 16px }
          .icon { display: block }
          .over { margin-top: -24px }
          .flush { margin-top: 16px; padding: 0 16px }
          .raised { position: relative; top: -8px }
          .onto { position: relative; top: -40px }
        </style>
        <div class="stats"><div class="stat"><p class="label pushed">Total revenue</p><p>$12k</p></div><div class="stat"><p class="label">Orders</p><p>340</p></div></div>
        <div class="stats"><div class="stat"><p class="label slid">Total revenue</p><p>$12k</p></div><div class="stat"><p class="label">Orders</p><p>340</p></div></div>
        <div class="stats"><div class="stat"><p class="label bled">Total revenue</p><p>$12k</p></div><div class="stat"><p class="label">Orders</p><p>340</p></div></div>
        <div class="stats plain"><div class="stat"><p class="label pushed">Total revenue</p><p>$12k</p></div><div class="stat"><p class="label">Orders</p><p>340</p></div></div>
        <form><div><label for="email">Email address</label></div><input id="email" value="ana@example.com"></form>
        <section><svg class="icon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" /></svg><div class="column"><p class="status over">Loading checkout</p><button type="button">Pay</button></div></section>
        <section class="flush"><div class="raised"><h2>Checkout</h2><p class="status onto">Loading checkout</p></div></section>`
      // The first stat's label is moved 96 px right, into the next stat: by an offset, a translation
      // and a margin that bleeds it and its text out of its box. Across the border of the first three,
      // and over the next stat's label in the last, which draw no edges. The form's label is moved onto
      // its field, the first status line onto the icon above its column, and the last onto its title,
      // which is in a box that moved too, but not with it, past the top of their section.
      expect(await checkPage({ '/': page }, { most: 10 })).toEqual([
        { level: 'layout', kind: 'spill', selector: '.stats:nth-child(1) .stat:nth-child(1)', text: 'Total revenue' },
        { level: 'layout', kind: 'spill', selector: '.stats:nth-child(2) .stat:nth-child(1)', text: 'Total revenue' },
        { level: 'layout', kind: 'spill', selector: '.stats:nth-child(3) .stat:nth-child(1)', text: 'Total revenue' },
        { level: 'layout', kind: 'spill', selector: '.stats.plain .stat:nth-child(1)', text: 'Total revenue' },
        { level: 'layout', kind: 'spill', selector: 'form div', text: 'Email address' },
        { level: 'layout', kind: 'spill', selector: '.column', text: 'Loading checkout' },
        { level: 'layout', kind: 'spill', selector: 'section.flush', text: 'Loading checkout' },
      ])
    })

    test("text moved across an edge its box draws spills: a title pulled across a border, a background, a shadow or an outline, a bar that bleeds out of a card, a line tucked across its column's border or its card's", async () => {
      const page = `<style>
          body { margin: 0; font: 16px/24px sans-serif }
          p { margin: 0 }
          .cards { display: grid; grid-template-columns: 1fr 1fr; gap: 0 16px; margin: 0 16px }
          .card { display: flow-root; margin: 20px 0; padding: 0 12px 8px }
          .title { margin-top: -14px; font-weight: 600 }
          .bordered { border: 1px solid #888888 }
          .filled { background: #eeeeee }
          .shadowed { box-shadow: 0 0 0 1px #888888 }
          .outlined { outline: 1px solid #888888 }
          .clear { border: 1px solid transparent; box-shadow: 0 0 #0000 }
          .box { width: 240px; margin: 20px 16px; border: 1px solid #888888; border-radius: 8px; background: #f4f4f4 }
          .bar { display: flex; justify-content: space-between; margin: 0 -8px }
          .rail, .boxed .column { display: flex; flex-direction: column }
          .rail { width: 200px; margin: 16px; border-left: 2px solid }
          .rail .status { margin: -8px 0 0 -8px }
          .boxed { width: 200px; margin: 16px; padding: 4px 8px; border: 1px solid }
          .boxed .status { margin-top: -12px }
          .status { font-size: 13px; line-height: 16px }
        </style>
        <div class="cards">
          <div class="card bordered"><p class="title">Order summary</p><p>2 items</p></div>
          <div class="card filled"><p class="title">Order summary</p><p>2 items</p></div>
          <div class="card shadowed"><p class="title">Order summary</p><p>2 items</p></div>
          <div class="card outlined"><p class="title">Order summary</p><p>2 items</p></div>
          <div class="card clear"><p class="title">Order summary</p><p>2 items</p></div>
        </div>
        <div class="box"><p style="padding: 8px">Report</p><div class="bar"><span>Share</span><span>Export</span></div></div>
        <div class="rail"><p class="status">Loading checkout</p><button type="button">Pay</button></div>
        <div class="boxed"><div class="column"><p class="status">Loading checkout</p><button type="button">Pay</button></div></div>`
      // The titles are pulled up across the top of their cards, which draw it with a border, a
      // background, a shadow and an outline; the last card's border and shadow don't show, and its
      // title isn't across anything. The bar's margins take its words out of a card with no padding,
      // across its border. The first status line is tucked across its column's left border; the
      // second goes past its column, which draws no edge, and across its card's border.
      expect(await checkPage({ '/': page }, { most: 10 })).toEqual([
        { level: 'layout', kind: 'spill', selector: '.card.bordered', text: 'Order summary' },
        { level: 'layout', kind: 'spill', selector: '.card.filled', text: 'Order summary' },
        { level: 'layout', kind: 'spill', selector: '.card.shadowed', text: 'Order summary' },
        { level: 'layout', kind: 'spill', selector: '.card.outlined', text: 'Order summary' },
        { level: 'layout', kind: 'spill', selector: '.box', text: 'Share', count: 2 },
        { level: 'layout', kind: 'spill', selector: '.rail', text: 'Loading checkout' },
        { level: 'layout', kind: 'spill', selector: '.boxed', text: 'Loading checkout' },
      ])
    })

    test('a badge goes over an edge on purpose only on a corner, with a background of its own: a pill across the top, a tag past the side, a bare label on the corner and a ribbon across both sides spill', async () => {
      const page = `<style>
          body { margin: 0; font: 16px/24px sans-serif }
          p { margin: 0 }
          .tile { display: flex; justify-content: space-between; align-items: start; width: 240px; margin: 24px 16px; padding-left: 16px; border: 1px solid }
          .tile p { margin: 8px 0 }
          .plan { width: 240px; margin: 24px 16px; border: 1px solid }
          .plan p { margin: 8px 16px }
          .pill, .tag, .ribbon { border-radius: 10px; background: #b00020; color: #ffffff }
          .pill, .tag, .ribbon, .mark { padding: 2px 6px; font-size: 12px; line-height: 16px }
          .plan .pill { width: max-content; margin: -12px auto 0 }
          .tag { translate: 50% 0 }
          .mark { translate: 50% -50% }
          .plan .ribbon { margin: -12px -8px 0; border-radius: 0 }
        </style>
        <div class="plan"><p class="pill">Most popular</p><p>Pro</p></div>
        <div class="tile"><p>Tacos</p><span class="tag">New</span></div>
        <div class="tile"><p>Nachos</p><span class="mark">Hot</span></div>
        <div class="plan"><p class="ribbon">Free shipping on every order</p></div>`
      // The pill is pulled up across the middle of its card's top, and the tag moved past its card's
      // side, not onto a corner. The label is on its card's corner, but draws nothing over the
      // border, and the ribbon is pulled across the top and both sides.
      expect(await checkPage({ '/': page })).toEqual([
        { level: 'layout', kind: 'spill', selector: '.plan:nth-child(1)', text: 'Most popular' },
        { level: 'layout', kind: 'spill', selector: '.tile:nth-child(2)', text: 'New' },
        { level: 'layout', kind: 'spill', selector: '.tile:nth-child(3)', text: 'Hot' },
        { level: 'layout', kind: 'spill', selector: '.plan:nth-child(4)', text: 'Free shipping on every order' },
      ])
    })

    test('text a box scales or turns past its card spills: only a translation is meant, by the size the box has before anything scales or turns it, and only one nothing scales, turns or takes into depth, and that parses', async () => {
      const page = `<style>
          body { margin: 0; font: 16px/24px sans-serif }
          p { margin: 0 }
          .card { display: flex; align-items: center; width: 200px; height: 48px; margin: 24px 16px; border: 1px solid transparent }
          .label { font-size: 12px; line-height: 16px }
          .grown { scale: 2; translate: -50% 0 }
          .big { transform: scale(2); translate: -50% 0 }
          .shrunk { scale: 0.5; transform: translateX(-40px) }
          .deep { transform: perspective(100px) translate3d(-40px, 0, -100px) }
          .side { height: 80px; margin: 24px 16px }
          .turned { width: 48px; white-space: nowrap; rotate: 90deg; transform: translateY(-20px) }
          .narrow { width: 9.75ch; margin: 16px; font: 16px/24px monospace }
          .shifted { width: max-content; translate: calc(4px - 1%) 0 }
        </style>
        <div class="card scaled"><p class="label grown">Sale</p></div>
        <div class="card doubled"><p class="label big">Sale</p></div>
        <div class="card halved"><p class="label shrunk">Sale</p></div>
        <div class="card pushed"><p class="label deep">Sale</p></div>
        <div class="side"><p class="label turned">New in</p></div>
        <div class="narrow"><p class="shifted">Quesadilla</p></div>`
      // The boxes draw no edge, so how far the labels moved alone decides. The first label is drawn at
      // twice its size, moved left by half its size before it grew: past the card by its growth. The
      // second grows by a transform instead, and moves by half its size before it grew all the same.
      // The next two are drawn at half their size, 20 px left: the scale halves the transform's 40 px,
      // and so does the perspective of a box pushed back, so the move isn't taken as meant. The fifth
      // is turned on its side, past the top of its box: rotate turns its transform's 20 px up into
      // 20 px right. The last word is wider than its column, and its box moved by a translation calc()
      // gives, which doesn't parse.
      expect(await checkPage({ '/': page }, { most: 10 })).toEqual([
        { level: 'layout', kind: 'spill', selector: '.card.scaled', text: 'Sale' },
        { level: 'layout', kind: 'spill', selector: '.card.doubled', text: 'Sale' },
        { level: 'layout', kind: 'spill', selector: '.card.halved', text: 'Sale' },
        { level: 'layout', kind: 'spill', selector: '.card.pushed', text: 'Sale' },
        { level: 'layout', kind: 'spill', selector: '.side', text: 'New in' },
        { level: 'layout', kind: 'spill', selector: '.narrow', text: 'Quesadilla' },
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

    test("what's open in the top layer: a menu the window's edge cuts, and one placed out of the box that hides what overflows it", async () => {
      const page = `<body style="margin: 0; font: 16px/24px sans-serif">
        <p>Poll</p>
        <div class="card" style="width: 200px; height: 80px; overflow: hidden; transform: translateX(0)">
          <button popovertarget="sort">Sort by</button>
          <div id="share" popover="manual" style="position: absolute; inset: 40px auto auto 300px; margin: 0; padding: 0; border: 0; width: 140px">Share this poll</div>
          <div id="sort" popover style="inset: 120px auto auto 0; margin: 0; padding: 0; border: 0; width: 120px; overflow: visible"><p class="option">Supercalifragilisticexpialidocious</p></div>
        </div>
        <div id="more" popover="manual" style="position: absolute; inset: 80px auto auto 300px; margin: 0; padding: 0; border: 0; width: 140px">More options</div>
        <script>for (const open of document.querySelectorAll('[popover]')) open.showPopover()</script>
      </body>`
      // The menus are in the top layer, out of the card that hides what overflows it, transformed as it
      // is. The share menu, in the card, and the one after it cross the window's right edge, as a box in
      // the page would, each once. The sort menu's word spills out of it.
      expect(await checkPage({ '/': page })).toEqual([
        {
          level: 'layout',
          kind: 'beyond',
          frame: 390,
          elements: [
            { selector: '#share', right: 440 },
            { selector: '#more', right: 440 },
          ],
        },
        { level: 'layout', kind: 'spill', selector: 'p.option', text: 'Supercalifragilisticexpialidocious' },
      ])
    })

    test("what's open in the top layer is checked inside, when it stays in the window: a row in it that the window's edge cuts", async () => {
      const page = `<body style="margin: 0; font: 16px/24px sans-serif">
        <div id="sort" popover style="inset: 40px auto auto 0; margin: 0; padding: 0; border: 0; width: 200px; overflow: visible">
          <div class="row" style="width: 500px">Most voted first</div>
        </div>
        <script>document.getElementById('sort').showPopover()</script>
      </body>`
      expect(await checkPage({ '/': page })).toEqual([{ level: 'layout', kind: 'beyond', frame: 390, elements: [{ selector: '.row', right: 500 }] }])
    })

    test("what's placed against an anchor counts as open, where it is: fixed against its anchor, or with a fallback to flip to; a box placed on its own is followed once it ends below the window a frame starts in", async () => {
      const page = `<style>
          body { margin: 0 }
          #here { anchor-name: --here; height: 40px }
          .box { width: 100px; height: 20px; margin: 0 0 4px }
          #tip { position: fixed; position-anchor: --here; top: anchor(bottom); left: 0 }
          #menu { position: absolute; top: anchor(--here bottom); left: 120px; position-try-fallbacks: flip-block }
          #plain { position: absolute; top: 300px; left: 0 }
          #empty { position: absolute; position-anchor: --here; top: anchor(bottom); left: 0; margin-top: 200px }
        </style>
        <div id="here">Here</div>
        <div class="box" id="tip">Tip</div><div class="box" id="menu">Menu</div><div class="box" id="plain">Plain</div><div id="empty"></div>`
      // Both below the anchor, at 40 to 60, and their margin, and the menu could flip. The box placed on
      // its own in the page ends at 320: past a window 100 px tall, it's followed and counts where it
      // ends; an empty one shows nothing.
      const tip = { x: 0, y: 40, width: 100, height: 20 }
      const menu = { x: 120, y: 40, width: 100, height: 20 }
      const plain = { x: 0, y: 300, width: 100, height: 20 }
      expect(await inPage({ '/': page }, (page) => Promise.all([call(page, 'openIn', 400), call(page, 'openIn', 100), call(page, 'openIn', null)]))).toEqual([
        { bottom: 64, placed: 0, boxes: [tip, menu], fallbacks: true },
        { bottom: 64, placed: 320, boxes: [tip, menu, plain], fallbacks: true },
        { bottom: 64, placed: 320, boxes: [tip, menu, plain], fallbacks: true },
      ])
    })

    test("the overlays fixed to the window that say what they are count as open, outside the top layer and shown; not what's in the page, hidden or out of sight", async () => {
      const page = `<style>
          body { margin: 0 }
          .wrapper { position: fixed; left: 0; top: 0; transform: translate(20px, 200px) }
          .box { width: 100px; height: 40px; margin: 0 }
        </style>
        <div class="wrapper"><div class="box" role="menu">Menu</div></div>
        <div class="box" role="dialog" style="position: fixed; left: 0; top: 500px">Dialog</div>
        <div class="box" role="status" style="margin-top: 500px">Saved</div>
        <div class="box" role="tooltip" style="position: fixed; left: 0; top: 400px; opacity: 0">Tip</div>
        <div class="box" role="listbox" style="position: fixed; left: 0; top: 400px; visibility: hidden">List</div>
        <div role="status" style="position: fixed; left: 0; top: 560px; width: 1px; height: 1px; overflow: hidden">Read aloud</div>
        <div id="share" popover="manual" style="inset: 450px auto auto 0; margin: 0; padding: 0; border: 0"><div class="box" role="dialog">Share</div></div>
        <script>document.getElementById('share').showPopover()</script>`
      // The popover with the dialog in it, at 450 to 490; the menu, placed by the wrapper it's in, at
      // 200 to 240; the dialog at 500 to 540, the lowest. Not the status in the page, which the
      // document's height counts, nor the tooltip and the listbox no one sees, nor what only a screen
      // reader reads. The wrapper, fixed below 100 px, is followed too.
      const [over, opened] = await inPage({ '/': page }, (page) => Promise.all([call(page, 'overBottom'), call(page, 'openIn', 100)]))
      expect(over).toBe(540)
      const menu = { x: 20, y: 200, width: 100, height: 40 }
      expect(opened).toEqual({ bottom: 540, placed: 240, boxes: [{ x: 0, y: 450, width: 100, height: 40 }, menu, { x: 0, y: 500, width: 100, height: 40 }, menu], fallbacks: false })
    })

    test("only what's shown is open: not an overlay the page leaves out (aria-hidden, inert), one closed out of the window, nor one that shows nothing; and what's fixed to the window ends where the window does", async () => {
      const page = `<style>
          body { margin: 0 }
          .box { width: 100px; height: 40px; margin: 0; background: #eee }
        </style>
        <div class="box" role="dialog" aria-hidden="true" style="position: fixed; left: 0; top: 100px">Hidden from a screen reader</div>
        <div inert><div class="box" role="menu" style="position: fixed; left: 0; top: 150px">Out of reach</div></div>
        <div class="box" role="status" style="position: fixed; left: 0; right: 0; bottom: 16px; transform: translateY(200%)">Closed snackbar</div>
        <div class="box" style="position: fixed; left: 0; right: 0; bottom: 0; height: 200px; transform: translateY(100%)">Closed drawer</div>
        <div class="box" role="dialog" style="position: fixed; top: 0; right: 0; height: 100vh; transform: translateX(100%)">Side drawer</div>
        <div role="status" aria-live="polite" style="position: fixed; right: 0; bottom: 0; width: 320px; padding: 16px"></div>
        <div role="status" style="position: fixed; left: 200px; top: 50px; width: 40px; height: 40px; background: #333"></div>
        <div class="box" role="alert" style="position: fixed; left: 0; top: 300px; height: 500px">Tall alert</div>`
      // The square that shows only its background, at 50 to 90, and the alert, at 300 to 800 but cut
      // where the window ends, at 600. None of the others, nor the drawer below the window, followed.
      const [over, opened] = await inPage({ '/': page }, (page) => Promise.all([call(page, 'overBottom'), call(page, 'openIn', 100)]))
      expect(over).toBe(600)
      expect(opened).toEqual({
        bottom: 600,
        placed: 0,
        boxes: [
          { x: 200, y: 50, width: 40, height: 40 },
          { x: 0, y: 300, width: 100, height: 500 },
        ],
        fallbacks: false,
      })
    })

    test("what shows something is open: text, an image, or a box painted in it, not what's hidden or transparent, or in a box that is; what's in the top layer stays fixed to the window in a moved box; and a box followed that's fixed to the window ends where the window does, and counts no more once it's hidden", async () => {
      const page = `<style>
          body { margin: 0 }
          .box { position: fixed; left: 0; width: 100px; height: 40px; margin: 0 }
        </style>
        <div class="box" role="tooltip" style="top: 100px">Only text</div>
        <div class="box" role="status" style="top: 150px"><svg width="20" height="20"></svg></div>
        <div class="box" role="status" style="top: 200px"><div style="height: 4px; background: #333"></div></div>
        <div class="box" role="dialog" style="top: 250px; background: #eee; visibility: hidden">Hidden</div>
        <div class="box" role="dialog" style="top: 300px; background: #eee; opacity: 0">Transparent</div>
        <div style="opacity: 0"><div class="box" role="dialog" style="top: 350px; background: #eee">In a transparent box</div></div>
        <div style="transform: translateX(0)">
          <div id="menu" popover="manual" style="inset: 450px auto auto 0; margin: 0; padding: 0; border: 0; width: 100px; height: 300px">In a moved box</div>
        </div>
        <div id="above" popover="manual" style="position: absolute; inset: -200px auto auto 0; margin: 0; padding: 0; border: 0; width: 100px; height: 40px">Above the page</div>
        <div class="box" id="low" style="left: 200px; top: 500px; height: 300px; background: #eee">Low</div>
        <script>
          document.getElementById('menu').showPopover()
          document.getElementById('above').showPopover()
        </script>`
      const [first, hidden] = await inPage({ '/': page }, async (page) => {
        const first = await call(page, 'openIn', 100)
        await page.evaluate(() => (document.getElementById('low')!.style.visibility = 'hidden'))
        return [first, await call(page, 'openIn', null)] as const
      })
      // The popover, at 450 to 750 but cut where the window ends, at 600, then the tooltip, the two
      // statuses, and the low box followed, at 500 to 800, cut there too; not the popover above the page
      const boxes = [
        { x: 0, y: 450, width: 100, height: 300 },
        { x: 0, y: 100, width: 100, height: 40 },
        { x: 0, y: 150, width: 100, height: 40 },
        { x: 0, y: 200, width: 100, height: 40 },
        { x: 200, y: 500, width: 100, height: 300 },
      ]
      expect(first).toEqual({ bottom: 600, placed: 600, boxes, fallbacks: false })
      expect(hidden).toEqual({ bottom: 600, placed: 0, boxes, fallbacks: false })
    })

    test("the boxes followed: placed against the window or the page and ending below the window a frame starts in, not as tall as the window, and cut where a box around them cuts them", async () => {
      const page = `<style>
          body { margin: 0 }
          .box { width: 100px; height: 40px; margin: 0 }
        </style>
        <div class="box" style="position: absolute; left: 0; top: 20px">Above</div>
        <div class="box" style="position: absolute; left: 0; top: 150px">Below</div>
        <div class="box" style="position: fixed; left: 200px; bottom: 16px">Toast</div>
        <div style="position: fixed; inset: 0; background: rgb(0 0 0 / 0.2)"></div>
        <div style="position: absolute; left: 0; top: 300px; width: 100px; height: 1px; background: black"></div>
        <div style="position: relative; margin-top: 400px; height: 60px">
          <div class="box" style="position: absolute; left: 0; top: 30px">Badge</div>
        </div>
        <div style="transform: translateX(0)"><div class="box" style="position: fixed; left: 0; top: 100px">Held</div></div>
        <div style="position: fixed; left: 0; top: 380px; width: 150px; height: 100px; overflow: hidden">
          <div class="box" style="position: absolute; left: 0; top: 80px; height: 200px">Shape</div>
        </div>`
      // In a window 600 px tall: the box below 100 px, the toast at 544 to 584, the card fixed at 380
      // to 480, and the shape placed in it, cut at its bottom. Not the box above, the backdrop as tall
      // as the window, nor the line; nor the badge placed in a box of the page's own, nor the box fixed
      // in a transformed one, which holds it in place of the window.
      expect(await inPage({ '/': page }, (page) => call(page, 'openIn', 100))).toEqual({
        bottom: 0,
        placed: 584,
        boxes: [
          { x: 0, y: 150, width: 100, height: 40 },
          { x: 200, y: 544, width: 100, height: 40 },
          { x: 0, y: 380, width: 150, height: 100 },
          { x: 0, y: 460, width: 100, height: 200 },
        ],
        fallbacks: false,
      })
    })

    test('a box that moves by itself, in the window the page built itself in, is no box to follow, then or later: one open counts only where it ends', async () => {
      const page = `<style>
          body { margin: 0 }
          .box { width: 100px; height: 40px; margin: 0 }
          @keyframes bob { to { top: 260px } }
          @keyframes sway { to { left: 40px } }
        </style>
        <div class="box" id="ticker" style="position: fixed; left: 0; bottom: 0">Ticker</div>
        <div class="box" style="position: absolute; left: 0; top: 200px; animation: bob 1s linear infinite alternate">Bob</div>
        <div class="box" style="position: fixed; left: 200px; bottom: 16px">Toast</div>
        <div class="box" id="hint" popover="manual" style="inset: 300px auto auto 0; padding: 0; border: 0; animation: sway 1s linear infinite alternate">Hint</div>
        <script>
          hint.showPopover()
          let x = 0
          const tick = () => { x = (x + 3) % 200; ticker.style.left = x + 'px'; requestAnimationFrame(tick) }
          requestAnimationFrame(tick)
        </script>`
      // The ticker, the bobbing box and the hint open over the page move frame by frame: only the toast
      // is followed, at 544 to 584, and the hint, open, ends at 340 wherever it sways
      const opened = await inPage({ '/': page }, async (page) => [await call(page, 'openIn', 100), await call(page, 'openIn', null)])
      const toast = { bottom: 340, placed: 584, boxes: [{ x: 200, y: 544, width: 100, height: 40 }], fallbacks: false }
      expect(opened).toEqual([toast, toast])
    })

    test("what's open is where it is in the page, scrolled as the page may be; what's fixed to the window is where the window has it", async () => {
      const page = `<style>
          body { margin: 0 }
          #field { anchor-name: --field; margin-top: 700px; height: 40px }
          #list { position: absolute; position-anchor: --field; top: anchor(bottom); left: 0; width: 100px; height: 100px; margin: 0 }
          #menu { inset: 50px auto auto 0; margin: 0; padding: 0; border: 0; width: 100px; height: 20px }
        </style>
        <div id="field">Field</div><div id="list">List</div><div style="height: 1200px"></div>
        <div id="menu" popover="manual">Menu</div>`
      const opened = await inPage({ '/': page }, async (page) => {
        await page.evaluate(() => {
          scrollTo(0, 400)
          document.getElementById('menu')!.showPopover()
        })
        return call(page, 'openIn', 100)
      })
      expect(opened).toEqual({
        bottom: 840,
        placed: 0,
        boxes: [
          { x: 0, y: 50, width: 100, height: 20 },
          { x: 0, y: 740, width: 100, height: 100 },
        ],
        fallbacks: false,
      })
    })

    test("what's open ends where it's drawn, or, still moving into place as it opens, where it lands", async () => {
      const page = `<style>
          body { margin: 0 }
          [popover] { inset: 100px auto auto 0; margin: 0 0 4px; padding: 0; border: 0; width: 100px; height: 50px }
          #nudged { translate: 0 20px }
          #sliding { transition: translate 60s linear }
          @starting-style { #sliding:popover-open { translate: 0 -80px } }
        </style>
        <div id="nudged" popover="manual">Nudged</div>
        <div id="sliding" popover="manual">Sliding</div>`
      // Nudged, it's drawn 20 px below its place, at 120 to 170; sliding for longer than the fit waits,
      // it lands at 100 to 150
      const bottoms = await inPage({ '/': page }, async (page) => {
        await page.evaluate(() => document.getElementById('nudged')!.showPopover())
        const nudged = await call(page, 'openIn', 100)
        await page.evaluate(() => {
          document.getElementById('nudged')!.hidePopover()
          document.getElementById('sliding')!.showPopover()
        })
        return [nudged.bottom, (await call(page, 'openIn', 100)).bottom]
      })
      expect(bottoms).toEqual([174, 154])
    })

    test('what opens is measured once it has moved into place, when that ends soon: where it lands, as drawn', async () => {
      const page = `<style>
          body { margin: 0 }
          #menu { inset: 100px auto auto 0; margin: 0; padding: 0; border: 0; width: 100px; height: 50px; translate: 0 20px; transition: translate 0.3s linear }
          @starting-style { #menu:popover-open { translate: 0 -80px } }
        </style>
        <div id="menu" popover="manual">Menu</div>`
      const opened = await inPage({ '/': page }, async (page) => {
        await page.evaluate(() => document.getElementById('menu')!.showPopover())
        return call(page, 'openIn', 100)
      })
      expect(opened.boxes).toEqual([{ x: 0, y: 120, width: 100, height: 50 }])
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

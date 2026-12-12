// A design as an image (client/picture.ts), as Copy image and Save image make it, and as the canvas
// draws its pictures when no browser out of sight can: drawn in a real browser and compared with a
// screenshot of the same frame. And what the copy of its page changes for it, decided without the page
// (core/drawing.ts).

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import type { drawDesign } from '../src/canvas/client/picture.ts'
import { xmlName, xmlText } from '../src/canvas/core/drawing.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, launchBrowser } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const PICTURE = join(import.meta.dir, '..', 'src', 'canvas', 'client', 'picture.ts')

describe('markup XML can hold', () => {
  test('names: no prefix but xml:, and only the characters XML 1.0 allows in a name', () => {
    for (const name of ['class', 'data-x', 'aria-label', 'viewBox', 'xml:lang', 'xmlns', 'x-data', 'x-on', '_private', 't\u{E9}', 'my-\u{E9}l\u{E9}ment', 'a.b', 'o-p', 'a\u{B7}\u{301}']) expect([name, xmlName(name)]).toEqual([name, true])
    // U+00B5, the micro sign, is a letter, but not one XML starts a name with
    for (const name of ['@click', ':class', 'x-on:click', 'v-on:click', '(click)', '[hidden]', '#ref', 'o:p', 'xlink:href', 'xmlns:foo', '1st', '-a', '.a', '\u{B5}', 'a b', '']) expect([name, xmlName(name)]).toEqual([name, false])
  })

  test("text: each character XML can't hold as the replacement character", () => {
    expect(xmlText('Pizza or tacos?\tYes\r\n')).toBe('Pizza or tacos?\tYes\r\n')
    expect(xmlText('a\0b\vc\x1Fd')).toBe('a\u{FFFD}b\u{FFFD}c\u{FFFD}d')
    // Half of a surrogate pair, as cutting a string can leave; a whole pair stays
    expect(xmlText('\u{1F355} \u{1F355}'.slice(0, -1))).toBe('\u{1F355} \u{FFFD}')
    expect(xmlText('\u{1F355}'.slice(1) + 'x\u{FFFE}\u{FFFF}')).toBe('\u{FFFD}x\u{FFFD}\u{FFFD}')
    expect(xmlText('\u{E000} \u{FFFD} \u{10FFFF}')).toBe('\u{E000} \u{FFFD} \u{10FFFF}')
  })
})

type Drawing = { drawDesign: typeof drawDesign }
interface Compared {
  /** Why it didn't draw. */
  error?: string
  /** The share of its pixels that differ from the screenshot's by more than antialiasing does. */
  differs?: number
}

describe.skipIf(BROWSER_PATH === undefined)('an image of a page, beside a screenshot of its frame', () => {
  const ORIGIN = 'http://melzin.test'
  const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml' }
  const files = new Map<string, string>()
  let browser: Browser
  let page: Page
  let pages = 0

  beforeAll(async () => {
    // The drawing code for the page, which offers it as window.drawing
    const dir = await mkdtemp(join(tmpdir(), 'melzin-drawing-'))
    let script: string
    try {
      const entry = join(dir, 'entry.ts')
      await writeFile(entry, `import { drawDesign } from ${JSON.stringify(PICTURE)}\nObject.assign(window, { drawing: { drawDesign } })\n`)
      const built = await Bun.build({ entrypoints: [entry], target: 'browser', format: 'iife' })
      if (!built.success) throw new AggregateError(built.logs, 'the drawing code did not build')
      script = await built.outputs[0]!.text()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
    // With its scrollbars, as the image draws them
    browser = await launchBrowser({ ignoreDefaultArgs: ['--hide-scrollbars'] })
    page = await browser.newPage({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 })
    await page.route(`${ORIGIN}/**`, (route) => {
      const path = new URL(route.request().url()).pathname
      const body = path === '/' ? '<!DOCTYPE html><html><body style="margin: 0"></body></html>' : files.get(path)
      return body === undefined ? route.fulfill({ status: 404 }) : route.fulfill({ status: 200, contentType: TYPES[extname(path)] ?? 'text/plain', body })
    })
    await page.goto(`${ORIGIN}/`)
    await page.addScriptTag({ content: script })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
  }, HOOK_TIMEOUT)

  /**
   * Shows `html` in a frame `width` × `height` px, as the canvas does, then shoots the frame and draws
   * it: why it didn't draw, or how much of it differs from the screenshot.
   */
  async function compare(html: string, { width = 320, height = 240 } = {}): Promise<Compared> {
    const path = `/page-${++pages}.html`
    files.set(path, html)
    await page.evaluate(
      async ([path, width, height]) => {
        const iframe = document.createElement('iframe')
        iframe.style.cssText = `position: absolute; left: 0; top: 0; width: ${width}px; height: ${height}px; border: 0`
        iframe.src = path
        await new Promise((resolve) => {
          iframe.onload = resolve
          document.body.replaceChildren(iframe)
        })
        await iframe.contentDocument!.fonts.ready
        // What it does as it loads, and its first frames
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      },
      [path, width, height] as const,
    )
    const shot = (await page.screenshot({ clip: { x: 0, y: 0, width, height } })).toString('base64')
    return page.evaluate(
      async ([shot, width, height]) => {
        const iframe = document.querySelector('iframe')!
        let drawn: HTMLCanvasElement
        try {
          drawn = await (window as unknown as { drawing: Drawing }).drawing.drawDesign(iframe, { width, height, scale: 1 })
        } catch (error) {
          return { error: error instanceof Error ? error.message : String(error) }
        }
        const frame = document.createElement('canvas')
        frame.width = width
        frame.height = height
        frame.getContext('2d')!.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob()), 0, 0)
        const a = frame.getContext('2d')!.getImageData(0, 0, width, height).data
        const b = drawn.getContext('2d')!.getImageData(0, 0, width, height).data
        let differ = 0
        for (let at = 0; at < a.length; at += 4) {
          if (Math.max(Math.abs(a[at]! - b[at]!), Math.abs(a[at + 1]! - b[at + 1]!), Math.abs(a[at + 2]! - b[at + 2]!)) > 32) differ++
        }
        return { differs: differ / (width * height) }
      },
      [shot, width, height] as const,
    )
  }

  /** That it drew, and the image looks like the frame: at most 1% of it differs. */
  function expectLike({ error, differs }: Compared): void {
    expect(error).toBeUndefined()
    expect(differs!).toBeLessThan(0.01)
  }

  /** A page of `body`, with `css`. */
  const html = (body: string, css = '') => `<!DOCTYPE html>\n<html>\n<head>\n<style>\n${css}\n</style>\n</head>\n<body>\n${body}\n</body>\n</html>\n`
  const BOXES = 'body { margin: 0 } .box { width: 120px; height: 60px; margin: 10px; background: #2f6fde } .box.on { background: #d92d20 }'

  test("markup XML can't hold: attributes that bind events, comments with --, a prefix, odd characters", async () => {
    const page = html(
      `<!-- the boxes -- one red -->
      <div class="box" @click="go()" x-on:click="go()" :class="{ on: true }" (click)="go()" [hidden]="false" #ref></div>
      <!--ends with a dash--->
      <p class="box on">Word<o:p class="box"></o:p></p>
      <template><!-- a -- b --><p @click="go()"></p></template>
      <div class="box odd" id="odd"></div>
      <input class="odd" id="field">
      <script>
        document.getElementById('odd').setAttribute('title', 'a\\u0001b')
        document.getElementById('odd').append('\\u000B \\uD83D')
        document.getElementById('field').value = 'a\\u0001'
      </script>`,
      // The frame shows a control character as a box with its name in it, the image as U+FFFD
      `${BOXES} .odd { color: transparent }`,
    )
    expectLike(await compare(page, { height: 320 }))
  })
})

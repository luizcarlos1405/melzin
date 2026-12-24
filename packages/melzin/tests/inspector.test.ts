// The inspector, which the commands add to a design's page to measure it from inside: the built
// script (dist/canvas/client/inspector.js) offers its functions on window.__melzinInspector, and
// names an element with a selector that finds it and nothing else, leaving out class names a build
// makes up.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { generatedPattern, looksGenerated } from '../src/canvas/client/elements.ts'
import { INSPECTOR_GLOBAL, type Inspector } from '../src/canvas/core/inspector.ts'
import { SCOPING_CLASS } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, launchBrowser } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const INSPECTOR = join(import.meta.dir, '..', 'dist', 'canvas', 'client', 'inspector.js')
const ELEMENTS = join(import.meta.dir, '..', 'src', 'canvas', 'client', 'elements.ts')

test('class names a build makes up', () => {
  for (const name of ['svelte-1x2y3z', 'css-1abc2de-Button', '_abc12', 'Button_label__3xK9q', 'sc-a1b2c3d4']) expect([name, looksGenerated(name)]).toEqual([name, true])
  for (const name of ['text-2xl', 'col-6', 'icon-24px', 'h-12', 'w-1/2', 'grid-cols-12', 'title', 'option', 'mt-4']) expect([name, looksGenerated(name)]).toEqual([name, false])
})

test("class names the server side says the build makes up: Svelte's scoping class, whatever its hash", () => {
  const scoping = generatedPattern(SCOPING_CLASS)
  expect(['svelte-qweyia', 'svelte-1x2y3z', 'svelte', 'card'].map((name) => looksGenerated(name, scoping))).toEqual([true, true, false, false])
  // The canvas knows no framework: told nothing, a hash with no digit is like any word
  expect(looksGenerated('svelte-qweyia')).toBe(false)
  expect(generatedPattern('[')).toBeUndefined()
})

describe.skipIf(BROWSER_PATH === undefined)('in a page', () => {
  let browser: Browser
  let page: Page

  beforeAll(async () => {
    browser = await launchBrowser()
    page = await browser.newPage({ viewport: { width: 390, height: 600 } })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
  }, HOOK_TIMEOUT)

  /** Loads the page, with elements.ts's functions on window.elements. */
  async function load(html: string): Promise<void> {
    await page.setContent(html)
    const source = new Bun.Transpiler({ loader: 'ts' }).transformSync(await Bun.file(ELEMENTS).text())
    await page.addScriptTag({ type: 'module', content: `${source}\nwindow.elements = { selectorOf, textOf }` })
    await page.waitForFunction(() => 'elements' in window)
  }

  type Elements = { selectorOf(el: Element): string; textOf(el: Element, most?: number): string }
  const selectors = () => page.evaluate(() => [...document.querySelectorAll('[data-at]')].map((el) => (window as unknown as { elements: Elements }).elements.selectorOf(el)))
  const texts = () => page.evaluate(() => [...document.querySelectorAll('[data-at]')].map((el) => (window as unknown as { elements: Elements }).elements.textOf(el)))

  test('names each element with a selector that finds it and nothing else', async () => {
    await load(`
      <main>
        <h1 class="title svelte-1x2y3z" data-at>Pizza or tacos?</h1>
        <ul class="options">
          <li class="option svelte-1x2y3z" data-at>Pizza</li>
          <li class="option svelte-1x2y3z" data-at>Tacos</li>
        </ul>
        <div class="card text-2xl"><button data-at>Vote</button></div>
        <div class="card"><button data-at>Vote for this one, the one with the longest name</button></div>
        <form id="search" data-at><input placeholder="Search" data-at><span><span data-at>deep</span></span></form>
        <img alt="A chart of the votes" src="data:," data-at>
      </main>`)
    const found = await selectors()
    expect(found).toEqual([
      'h1.title',
      'li.option:nth-child(1)',
      'li.option:nth-child(2)',
      '.card.text-2xl button',
      '.card:nth-child(4) button',
      '#search',
      'input',
      'span:nth-child(1)',
      'img',
    ])
    // Each finds its element, and only it
    const each = await page.evaluate((found) => found.map((selector, index) => document.querySelectorAll(selector).length === 1 && document.querySelectorAll(selector)[0] === document.querySelectorAll('[data-at]')[index]), found)
    expect(each.every(Boolean)).toBe(true)
    expect(await texts()).toEqual(['Pizza or tacos?', 'Pizza', 'Tacos', 'Vote', 'Vote for this one, the one with the lon…', 'deep', 'Search', 'deep', 'A chart of the votes'])
    expect(await page.evaluate(() => [document.documentElement, document.body].map((el) => (window as unknown as { elements: Elements }).elements.selectorOf(el)))).toEqual(['html', 'body'])
  })

  test('one element around it when that finds it; else its path, from the nearest id or the body', async () => {
    await load(`
      <section><div><p>A</p><p>B</p></div><div><p>A</p><p data-at>B</p></div></section>
      <section><div><p>A</p><p data-at>B</p></div></section>
      <ul id="first"><li><a>x</a><a>y</a></li><li><a>x</a><a data-at>y</a></li></ul>
      <ul><li><a>x</a><a>y</a></li><li><a>x</a><a data-at>y</a></li></ul>`)
    const found = await selectors()
    expect(found).toEqual([
      'div:nth-child(2) p:nth-child(2)',
      'section:nth-child(2) p:nth-child(2)',
      '#first > li:nth-child(2) > a:nth-child(2)',
      'body > ul:nth-child(4) > li:nth-child(2) > a:nth-child(2)',
    ])
    const each = await page.evaluate((found) => found.map((selector, index) => document.querySelectorAll(selector).length === 1 && document.querySelectorAll(selector)[0] === document.querySelectorAll('[data-at]')[index]), found)
    expect(each).toEqual([true, true, true, true])
  })

  test("the built inspector offers its functions, and reads what a Melzin frame says by its shape", async () => {
    await page.setContent('<style>body { margin: 0 }</style><div style="height: 1234px">Tall</div><vite-error-overlay></vite-error-overlay>')
    await page.addScriptTag({ path: INSPECTOR })
    const inspector = (name: keyof Inspector, ...args: unknown[]) =>
      page.evaluate(([global, name, args]) => (window as unknown as Record<string, Record<string, (...args: unknown[]) => unknown>>)[global as string]![name as string]!(...(args as unknown[])), [INSPECTOR_GLOBAL, name, args] as const)

    expect(await page.evaluate((global) => Object.keys((window as unknown as Record<string, object>)[global]!).sort(), INSPECTOR_GLOBAL)).toEqual(['ask', 'changed', 'check', 'contentHeight', 'contentIn', 'holdPlaces', 'inspect', 'openIn', 'overBottom', 'said', 'settle', 'shootBox', 'sized'])
    await inspector('settle')
    expect(await inspector('contentHeight')).toBe(1234)
    // Nothing's open in this page, and its window is as tall as the tab's
    expect(await inspector('openIn', 100)).toEqual({ bottom: 0, placed: 0, boxes: [], fallbacks: false })
    expect(await inspector('overBottom')).toBe(0)
    expect(await inspector('sized', 600)).toBe(true)
    // Measured as soon as its window is that tall, then watched: it changes itself, here an attribute
    expect(await inspector('contentIn', 600)).toBe(1234)
    expect(await inspector('changed')).toBe(false)
    await page.evaluate(() => (document.body.dataset.changed = ''))
    expect(await inspector('changed')).toBe(true)
    await inspector('holdPlaces', true)
    expect(await page.evaluate(() => document.adoptedStyleSheets.length)).toBe(1)
    await inspector('holdPlaces', false)
    expect(await page.evaluate(() => document.adoptedStyleSheets.length)).toBe(0)
    expect(await inspector('said')).toBeNull()
    // The server's overlays, like Vite's, are about every page connected to it, so they go before measuring
    expect(await inspector('check', { fixedHeight: false, overlays: ['vite-error-overlay'] })).toBeArray()
    expect(await page.evaluate(() => document.querySelector('vite-error-overlay'))).toBeNull()
    expect(await inspector('inspect', {})).toMatchObject({ rows: expect.any(Array) })
    expect(await inspector('shootBox', {})).toMatchObject({ box: { x: 0, y: 0, width: 390, height: 1234 }, matches: 1 })

    await page.evaluate(() => {
      Object.assign(window, {
        __melzin: { status: 'error', error: 'boom', errors: ['boom', 3], failedWhile: 'rendering', story: { id: 'src-poll--as-designed', file: 'src/Poll.stories.ts', story: 'AsDesigned', title: 'Poll' }, events: [] },
      })
    })
    expect(await inspector('said')).toEqual({
      status: 'error',
      error: 'boom',
      errors: ['boom'],
      failedWhile: 'rendering',
      story: { id: 'src-poll--as-designed', file: 'src/Poll.stories.ts', story: 'AsDesigned' },
    })
    await page.evaluate(() => Object.assign(window, { __melzin: { status: 'done', errors: [] } }))
    expect(await inspector('said')).toBeNull()
  })
})

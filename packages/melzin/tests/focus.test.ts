// A page's own focus, in a frame that says so: for the page's scripts it's as the browser's, and the
// tab's stays where it was, whatever the pages in its frames do.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Browser, Frame, Page } from 'playwright-core'
import { withProbe } from '../src/canvas/probe.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, launchBrowser } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

/** A page with what can take the focus and what can't, and a list that scrolls. */
const PAGE = `<!doctype html>
<html>
<head><title>Page</title></head>
<body>
<input id="first"><input id="second">
<button id="sends-in" onfocus="document.getElementById('first').focus()">In</button>
<button id="sends-out" onblur="document.getElementById('first').focus()">Out</button>
<a id="link" href="#">Link</a><a id="no-link">Not a link</a><p id="text">Text</p><p id="tabindex" tabindex="-1">Text</p>
<div id="editable" contenteditable><b id="in-editable">Bold</b></div>
<button id="disabled" disabled>No</button><fieldset disabled><button id="in-disabled">No</button></fieldset>
<div inert><button id="in-inert">No</button></div>
<button id="invisible" style="visibility: hidden">No</button><button id="not-shown" hidden>No</button>
<details><summary id="summary">More</summary><button id="in-closed">No</button></details>
<svg width="20" height="20"><g id="svg" tabindex="0"><rect width="20" height="20" /></g></svg>
<div id="host"></div>
<div id="list" style="height: 100px; overflow: auto">${Array.from({ length: 30 }, (_, index) => `<button id="row-${index}" style="display: block; height: 30px">Row</button>`).join('')}</div>
<dialog id="open" open>Open</dialog><dialog id="dialog"><input id="in-dialog"></dialog>
<script>
  host.attachShadow({ mode: 'open' }).innerHTML = '<input id="in-shadow">'
  // What the page hears of the focus, and where it is meanwhile
  window.named = (node) => node === null ? 'nothing' : node === window ? 'the window' : node.id || node.localName
  window.heard = []
  for (const type of ['focus', 'focusin', 'blur', 'focusout']) {
    addEventListener(type, (event) => heard.push((event.bubbles ? 'bubbling ' : '') + type + ' ' + named(event.target) + ', other: ' + named(event.relatedTarget) + ', on ' + named(document.activeElement)), true)
  }
</script>
</body>
</html>
`

interface Globals {
  heard: string[]
  named(node: unknown): string
}

describe.skipIf(BROWSER_PATH === undefined)("a page's own focus", () => {
  let server: Server
  let origin: string
  let browser: Browser
  let tab: Page
  let pages: [Frame, Frame]

  beforeAll(async () => {
    server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://focus.invalid')
      response.setHeader('Content-Type', 'text/html')
      const frame = `<iframe src="/page"${url.pathname === '/own' ? ' data-focus="own"' : ''}></iframe>`
      response.end(url.pathname === '/page' ? withProbe(PAGE) : `<!doctype html><input id="search">${frame}${frame}`)
    }).listen(0)
    origin = `http://localhost:${(server.address() as AddressInfo).port}`
    browser = await launchBrowser()
    tab = await browser.newPage()
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    server?.close()
  }, HOOK_TIMEOUT)

  /** Opens a tab with the page in two frames, with the keyboard in a field beside them. */
  async function open(path: '/own' | '/shared'): Promise<void> {
    await tab.goto(origin + path)
    await tab.locator('#search').focus()
    pages = tab.frames().slice(1) as [Frame, Frame]
  }
  const keyboard = () => tab.evaluate(() => document.activeElement?.localName)
  const active = (page: Frame) => page.evaluate(() => (window as unknown as Globals).named(document.activeElement))
  const heard = (page: Frame) => page.evaluate(() => (window as unknown as Globals).heard.splice(0))

  /** Moves the focus about a page: what its scripts hear and see. */
  const tour = async (page: Frame) =>
    page.evaluate(async () => {
      const { heard, named } = window as unknown as Globals
      const $ = (id: string) => document.getElementById(id)!
      const rendered = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))
      const seen: Record<string, unknown> = { hasFocus: document.hasFocus() }
      heard.length = 0
      $('first').focus()
      $('second').focus()
      $('second').focus()
      $('first').blur()
      seen.kept = named(document.activeElement)
      $('second').blur()
      seen.moved = heard.splice(0)

      // Listeners that move it elsewhere while it moves
      $('second').focus()
      $('sends-in').focus()
      $('sends-out').focus()
      $('second').focus()
      seen.sent = heard.splice(0)

      seen.can = [...document.querySelectorAll<HTMLElement>('input, button:not([id^="row"]), a, p, div:not(#list), b, summary, g, dialog')].filter((el) => {
        ;(document.activeElement as HTMLElement).blur()
        el.focus()
        return document.activeElement === el
      }).map((el) => el.id)
      $('first').focus()
      heard.length = 0

      const { shadowRoot } = $('host')
      shadowRoot!.querySelector('input')!.focus()
      seen.inShadow = [named(document.activeElement), named(shadowRoot!.activeElement), ...heard.splice(0)]
      $('first').focus()
      seen.outOfShadow = [named(document.activeElement), named(shadowRoot!.activeElement), ...heard.splice(0)]

      $('row-12').focus({ preventScroll: true })
      const scrolls = [$('list').scrollTop]
      for (const row of [20, 21, 29, 0]) {
        $(`row-${row}`).focus()
        scrolls.push($('list').scrollTop)
      }
      seen.scrolls = scrolls

      // What has it loses it when it can't have it any more
      const lost: string[] = []
      for (const lose of [(el: HTMLInputElement) => (el.disabled = true), (el: HTMLInputElement) => (el.hidden = true), (el: HTMLInputElement) => el.remove()]) {
        const field = document.body.appendChild(document.createElement('input'))
        field.focus()
        const had = document.activeElement === field
        lose(field)
        await rendered()
        lost.push(`${had} ${named(document.activeElement)}`)
      }
      seen.lost = lost
      return seen
    })

  test("for its scripts it's as the browser's: the events, what can take it, the scrolling, and losing it", async () => {
    await tab.goto(`${origin}/page`)
    const browsers = await tour(tab.mainFrame())
    expect(browsers.can).toEqual(['first', 'second', 'sends-out', 'link', 'tabindex', 'editable', 'summary', 'svg', 'open'])
    await open('/own')
    expect(await tour(pages[0])).toEqual(browsers)
    expect(await keyboard()).toBe('input')
  })

  test("pages side by side each keep theirs, and the tab's stays where it was; without it, they share the tab's", async () => {
    const focusBoth = async () => {
      for (const page of pages) await page.evaluate(() => document.getElementById('first')!.focus())
    }
    await open('/own')
    await focusBoth()
    expect([await active(pages[0]), await active(pages[1]), await keyboard()]).toEqual(['first', 'first', 'input'])
    expect(await heard(pages[0])).toEqual(['focus first, other: nothing, on first', 'bubbling focusin first, other: nothing, on first'])
    await open('/shared')
    await focusBoth()
    expect([await active(pages[0]), await active(pages[1]), await keyboard()]).toEqual(['body', 'first', 'iframe'])
  })

  test("it stays where it is as the tab's comes and goes, as when a dialog opens, and the page hears nothing of that", async () => {
    await open('/own')
    const [page] = pages
    await page.evaluate(() => document.getElementById('first')!.focus())
    await heard(page)
    await page.evaluate(() => (document.getElementById('dialog') as HTMLDialogElement).showModal())
    expect(await keyboard()).toBe('iframe')
    await tab.locator('#search').focus()
    expect([await keyboard(), await active(page), await heard(page)]).toEqual(['input', 'first', []])
  })

  test("in a page out of sight, it moves without a word, as a browser's does, for user-event to say", async () => {
    await open('/own')
    const [page] = pages
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true })
      document.getElementById('first')!.focus()
    })
    expect([await active(page), await heard(page)]).toEqual(['first', []])
  })
})

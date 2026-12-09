// A page's own focus, in a frame that says so: for the page's scripts it's as the browser's, and the
// tab's stays where it was, whatever the pages in its frames do.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Browser, Frame, Page } from 'playwright-core'
import { withProbe } from '../src/canvas/probe.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, eventually, launchBrowser } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

/** A page with what can take the focus and what can't, a list that scrolls, and dialogs and a popover that move it. */
const PAGE = `<!doctype html>
<html>
<head><title>Page</title></head>
<body>
<input id="first"><input id="second"><select id="select"><option>One</option></select><textarea id="textarea"></textarea>
<button id="sends-in" onfocus="document.getElementById('first').focus()">In</button>
<button id="sends-out" onblur="document.getElementById('first').focus()">Out</button>
<a id="link" href="#">Link</a><a id="no-link">Not a link</a><p id="text">Text</p><p id="tabindex" tabindex="-1">Text</p>
<div id="editable" contenteditable><b id="in-editable">Bold</b></div>
<button id="disabled" disabled>No</button><fieldset disabled><button id="in-disabled">No</button></fieldset>
<div inert><button id="in-inert">No</button></div>
<button id="invisible" style="visibility: hidden">No</button><button id="not-shown" hidden>No</button>
<details><summary id="summary">More</summary><button id="in-closed">No</button></details>
<svg width="20" height="20"><g id="svg" tabindex="0"><rect width="20" height="20" /></g></svg>
<div id="host"></div><div id="delegating"></div><div id="component"></div>
<div id="list" style="height: 100px; overflow: auto">${Array.from({ length: 30 }, (_, index) => `<button id="row-${index}" style="display: block; height: 30px">Row</button>`).join('')}</div>
<dialog id="open" open>Open</dialog><dialog id="dialog"><button id="closes">Close</button><input id="in-dialog"></dialog>
<dialog id="asks"><button>Close</button><input id="asked" autofocus></dialog>
<button id="toggles" popovertarget="popover">Toggle</button><div id="popover" popover><input id="in-popover"></div>
<script>
  host.attachShadow({ mode: 'open' }).innerHTML = '<input id="in-shadow">'
  delegating.attachShadow({ mode: 'open', delegatesFocus: true }).innerHTML = '<span>Text</span><input id="delegate">'
  component.attachShadow({ mode: 'open' }).innerHTML = '<dialog><input id="in-component"></dialog>'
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
      const pages: Record<string, string> = {
        '/page': withProbe(PAGE),
        // The same page, with a field that asks for the focus as it loads
        '/asking': withProbe(PAGE.replace('<input id="second">', '<input id="second" autofocus>')),
        '/beside': '<!doctype html><input id="search">',
      }
      response.end(pages[url.pathname] ?? `<!doctype html><input id="search">${frame}${frame}`)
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

      seen.can = [...document.querySelectorAll<HTMLElement>('input, select, textarea, button:not([id^="row"]), a, p, div:not(#list), b, summary, g, dialog')].filter((el) => {
        ;(document.activeElement as HTMLElement).blur()
        el.focus()
        return document.activeElement === el
      }).map((el) => el.id)
      $('first').focus()
      heard.length = 0

      // Text that's written in gets the caret
      $('editable').focus()
      seen.caret = $('editable').contains(getSelection()!.anchorNode)
      // A shadow root that delegates the focus passes it on
      $('delegating').focus()
      seen.delegated = [named(document.activeElement), named($('delegating').shadowRoot!.activeElement)]
      $('first').focus()
      heard.length = 0

      // A dialog that opens takes the focus, which a field in it can then take; as the dialog closes,
      // the browser gives it back to what had it
      const dialog = $('dialog') as HTMLDialogElement
      dialog.showModal()
      const opened = named(document.activeElement)
      $('in-dialog').focus()
      dialog.close()
      seen.dialog = [opened, named(document.activeElement), ...heard.splice(0)]
      // One whose field asks for it gives it to that field
      const asks = $('asks') as HTMLDialogElement
      asks.showModal()
      seen.asked = named(document.activeElement)
      asks.close()
      // A popover gives it back as well
      $('toggles').focus()
      heard.length = 0
      $('popover').showPopover()
      $('in-popover').focus()
      $('popover').hidePopover()
      seen.popover = [named(document.activeElement), ...heard.splice(0)]
      $('first').focus()
      heard.length = 0
      // One in a shadow root, as a web component's, gives it to its field in there
      const component = $('component').shadowRoot!
      component.querySelector('dialog')!.showModal()
      seen.component = [named(document.activeElement), named(component.activeElement), ...heard.splice(0)]
      component.querySelector('dialog')!.close()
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

      // What has it loses it when it can't have it any more, and doesn't get it back once it can. Taken
      // out, it loses it too, but only the field hears of it: Chromium tells the page as the field goes,
      // and the page's own focus learns of it once it's gone.
      const ways: Record<string, (field: HTMLInputElement) => void> = {
        disabled: (field) => (field.disabled = true),
        hidden: (field) => (field.hidden = true),
        'taken out': (field) => field.remove(),
      }
      const lost: string[] = []
      for (const [way, lose] of Object.entries(ways)) {
        const field = document.body.appendChild(document.createElement('input'))
        field.focus()
        const had = document.activeElement === field
        heard.length = 0
        lose(field)
        await rendered()
        const after = named(document.activeElement)
        field.disabled = false
        field.hidden = false
        document.body.append(field)
        await rendered()
        const told = heard.splice(0).join('; ')
        lost.push(`${way}: ${had}, ${after}, then ${named(document.activeElement)}${way === 'taken out' ? '' : `: ${told}`}`)
        field.remove()
      }
      seen.lost = lost
      return seen
    })

  test("for its scripts it's as the browser's: the events, what can take it, the scrolling, and losing it", async () => {
    await tab.goto(`${origin}/page`)
    const browsers = await tour(tab.mainFrame())
    expect(browsers.can).toEqual(['first', 'second', 'select', 'textarea', 'sends-out', 'link', 'tabindex', 'editable', 'summary', 'svg', 'delegating', 'open', 'toggles'])
    await open('/own')
    expect(await tour(pages[0])).toEqual(browsers)
    // The dialogs and the popover had the tab's focus for a moment, and the page gave it back. On the
    // canvas, client/keys.ts gives it to what had it there.
    expect(await keyboard()).not.toBe('iframe')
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

  test("where the browser moves the tab's focus, as into a dialog that opens, the page's own goes, and the tab's leaves the page", async () => {
    await open('/own')
    const [page] = pages
    await page.evaluate(() => document.getElementById('first')!.focus())
    await heard(page)
    await page.evaluate(() => (document.getElementById('dialog') as HTMLDialogElement).showModal())
    await eventually(async () => expect(await keyboard()).toBe('body'))
    expect([await active(page), await heard(page)]).toEqual([
      'closes',
      ['blur first, other: closes, on body', 'bubbling focusout first, other: closes, on body', 'focus closes, other: first, on closes', 'bubbling focusin closes, other: first, on closes'],
    ])
    // The page hears nothing of the tab's coming and going
    await tab.locator('#search').focus()
    expect([await keyboard(), await active(page), await heard(page)]).toEqual(['input', 'closes', []])
  })

  test('a field that asks for the focus as its page loads gets the page’s, and the tab’s leaves the page', async () => {
    await tab.goto(`${origin}/beside`)
    await tab.evaluate(() => {
      const frame = document.createElement('iframe')
      frame.dataset.focus = 'own'
      frame.src = '/asking'
      document.body.append(frame)
    })
    const page = (await (await tab.waitForSelector('iframe')).contentFrame())!
    await eventually(async () => expect(await active(page)).toBe('second'))
    await eventually(async () => expect(await keyboard()).toBe('body'))
  })

  test("in a tab that isn't in use, where the browser moves the tab's focus without a word, the page's own goes all the same", async () => {
    await tab.goto(`${origin}/page`)
    const browsers = await tour(tab.mainFrame())
    const context = await browser.newContext()
    try {
      const unused = await context.newPage()
      const devtools = await context.newCDPSession(unused)
      /** Opens a page in a tab out of use, as beside an editor: the browser sends no focus events then. */
      const openUnused = async (path: string) => {
        await unused.goto(origin + path)
        await devtools.send('Emulation.setFocusEmulationEnabled', { enabled: false }) // which loading a page turns on
        await (await context.newPage()).bringToFront()
        expect(await unused.evaluate(() => document.hasFocus())).toBe(false)
      }

      // To a field that asks for it as its page loads
      await openUnused('/beside')
      await unused.evaluate(() => {
        const frame = document.createElement('iframe')
        frame.dataset.focus = 'own'
        frame.src = '/asking'
        document.body.append(frame)
      })
      const asking = (await (await unused.waitForSelector('iframe')).contentFrame())!
      await eventually(async () => expect(await active(asking)).toBe('second'))

      await openUnused('/own')
      const [page] = unused.frames().slice(1) as [Frame, Frame]
      expect(await tour(page)).toEqual(browsers)
      // Into a dialog that opens, for a page that doesn't ask too
      const told = await page.evaluate(async () => {
        const { heard } = window as unknown as Globals
        document.getElementById('first')!.focus()
        heard.length = 0
        ;(document.getElementById('dialog') as HTMLDialogElement).showModal()
        await Promise.resolve()
        return heard.splice(0)
      })
      expect(told).toEqual(['blur first, other: closes, on body', 'bubbling focusout first, other: closes, on body', 'focus closes, other: first, on closes', 'bubbling focusin closes, other: first, on closes'])
    } finally {
      await context.close()
    }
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

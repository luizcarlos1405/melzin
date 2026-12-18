// A page's own focus, in a frame that says so: for the page's scripts it's as the browser's, its styles
// for the focus show as in a tab of its own, and the tab's focus stays where it was, whatever the pages
// in its frames do.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Browser, Frame, Page } from 'playwright-core'
import { focusSelector } from '../src/canvas/focus.ts'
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

/**
 * A page whose styles show the focus: a menu that :focus-within opens, as a dropdown does, and one that
 * daisyUI's way closes, focus rings, rules in at-rules, nested, in a stylesheet it links, and in a shadow
 * root, and a rule of the same specificity after :focus, which wins.
 */
const STYLED = `<!doctype html>
<html>
<head>
<title>Styled</title>
<style>
  @import url("/imported.css");
  .menu { display: none; }
  .dropdown:focus-within .menu { display: block; }
  .daisy .menu { display: block; }
  .daisy:not(details, .dropdown-open, :focus-within) .menu { display: none; }
  button:focus { outline: 3px solid rgb(255, 0, 0); }
  button:focus-visible { outline-style: dashed; }
  button:focus { color: rgb(255, 0, 0); }
  button.plain { color: rgb(0, 0, 255); }
  @layer base, parts;
  @layer base { .card { border: 2px solid rgb(0, 0, 0); } }
  @media (min-width: 0px) { @layer parts { .card:has(:focus-visible) { border-color: rgb(0, 128, 0); } } }
  .card { & input:focus { background-color: rgb(255, 255, 0); } }
</style>
<link rel="stylesheet" href="/styled.css">
</head>
<body>
<div class="dropdown" id="dropdown"><button id="trigger">Menu</button><ul class="menu" id="menu"><li><button id="item">Item</button></li></ul></div>
<div class="dropdown daisy" id="daisy"><button id="daisy-trigger">Menu</button><ul class="menu" id="daisy-menu"><li>Item</li></ul></div>
<div class="card" id="card"><input id="field"><button class="plain" id="plain">Plain</button></div>
<div id="host"></div>
<script>
  host.attachShadow({ mode: 'open' }).innerHTML = '<style>:host(:focus-within) { outline: 1px solid rgb(0, 0, 255); } input:focus { color: rgb(0, 128, 0); }</style><input id="in-shadow">'
</script>
</body>
</html>
`
const STYLED_CSS = '#linked:focus-within, .dropdown:focus-within { background-color: rgb(1, 2, 3); }\n'
const IMPORTED_CSS = '.dropdown:focus-within #trigger { letter-spacing: 2px; }\n'
const LATER_CSS = '.dropdown:focus-within #trigger { font-style: italic; }\n'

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
      if (url.pathname === '/styled.css' || url.pathname === '/imported.css' || url.pathname === '/later.css') {
        response.setHeader('Content-Type', 'text/css')
        // What a stylesheet @imports comes once the page has looked at its stylesheets
        if (url.pathname === '/styled.css') response.end(STYLED_CSS)
        else setTimeout(() => response.end(url.pathname === '/imported.css' ? IMPORTED_CSS : LATER_CSS), 300)
        return
      }
      response.setHeader('Content-Type', 'text/html')
      // Two frames of the page asked for, /page by default
      const frame = `<iframe src="/${url.searchParams.get('page') ?? 'page'}"${url.pathname === '/own' ? ' data-focus="own"' : ''}></iframe>`
      const pages: Record<string, string> = {
        '/page': withProbe(PAGE),
        // The same page, with a field that asks for the focus as it loads
        '/asking': withProbe(PAGE.replace('<input id="second">', '<input id="second" autofocus>')),
        '/beside': '<!doctype html><input id="search">',
        '/styled': withProbe(STYLED),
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

  /** Opens a tab with a page in two frames, /page by default, with the keyboard in a field beside them. */
  async function open(path: '/own' | '/shared', page = 'page'): Promise<void> {
    await tab.goto(`${origin}${path}?page=${page}`)
    await tab.locator('#search').focus()
    pages = tab.frames().slice(1) as [Frame, Frame]
    for (const each of pages) await each.waitForLoadState()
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

  /** Moves the focus about the styled page: how it looks, and what its scripts' selectors find. */
  const looks = (page: Frame) =>
    page.evaluate(async () => {
      const $ = (id: string) => document.getElementById(id)!
      const style = (el: Element) => getComputedStyle(el)
      const rendered = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))
      const menus = () => [style($('menu')).display, style($('daisy-menu')).display]
      const found = () => [
        document.querySelector(':focus')?.id ?? null,
        document.querySelectorAll(':focus-within').length,
        $('item').closest(':focus-within')?.id ?? null,
        $('dropdown').matches(':focus-within'),
        $('trigger').matches(':focus-visible'),
      ]
      // Until its focus goes somewhere, its stylesheets are as written
      const rewritten = () =>
        [...document.styleSheets].some((sheet) => {
          try {
            return [...sheet.cssRules].some((rule) => rule.cssText.includes('melzin'))
          } catch {
            return false
          }
        })
      const seen: Record<string, unknown> = { closed: menus(), rewritten: rewritten() }
      $('trigger').focus()
      seen.trigger = [...menus(), style($('trigger')).outlineColor, style($('trigger')).outlineStyle, style($('dropdown')).backgroundColor, style($('trigger')).letterSpacing, ...found()]
      $('item').focus()
      seen.item = [...menus(), ...found()]
      $('daisy-trigger').focus()
      seen.daisy = menus()
      // A rule as specific as button:focus that comes after it wins
      $('plain').focus()
      seen.plain = [style($('plain')).color, style($('card')).borderColor]
      $('field').focus()
      seen.field = [style($('field')).backgroundColor, style($('field')).outlineStyle, style($('card')).borderColor, $('field').matches(':focus-visible')]
      const shadow = $('host').shadowRoot!
      const inShadow = shadow.querySelector('input')!
      inShadow.focus()
      seen.shadow = [style($('host')).outlineColor, style(inShadow).color, shadow.querySelector(':focus') === inShadow, $('host').matches(':focus-within')]
      inShadow.blur()
      // A stylesheet that comes once the page has the focus, and one whose text changes, as Vite's do
      $('trigger').focus()
      const later = document.head.appendChild(document.createElement('style'))
      later.textContent = '.dropdown:focus-within #trigger { text-decoration-line: underline; }'
      await rendered()
      seen.later = style($('trigger')).textDecorationLine
      later.textContent = '.dropdown:focus-within #trigger { text-decoration-line: line-through; }'
      await rendered()
      seen.changed = style($('trigger')).textDecorationLine
      // And what a stylesheet that comes later @imports, once that has come
      const importing = document.createElement('style')
      const imported = new Promise((resolve) => importing.addEventListener('load', resolve, { once: true }))
      importing.textContent = '@import url("/later.css");'
      document.head.append(importing)
      await imported
      await rendered()
      seen.imported = style($('trigger')).fontStyle
      importing.remove()
      $('trigger').blur()
      seen.blurred = [...menus(), style($('trigger')).textDecorationLine, ...found()]
      later.remove()
      return seen
    })

  test('its styles for the focus show as in a tab of its own: a menu :focus-within opens, rings, and what a stylesheet that comes later says', async () => {
    await tab.goto(`${origin}/styled`)
    const browsers = await looks(tab.mainFrame())
    expect(browsers).toEqual({
      closed: ['none', 'none'],
      rewritten: false,
      trigger: ['block', 'none', 'rgb(255, 0, 0)', 'dashed', 'rgb(1, 2, 3)', '2px', 'trigger', 4, 'dropdown', true, true],
      item: ['block', 'none', 'item', 6, 'item', true, false],
      daisy: ['none', 'block'],
      plain: ['rgb(0, 0, 255)', 'rgb(0, 128, 0)'],
      field: ['rgb(255, 255, 0)', 'auto', 'rgb(0, 128, 0)', true],
      shadow: ['rgb(0, 0, 255)', 'rgb(0, 128, 0)', true, true],
      later: 'underline',
      changed: 'line-through',
      imported: 'italic',
      blurred: ['none', 'none', 'none', null, 0, null, false, false],
    })
    await open('/own', 'styled')
    expect(await looks(pages[0])).toEqual(browsers)
    expect(await keyboard()).toBe('input')
  })

  test("pages side by side each show their own focus's styles; sharing the tab's, only the last one does", async () => {
    const menus = () => Promise.all(pages.map((page) => page.evaluate(() => getComputedStyle(document.getElementById('menu')!).display)))
    const focusBoth = async () => {
      for (const page of pages) await page.evaluate(() => document.getElementById('trigger')!.focus())
    }
    await open('/own', 'styled')
    await focusBoth()
    expect(await menus()).toEqual(['block', 'block'])
    await open('/shared', 'styled')
    await focusBoth()
    expect(await menus()).toEqual(['none', 'block'])
  })

  test("its focus shows as the keyboard's as Chromium's does: not after a real click, but on a field, and after a key, as when its design was in use", async () => {
    const shows = (page: Frame, id: string) => page.evaluate((id) => [document.getElementById(id)!.matches(':focus'), document.getElementById(id)!.matches(':focus-visible')], id)
    /** A real click on the trigger, a script that moves the focus on, to a button and to a field, and the click again with a key after it. */
    const tour = async (page: Frame, pressing: () => Promise<void>) => {
      await page.click('#trigger')
      const clicked = await shows(page, 'trigger')
      await page.evaluate(() => document.getElementById('item')!.focus())
      const moved = await shows(page, 'item')
      await page.evaluate(() => document.getElementById('field')!.focus())
      const field = await shows(page, 'field')
      await page.click('#trigger')
      await pressing()
      return [clicked, moved, field, await shows(page, 'trigger')]
    }
    await tab.goto(`${origin}/styled`)
    const browsers = await tour(tab.mainFrame(), () => tab.keyboard.press('Shift'))
    expect(browsers).toEqual([
      [true, false],
      [true, false],
      [true, true],
      [true, true],
    ])
    // A page with its own focus hears no keys, but a design in use does, and its page keeps the focus
    // where it was once the use stops
    await open('/own', 'styled')
    const frame = (focus: string) => tab.evaluate((focus) => (document.querySelector('iframe')!.dataset.focus = focus), focus)
    const own = await tour(pages[0], async () => {
      await frame('tab')
      await tab.keyboard.press('Shift')
      await frame('own')
      await tab.locator('#search').focus()
    })
    expect(own).toEqual(browsers)
    expect(await keyboard()).toBe('input')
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

describe('the selectors that match a page\'s own focus', () => {
  test('say :focus, :focus-visible and :focus-within as themselves or the mark, wherever they are', () => {
    const own = (pseudo: string, token: string) => `:is(:${pseudo}, [data-melzin-focus~="${token}"])`
    expect(focusSelector('button:focus')).toBe(`button${own('focus', 'focus')}`)
    expect(focusSelector('.a:focus-within .b, a:focus-visible::before')).toBe(`.a${own('focus-within', 'within')} .b, a${own('focus-visible', 'visible')}::before`)
    expect(focusSelector('.dropdown:not(details, .dropdown-open, :focus-within) .menu')).toBe(`.dropdown:not(details, .dropdown-open, ${own('focus-within', 'within')}) .menu`)
    expect(focusSelector('&:FOCUS-Within > .menu')).toBe(`&${own('focus-within', 'within')} > .menu`)
    expect(focusSelector('.card:has(:focus-visible), :host(:focus-within)')).toBe(`.card:has(${own('focus-visible', 'visible')}), :host(${own('focus-within', 'within')})`)
  })

  test("leave what isn't one alone: escaped colons, strings, attributes, and other names", () => {
    for (const selector of ['.focus\\:ring', '.a\\3a focus', '[title=":focus"]', "[data-x='a:focus-within']", ':focus-ring', ':-moz-focusring', ':focused', ':focus中', '.peer:hover', '']) {
      expect(focusSelector(selector)).toBe(selector)
    }
    // Tailwind's focus: variant names its class with an escaped colon, before the real one
    expect(focusSelector('.focus\\:ring-2:focus')).toBe('.focus\\:ring-2:is(:focus, [data-melzin-focus~="focus"])')
    expect(focusSelector('.\\[\\&\\:focus\\]\\:x:focus-visible')).toBe('.\\[\\&\\:focus\\]\\:x:is(:focus-visible, [data-melzin-focus~="visible"])')
  })
})

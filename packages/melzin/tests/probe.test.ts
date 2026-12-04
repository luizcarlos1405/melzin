// The probe in a page: in a frame whose color-scheme is light or dark, the page shows in that mode,
// in Chromium too (Firefox does it itself), so a design's theme and the pictures made out of sight
// in the system's mode look as they should.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Browser, FrameLocator, Page } from 'playwright-core'
import { probeScript, withProbe } from '../src/canvas/probe.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, launchBrowser } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

/** A page that follows the system's mode every way it can: rules, a <link>'s media, light-dark(), a script. */
const PAGE = `<!doctype html>
<html>
<head>
<style>
  :root { color-scheme: light dark }
  body { background: rgb(255, 255, 255) }
  @media (prefers-color-scheme: dark) { body { background: rgb(0, 0, 0) } }
  @supports (display: grid) { @media screen and (prefers-color-scheme: light) { h2 { color: rgb(4, 4, 4) } } }
  p { color: light-dark(rgb(1, 1, 1), rgb(2, 2, 2)) }
</style>
<link rel="stylesheet" href="/dark.css" media="(prefers-color-scheme: dark)">
</head>
<body>
<h1>Title</h1><h2>Subtitle</h2><p>Text</p>
<script>
  // A stylesheet a module adds later, as Vite does
  const style = document.createElement('style')
  style.textContent = '@media (prefers-color-scheme: dark) { h2 { font-weight: 300 } }'
  document.head.append(style)
  window.prefersDark = matchMedia('(prefers-color-scheme: dark)').matches
</script>
</body>
</html>
`

describe.skipIf(BROWSER_PATH === undefined)('the probe', () => {
  let server: Server
  let origin: string
  let browser: Browser
  let page: Page

  beforeAll(async () => {
    server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://probe.invalid')
      if (url.pathname === '/dark.css') {
        response.setHeader('Content-Type', 'text/css')
        response.end('h1 { color: rgb(3, 3, 3) }')
        return
      }
      response.setHeader('Content-Type', 'text/html')
      if (url.pathname === '/page') response.end(withProbe(PAGE))
      else if (url.pathname === '/alone') response.end(PAGE.replace('<head>', `<head><script>${probeScript('dark')}</script>`))
      else response.end(`<!doctype html><iframe src="/page" style="color-scheme: ${url.searchParams.get('scheme')}"></iframe>`)
    }).listen(0)
    origin = `http://localhost:${(server.address() as AddressInfo).port}`
    browser = await launchBrowser()
    page = await browser.newPage({ colorScheme: 'light' })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    server?.close()
  }, HOOK_TIMEOUT)

  /** How the page looks, by the colours its rules give it, and what its script heard. */
  const look = async (frame: Page | FrameLocator) => {
    const body = frame.locator('body')
    await body.waitFor({ state: 'attached' })
    return body.evaluate((body) => {
      const style = (selector: string) => getComputedStyle(document.querySelector(selector)!)
      return {
        background: getComputedStyle(body).backgroundColor,
        light: style('h2').color === 'rgb(4, 4, 4)',
        link: style('h1').color === 'rgb(3, 3, 3)',
        later: style('h2').fontWeight === '300',
        lightDark: style('p').color,
        script: (window as unknown as { prefersDark: boolean }).prefersDark,
      }
    })
  }

  const DARK = { background: 'rgb(0, 0, 0)', light: false, link: true, later: true, lightDark: 'rgb(2, 2, 2)', script: true }
  const LIGHT = { background: 'rgb(255, 255, 255)', light: true, link: false, later: false, lightDark: 'rgb(1, 1, 1)', script: false }

  test("a page in a dark frame shows dark on a light system, and in a light one, light on a dark system", async () => {
    await page.goto(`${origin}/?scheme=dark`)
    expect(await look(page.frameLocator('iframe'))).toEqual(DARK)
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto(`${origin}/?scheme=light`)
    expect(await look(page.frameLocator('iframe'))).toEqual(LIGHT)
  })

  test("in a frame that says no mode, the page follows the system's; on its own, the mode it's given", async () => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto(`${origin}/?scheme=normal`)
    expect(await look(page.frameLocator('iframe'))).toEqual(DARK)
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto(`${origin}/?scheme=normal`)
    expect(await look(page.frameLocator('iframe'))).toEqual(LIGHT)
    await page.goto(`${origin}/alone`)
    expect(await look(page)).toEqual(DARK)
  })
})

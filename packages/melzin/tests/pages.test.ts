// The server's pages (canvas/server/pages.ts), which check, shot and inspect load designs in: each in a
// tab of its own of headless Chromium, at its size and in its mode, with the inspector in it and what
// the browser saw of it from outside. Here on a small server of plain pages, so nothing but the pool
// is tested.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Design } from '../src/canvas/core/types.ts'
import { NoBrowser, openPages, TimeUp, type Pages } from '../src/canvas/server/pages.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, chromium, eventually } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const INSPECTOR = join(import.meta.dir, '..', 'dist', 'canvas', 'client', 'inspector.js')
const inspector = () => readFileSync(INSPECTOR, 'utf8')

const PAGES: Record<string, string> = {
  // 500 px tall in light, 700 in dark
  '/tall.html': '<style>body { margin: 0 } div { height: 500px } @media (prefers-color-scheme: dark) { div { height: 700px } }</style><div></div>',
  '/noisy.html': `<body style="margin: 0"><p>Hi</p><img src="/nope.png" alt=""><img src="http://127.0.0.1:{closed}/away.png" alt="">
    <script>console.error('it says %s', 'this', 2); setTimeout(() => { throw new Error('boom') })</script></body>`,
  '/frame.html': `<html data-melzin-status="loading"><body><p>Story</p><script>
    window.__melzin = { status: 'loading', errors: [] }
    setTimeout(() => {
      Object.assign(window.__melzin, { status: 'error', error: 'TypeError: nope', errors: ['TypeError: nope'], failedWhile: 'playing', story: { id: 'a--b', file: 'src/A.stories.ts', story: 'B', name: 'B', title: 'A' } })
      document.documentElement.setAttribute('data-melzin-status', 'error')
    }, 300)
  </script></body></html>`,
  '/stuck.html': '<html data-melzin-status="loading"><body><p>Still loading</p></body></html>',
  // Never answers: its script never ends
  '/hung.html': '<body><p>Hung</p><script>for (;;) {}</script></body>',
  // Loads once more by itself, as Vite does once it has optimized the dependencies
  '/reload.html': `<body><script>
    if (!sessionStorage.getItem('again')) { sessionStorage.setItem('again', '1'); console.error('before the reload'); setTimeout(() => location.reload(), 50) }
    else console.error('after the reload')
  </script></body>`,
}

function design(url: string, more: Partial<Design> = {}): Design {
  return { id: url, url, name: url, section: 'pages', width: 320, startHeight: 100, ...more }
}

test('no browser to drive is NoBrowser', async () => {
  const none = openPages({ browser: null, origin: () => 'http://127.0.0.1:1/', inspector })
  await expect(none.browser()).rejects.toThrow(NoBrowser)
  await expect(none.use(design('/tall.html'), {}, async () => 'used')).rejects.toThrow(NoBrowser)
  const firefox = openPages({ browser: { path: '/usr/bin/firefox', name: 'Firefox', engine: 'firefox' }, origin: () => 'http://127.0.0.1:1/', inspector })
  await expect(firefox.browser()).rejects.toThrow("Firefox can't be driven yet")
  await Promise.all([none.close(), firefox.close()])
})

describe.skipIf(BROWSER_PATH === undefined)('in headless Chromium', () => {
  let server: ReturnType<typeof Bun.serve>
  let pages: Pages
  let origin: string
  /** A port nothing listens on. */
  let closed: number

  beforeAll(async () => {
    const free = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response() })
    closed = free.port!
    await free.stop(true)
    server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch(request) {
        const page = PAGES[new URL(request.url).pathname]
        if (page === undefined) return new Response('Not found', { status: 404 })
        return new Response(`<!doctype html>${page.replaceAll('{closed}', String(closed))}`, { headers: { 'Content-Type': 'text/html' } })
      },
    })
    origin = `http://127.0.0.1:${server.port}/`
    pages = openPages({ browser: chromium(), origin: () => origin, inspector, tabs: 2 })
  })
  afterAll(async () => {
    await pages?.close()
    await server?.stop(true)
  }, HOOK_TIMEOUT)

  test('names the browser', async () => {
    expect(await pages.browser()).toMatch(/^Chromium \d+$/)
    expect(pages.tabs).toBe(2)
  })

  test('loads a design at its width and in its mode, grown to its page', async () => {
    const light = await pages.use(design('/tall.html'), {}, async (page) => [page.width, page.height, page.facts.finished])
    expect(light).toEqual([320, 500, true])
    expect(await pages.use(design('/tall.html'), { scheme: 'dark' }, async (page) => page.height)).toBe(700)
    // A design with a height of its own keeps it
    expect(await pages.use(design('/tall.html', { height: 200 }), {}, async (page) => [page.height, await page.call('contentHeight')])).toEqual([200, 500])
    expect(await pages.use(design('/tall.html'), { grow: false }, async (page) => page.height)).toBe(100)
  })

  test('shoots a part of the page as a PNG, at a scale', async () => {
    const png = await pages.use(design('/tall.html'), {}, (page) => page.screenshot({ x: 0, y: 400, width: 100, height: 50 }, 2))
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
    expect([...png.subarray(1, 4)].map((code) => String.fromCharCode(code)).join('')).toBe('PNG')
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([200, 100])
  })

  test('gathers the exceptions, console errors and failed requests the browser saw', async () => {
    const facts = await pages.use(design('/noisy.html'), {}, async (page) => page.facts)
    expect(facts).toMatchObject({ url: `${origin}noisy.html`, finished: true, reloads: 0 })
    expect(facts.exceptions.map((note) => note.message.split('\n')[0])).toEqual(['Error: boom'])
    expect(facts.exceptions[0]!.stack).toContain(`${origin}noisy.html:`)
    expect(facts.console).toEqual([expect.objectContaining({ message: 'it says this 2', url: `${origin}noisy.html` })])
    expect(facts.requests).toContainEqual({ url: `${origin}nope.png`, type: 'Image', status: 404 })
    expect(facts.requests).toContainEqual({ url: `http://127.0.0.1:${closed}/away.png`, type: 'Image', failure: 'net::ERR_CONNECTION_REFUSED' })
    expect(facts.log.filter((note) => note.source === 'network').length).toBeGreaterThan(0)
  })

  test("reads what a Melzin frame says, once it's done; a page that isn't one says nothing", async () => {
    const frame = await pages.use(design('/frame.html'), {}, async (page) => ({ said: await page.call('said'), facts: page.facts }))
    expect(frame.said).toEqual({ status: 'error', error: 'TypeError: nope', errors: ['TypeError: nope'], failedWhile: 'playing', story: { id: 'a--b', file: 'src/A.stories.ts', story: 'B' } })
    expect(frame.facts.finished).toBe(true)
    expect(frame.facts.ms).toBeGreaterThanOrEqual(300)
    expect(await pages.use(design('/tall.html'), {}, (page) => page.call('said'))).toBeNull()
  })

  test("a page still loading when its time runs out is checked as it is", async () => {
    const stuck = await pages.use(design('/stuck.html'), { timeoutMs: 600 }, async (page) => ({ finished: page.facts.finished, ms: page.facts.ms, said: await page.call('said') }))
    expect(stuck.finished).toBe(false)
    expect(stuck.ms).toBeGreaterThanOrEqual(600)
    expect(stuck.said).toBeNull()
  })

  test('a page that stops answering says what it was asked and why that may be, and the next page loads', async () => {
    const short = openPages({ browser: chromium(), origin: () => origin, inspector, callMs: 500 })
    try {
      const error = await short.use(design('/hung.html'), { timeoutMs: 300 }, (page) => page.call('said')).catch((error: unknown) => error)
      expect(error).toBeInstanceOf(TimeUp)
      expect((error as Error).message).toBe("the page didn't answer in 0.5 s when asked for its status (is a script in it stuck in a loop?)")
      expect(await short.use(design('/tall.html'), {}, async (page) => page.height)).toBe(500)
    } finally {
      await short.close()
    }
  })

  test('a page that loads again by itself settles again, with what it said before gone', async () => {
    const facts = await pages.use(design('/reload.html'), {}, async (page) => page.facts)
    expect(facts.reloads).toBe(1)
    expect(facts.finished).toBe(true)
    expect(facts.console.map((note) => note.message)).toEqual(['after the reload'])
  })

  test('opens a few tabs at once, and the waiting stops when asked', async () => {
    let inside = 0
    let most = 0
    const hold = async () => {
      most = Math.max(most, ++inside)
      await Bun.sleep(150)
      inside--
    }
    await Promise.all(Array.from({ length: 5 }, () => pages.use(design('/tall.html'), {}, hold)))
    expect(most).toBe(2)

    const busy = Array.from({ length: 2 }, () => pages.use(design('/tall.html'), {}, () => Bun.sleep(400)))
    const stop = new AbortController()
    const waiting = pages.use(design('/tall.html'), { signal: stop.signal }, async () => 'loaded')
    setTimeout(() => stop.abort(new Error('stopped')), 50)
    await expect(waiting).rejects.toThrow('stopped')
    await Promise.all(busy)
  })

  test("a page that can't be opened fails, and the next one loads", async () => {
    // One tab: had the page that failed kept it, the next would wait for it forever
    const one = openPages({ browser: chromium(), origin: () => origin, inspector, tabs: 1 })
    try {
      await expect(one.use(design(`http://127.0.0.1:${closed}/tall.html`), {}, async () => 'loaded')).rejects.toThrow('net::ERR_CONNECTION_REFUSED')
      expect(await one.use(design('/tall.html'), {}, async (page) => page.facts.finished)).toBe(true)
    } finally {
      await one.close()
    }
  })

  test.skipIf(process.platform === 'win32')('the browser quits once idle, and opens again for the next page', async () => {
    // The browser through a script that writes down the id of each process it starts
    const folder = await mkdtemp(join(tmpdir(), 'melzin-pages-'))
    const launches = join(folder, 'launches')
    const script = join(folder, 'browser.sh')
    const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`
    await writeFile(script, `#!/bin/sh\necho $$ >> ${quoted(launches)}\nexec ${quoted(BROWSER_PATH!)} "$@"\n`, { mode: 0o755 })
    const started = async () => (await readFile(launches, 'utf8')).trim().split('\n').map(Number)
    const running = (pid: number) => {
      try {
        process.kill(pid, 0)
        return true
      } catch {
        return false
      }
    }
    const idle = openPages({ browser: { path: script, name: 'Chromium', engine: 'chromium' }, origin: () => origin, inspector, idleMs: 50 })
    const load = () => idle.use(design('/tall.html'), {}, async (page) => ({ height: page.height, started: await started() }))
    try {
      const first = await load()
      expect(first).toEqual({ height: 500, started: [expect.any(Number)] })
      await eventually(async () => expect(running(first.started[0]!)).toBe(false))
      const second = await load()
      expect(second.height).toBe(500)
      expect(second.started).toHaveLength(2)
    } finally {
      await idle.close()
      await rm(folder, { recursive: true, force: true })
    }
    await expect(idle.use(design('/tall.html'), {}, async () => 'loaded')).rejects.toThrow('the server stopped')
  })
})

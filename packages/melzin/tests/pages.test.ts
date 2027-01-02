// The server's pages (canvas/server/pages.ts), which check, shot and inspect load designs in: each in a
// window of its own of headless Chromium, which shows one page after another, at its size and in its
// mode, with the inspector in it and what the browser saw of it from outside. Here on a small server of
// plain pages, so nothing but the pool is tested.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { availableParallelism, tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import type { PageFacts } from '../src/canvas/core/checks.ts'
import type { Design } from '../src/canvas/core/types.ts'
import { NoBrowser, openPages, PAGE_TABS, pageTabs, TimeUp, type OpenPage, type Pages } from '../src/canvas/server/pages.ts'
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
  // A frame that answers more than the canvas knows of: double()
  '/answers.html': `<html data-melzin-status="ready"><body style="margin: 0"><div style="height: 100vh"></div><script>
    window.__melzin = { status: 'ready', errors: [], factor: 2, async double(number) { return number * this.factor }, nothing() {} }
  </script></body></html>`,
  '/stuck.html': '<html data-melzin-status="loading"><body><p>Still loading</p></body></html>',
  '/stuck-tall.html': '<html data-melzin-status="playing"><body style="margin: 0"><div style="height: 500px">Still playing</div></body></html>',
  // Says how tall its window was as it built itself, and opens a menu past its content: 160 to 210, and its margin
  '/opens.html': `<body style="margin: 0"><p id="built" style="margin: 0; height: 150px"></p>
    <div id="menu" popover style="inset: 160px auto auto 0; margin: 0 0 8px; padding: 0; border: 0; width: 100px; height: 50px">Menu</div>
    <script>built.textContent = 'Built in ' + innerHeight; menu.showPopover()</script></body>`,
  // Stops at each of the browser's dialogs until it's answered
  '/asks.html': `<body><p id="answers"></p><script>
    answers.textContent = JSON.stringify([alert('Welcome'), confirm('Delete it?'), prompt('Its name?', 'Row')])
  </script></body>`,
  // Never answers: its script never ends
  '/hung.html': '<body><p>Hung</p><script>for (;;) {}</script></body>',
  // Once the page after it is open: whether it's visible and focused, and how many frames it draws in half
  // a second, then a red square
  '/behind.html': `<body style="margin: 0"><canvas width="10" height="10" style="display: block"></canvas><p id="result">waiting</p><script>
    new BroadcastChannel('behind').onmessage = () => {
      const start = performance.now()
      let frames = 0
      const count = () => {
        frames++
        if (performance.now() - start < 500) return requestAnimationFrame(count)
        const canvas = document.querySelector('canvas').getContext('2d')
        canvas.fillStyle = '#f00'
        canvas.fillRect(0, 0, 10, 10)
        document.getElementById('result').textContent = [document.visibilityState, document.hasFocus(), frames].join(' ')
      }
      requestAnimationFrame(count)
    }
  </script></body>`,
  '/front.html': "<body><p>In front</p><script>new BroadcastChannel('behind').postMessage('go')</script></body>",
  // Says what its tab kept from the page before, then leaves what a tab keeps from page to page, and says when it goes
  '/keeps.html': `<body><p id="found"></p><script>
    document.getElementById('found').textContent = JSON.stringify({ session: sessionStorage.getItem('left'), name: window.name, history: history.length })
    sessionStorage.setItem('left', 'yes'); window.name = 'left'; history.pushState({}, '', '#pushed'); console.error('left behind')
    addEventListener('pagehide', () => console.error('gone'))
  </script></body>`,
  // Loads once more by itself the first time its window changes, then builds itself a moment and
  // says how tall its window was then
  '/resizes.html': `<html data-melzin-status="loading"><body style="margin: 0"><p id="built" style="margin: 0; height: 150px"></p><script>
    const done = () => { built.textContent = 'Built in ' + innerHeight; document.documentElement.setAttribute('data-melzin-status', 'ready') }
    if (sessionStorage.getItem('resized')) setTimeout(done, 300)
    else { addEventListener('resize', () => { sessionStorage.setItem('resized', '1'); location.reload() }, { once: true }); done() }
  </script></body></html>`,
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

test('loads pages in a tab for each core, 8 at most, unless told how many', async () => {
  expect([1, 2, 4, 8, 9, 16, 64].map(pageTabs)).toEqual([1, 2, 4, 8, 8, 8, 8])
  expect(PAGE_TABS).toBe(pageTabs(availableParallelism()))
  const pages = openPages({ browser: null, origin: () => 'http://127.0.0.1:1/', inspector })
  expect(pages.tabs).toBe(PAGE_TABS)
  await pages.close()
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

  test('builds a design in a window as tall as its buildHeight, then fits its page and what it opened', async () => {
    const built = (page: OpenPage) => page.call('inspect', { selector: '#built', depth: 0 }).then((inspection) => ('rows' in inspection ? inspection.rows[0]?.text : inspection))
    expect(await pages.use(design('/opens.html', { buildHeight: 844 }), {}, async (page) => [page.height, await built(page)])).toEqual([218, 'Built in 844'])
    // Without one, it builds itself in its frame, where what it opened below the window is out of
    // sight, as on a screen that size: it fits its content, as it always has; not grown, it stays so
    expect(await pages.use(design('/opens.html'), {}, async (page) => [page.height, await built(page)])).toEqual([150, 'Built in 100'])
    expect(await pages.use(design('/opens.html', { buildHeight: 844 }), { grow: false }, async (page) => [page.height, await built(page)])).toEqual([100, 'Built in 100'])
  })

  test('shoots a part of the page as a PNG, at a scale', async () => {
    const png = await pages.use(design('/tall.html'), {}, (page) => page.screenshot({ x: 0, y: 400, width: 100, height: 50 }, 2))
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
    expect([...png.subarray(1, 4)].map((code) => String.fromCharCode(code)).join('')).toBe('PNG')
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([200, 100])
  })

  test('a page is visible and focused, and runs requestAnimationFrame on time, though another opens after it', async () => {
    const said = await pages.use(design('/behind.html'), {}, (page) => pages.use(design('/front.html'), {}, () => saidBy(page)))
    const [visibility, focused, frames] = said.split(' ')
    expect([visibility, focused]).toEqual(['visible', 'true'])
    // 30 in half a second at 60 a second, as in a tab of its own
    expect(Number(frames)).toBeGreaterThan(20)
  })

  test('shoots a page though a page opens after it and it changes', async () => {
    // In a tab behind another, its picture may never come
    const pixel = await pages.use(design('/behind.html'), {}, (page) =>
      pages.use(design('/front.html'), {}, async () => {
        await saidBy(page)
        return firstPixel(await page.screenshot({ x: 0, y: 0, width: 1, height: 1 }, 1))
      }),
    )
    expect(pixel).toEqual([255, 0, 0])
  })

  test('a window shows one page after another, each as in a window just opened', async () => {
    // One window: each page is in the window the page before was in
    const one = openPages({ browser: chromium(), origin: () => origin, inspector, tabs: 1 })
    // What the page says as it goes isn't the design's: the facts as they were when it was used
    const visit = async () => {
      let facts: PageFacts | undefined
      const found = await one.use(design('/keeps.html'), {}, async (page) => {
        facts = page.facts
        return JSON.parse(await textIn(page, '#found')) as unknown
      })
      return { found, console: facts!.console.map((note) => note.message) }
    }
    try {
      const fresh = { found: { session: null, name: '', history: 2 }, console: ['left behind'] }
      expect(await visit()).toEqual(fresh)
      expect(await visit()).toEqual(fresh)
      expect(one.opened()).toBe(1)
    } finally {
      await one.close()
    }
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

  test('asks a Melzin frame for something by its name, which other pages have nothing to answer with', async () => {
    const asked = (url: string) => pages.use(design(url), {}, async (page) => [await page.call('ask', 'double', 21), await page.call('ask', 'nothing'), await page.call('ask', 'factor')])
    expect(await asked('/answers.html')).toEqual([42, null, null])
    expect(await asked('/tall.html')).toEqual([null, null, null])
  })

  test('a page that opens a dialog of the browser is told no, as nobody is there to answer', async () => {
    const answers = (page: OpenPage) => page.call('inspect', { selector: '#answers', depth: 0 }).then((inspection) => ('rows' in inspection ? inspection.rows[0]?.text : inspection))
    expect(await pages.use(design('/asks.html'), {}, async (page) => [page.facts.finished, await answers(page)])).toEqual([true, '[null,false,null]'])
  })

  test('makes the window of a page another height, which its page answers', async () => {
    expect(await pages.use(design('/answers.html'), {}, async (page) => {
      const before = [page.height, await page.call('contentHeight')]
      await page.resize(700)
      return [...before, page.height, await page.call('contentHeight')]
    })).toEqual([100, 100, 700, 700])
  })

  test("a page still loading when its time runs out is checked as it is", async () => {
    const stuck = await pages.use(design('/stuck.html'), { timeoutMs: 600 }, async (page) => ({ finished: page.facts.finished, ms: page.facts.ms, said: await page.call('said') }))
    expect(stuck.finished).toBe(false)
    expect(stuck.ms).toBeGreaterThanOrEqual(600)
    expect(stuck.said).toBeNull()
    // Built in a window as tall as its size, it still fits its page
    expect(await pages.use(design('/stuck-tall.html', { buildHeight: 844 }), { timeoutMs: 600 }, async (page) => [page.facts.finished, page.height])).toEqual([false, 500])
  })

  test('a page that stops answering says what it was asked and why that may be, and the next page loads', async () => {
    const short = openPages({ browser: chromium(), origin: () => origin, inspector, callMs: 500 })
    try {
      await short.browser()
      const started = performance.now()
      const error = await short.use(design('/hung.html'), { timeoutMs: 300 }, (page) => page.call('said')).catch((error: unknown) => error)
      // 0.9 s to load (a browser's first page gets three times as long), 2 to say its height, 0.5 to say
      // its status, and none to leave it: its window closes. Waiting to leave it would take 2 s more.
      expect(performance.now() - started).toBeLessThan(4800)
      expect(error).toBeInstanceOf(TimeUp)
      expect((error as Error).message).toBe("the page didn't answer in 0.5 s when asked for its status (is a script in it stuck in a loop?)")
      expect(await short.use(design('/tall.html'), {}, async (page) => page.height)).toBe(500)
      // Its window closed with it, and the next page opened another, which the page after it uses again
      expect(await short.use(design('/tall.html'), {}, async (page) => page.height)).toBe(500)
      expect(short.opened()).toBe(2)
    } finally {
      await short.close()
    }
  })

  test('a page that loads again while its window is fitted builds itself again in the window it built in', async () => {
    const built = (page: OpenPage) => page.call('inspect', { selector: '#built', depth: 0 }).then((inspection) => ('rows' in inspection ? inspection.rows[0]?.text : inspection))
    expect(await pages.use(design('/resizes.html', { buildHeight: 844 }), {}, async (page) => [page.facts.reloads, page.height, await built(page)])).toEqual([1, 150, 'Built in 844'])
  })

  test('a page that loads again by itself settles again, with what it said before gone', async () => {
    const facts = await pages.use(design('/reload.html'), {}, async (page) => page.facts)
    expect(facts.reloads).toBe(1)
    expect(facts.finished).toBe(true)
    expect(facts.console.map((note) => note.message)).toEqual(['after the reload'])
  })

  test('a page whose connection is cut as it loads is loaded again, a few times, and one that has loaded is left as it is', async () => {
    const loads = new Map<string, number>()
    const since = performance.now()
    const cutting = createServer((request, response) => {
      const path = request.url!
      const again = loads.get(path) ?? 0
      const page = {
        // Done once its script has run, which is cut the first two times
        '/script.html': '<html data-melzin-status="loading"><body><p>Loading</p><script src="/done.js"></script></body></html>',
        // Its image is always cut
        '/image.html': '<body><img src="/cut.png" alt=""></body>',
        // Asks for its image as it's about to settle, once it has, and as it loads again by itself
        '/late.html': '<body><script>setTimeout(() => { new Image().src = "/cut.png" }, 150)</script></body>',
        '/later.html': '<body><script>setTimeout(() => { new Image().src = "/cut.png" }, 1000)</script></body>',
        '/reload.html': again > 0 ? '<body><p>Loaded</p></body>' : '<body><script>new Image().src = "/cut.png"; setTimeout(() => location.reload(), 150)</script></body>',
        // Cut itself, at first
        '/page.html': performance.now() - since < 600 ? undefined : '<body><p>Loaded</p></body>',
      }[path]
      if (page !== undefined) {
        loads.set(path, again + 1)
        response.writeHead(200, { 'Content-Type': 'text/html' }).end(`<!doctype html>${page}`)
      } else if (path === '/done.js' && loads.get('/script.html') === 3) {
        response.writeHead(200, { 'Content-Type': 'text/javascript' }).end("document.documentElement.setAttribute('data-melzin-status', 'ready')")
      } else if (path === '/favicon.ico') response.writeHead(204).end()
      else request.socket.destroy()
    })
    await new Promise<void>((resolve) => cutting.listen(0, '127.0.0.1', resolve))
    const at = (path: string) => design(`http://127.0.0.1:${(cutting.address() as AddressInfo).port}${path}`)
    const facts = (path: string, options = {}, wait = 0) =>
      pages.use(at(path), options, async (page) => {
        await Bun.sleep(wait)
        return { finished: page.facts.finished, reloads: page.facts.reloads, failed: page.facts.requests.map(({ url, failure }) => [new URL(url).pathname, failure]), loads: loads.get(path) }
      })
    try {
      expect(await facts('/page.html')).toMatchObject({ finished: true, failed: [], loads: 1 })
      expect(await facts('/script.html')).toEqual({ finished: true, reloads: 2, failed: [], loads: 3 })
      expect(await facts('/image.html')).toEqual({ finished: true, reloads: 3, failed: [['/cut.png', 'net::ERR_EMPTY_RESPONSE']], loads: 4 })
      expect(await facts('/late.html')).toMatchObject({ finished: true, reloads: 3, loads: 4 })
      expect(await facts('/reload.html', {}, 200)).toEqual({ finished: true, reloads: 1, failed: [], loads: 2 })
      expect(await facts('/later.html', {}, 1600)).toEqual({ finished: true, reloads: 0, failed: [['/cut.png', 'net::ERR_EMPTY_RESPONSE']], loads: 1 })
      // Its time ran out before it could load again: it's checked as it is, and stays so
      loads.clear()
      expect(await facts('/script.html', { timeoutMs: 200 }, 400)).toEqual({ finished: false, reloads: 0, failed: [['/done.js', 'net::ERR_EMPTY_RESPONSE']], loads: 1 })
    } finally {
      cutting.closeAllConnections()
      cutting.close()
    }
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

/** The text of the element a selector finds first. */
async function textIn(page: OpenPage, selector: string): Promise<string> {
  const found = await page.call('inspect', { selector })
  const text = 'rows' in found ? found.rows[0]?.text : undefined
  if (text === undefined) throw new Error(`no ${selector}`)
  return text
}

/** What /behind.html says once the page after it has opened. */
function saidBy(page: OpenPage): Promise<string> {
  return eventually(async () => {
    const found = await page.call('inspect', { selector: '#result' })
    const text = 'rows' in found ? found.rows[0]?.text : undefined
    if (text === undefined || text === 'waiting') throw new Error('not yet')
    return text
  })
}

/** The red, green and blue of a PNG's first pixel: its first row's bytes, after the byte that says how the row is filtered, which the first pixel is as it is with any. */
function firstPixel(png: Uint8Array): number[] {
  const data = Buffer.from(png)
  const compressed: Buffer[] = []
  for (let at = 8; at < data.length; at += 12 + data.readUInt32BE(at)) {
    if (data.toString('ascii', at + 4, at + 8) === 'IDAT') compressed.push(data.subarray(at + 8, at + 8 + data.readUInt32BE(at)))
  }
  return [...inflateSync(Buffer.concat(compressed)).subarray(1, 4)]
}

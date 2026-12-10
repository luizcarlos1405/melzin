// What each canvas open in a browser shows, as the server keeps it for `melzin state`: a tab is open
// while its events are, the one used last answers, saying when it was used, and a report is kept to
// the shape of one. And the route a canvas tells it at, and a command reads it from.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { StateReport } from '../src/canvas/core/pick.ts'
import type { Board } from '../src/canvas/core/types.ts'
import { EVENTS_PATH, PICTURES_PATH, STATE_PATH } from '../src/canvas/paths.ts'
import { canvasRoutes } from '../src/canvas/server/routes.ts'
import { reportOf, tabOf, tabs, usedLast } from '../src/canvas/server/tabs.ts'
import { eventually } from './helpers.ts'

const NOTHING: StateReport = { selected: null, element: null, search: '', hidden: { sizes: [], themes: [], sections: [] } }
const HOME: StateReport = { ...NOTHING, selected: { id: 'home', url: '/home.html', name: 'Home', width: 390, height: 844 } }
const POLL: StateReport = {
  selected: { id: 'poll--typical:mobile:light', url: '/__melzin/frame?file=src%2FPoll.stories.ts&story=Typical', name: 'Typical · mobile · light', size: 'mobile', theme: 'light', width: 390, height: 712 },
  element: { selector: 'p.question', text: 'What should we have for lunch?', source: 'src/Poll.svelte:12:5' },
  search: 'typical',
  hidden: { sizes: ['tablet'], themes: ['dark'], sections: ['stories:src/Clock.stories.ts'] },
}

describe('the tabs open', () => {
  test('a tab is open while one of its streams is', () => {
    const shown = tabs()
    expect(shown.current()).toEqual({ open: 0, state: null })
    const end = shown.connect('a')
    const again = shown.connect('a')
    const other = shown.connect('b')
    expect(shown.current()).toEqual({ open: 2, state: null })
    end()
    end() // ending twice ends once
    expect(shown.current().open).toBe(2)
    again()
    expect(shown.current().open).toBe(1)
    other()
    expect(shown.current().open).toBe(0)
  })

  test('a tab tells what it shows while it is open, and is forgotten once it closes', () => {
    const shown = tabs()
    expect(shown.report('a', HOME, 1, true)).toBe(false)
    const end = shown.connect('a')
    expect(shown.current()).toEqual({ open: 1, state: null })
    expect(shown.report('a', HOME, 2, true)).toBe(true)
    expect(shown.current()).toEqual({ open: 1, state: HOME, usedAt: 2, toldAt: 2 })
    end()
    expect(shown.current()).toEqual({ open: 0, state: null })
    // Open again, it tells again: what it said before is gone
    const reopened = shown.connect('a')
    expect(shown.current()).toEqual({ open: 1, state: null })
    end() // the old stream's end doesn't close the new one
    expect(shown.current().open).toBe(1)
    reopened()
  })

  test('the tab used last answers, with when it was used: the last to tell with the focus, else the last to tell', () => {
    const shown = tabs()
    shown.connect('a')
    shown.connect('b')
    shown.connect('c') // open, and silent
    shown.report('a', HOME, 1, false)
    shown.report('b', POLL, 2, false)
    expect(shown.current()).toEqual({ open: 3, state: POLL, usedAt: null, toldAt: 2 })
    shown.report('a', HOME, 3, true)
    expect(shown.current()).toEqual({ open: 3, state: HOME, usedAt: 3, toldAt: 3 })
    // A save re-renders b's story in the background: b tells what changed, and a is still in use
    shown.report('b', POLL, 4, false)
    expect(shown.current().state).toBe(HOME)
    // a tells in the background too: it was used at 3 still
    shown.report('a', HOME, 5, false)
    expect(shown.current()).toEqual({ open: 3, state: HOME, usedAt: 3, toldAt: 5 })
    shown.report('b', NOTHING, 6, true)
    expect(shown.current()).toEqual({ open: 3, state: NOTHING, usedAt: 6, toldAt: 6 })
  })

  test("and so does the canvas used last of several Melzins', as each says when its tab was used", () => {
    const told = (name: string, usedAt: number | null, toldAt: number) => ({ name, usedAt, toldAt })
    expect(usedLast([])).toBeUndefined()
    expect(usedLast([told('a', null, 1), told('b', null, 2)])?.name).toBe('b')
    expect(usedLast([told('a', 3, 3), told('b', null, 9)])?.name).toBe('a')
    expect(usedLast([told('a', 3, 9), told('b', 4, 4)])?.name).toBe('b')
    // At once, the first
    expect(usedLast([told('a', 3, 3), told('b', 3, 3)])?.name).toBe('a')
  })
})

describe('a report as a canvas sends it', () => {
  test('is kept to the shape of one', () => {
    expect(reportOf(POLL)).toEqual(POLL)
    expect(reportOf(JSON.parse(JSON.stringify(HOME)))).toEqual(HOME)
    for (const bad of [null, undefined, 'state', 42, [HOME]]) expect(reportOf(bad)).toBeNull()
    expect(reportOf({})).toEqual(NOTHING)
    // A design without its id or address is none; a size that isn't one is 0; a size or theme name that isn't text is left out
    expect(reportOf({ selected: { name: 'Home', width: 390 } })?.selected).toBeNull()
    expect(reportOf({ selected: { id: 'home', url: '/home.html', width: -1, height: 'tall', size: 3, theme: null } })?.selected).toEqual({
      id: 'home',
      url: '/home.html',
      name: '',
      width: 0,
      height: 0,
    })
    expect(reportOf({ element: { selector: '', text: 'Hello' } })?.element).toBeNull()
    expect(reportOf({ element: { selector: 'h1', text: 3 } })?.element).toEqual({ selector: 'h1', text: '' })
    // Where an element is written is text too, and left out when it isn't
    for (const source of [3, '', null]) expect(reportOf({ element: { selector: 'h1', text: 'Hi', source } })?.element).toEqual({ selector: 'h1', text: 'Hi' })
    expect(reportOf({ search: 7, hidden: { sizes: ['tablet', 3, null], themes: 'dark' } })).toEqual({ ...NOTHING, hidden: { sizes: ['tablet'], themes: [], sections: [] } })
    // And to the sizes of one
    const long = 'x'.repeat(5000)
    expect(reportOf({ search: long, element: { selector: long, text: long, source: long } })).toMatchObject({
      search: 'x'.repeat(2000),
      element: { selector: 'x'.repeat(2000), text: 'x'.repeat(2000), source: 'x'.repeat(2000) },
    })
    expect(reportOf({ hidden: { sections: Array.from({ length: 1500 }, (_, index) => `s${index}`) } })?.hidden.sections).toHaveLength(1000)
  })

  test("names its tab in the address, as a canvas's events do", () => {
    const at = (search: string) => tabOf(new URL(`http://melzin.invalid${EVENTS_PATH}${search}`))
    expect(at('?tab=0b6f1c1e-2d1f-4c4e-9a52-2f1b8f6f6c7d')).toBe('0b6f1c1e-2d1f-4c4e-9a52-2f1b8f6f6c7d')
    expect(at('')).toBeNull()
    expect(at('?tab=')).toBeNull()
    expect(at(`?tab=${'a'.repeat(101)}`)).toBeNull()
  })
})

describe('the route', () => {
  const BOARD: Board = { title: 'State', sections: [{ id: 'screens', name: 'Screens' }], designs: [{ id: 'home', url: '/home.html', name: 'Home', section: 'screens', width: 390 }] }
  let root: string
  let url: string
  let server: Server
  let routes: ReturnType<typeof canvasRoutes>

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'melzin-tabs-'))
    let origin = ''
    routes = canvasRoutes({
      board: () => BOARD,
      clientDir: join(root, 'client'),
      root,
      picturesDir: join(root, 'pictures'),
      browser: null,
      origin: () => origin,
    })
    server = createServer((request, response) => {
      if (!routes.handle(request, response)) response.writeHead(404).end()
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
    url = origin.slice(0, -1)
  })
  afterAll(async () => {
    await routes?.close()
    server?.closeAllConnections()
    await new Promise((resolve) => server?.close(resolve))
    rmSync(root, { recursive: true, force: true })
  })

  /** A canvas's events, for its tab: open until stopped. */
  async function connect(tab: string): Promise<() => void> {
    const stop = new AbortController()
    const response = await fetch(`${url}${EVENTS_PATH}?tab=${tab}`, { signal: stop.signal })
    const reader = response.body!.getReader()
    await reader.read() // connected
    return () => stop.abort()
  }
  const tell = (tab: string, body: unknown, used = false) =>
    fetch(`${url}${STATE_PATH}?tab=${tab}${used ? '&used' : ''}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) })
  const current = async () => (await fetch(url + STATE_PATH)).json()

  test("takes what each tab shows while it's connected, and answers the one used last", async () => {
    expect(await current()).toEqual({ open: 0, state: null })
    // Not connected yet: it tells again once it is
    const early = await tell('a', HOME, true)
    expect([early.status, await early.json()]).toEqual([409, { error: "The tab isn't connected to the events: tell again once it is" }])
    const stopA = await connect('a')
    const stopB = await connect('b')
    expect(await current()).toEqual({ open: 2, state: null })
    const told = await tell('a', HOME, true)
    expect([told.status, told.headers.get('cache-control'), await told.text()]).toEqual([204, 'no-store', ''])
    expect((await tell('b', POLL)).status).toBe(204)
    const used = await current()
    expect(used).toEqual({ open: 2, state: HOME, usedAt: expect.any(Number), toldAt: used.usedAt })
    expect(Math.abs(used.usedAt - Date.now())).toBeLessThan(10_000)
    // Neither a report it can't read nor one without its tab is taken
    for (const [tab, body] of [
      ['a', 'not JSON'],
      ['a', '[]'],
      ['', POLL],
    ] as const) {
      const wrong = await tell(tab, body, true)
      expect([wrong.status, await wrong.json()]).toEqual([400, { error: 'Not a report of what a canvas shows' }])
    }
    // Nor one too large to be one
    await tell('a', { ...POLL, search: 'x'.repeat(70 * 1024) }, true).catch(() => null)
    expect(await current()).toEqual(used)
    const head = await fetch(url + STATE_PATH, { method: 'HEAD' })
    expect([head.status, head.headers.get('content-type'), await head.text()]).toEqual([200, 'application/json; charset=utf-8', ''])
    // Its events closed, a tab is forgotten
    stopA()
    await eventually(async () => expect(await current()).toEqual({ open: 1, state: POLL, usedAt: null, toldAt: expect.any(Number) }))
    stopB()
    await eventually(async () => expect(await current()).toEqual({ open: 0, state: null }))
  })

  test("refuses what another site's page posts, and takes what its own pages do", async () => {
    const stop = await connect('c')
    const post = (path: string, origin: string, body: unknown = {}) =>
      fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body) })
    // Its state would reach an agent through `melzin state`, and its pictures would keep the browser busy
    for (const path of [`${STATE_PATH}?tab=c&used`, `${PICTURES_PATH}/wanted`, `${PICTURES_PATH}/next`, PICTURES_PATH]) {
      for (const origin of ['https://evil.example', 'null']) {
        const foreign = await post(path, origin, HOME)
        expect([path, foreign.status, await foreign.json()]).toEqual([path, 403, { error: "The canvas doesn't answer other sites' pages" }])
      }
    }
    expect(await current()).toEqual({ open: 1, state: null })
    // The canvas's own page names the server's origin
    const own = await post(`${STATE_PATH}?tab=c&used`, url, HOME)
    expect(own.status).toBe(204)
    expect(await current()).toEqual({ open: 1, state: HOME, usedAt: expect.any(Number), toldAt: expect.any(Number) })
    const wanted = await post(`${PICTURES_PATH}/wanted`, url)
    await wanted.arrayBuffer()
    expect(wanted.status).not.toBe(403)
    stop()
    await eventually(async () => expect(await current()).toEqual({ open: 0, state: null }))
  })
})

// Pictures on the server: kept between visits, made out of sight by a browser the server opens (here
// stand-ins for Chromium and Firefox, which answer as the real ones do), or sent by the canvas when
// there's none. And the one part of drawing a picture that needs no browser: the files inline styles use.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, setSystemTime, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { styleUrls, type StyleVars } from '../src/canvas/client/picture.ts'
import { designKey, pictureAsk, pictureKey, type PictureAsk } from '../src/canvas/core/pictures.ts'
import type { Board, Design } from '../src/canvas/core/types.ts'
import { BOARD_PATH, EVENTS_PATH, MAKER_PATH, PICTURES_PATH } from '../src/canvas/paths.ts'
import { findBrowser, launchBrowser, removeLeftProfiles, type FoundBrowser } from '../src/canvas/server/browser.ts'
import { PICTURE_MAKERS } from '../src/canvas/server/makers.ts'
import { openPictures, pictureQueue, type Job } from '../src/canvas/server/pictures.ts'
import { canvasRoutes } from '../src/canvas/server/routes.ts'
import { BROWSER_PATH, TEST_TIMEOUT, chromium } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

// A PNG of 1 × 1 px, as a browser would make one
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const PNG = Buffer.from(PNG_BASE64, 'base64')

const HOME: Design = { id: 'home', url: '/home.html', name: 'Home', section: 'screens', width: 390, height: 844 }
const ABOUT: Design = { id: 'about', url: '/about.html', name: 'About', section: 'screens', width: 390, height: 844 }
/** Two that are as tall as their pages, which build themselves in a window of their own, as stories do. */
const MENU: Design = { id: 'menu', url: '/menu.html', name: 'Menu', section: 'screens', width: 390, startHeight: 100, buildHeight: 844 }
const LIST: Design = { ...MENU, id: 'list', url: '/list.html', name: 'List' }
/** One that's as tall as its page, which loads in a window as tall as its frame, as a plain HTML page does. */
const ARTICLE: Design = { id: 'article', url: '/article.html', name: 'Article', section: 'screens', width: 390 }
/** A story's, whose page uses none of the project's files once the story's has gone: it's Melzin's, and says so. */
const CARD: Design = { ...MENU, id: 'card', url: '/__melzin/frame?file=card.stories.js&story=default', name: 'Card' }
const BOARD: Board = { title: 'Pictures', sections: [{ id: 'screens', name: 'Screens' }], designs: [HOME, ABOUT] }
const KEYS = BOARD.designs.map(designKey)
const LIGHT = pictureAsk(false, 1, 15)

const page = (title: string) => `<!DOCTYPE html>\n<html>\n<head>\n<title>${title}</title>\n<link rel="stylesheet" href="styles.css">\n</head>\n<body><p>${title}</p></body>\n</html>\n`

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function until(check: () => boolean, ms = 10_000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await wait(25)) if (check()) return true
  return check()
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** An executable file in `dir`: a stand-in for a browser, or a command on a fake PATH. */
function executable(dir: string, name: string, content = '#!/bin/sh\n'): string {
  const file = join(dir, name)
  writeFileSync(file, content)
  chmodSync(file, 0o755)
  return file
}

/**
 * The lines a stand-in browser wrote in its log: `{ pid, args }` as it started, `{ method, params }` for each DevTools call,
 * `{ stuck }` with the tab (its target) that a page doesn't let go on, and `{ quitting }` once told to quit.
 */
type Logged = { pid?: number; args?: string[]; method?: string; params?: Record<string, unknown>; sessionId?: string; stuck?: string; quitting?: boolean }
const logged = (log: string): Logged[] =>
  existsSync(log)
    ? readFileSync(log, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Logged)
    : []

/**
 * A stand-in for a browser out of sight. It notes how it was started in `log`, then does what the
 * maker page (client/maker.ts) does at the URL it's given (its last argument): asks for a design to
 * picture, then the next. Chromium's tabs ask the server to shoot theirs, and its DevTools pipe (fd 3
 * in, fd 4 out, messages ending in NUL) answers the server, each call noted in `log`; then they send
 * what it shot, as Firefox's page sends the picture it drew.
 * `exit`: it quits at once with that code, as a browser that can't start.
 * `quitMs`: told to quit, it notes it and takes that long, its pages still connected but doing nothing.
 * `root`: the project's, for the page of a story, which loads the story's file, or nothing once that has gone.
 * `badShots`: how many of Chromium's first screenshots fail.
 * `stuck`: the designs (their URLs) whose pages never let it go on, as a script in an endless loop doesn't.
 */
function fakeBrowser(
  dir: string,
  engine: FoundBrowser['engine'],
  log: string,
  { exit, quitMs = 0, root = '', badShots = 0, stuck = [] }: { exit?: number; quitMs?: number; root?: string; badShots?: number; stuck?: string[] } = {},
): FoundBrowser {
  const script = `#!/usr/bin/env node
const fs = require('node:fs');
const note = (entry) => fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(entry) + '\\n');
note({ pid: process.pid, args: process.argv.slice(2) });
${exit === undefined ? '' : `process.exit(${exit});`}
const PNG = '${PNG_BASE64}';
const page = new URL(process.argv.at(-1));
const at = (path) => new URL(path, page);
setInterval(() => {}, 60000); // until it's quit
// The files a design's page loaded
function filesOf(url) {
  const story = at(url).searchParams.get('file');
  if (story === null) return [at(url).href, at('/styles.css').href];
  return fs.existsSync(${JSON.stringify(root)} + '/' + story) ? [at(url).href, at('/' + story).href] : [at(url).href];
}
let quitting = false;
function quit() {
  if (quitting) return;
  quitting = true;
  note({ quitting });
  setTimeout(() => process.exit(0), ${quitMs});
}
process.on('SIGTERM', quit);
async function make(url, picture, tab) {
  const maker = url.searchParams.get('maker');
  for (;;) {
    let response;
    try {
      response = await fetch(at('${PICTURES_PATH}/next' + url.search), { method: 'POST' });
    } catch {
      return; // the server is gone
    }
    if (quitting) return;
    if (response.status !== 200) continue;
    const job = await response.json();
    if (${JSON.stringify(stuck)}.includes(job.design.url)) return note({ stuck: tab });
    const report = { job: job.id, width: job.design.width, height: job.design.height || 700, files: filesOf(job.design.url) };
    await picture(maker, report).catch(() => {});
  }
}
const post = (path, body) => fetch(at(path), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
if (${JSON.stringify(engine)} === 'firefox') {
  make(page, (maker, report) => post('${PICTURES_PATH}', { ...report, type: 'image/png', image: PNG }));
} else {
  const shoot = async (maker, report) => {
    const shot = await post('${PICTURES_PATH}?shoot&maker=' + maker, report);
    const made = await shot.json();
    await post('${PICTURES_PATH}', shot.ok ? { ...report, ...made } : { job: report.job, failed: made.error });
  };
  let badShots = ${badShots};
  // Sockets, not fs streams: a read of fd 3 waiting in Node's thread pool keeps it from exiting, so
  // it would quit only when killed, 5 s after it's told to, where Chromium quits at once
  const net = require('node:net');
  const out = new net.Socket({ fd: 4, readable: false, writable: true }).on('error', () => {});
  const targets = [{ targetId: 't0', type: 'page', url: page.href }];
  let buffer = '';
  new net.Socket({ fd: 3, readable: true, writable: false })
    .on('data', (chunk) => {
      buffer += chunk;
      for (let end = buffer.indexOf('\\0'); end >= 0; end = buffer.indexOf('\\0')) {
        const { id, method, params, sessionId } = JSON.parse(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
        note({ method, params, sessionId });
        let result = {};
        if (method === 'Target.getTargets') result = { targetInfos: targets };
        else if (method === 'Target.createTarget') {
          targets.push({ targetId: 't' + targets.length, type: 'page', url: params.url });
          result = { targetId: targets.at(-1).targetId };
          make(new URL(params.url), shoot, result.targetId);
        } else if (method === 'Target.closeTarget') targets.find((target) => target.targetId === params.targetId).type = 'closed';
        else if (method === 'Target.attachToTarget') result = { sessionId: 'session-' + params.targetId };
        else if (method === 'Page.captureScreenshot') result = { data: PNG };
        const failed = method === 'Page.captureScreenshot' && badShots-- > 0;
        out.write(JSON.stringify(failed ? { id, error: { message: 'Unable to capture screenshot' } } : { id, result }) + '\\0');
      }
    })
    .on('end', quit)
    .on('error', () => {});
  make(page, shoot, 't0');
}
`
  return { path: executable(dir, `fake-${engine}${exit === undefined ? '' : `-${exit}`}`, script), name: `Fake ${engine}`, engine }
}

/**
 * The canvas's routes on a server of their own, for a project in `root`, as Melzin's server has them.
 * The browser stays open `idleMs` with nothing to make: a minute, as in Melzin, unless the test is
 * about it quitting, so a slow machine doesn't close it between two steps. It has `workMs` for a picture: a minute
 * too. `changed`: files were saved.
 */
async function serveCanvas(
  root: string,
  browser: FoundBrowser | null,
  { board = () => BOARD, idleMs, workMs }: { board?: () => Board; idleMs?: number; workMs?: number } = {},
) {
  let origin = ''
  const routes = canvasRoutes({
    board,
    clientDir: join(import.meta.dir, '..', 'dist', 'canvas', 'client'),
    root,
    picturesDir: join(root, 'node_modules', '.cache', 'melzin', 'pictures'),
    browser,
    origin: () => origin,
    ...(idleMs === undefined ? {} : { idleMs }),
    ...(workMs === undefined ? {} : { workMs }),
  })
  const server: Server = createServer((request, response) => {
    if (routes.handle(request, response)) return
    const file = join(root, new URL(request.url!, origin).pathname) // for a real browser
    if (existsSync(file)) response.writeHead(200, { 'Content-Type': file.endsWith('.css') ? 'text/css' : 'text/html' }).end(readFileSync(file))
    else response.writeHead(404).end()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  return {
    url: origin.slice(0, -1),
    changed: (files: readonly string[]) => routes.changed(files),
    async close() {
      await routes.close()
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
    },
  }
}

type Heard = Record<string, unknown>

/** The server's events as a canvas hears them, each as it came; `connected` once it hears them. */
function listen(url: string) {
  const heard = { picture: [] as Heard[], pictures: [] as Heard[], board: [] as Heard[], files: [] as Heard[] }
  const stop = new AbortController()
  let connected = () => {}
  const ready = new Promise<void>((resolve) => (connected = resolve))
  void (async () => {
    const response = await fetch(url + EVENTS_PATH, { signal: stop.signal })
    const decoder = new TextDecoder()
    let buffer = ''
    for await (const chunk of response.body!) {
      buffer += decoder.decode(chunk, { stream: true })
      for (let end = buffer.indexOf('\n\n'); end >= 0; end = buffer.indexOf('\n\n')) {
        const block = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        const event = /^event: (.*)$/m.exec(block)?.[1]
        const data = /^data: (.*)$/m.exec(block)?.[1]
        if (event === 'connected') connected()
        if (event === 'picture' || event === 'pictures' || event === 'board' || event === 'files') heard[event].push(JSON.parse(data!) as Heard)
      }
    }
  })().catch(() => {})
  return Object.assign(heard, { ready, stop: () => stop.abort() })
}

const getJson = async <T = Heard>(url: string): Promise<T> => (await fetch(url)).json() as Promise<T>
const postJson = async <T = Heard>(url: string, body: unknown): Promise<T> =>
  (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json() as Promise<T>

interface Listed {
  maker: { name: string; engine: string } | null
  pictures: Record<string, { url: string; height: number; fresh: boolean }>
  progress: { done: number; total: number }
}

const list = (url: string, ask: Record<string, string> = {}) => getJson<Listed>(`${url}${PICTURES_PATH}?${new URLSearchParams(ask)}`)

describe('pictures kept', () => {
  let dir: string
  let folder: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'melzin-pictures-'))
    folder = join(dir, 'node_modules', '.cache', 'melzin', 'pictures')
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  const key = pictureKey(HOME, LIGHT)

  test('nothing is written until a picture is; then a folder git ignores by itself, kept between servers', () => {
    const store = openPictures(folder, dir)
    expect(store.find([key]).size).toBe(0)
    expect(existsSync(folder)).toBe(false)
    writeFileSync(join(dir, 'home.html'), page('Home'))
    writeFileSync(join(dir, 'styles.css'), 'p { color: red; }')
    const kept = store.put(key, { height: 844, files: ['home.html', 'styles.css'], since: Date.now() + 1000 }, PNG, 'image/png')
    expect(kept).toEqual({ image: expect.stringMatching(/^[0-9a-f]{16}-[0-9a-z]+\.png$/), height: 844, fresh: true })
    expect(existsSync(store.imageFile(kept.image)!)).toBe(true)
    const ignore = readFileSync(join(folder, '.gitignore'), 'utf8')
    expect(ignore.split('\n').filter((line) => line !== '' && !line.startsWith('#'))).toEqual(['*'])
    store.flush()
    expect(openPictures(folder, dir).find([key]).get(key)?.fresh).toBe(true) // a server started again has it
    expect(store.imageFile('../../etc/passwd')).toBeNull()
  })

  test('out of date once a file its page used changes, comes or goes; made again, the old image goes', () => {
    const store = openPictures(folder, dir)
    writeFileSync(join(dir, 'styles.css'), 'p { color: blue; }')
    expect(store.find([key]).get(key)?.fresh).toBe(false) // a file it used changed
    const first = store.put(key, { height: 844, files: ['home.html', 'styles.css', 'gone.css'], since: Date.now() + 1000 }, PNG, 'image/png')
    expect(first.fresh).toBe(true) // a file it asked for that isn't there is part of it
    writeFileSync(join(dir, 'gone.css'), 'p { margin: 0; }')
    expect(store.find([key]).get(key)?.fresh).toBe(false) // the file it asked for came
    const second = store.put(key, { height: 844, files: ['home.html', 'styles.css', 'gone.css'], since: Date.now() + 1000 }, PNG, 'image/png')
    expect(existsSync(store.imageFile(first.image)!)).toBe(false) // one image per picture
    rmSync(join(dir, 'gone.css'))
    expect(store.find([key]).get(key)?.fresh).toBe(false) // a file it used is gone
    expect(existsSync(store.imageFile(second.image)!)).toBe(true) // shown until made again
  })

  test('a file saved while its page was loading makes it out of date at once', () => {
    const store = openPictures(folder, dir)
    const since = Date.now() - 60_000 // its page started loading before styles.css was last saved
    writeFileSync(join(dir, 'styles.css'), 'p { color: green; }')
    expect(store.put(key, { height: 844, files: ['home.html', 'styles.css'], since }, PNG, 'image/png').fresh).toBe(false)
  })

  test('so does one moved into place, by itself or in a folder, or deleted, and never the picture made next too', async () => {
    const store = openPictures(folder, dir)
    const write = (file: string, time: number) => {
      mkdirSync(join(dir, file, '..'), { recursive: true })
      writeFileSync(join(dir, file), 'p {}')
      utimesSync(join(dir, file), new Date(time), new Date(time))
    }
    const move = (from: string, to: string) => renameSync(join(dir, from), join(dir, to))
    const keep = (since: number, picture = key) =>
      store.put(picture, { height: 844, files: ['lib/styles.css', 'lib/icons/16/sun.svg', 'lib/never.css'], since }, PNG, 'image/png').fresh
    /** Whether a picture is up to date when this happened while it was made. */
    const isFresh = async (meanwhile: () => void, picture = key) => {
      await wait(2) // so what changed for the one before is of another millisecond
      const since = Date.now()
      await wait(20)
      meanwhile()
      return keep(since, picture)
    }
    const anotherComes = () => write(`lib/${Date.now()}.css`, 0)
    for (const file of ['styles.css', 'icons/16/sun.svg']) {
      write(`lib/${file}`, 0)
      write(`next/${file}`, 1000)
    }
    await wait(20)
    expect(await isFresh(anotherComes)).toBe(false) // never.css could have been there, and gone, as no picture before says
    expect(await isFresh(anotherComes)).toBe(true)
    const changes = [
      () => move('next/styles.css', 'lib/styles.css'),
      () => {
        move('lib/icons', 'icons')
        move('next/icons', 'lib/icons')
      },
      // There and back, as an undo does, which leaves it as it was for the picture before
      () => {
        move('lib/styles.css', 'styles.css')
        move('styles.css', 'lib/styles.css')
      },
      () => {
        move('lib', 'elsewhere')
        move('elsewhere', 'lib')
      },
      () => rmSync(join(dir, 'lib/styles.css')),
      () => rmSync(join(dir, 'lib/icons'), { recursive: true }),
      () => write('lib/styles.css', Date.now() + 60_000), // by a clock that's ahead
    ]
    for (const change of changes) expect([await isFresh(change), await isFresh(anotherComes)]).toEqual([false, true])
    // Written before its page started, it's in it, whatever its folder gets meanwhile
    const before = Date.now()
    await wait(20)
    write('lib/styles.css', 2000)
    await wait(20)
    expect(await isFresh(anotherComes)).toBe(true)
    // The pictures of two other canvases, whose pages started before the file was written, or went, and are kept after
    expect([keep(before), keep(before)]).toEqual([false, false])
    const start = Date.now()
    await wait(20)
    rmSync(join(dir, 'lib/styles.css'))
    expect([keep(start), keep(start)]).toEqual([false, false])
    // By a clock that was set back since, the files' times are ahead, and would say it of every picture
    setSystemTime(Date.now() - 60 * 60 * 1000)
    const ahead = [await isFresh(anotherComes), await isFresh(anotherComes)]
    setSystemTime()
    expect(ahead).toEqual([true, true])
  })

  test('kept per design, system mode, scale and scrollbars', () => {
    const store = openPictures(folder, dir)
    const dark = pictureKey(HOME, pictureAsk(true, 1, 15))
    const sharp = pictureKey(HOME, pictureAsk(false, 2, 15))
    const overlay = pictureKey(HOME, pictureAsk(false, 1, 0))
    store.put(key, { height: 844, files: [], since: Date.now() + 1000 }, PNG, 'image/png')
    expect([...store.find([key, dark, sharp, overlay]).keys()]).toEqual([key])
  })

  test('the pictures of designs no longer on the canvas go once they are a week old', () => {
    const store = openPictures(folder, dir)
    const other = pictureKey(ABOUT, LIGHT)
    const { image } = store.put(other, { height: 844, files: [], since: Date.now() + 1000 }, PNG, 'image/png')
    store.put(key, { height: 844, files: [], since: Date.now() + 1000 }, PNG, 'image/png')
    const home = (design: string) => design === designKey(HOME)
    store.prune(home)
    expect([...store.find([key, other]).keys()]).toEqual([key, other]) // back on the canvas within a week: still there
    store.prune(home, Date.now() + 8 * 24 * 60 * 60 * 1000)
    expect([...store.find([key, other]).keys()]).toEqual([key])
    expect(existsSync(store.imageFile(image)!)).toBe(false)
  })

  test('those of a Melzin that made them another way go, to be made again', () => {
    const own = join(dir, 'older')
    const store = openPictures(own, dir)
    const { image } = store.put(key, { height: 844, files: [], since: Date.now() + 1000 }, PNG, 'image/png')
    store.flush()
    expect(openPictures(own, dir).find([key]).get(key)?.fresh).toBe(true)
    // 0.8.0's, which could have a component's styles as they were in the save before
    const list = join(own, 'index.json')
    writeFileSync(list, JSON.stringify({ ...JSON.parse(readFileSync(list, 'utf8')), format: 3 }))
    expect(openPictures(own, dir).find([key]).size).toBe(0)
    expect(existsSync(store.imageFile(image)!)).toBe(false)
  })

  test('how tall a design was last time: as its newest picture says, in whatever mode, scale and scrollbars', async () => {
    const own = join(dir, 'heights')
    const store = openPictures(own, dir)
    const dark = pictureAsk(true, 2, 0)
    const put = async (design: Design, ask: PictureAsk, height: number, files: string[] = []) => {
      store.put(pictureKey(design, ask), { height, files, since: Date.now() + 1000 }, PNG, 'image/png')
      await wait(5) // so the next one is newer
    }
    const heights = (...designs: Design[]) => Object.fromEntries(store.heights(designs.map(designKey)))
    // None kept: none known, and nothing written
    expect(heights(MENU, LIST)).toEqual({})
    expect(existsSync(own)).toBe(false)
    await put(MENU, LIGHT, 900)
    await put(MENU, dark, 620)
    await put(LIST, LIGHT, 300)
    expect(heights(MENU)).toEqual({ [designKey(MENU)]: 620 }) // no word of the list, which wasn't asked for
    // Made again in the first mode, that one is the newest, though the other came into the list after it
    writeFileSync(join(dir, 'menu.html'), page('Menu'))
    await put(MENU, LIGHT, 740, ['menu.html'])
    expect(heights(MENU, LIST, ABOUT)).toEqual({ [designKey(MENU)]: 740, [designKey(LIST)]: 300 })
    // Out of date, it's still the best guess; a picture that says no height isn't one
    writeFileSync(join(dir, 'menu.html'), page('Menu, again'))
    expect(store.find([pictureKey(MENU, LIGHT)]).get(pictureKey(MENU, LIGHT))?.fresh).toBe(false)
    await put(LIST, dark, 0)
    expect(heights(MENU, LIST)).toEqual({ [designKey(MENU)]: 740, [designKey(LIST)]: 300 })
    // A server started again has them; at another width, the design is another
    store.flush()
    const again = openPictures(own, dir)
    expect([...again.heights([designKey(MENU), designKey({ ...LIST, width: 768 })])]).toEqual([[designKey(MENU), 740]])
    // A list cut short says nothing, and stops nothing
    writeFileSync(join(own, 'index.json'), '{ "format": 4, "pictures": {')
    expect(openPictures(own, dir).heights([designKey(MENU)]).size).toBe(0)
  })

  test('asking how tall designs were leaves the folder as it is, where another server keeps its pictures, or no one can write', () => {
    const own = join(dir, 'heights-only')
    const images = () => readdirSync(own).filter((name) => name.endsWith('.png'))
    const canvas = openPictures(own, dir)
    canvas.put(pictureKey(MENU, LIGHT), { height: 512, files: [], since: Date.now() + 1000 }, PNG, 'image/png')
    // The canvas's server hasn't written its list yet, as a command asks for the board
    const command = openPictures(own, dir)
    expect(command.heights([designKey(MENU)]).size).toBe(0)
    chmodSync(own, 0o555)
    try {
      expect(openPictures(own, dir).heights([designKey(MENU)]).size).toBe(0)
    } finally {
      chmodSync(own, 0o755)
    }
    expect(images()).toHaveLength(1)
    // Asked for the pictures too, it reads the list as it is by then
    canvas.flush()
    expect(command.find([pictureKey(MENU, LIGHT)]).size).toBe(1)
    expect([...command.heights([designKey(MENU)]).values()]).toEqual([512])
    expect(images()).toHaveLength(1)
  })

  test('images left by a server that stopped before it wrote its list are removed', () => {
    const store = openPictures(folder, dir)
    store.put(key, { height: 844, files: [], since: Date.now() + 1000 }, PNG, 'image/png')
    store.flush()
    const left = join(folder, '0123456789abcdef-zz.webp')
    const theirs = join(folder, 'notes.txt')
    writeFileSync(left, PNG)
    writeFileSync(theirs, 'not an image of ours')
    expect(openPictures(folder, dir).find([key]).size).toBe(1)
    expect(existsSync(left)).toBe(false)
    expect(existsSync(theirs)).toBe(true)
  })
})

describe('the pictures to make', () => {
  const job = (n: number): Omit<Job, 'id'> => ({ key: `k${n}`, design: { ...HOME, id: `d${n}`, url: `/${n}.html` }, ...LIGHT })

  test('first first, a newer ask before the ones waiting, each picture once', async () => {
    const queue = pictureQueue()
    expect(queue.want([job(1), job(2)])).toBe(2)
    expect(queue.want([job(3), job(2)])).toBe(1) // 2 again: moved up, not counted again
    const order = []
    for (let i = 0; i < 3; i++) order.push((await queue.next(10))?.key)
    expect(order).toEqual(['k3', 'k2', 'k1'])
    expect(queue.want([job(1)])).toBe(0) // being made
    expect(await queue.next(10)).toBeNull()
  })

  test('a maker waiting gets the next one as soon as it comes; one that gives up waits no more', async () => {
    const queue = pictureQueue()
    const waiting = queue.next(5000)
    queue.want([job(1)])
    expect((await waiting)?.key).toBe('k1')
    const stop = new AbortController()
    const gone = queue.next(5000, stop.signal)
    stop.abort()
    expect(await gone).toBeNull()
    queue.want([job(2)])
    expect((await queue.next(10))?.key).toBe('k2') // not handed to the maker that went
  })

  test('one that fails is tried once more, then given up on until files change', async () => {
    const queue = pictureQueue()
    queue.want([job(1)])
    const first = (await queue.next(10))!
    expect(queue.done(first.id, false)?.gaveUp).toBeUndefined()
    const again = (await queue.next(10))!
    expect(again.key).toBe('k1')
    expect(queue.job(first.id)).toBeNull() // what the first maker says of it from now on is of no job
    expect(queue.done(again.id, false)?.gaveUp).toBe(true)
    expect(queue.want([job(1)])).toBe(0) // given up on
    queue.forgetFailures()
    expect(queue.want([job(1)])).toBe(1)
  })

  test('a browser that quits with pictures in hand: each counts as a try that failed', async () => {
    let told = {}
    const queue = pictureQueue({ onChange: (progress) => (told = progress) })
    queue.want([job(1)])
    await queue.next(10)
    queue.stopAll()
    expect((await queue.next(10))?.key).toBe('k1')
    queue.stopAll()
    expect(await queue.next(10)).toBeNull() // twice: given up on
    expect(queue.idle()).toBe(true)
    expect(told).toEqual({ done: 1, total: 1 })
  })

  test('a browser that quits while its makers wait: the next picture is for the next browser', async () => {
    const queue = pictureQueue()
    queue.want([job(1)])
    await queue.next(10)
    const idle = queue.next(10_000)
    queue.stopAll()
    expect(await idle).toBeNull() // not even the picture the other maker had in hand
    expect((await queue.next(10))?.key).toBe('k1')
  })

  test('one handed to a maker that had gone waits again, first', async () => {
    const queue = pictureQueue()
    queue.want([job(1), job(2)])
    const first = (await queue.next(10))!
    queue.giveBack(first)
    expect((await queue.next(10))?.key).toBe('k1')
  })

  test('made while one of its files changed: made again, a few times at most', async () => {
    const queue = pictureQueue()
    queue.want([job(1)])
    let made = 0
    for (let next = await queue.next(10); next !== null; next = await queue.next(10)) {
      made++
      queue.done(next.id, true, { fresh: false })
    }
    expect(made).toBe(4) // once, and again 3 times
  })

  test('how far they have got, until they are all made', async () => {
    const seen: { done: number; total: number }[] = []
    const queue = pictureQueue({ onChange: (progress) => seen.push(progress) })
    queue.want([job(1), job(2)])
    queue.done((await queue.next(10))!.id, true)
    queue.done((await queue.next(10))!.id, true)
    expect(seen.at(0)).toEqual({ done: 0, total: 2 })
    expect(seen.at(-1)).toEqual({ done: 2, total: 2 })
    expect(queue.progress()).toEqual({ done: 0, total: 0 }) // counted afresh after
  })
})

describe('a browser to make pictures in out of sight', () => {
  let dir: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'melzin-find-'))
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  test('Chrome, Chromium or Edge on the PATH first, then Firefox; none, none', () => {
    const bin = (name: string, ...commands: string[]) => {
      const folder = join(dir, name)
      mkdirSync(folder)
      for (const command of commands) executable(folder, command)
      return folder
    }
    const find = (PATH: string) => findBrowser({ env: { PATH }, platform: 'linux' })
    const firefoxOnly = bin('a', 'firefox')
    const both = bin('b', 'firefox', 'chromium')
    const chrome = bin('c', 'chromium-browser', 'google-chrome-stable')
    expect(find(bin('e', 'firefox-esr'))).toEqual({ path: join(dir, 'e', 'firefox-esr'), name: 'Firefox', engine: 'firefox' })
    expect(find(firefoxOnly)).toEqual({ path: join(firefoxOnly, 'firefox'), name: 'Firefox', engine: 'firefox' })
    expect(find(both)).toEqual({ path: join(both, 'chromium'), name: 'Chromium', engine: 'chromium' })
    expect(find(`${firefoxOnly}:${chrome}`)).toEqual({ path: join(chrome, 'google-chrome-stable'), name: 'Google Chrome', engine: 'chromium' })
    expect(find(bin('d'))).toBeNull()
    writeFileSync(join(dir, 'd', 'chromium'), '') // not executable
    expect(find(join(dir, 'd'))).toBeNull()
  })

  test('MELZIN_BROWSER names one (a path or a command), or none', () => {
    const own = executable(dir, 'my-browser')
    const fox = executable(dir, 'firefox-esr')
    const find = (MELZIN_BROWSER: string) => findBrowser({ env: { PATH: dir, MELZIN_BROWSER }, platform: 'linux' })
    expect(find(own)).toEqual({ path: own, name: 'my-browser', engine: 'chromium' })
    expect(find('firefox-esr')).toEqual({ path: fox, name: 'Firefox', engine: 'firefox' })
    expect(find('none')).toBeNull()
    expect(find('off')).toBeNull()
    expect(find(join(dir, 'not-there'))).toBeNull()
    expect(find('not-there')).toBeNull()
  })

  test('opens the URL with a profile of its own, and quits with it removed', async () => {
    for (const engine of ['chromium', 'firefox'] as const) {
      const log = join(dir, `${engine}.log`)
      const running = launchBrowser(fakeBrowser(dir, engine, log), 'http://127.0.0.1:9/__melzin/maker?maker=0')
      expect(await until(() => logged(log).length > 0)).toBe(true)
      const [{ pid, args }] = logged(log) as [{ pid: number; args: string[] }]
      expect(args.at(-1)).toBe('http://127.0.0.1:9/__melzin/maker?maker=0')
      const profile = engine === 'firefox' ? args[args.indexOf('--profile') + 1]! : args.find((arg) => arg.startsWith('--user-data-dir='))!.split('=')[1]!
      expect(args).toContain(engine === 'firefox' ? '--headless' : '--headless=new')
      // Chromium quits once its pipe from this process closes, even if this one is killed outright
      expect(args.includes('--remote-debugging-pipe')).toBe(engine === 'chromium')
      expect(running.cdp === null).toBe(engine === 'firefox')
      expect(readFileSync(join(profile, 'melzin-owner'), 'utf8')).toBe(String(process.pid))
      if (engine === 'firefox') expect(readFileSync(join(profile, 'user.js'), 'utf8')).toContain('checkDefaultBrowser", false')
      await running.close()
      expect(alive(pid)).toBe(false)
      expect(existsSync(profile)).toBe(false)
    }
  })

  test('profiles left by a Melzin that is gone are removed when the next browser opens', () => {
    const gone = spawnSync(process.execPath, ['-e', '']).pid
    const profile = (owner: number | null) => {
      const folder = mkdtempSync(join(tmpdir(), 'melzin-browser-'))
      if (owner !== null) writeFileSync(join(folder, 'melzin-owner'), String(owner))
      return folder
    }
    const left = profile(gone)
    const mine = profile(process.pid)
    const ownerless = profile(null)
    const old = profile(null)
    const hourAgo = new Date(Date.now() - 3600 * 1000)
    utimesSync(old, hourAgo, hourAgo)
    try {
      removeLeftProfiles()
      expect(existsSync(left)).toBe(false) // its owner is gone
      expect(existsSync(mine)).toBe(true) // in use
      expect(existsSync(ownerless)).toBe(true) // maybe being made
      expect(existsSync(old)).toBe(false) // written in again as its browser quit, long ago
    } finally {
      for (const folder of [left, mine, ownerless, old]) rmSync(folder, { recursive: true, force: true })
    }
  })
})

describe('pictures made out of sight', () => {
  let dir: string
  let fakes: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'melzin-project-'))
    fakes = mkdtempSync(join(tmpdir(), 'melzin-fakes-'))
  })
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true })
    rmSync(fakes, { recursive: true, force: true })
  })

  const project = () => {
    rmSync(join(dir, 'node_modules'), { recursive: true, force: true })
    writeFileSync(join(dir, 'home.html'), page('Home'))
    writeFileSync(join(dir, 'about.html'), page('About'))
    writeFileSync(join(dir, 'styles.css'), 'p { color: red; }')
  }

  test('Chromium: its tabs shoot each design at the scale asked, kept and told to the canvases; a save makes one again', async () => {
    project()
    const log = join(fakes, 'chromium.log')
    rmSync(log, { force: true })
    const server = await serveCanvas(dir, fakeBrowser(fakes, 'chromium', log))
    const events = listen(server.url)
    await events.ready
    const dark = { scheme: 'dark', scale: '0.5' }
    try {
      expect(await list(server.url, dark)).toEqual({ maker: { name: 'Fake chromium', engine: 'chromium' }, pictures: {}, progress: { done: 0, total: 0 } })
      expect(await postJson(`${server.url}${PICTURES_PATH}/wanted`, { ...dark, designs: KEYS })).toEqual({ maker: true, queued: 2 })
      expect(await until(() => events.picture.length === 2)).toBe(true)
      // The canvases told how far they've got: the toolbar counts them
      expect(await until(() => events.pictures.at(-1)?.done === 2 && events.pictures.at(-1)?.total === 2)).toBe(true)
      expect(events.picture.map((picture) => [picture.design, picture.scheme, picture.scale, picture.fresh]).sort()).toEqual(
        KEYS.map((key) => [key, 'dark', 0.5, true]).sort(),
      )
      const kept = await list(server.url, dark)
      expect(Object.keys(kept.pictures).sort()).toEqual([...KEYS].sort())
      const image = await fetch(server.url + kept.pictures[KEYS[0]!]!.url)
      expect(image.headers.get('content-type')).toBe('image/webp')
      expect(image.headers.get('cache-control')).toContain('immutable')
      expect(Buffer.from(await image.arrayBuffer())).toEqual(PNG)

      const calls = logged(log).filter((entry) => entry.method !== undefined)
      const shots = calls.filter((call) => call.method === 'Page.captureScreenshot')
      expect(shots).toHaveLength(2)
      expect(shots[0]!.params).toMatchObject({ format: 'webp', clip: { x: 0, y: 0, width: 390, height: 844, scale: 0.5 } })
      expect(calls.find((call) => call.method === 'Emulation.setDeviceMetricsOverride')!.params).toEqual({ width: 390, height: 844, deviceScaleFactor: 1, mobile: false })
      // Each tab is given the canvas's scrollbars before it loads its design: ones that take room, unless asked otherwise
      const scrollbars = calls.filter((call) => call.method === 'Emulation.setScrollbarsHidden')
      expect(scrollbars.map((call) => call.params)).toEqual([{ hidden: false }, { hidden: false }])
      expect(scrollbars.every((call) => String(call.sessionId).startsWith('session-'))).toBe(true)
      const tabs = calls.filter((call) => call.method === 'Target.createTarget')
      expect(tabs).toHaveLength(PICTURE_MAKERS - 1)
      for (const tab of tabs) {
        expect(String(tab.params!.url)).toMatch(new RegExp(`${MAKER_PATH}\\?maker=\\d+&browser=1&engine=chromium$`))
        expect(tab.params!.newWindow).toBe(true) // a tab behind another isn't drawn
      }

      // Made already: not made again. A save makes the pictures of the designs that used the file out of date
      expect(await postJson(`${server.url}${PICTURES_PATH}/wanted`, { ...dark, designs: KEYS })).toEqual({ maker: true, queued: 0 })
      writeFileSync(join(dir, 'home.html'), page('Home, again'))
      const saved = await list(server.url, dark)
      expect(KEYS.map((key) => saved.pictures[key]!.fresh)).toEqual([false, true])
      expect((await postJson(`${server.url}${PICTURES_PATH}/wanted`, { ...dark, designs: KEYS })).queued).toBe(1)
      // Made by the browser still open. A save in the same millisecond its page started loading can't
      // be told from one after, so it may be made once more, out of date the first time
      expect(await until(() => events.picture.at(-1)?.fresh === true && events.picture.length >= 3)).toBe(true)
      expect(events.picture.slice(2).every((picture) => picture.design === KEYS[0])).toBe(true)
      expect(existsSync(join(dir, 'node_modules', '.cache', 'melzin', 'pictures', '.gitignore'))).toBe(true)
      const opened = logged(log).filter((entry) => entry.pid !== undefined)
      expect(opened).toHaveLength(1)
      expect(opened[0]!.args!.at(-1)).toBe(`${server.url}${MAKER_PATH}?maker=0&browser=1&engine=chromium`)
    } finally {
      events.stop()
      await server.close()
    }
    expect(logged(log).every(({ pid }) => pid === undefined || !alive(pid))).toBe(true) // the server quits it when it stops
  })

  test('a screenshot that fails is one try that failed: the next makes the picture', async () => {
    project()
    const server = await serveCanvas(dir, fakeBrowser(fakes, 'chromium', join(fakes, 'bad-shot.log'), { badShots: 1 }))
    const events = listen(server.url)
    await events.ready
    try {
      expect(await postJson(`${server.url}${PICTURES_PATH}/wanted`, { designs: [KEYS[0]!] })).toEqual({ maker: true, queued: 1 })
      expect(await until(() => events.picture.length > 0)).toBe(true)
      expect(events.picture).toEqual([expect.objectContaining({ design: KEYS[0]!, fresh: true })])
    } finally {
      events.stop()
      await server.close()
    }
  })

  test('a while with no pictures to make, the browser quits; the next ones open another', async () => {
    project()
    const log = join(fakes, 'idle.log')
    const server = await serveCanvas(dir, fakeBrowser(fakes, 'chromium', log), { idleMs: 300 })
    const events = listen(server.url)
    await events.ready
    const want = (key: string) => postJson(`${server.url}${PICTURES_PATH}/wanted`, { designs: [key] })
    const opened = () => logged(log).filter((entry) => entry.pid !== undefined) as { pid: number }[]
    try {
      expect(await want(KEYS[0]!)).toEqual({ maker: true, queued: 1 })
      expect(await until(() => events.picture.length === 1)).toBe(true)
      const [first] = opened() as [{ pid: number }]
      expect(await until(() => !alive(first.pid))).toBe(true)
      expect(await want(KEYS[1]!)).toEqual({ maker: true, queued: 1 })
      expect(await until(() => events.picture.length === 2)).toBe(true)
      expect(opened()).toHaveLength(2)
    } finally {
      events.stop()
      await server.close()
    }
    expect(opened().every(({ pid }) => !alive(pid))).toBe(true)
  })

  test('Firefox: its page draws each design and sends it, with the files it used', async () => {
    project()
    const log = join(fakes, 'firefox.log')
    const server = await serveCanvas(dir, fakeBrowser(fakes, 'firefox', log))
    const events = listen(server.url)
    await events.ready
    const dark = { scheme: 'dark', scale: '0.25' }
    try {
      expect(await postJson(`${server.url}${PICTURES_PATH}/wanted`, { ...dark, designs: KEYS })).toEqual({ maker: true, queued: 2 })
      expect(await until(() => events.picture.length === 2)).toBe(true)
      const kept = await list(server.url, dark)
      expect(Object.values(kept.pictures).map(({ height, fresh }) => ({ height, fresh }))).toEqual([
        { height: 844, fresh: true },
        { height: 844, fresh: true },
      ])
      expect(kept.pictures[KEYS[0]!]!.url).toEndWith('.png')
      expect((await list(server.url, { scale: '0.25' })).pictures).toEqual({}) // the light mode's are its own
      writeFileSync(join(dir, 'styles.css'), 'p { color: blue; }')
      const saved = await list(server.url, dark)
      expect(Object.values(saved.pictures).every((picture) => !picture.fresh)).toBe(true) // both used the stylesheet
    } finally {
      events.stop()
      await server.close()
    }
  })

  test('a picture asked for while the idle browser quits is made by the next one', async () => {
    project()
    const log = join(fakes, 'quitting.log')
    const server = await serveCanvas(dir, fakeBrowser(fakes, 'chromium', log, { quitMs: 500 }), { idleMs: 100 })
    const events = listen(server.url)
    await events.ready
    const want = (key: string) => postJson(`${server.url}${PICTURES_PATH}/wanted`, { designs: [key] })
    try {
      expect(await want(KEYS[0]!)).toEqual({ maker: true, queued: 1 })
      expect(await until(() => events.picture.length === 1)).toBe(true)
      expect(await until(() => logged(log).some((entry) => entry.quitting))).toBe(true)
      expect(await want(KEYS[1]!)).toEqual({ maker: true, queued: 1 })
      expect(await until(() => events.picture.length === 2)).toBe(true)
      expect(logged(log).filter((entry) => entry.pid !== undefined)).toHaveLength(2)
    } finally {
      events.stop()
      await server.close()
    }
  })

  test("a design that has gone as its page loads: what says so isn't kept as its picture, which is made once it's back", async () => {
    const key = designKey(CARD)
    const log = join(fakes, 'gone.log')
    const server = await serveCanvas(dir, fakeBrowser(fakes, 'chromium', log, { root: dir }), { board: () => ({ ...BOARD, designs: [CARD] }) })
    const events = listen(server.url)
    await events.ready
    const want = () => postJson(`${server.url}${PICTURES_PATH}/wanted`, { designs: [key] })
    try {
      // Tried once more, in case it was only on its way back, then no more until files change
      expect(await want()).toEqual({ maker: true, queued: 1 })
      expect(await until(() => events.picture.length > 0)).toBe(true)
      expect(events.picture).toEqual([{ design: key, ...LIGHT, failed: true, error: "its page used none of the project's files" }])
      expect(logged(log).filter((entry) => entry.method === 'Page.captureScreenshot')).toHaveLength(2)
      expect((await list(server.url)).pictures).toEqual({})
      expect(await want()).toEqual({ maker: true, queued: 0 })
      writeFileSync(join(dir, 'card.stories.js'), '')
      await wait(5) // else it may be made once more, as saved in the millisecond its page started loading
      server.changed(['/card.stories.js'])
      expect(await want()).toEqual({ maker: true, queued: 1 })
      expect(await until(() => events.picture.length > 1)).toBe(true)
      expect(events.picture[1]).toMatchObject({ design: key, fresh: true })
    } finally {
      events.stop()
      await server.close()
    }
  })

  test("a page that holds its tab for good: another tab takes its place, and the browser quits once the others' pictures are made", async () => {
    project()
    const log = join(fakes, 'stuck.log')
    rmSync(log, { force: true })
    const stuck = Array.from({ length: PICTURE_MAKERS }, (_, index): Design => ({ ...HOME, id: `stuck-${index}`, url: `/stuck-${index}.html` }))
    const browser = fakeBrowser(fakes, 'chromium', log, { stuck: stuck.map(({ url }) => url) })
    const server = await serveCanvas(dir, browser, { board: () => ({ ...BOARD, designs: [...stuck, HOME, ABOUT] }), idleMs: 1500, workMs: 1000 })
    const events = listen(server.url)
    await events.ready
    const want = (designs: Design[]) => postJson(`${server.url}${PICTURES_PATH}/wanted`, { designs: designs.map(designKey) })
    try {
      // One for each tab, before the one that can be made
      expect(await want([...stuck, HOME])).toEqual({ maker: true, queued: stuck.length + 1 })
      expect(await until(() => events.pictures.at(-1)?.done === stuck.length + 1)).toBe(true)
      // The canvases aren't told of the others: they'd show their pages, and hang
      expect(events.picture).toEqual([expect.objectContaining({ design: KEYS[0]!, fresh: true })])
      expect(await want([ABOUT])).toEqual({ maker: true, queued: 1 })
      expect(await until(() => events.picture.length === 2)).toBe(true)
      const [{ pid }] = logged(log) as [{ pid: number }]
      expect(await until(() => !alive(pid))).toBe(true)
      // Each was tried twice. The tab it held, and no other, was closed once another was open: Chromium may quit with its last
      let open = 1
      const closed: unknown[] = []
      for (const { method, params } of logged(log)) {
        if (method === 'Target.createTarget') open++
        if (method !== 'Target.closeTarget') continue
        closed.push(params!.targetId)
        expect(--open).toBeGreaterThanOrEqual(PICTURE_MAKERS)
      }
      expect(closed).toHaveLength(2 * stuck.length)
      expect(closed.sort()).toEqual(logged(log).flatMap(({ stuck }) => stuck ?? []).sort())
    } finally {
      events.stop()
      await server.close()
    }
  })

  test.skipIf(BROWSER_PATH === undefined).each(['chromium', 'firefox'] as const)("a page with an endless loop keeps no other from its picture: %s's way", async (engine) => {
    project()
    const stuck = Array.from({ length: PICTURE_MAKERS }, (_, index): Design => ({ ...HOME, id: `stuck-${index}`, url: `/stuck-${index}.html` }))
    for (const { url } of stuck) writeFileSync(join(dir, url), '<!DOCTYPE html>\n<title>Stuck</title>\n<script>for (;;) {}</script>\n')
    // The tests' browser, opened as Firefox is, so that its one page draws the designs and no one drives it
    const script = `#!/bin/sh\nexec '${BROWSER_PATH}' --headless=new --no-sandbox --no-first-run --user-data-dir="$4" "$5"\n`
    const browser = engine === 'chromium' ? chromium() : { path: executable(fakes, 'like-firefox', script), name: 'Firefox', engine }
    const server = await serveCanvas(dir, browser, { board: () => ({ ...BOARD, designs: [...stuck, HOME] }), workMs: 4000 })
    const events = listen(server.url)
    await events.ready
    const want = (designs: Design[]) => postJson(`${server.url}${PICTURES_PATH}/wanted`, { designs: designs.map(designKey) })
    try {
      // Firefox's page makes a few at once, and one that hangs holds them all: the other is asked for once it's over
      await want(engine === 'chromium' ? [...stuck, HOME] : stuck.slice(0, 1))
      if (engine === 'firefox') {
        expect(await until(() => events.pictures.at(-1)?.done === 1, 20_000)).toBe(true)
        await want([HOME])
      }
      expect(await until(() => events.picture.length > 0, 20_000)).toBe(true)
      expect(events.picture).toEqual([expect.objectContaining({ design: KEYS[0]!, height: 844, fresh: true })])
    } finally {
      events.stop()
      await server.close()
    }
  })

  test("a browser that can't start: the canvases are told to make the pictures themselves", async () => {
    project()
    const log = join(fakes, 'broken.log')
    const server = await serveCanvas(dir, fakeBrowser(fakes, 'chromium', log, { exit: 3 }))
    const events = listen(server.url)
    await events.ready
    try {
      expect(await postJson(`${server.url}${PICTURES_PATH}/wanted`, { designs: KEYS })).toEqual({ maker: true, queued: 2 })
      expect(await until(() => events.pictures.some((event) => event.maker === false))).toBe(true)
      expect(String(events.pictures.find((event) => event.maker === false)!.error)).toBe("Fake chromium couldn't open Melzin's maker page (exit code 3)")
      expect((await list(server.url)).maker).toBeNull()
      expect(await postJson(`${server.url}${PICTURES_PATH}/wanted`, { designs: KEYS })).toEqual({ maker: false, queued: 0 })
    } finally {
      events.stop()
      await server.close()
    }
  })

  test('with no browser, the canvas is told to make them itself, and what it sends is kept', async () => {
    project()
    const server = await serveCanvas(dir, null, { board: () => ({ ...BOARD, designs: [...BOARD.designs, CARD] }) })
    const events = listen(server.url)
    await events.ready
    try {
      expect((await list(server.url)).maker).toBeNull()
      expect(await postJson(`${server.url}${PICTURES_PATH}/wanted`, { designs: KEYS })).toEqual({ maker: false, queued: 0 })
      const send = (body: Record<string, unknown>) => fetch(server.url + PICTURES_PATH, { method: 'POST', body: JSON.stringify(body) })
      const files = ['/home.html', '/styles.css', '/@vite/client', '/__melzin/frame?file=x', '/node_modules/.vite/deps/svelte.js'].map((path) => server.url + path)
      const made = { design: KEYS[0], ...LIGHT, height: 844, files, since: Date.now(), type: 'image/webp', image: PNG_BASE64 }
      expect((await send(made)).status).toBe(204)
      expect(await until(() => events.picture.length === 1)).toBe(true)
      expect(events.picture[0]).toMatchObject({ design: KEYS[0], ...LIGHT, fresh: true })
      const kept = await list(server.url)
      expect(Object.keys(kept.pictures)).toEqual([KEYS[0]!])
      expect(kept.pictures[KEYS[0]!]!.fresh).toBe(true)
      // The files it used are the project's: Melzin's and Vite's own requests aren't
      const indexFile = join(dir, 'node_modules', '.cache', 'melzin', 'pictures', 'index.json')
      expect(await until(() => existsSync(indexFile))).toBe(true) // written once things are quiet
      const index = JSON.parse(readFileSync(indexFile, 'utf8')) as { pictures: Record<string, { deps: Record<string, unknown> }> }
      expect(Object.keys(index.pictures[pictureKey(HOME, LIGHT)]!.deps).sort()).toEqual(['home.html', 'node_modules/.vite/deps/svelte.js', 'styles.css'])
      expect((await send({ ...made, type: 'text/html', image: 'PGgxPg==' })).status).toBe(400)
      expect((await send({ ...made, design: '/nope.html|1|1' })).status).toBe(404)
      // A page that says there's no such story is no picture of one that's back by now
      expect((await send({ ...made, design: designKey(CARD), files: [server.url + CARD.url] })).status).toBe(404)
      expect(Object.keys((await list(server.url)).pictures)).toEqual([KEYS[0]!])
    } finally {
      events.stop()
      await server.close()
    }
  })
})

describe('the board, with how tall its designs were last time', () => {
  let dir: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'melzin-board-'))
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  test('says it of the designs that build themselves in a window of their own, from a picture in any mode; that is no change of the board', async () => {
    let board: Board = { ...BOARD, designs: [HOME, MENU, LIST, ARTICLE] }
    const server = await serveCanvas(dir, null, { board: () => board })
    const events = listen(server.url)
    await events.ready
    const read = () => getJson<Board>(server.url + BOARD_PATH)
    /** Keeps a picture of a design as a canvas in the dark mode sends it, on a screen of twice the density. */
    const keep = async (design: Design, height: number) => {
      const made = { design: designKey(design), ...pictureAsk(true, 2, 15), height, files: [], since: Date.now(), type: 'image/webp', image: PNG_BASE64 }
      expect((await fetch(server.url + PICTURES_PATH, { method: 'POST', body: JSON.stringify(made) })).status).toBe(204)
    }
    try {
      // The first canvas to ask has the board, as it is
      expect(await read()).toEqual({ ...board, heights: {} })
      await keep(HOME, 844)
      await keep(MENU, 480)
      await keep(ARTICLE, 2400)
      // Home has a height of its own, the list no picture, and the article's page couldn't come out shorter
      expect(await read()).toEqual({ ...board, heights: { menu: 480 } })
      await keep(MENU, 512)
      expect(await read()).toEqual({ ...board, heights: { menu: 512 } })
      expect((await list(server.url)).pictures).toEqual({}) // none in the light mode
      // The canvases hear of a file saved, and nothing of the board: only its heights are new
      server.changed(['/menu.html'])
      expect(await until(() => events.files.length === 1)).toBe(true)
      expect(events.board).toEqual([])
      board = { ...board, designs: [HOME, { ...MENU, name: 'The menu' }, LIST, ARTICLE] }
      server.changed([])
      expect(await until(() => events.board.length === 1)).toBe(true)
      expect(await read()).toEqual({ ...board, heights: { menu: 512 } })
    } finally {
      events.stop()
      await server.close()
    }
  })
})

// What a picture's reader gives for a file: its data: URL ('' when it can't be read), each read noted
function reader(unreadable: string[] = []) {
  const read: string[] = []
  return {
    read,
    dataUrl(url: string) {
      read.push(url)
      return Promise.resolve(unreadable.includes(url) ? '' : `data:image/png;base64,${Buffer.from(url).toString('base64')}`)
    },
  }
}

describe('a picture holds each file inline styles use once', () => {
  const base = 'http://localhost:4321/design/a.html'

  test('the elements share a custom property per file, read once', async () => {
    const files = reader()
    const vars: StyleVars = new Map()
    const first = await styleUrls("background-image: url('../assets/thumb.png'); left: 0", base, files, vars)
    const second = await styleUrls('background: url("/assets/thumb.png") center / cover, url(dots.svg)', base, files, vars)
    expect(first).toBe('background-image: var(--melzin-file-1); left: 0')
    expect(second).toBe('background: var(--melzin-file-1) center / cover, var(--melzin-file-2)')
    expect([...vars.keys()]).toEqual(['http://localhost:4321/assets/thumb.png', 'http://localhost:4321/design/dots.svg'])
    expect(files.read).toEqual([...vars.keys()])
    expect(vars.get('http://localhost:4321/assets/thumb.png')!.data).toStartWith('data:image/png;base64,')
  })

  test('a hundred elements with one image: one copy of it', async () => {
    const files = reader()
    const vars: StyleVars = new Map()
    const styles = await Promise.all(Array.from({ length: 100 }, (_, i) => styleUrls(`left: ${i}px; background-image: url(../shot.png)`, base, files, vars)))
    expect(vars.size).toBe(1)
    expect(files.read).toHaveLength(1)
    expect(styles.every((style, i) => style === `left: ${i}px; background-image: var(--melzin-file-1)`)).toBe(true)
  })

  test("data: URLs and fragments stay as they are; a file that can't be read holds nothing", async () => {
    const files = reader(['http://localhost:4321/design/gone.png'])
    const vars: StyleVars = new Map()
    const style = await styleUrls('mask: url(#shape); background: url(data:image/gif;base64,R0lGOD), url(gone.png)', base, files, vars)
    expect(style).toBe('mask: url(#shape); background: url(data:image/gif;base64,R0lGOD), var(--melzin-file-1)')
    expect(vars.get('http://localhost:4321/design/gone.png')!.data).toBe('')
  })
})

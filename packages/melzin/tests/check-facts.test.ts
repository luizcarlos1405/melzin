// What check makes of what the browser saw of a page and what the page says of itself
// (canvas/core/checks.ts), of Vite's reason for a module that didn't load (routes/causes.ts), and of a
// page that doesn't answer (routes/check.ts). No browser: the facts are written as the server's pages
// gather them.

import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { factsProblems, queryWithout, shownUrl, sourceOf, trimMessage, type PageFacts, type Problem } from '../src/canvas/core/checks.ts'
import { INSPECTOR_GLOBAL, type Inspector, type PageSaid } from '../src/canvas/core/inspector.ts'
import type { FrameState } from '../src/frame-state.ts'
import { TimeUp } from '../src/canvas/server/pages.ts'
import { moduleProblem, withCauses } from '../src/routes/causes.ts'
import { route, type CheckLine } from '../src/routes/check.ts'
import type { RoutesContext } from '../src/routes/index.ts'
import { NAMING, whereOf } from '../src/routes/served.ts'
import { askRoute, makeProject } from './helpers.ts'

const ORIGIN = 'http://127.0.0.1:4321/'
const ROOT = '/home/someone/app'
/** Where the routes say a page came from: Melzin's server, which names what it serves as Vite does. */
const WHERE = { origin: ORIGIN, root: ROOT, ...NAMING }

function facts(more: Partial<PageFacts> = {}): PageFacts {
  return { url: `${ORIGIN}__melzin/frame?file=src/A.stories.ts&story=B`, ms: 640, finished: true, reloads: 0, exceptions: [], console: [], log: [], requests: [], ...more }
}

function said(more: Partial<PageSaid> = {}): PageSaid {
  return { status: 'ready', errors: [], ...more }
}

const STACK = `TypeError: Cannot read properties of undefined (reading 'length')
    at List (${ORIGIN}node_modules/.melzin/deps/svelte.js?v=1:10:3)
    at List (${ORIGIN}src/List.svelte:12:20)
    at Poll (${ORIGIN}src/Poll.svelte:4:2)`

describe('factsProblems', () => {
  test('a page with nothing wrong has no problems', () => {
    expect(factsProblems(facts(), said(), WHERE)).toEqual([])
    expect(factsProblems(facts(), null, WHERE)).toEqual([])
  })

  test('a frame that stopped with an error is the story failing, where it was, with the first project file in its stack', () => {
    const problems = factsProblems(facts(), said({ status: 'error', failedWhile: 'rendering', error: STACK, errors: [STACK, 'Error: later'] }), WHERE)
    expect(problems).toEqual([
      { level: 'error', kind: 'story', while: 'rendering', message: "TypeError: Cannot read properties of undefined (reading 'length')", source: 'src/List.svelte' },
      { level: 'error', kind: 'script', message: 'Error: later' },
    ])
    // An older frame says no more than its error: it failed while loading
    expect(factsProblems(facts(), said({ status: 'error', error: 'Error: nope', errors: ['Error: nope'] }), WHERE)).toEqual([
      { level: 'error', kind: 'story', while: 'loading', message: 'Error: nope' },
    ])
  })

  test("a frame's errors after it was ready are script errors", () => {
    expect(factsProblems(facts(), said({ errors: ['Error: in a handler', 'Error: in a handler'] }), WHERE)).toEqual([
      { level: 'error', kind: 'script', message: 'Error: in a handler', count: 2 },
    ])
  })

  test('a page still loading when its time ran out is a timeout, checked as it was, with where its frame was', () => {
    expect(factsProblems(facts({ ms: 30_400, finished: false }), said({ status: 'rendering' }), WHERE)).toEqual([{ level: 'error', kind: 'timeout', seconds: 30, while: 'rendering' }])
    expect(factsProblems(facts({ ms: 10_100, finished: false }), said({ status: 'playing' }), WHERE)).toEqual([{ level: 'error', kind: 'timeout', seconds: 10, while: 'playing' }])
    expect(factsProblems(facts({ ms: 200, finished: false }), null, WHERE)).toEqual([{ level: 'error', kind: 'timeout', seconds: 1 }])
    // A frame that says it's done is done, whatever the time
    expect(factsProblems(facts({ finished: false }), said(), WHERE)).toEqual([])
  })

  test("the page's exceptions are script errors, but for those the frame recorded", () => {
    const recorded = { message: "Uncaught TypeError: Cannot read properties of undefined (reading 'length')", stack: STACK }
    const other = { message: 'Uncaught Error: boom', stack: `Error: boom\n    at ${ORIGIN}src/main.ts:3:9` }
    const problems = factsProblems(facts({ exceptions: [recorded, other] }), said({ status: 'error', failedWhile: 'rendering', error: STACK, errors: [STACK] }), WHERE)
    expect(problems.map((problem) => problem.kind)).toEqual(['story', 'script'])
    expect(problems[1]).toEqual({ level: 'error', kind: 'script', message: 'Uncaught Error: boom', source: 'src/main.ts' })
    // An HTML design records nothing itself
    expect(factsProblems(facts({ exceptions: [recorded] }), null, WHERE)).toEqual([
      { level: 'error', kind: 'script', message: "Uncaught TypeError: Cannot read properties of undefined (reading 'length')", source: 'src/List.svelte' },
    ])
  })

  test("console errors and log entries, but not the frame's own copies, Vite's lines, or the network's", () => {
    const problems = factsProblems(
      facts({
        console: [
          { message: '[melzin] TypeError: nope' },
          { message: '[vite] Internal Server Error' },
          { message: `No icon for Pizza at ${ORIGIN}icons/pizza.svg` },
          { message: 'No icon for Pizza at http://127.0.0.1:4321/icons/pizza.svg' },
        ],
        log: [
          { message: 'Failed to load resource: the server responded with a status of 404 (Not Found)', source: 'network' },
          { message: 'Refused to load the script', source: 'security' },
        ],
      }),
      said(),
      WHERE,
    )
    expect(problems).toEqual([
      { level: 'error', kind: 'console', message: 'No icon for Pizza at /icons/pizza.svg', count: 2 },
      { level: 'error', kind: 'console', message: 'Refused to load the script' },
    ])
  })

  test("failed requests: the server's 404 is a missing file, anything else couldn't load", () => {
    const problems = factsProblems(
      facts({
        requests: [
          { url: `${ORIGIN}missing%20one.png`, type: 'Image', status: 404 },
          { url: `${ORIGIN}missing%20one.png`, type: 'Image', status: 404 },
          { url: `${ORIGIN}src/Typo.svelte?t=1712&import`, type: 'Script', status: 500 },
          { url: 'https://fonts.example/inter.woff2', type: 'Font', failure: 'net::ERR_NAME_NOT_RESOLVED' },
          { url: 'https://cdn.example/a.js', type: 'Script', status: 404 },
        ],
      }),
      null,
      WHERE,
    )
    expect(problems).toEqual([
      { level: 'error', kind: 'missing', path: '/missing one.png', type: 'image', count: 2 },
      { level: 'error', kind: 'load', url: '/src/Typo.svelte', type: 'script', failure: 'HTTP 500' },
      { level: 'error', kind: 'load', url: 'https://fonts.example/inter.woff2', type: 'font', failure: 'net::ERR_NAME_NOT_RESOLVED' },
      { level: 'error', kind: 'load', url: 'https://cdn.example/a.js', type: 'script', failure: 'HTTP 404' },
    ])
  })

  test("requests the page stopped making, Chromium's favicon and Vite's websocket aren't problems", () => {
    const problems = factsProblems(
      facts({
        requests: [
          { url: `${ORIGIN}favicon.ico`, type: 'Other', status: 404 },
          { url: `${ORIGIN}late.png`, type: 'Image', failure: 'net::ERR_ABORTED' },
          { url: `${ORIGIN}gone.png`, type: 'Image', failure: 'net::ERR_FAILED', canceled: true },
          { url: 'ws://127.0.0.1:4321/?token=x', type: 'WebSocket', failure: 'net::ERR_CONNECTION_RESET' },
          // A module that answered 500 is canceled too, once its importer fails: it counts
          { url: `${ORIGIN}src/Typo.svelte`, type: 'Script', status: 500, failure: 'net::ERR_ABORTED', canceled: true },
        ],
      }),
      null,
      WHERE,
    )
    expect(problems).toEqual([{ level: 'error', kind: 'load', url: '/src/Typo.svelte', type: 'script', failure: 'HTTP 500' }])
  })

  test('the problems are the same whatever port the server is on', () => {
    const on = (port: number) =>
      factsProblems(
        facts({ console: [{ message: `GET http://127.0.0.1:${port}/api failed` }], requests: [{ url: `http://127.0.0.1:${port}/x.css`, type: 'Stylesheet', status: 503 }] }),
        null,
        { ...WHERE, origin: `http://127.0.0.1:${port}/` },
      )
    expect(on(4321)).toEqual(on(39211))
    expect(on(4321)).toEqual([
      { level: 'error', kind: 'console', message: 'GET /api failed' },
      { level: 'error', kind: 'load', url: '/x.css', type: 'stylesheet', failure: 'HTTP 503' },
    ])
  })
})

describe('sourceOf', () => {
  test("the first of the project's files in a stack, from the root", () => {
    expect(sourceOf(STACK, WHERE)).toBe('src/List.svelte')
    // Firefox's and Safari's lines
    expect(sourceOf(`render@${ORIGIN}node_modules/svelte/a.js:1:2\nList@${ORIGIN}src/List.svelte:3:4`, WHERE)).toBe('src/List.svelte')
    expect(sourceOf(`Error: x\n    at ${ORIGIN}src/Name%20With%20Space.svelte:1:1`, WHERE)).toBe('src/Name With Space.svelte')
  })

  test("Melzin's, Vite's and the dependencies' modules aren't the project's, nor another origin's", () => {
    const stack = (path: string) => `Error: x\n    at f (${path}:1:1)`
    for (const path of ['/@vite/client', '/@id/virtual:x', '/@melzin/frame.js', '/__melzin/frame', '/node_modules/svelte/a.js', '/@fs/home/someone/.cache/a.js']) {
      expect(sourceOf(stack(`http://127.0.0.1:4321${path}`), WHERE)).toBeUndefined()
    }
    expect(sourceOf(stack('https://cdn.example/src/a.js'), WHERE)).toBeUndefined()
    // A file served from outside the root's addresses, inside the root
    expect(sourceOf(stack('http://127.0.0.1:4321/@fs/home/someone/app/lib/a.ts'), WHERE)).toBe('lib/a.ts')
  })

  test("at the place of a file that a direction hasn't, the project's, which answers there", async () => {
    const root = await makeProject({ 'explore/bold/pages/landing.html': '', 'pages/js/100% b.js': '', 'public/plain.js': '' })
    try {
      const where = (publicDir: string) => whereOf({ root, origin: () => ORIGIN, vite: () => ({ config: { publicDir } }) } as unknown as RoutesContext)
      const named = (path: string, publicDir = join(root, 'public')) => sourceOf(`Error: x\n    at ${ORIGIN}${path}:1:1`, where(publicDir))
      expect(named('explore/bold/pages/js/100%25%20b.js')).toBe('pages/js/100% b.js')
      expect(named('explore/bold/pages/landing.html')).toBe('explore/bold/pages/landing.html')
      expect(named('explore/bold/plain.js')).toBe('plain.js')
      // No public folder, as Vite says it, which isn't the folder the process runs in
      const here = `explore/bold/${relative(process.cwd(), import.meta.path)}`
      for (const path of ['explore/bold/plain.js', here]) expect(named(path, '')).toBe(path)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test('only the lines of a stack, not addresses in the message', () => {
    expect(sourceOf(`Error: couldn't fetch ${ORIGIN}src/data.json\n    at load (${ORIGIN}src/Poll.svelte:9:9)`, WHERE)).toBe('src/Poll.svelte')
    expect(sourceOf(`Error: couldn't fetch ${ORIGIN}src/data.json`, WHERE)).toBeUndefined()
  })
})

describe('trimMessage', () => {
  test('up to the first blank line, at most 5 lines, without stack lines', () => {
    expect(trimMessage(STACK)).toBe("TypeError: Cannot read properties of undefined (reading 'length')")
    expect(trimMessage('\n\nUnable to find a button\n\nHere are the accessible roles:\n  button')).toBe('Unable to find a button')
    expect(trimMessage('1\n2\n3\n4\n5\n6\n7')).toBe('1\n2\n3\n4\n5')
    expect(trimMessage('one  \r\ntwo\r\n')).toBe('one\ntwo')
  })
})

test("shownUrl: the server's own address by its path, without Vite's query; another's as it is", () => {
  expect(shownUrl(`${ORIGIN}src/A%20B.svelte?t=17&import&svelte&type=style&lang.css`, WHERE)).toBe('/src/A B.svelte?svelte&type=style&lang.css')
  expect(shownUrl(`${ORIGIN}src/a.ts?import&t=17`, WHERE)).toBe('/src/a.ts')
  expect(shownUrl('https://cdn.example/a.js?v=2&t=3', WHERE)).toBe('https://cdn.example/a.js?v=2&t=3')
  expect(queryWithout('?t=17&import&svelte&type=style&lang.css', ['t', 'import'])).toBe('?svelte&type=style&lang.css')
  expect(queryWithout('?type=x&tab=1', ['t', 'import'])).toBe('?type=x&tab=1')
  expect(queryWithout('', ['t'])).toBe('')
})

test('how the server names what it serves comes with where the page came from, whatever the server', () => {
  // A server with its own modules in /_own/, files by their absolute path in /_files/, a `v` it adds to modules, and "[hmr] " lines
  const other = { origin: ORIGIN, root: ROOT, ownPaths: ['/_own/'], filePaths: '/_files/', addedQuery: ['v'], ownLines: ['[hmr] '] }
  const stack = `Error: x\n    at f (${ORIGIN}_own/client.js:1:1)\n    at g (${ORIGIN}@vite/client:2:2)`
  expect(sourceOf(stack, other)).toBe('@vite/client')
  expect(sourceOf(`Error: x\n    at f (${ORIGIN}_files${ROOT}/lib/a.ts:1:1)`, other)).toBe('lib/a.ts')
  expect(shownUrl(`${ORIGIN}src/a.ts?v=3&t=17`, other)).toBe('/src/a.ts?t=17')
  expect(factsProblems(facts({ console: [{ message: '[hmr] connected.' }, { message: '[vite] connected.' }] }), null, other)).toEqual([
    { level: 'error', kind: 'console', message: '[vite] connected.' },
  ])
  // And without it, every path on the server is the project's, and every line the page's
  expect(sourceOf(stack, { origin: ORIGIN, root: ROOT })).toBe('_own/client.js')
  expect(shownUrl(`${ORIGIN}src/a.ts?import&t=17`, { origin: ORIGIN, root: ROOT })).toBe('/src/a.ts?import&t=17')
})

describe("a module that didn't load", () => {
  /** Vite's error for a Svelte file that doesn't compile, as transformRequest throws it. */
  const viteError = Object.assign(new Error(`${ROOT}/src/Typo.svelte:6:1 Unexpected block closing tag\nhttps://svelte.dev/e/block_unexpected_close`), {
    id: `${ROOT}/src/Typo.svelte`,
    loc: { file: `${ROOT}/src/Typo.svelte`, line: 6, column: 1 },
    plugin: 'vite-plugin-svelte:compile',
    frame: '4: <p>Hello</p>\n5: \n6: {/if}\n   ^',
  })

  test("is Vite's reason: the file from the root, the line and column, and the message without them", () => {
    expect(moduleProblem(viteError, ROOT, '/src/Typo.svelte')).toEqual({
      level: 'error',
      kind: 'module',
      file: 'src/Typo.svelte',
      line: 6,
      column: 1,
      message: 'Unexpected block closing tag\nhttps://svelte.dev/e/block_unexpected_close',
      plugin: 'vite-plugin-svelte:compile',
    })
    // The plugin's name before the message goes too
    const prefixed = { message: `[plugin:vite:esbuild] ${ROOT}/src/a.ts?lang.ts:2:4: Expected ";"`, id: `${ROOT}/src/a.ts?lang.ts`, plugin: 'vite:esbuild' }
    expect(moduleProblem(prefixed, ROOT, '/src/a.ts')).toEqual({ level: 'error', kind: 'module', file: 'src/a.ts', message: 'Expected ";"', plugin: 'vite:esbuild' })
  })

  test("a place a source map names is from the module's own folder: a .svelte file's import that doesn't resolve", () => {
    const message = 'Failed to resolve import "./Gone.svelte" from "src/lib/Deep.svelte". Does the file exist?'
    const unresolved = { message, id: `${ROOT}/src/lib/Deep.svelte`, loc: { file: 'Deep.svelte', line: 2, column: 19 }, plugin: 'vite:import-analysis' }
    expect(moduleProblem(unresolved, ROOT, '/src/lib/Deep.svelte')).toEqual({ level: 'error', kind: 'module', file: 'src/lib/Deep.svelte', line: 2, column: 19, message, plugin: 'vite:import-analysis' })
    // Without the module's id, from the module asked for
    expect(moduleProblem({ ...unresolved, id: undefined }, ROOT, '/src/lib/Deep.svelte?import').file).toBe('src/lib/Deep.svelte')
  })

  test("Svelte names a component it has parsed from the folder the process runs in, which can be any: it's the module asked for", () => {
    const message = 'Cannot use `export let` in runes mode — use `$props()` instead\nhttps://svelte.dev/e/legacy_export_invalid'
    for (const file of ['src/Vote.svelte', 'Vote.svelte', 'app/src/Vote.svelte']) {
      const mixed = { message: `${file}:3:2 ${message}`, id: file, loc: { file, line: 3, column: 2 }, plugin: 'vite-plugin-svelte:compile' }
      expect(moduleProblem(mixed, ROOT, '/src/Vote.svelte')).toEqual({ level: 'error', kind: 'module', file: 'src/Vote.svelte', line: 3, column: 2, message, plugin: 'vite-plugin-svelte:compile' })
    }
  })

  test("a module that doesn't parse: the first reason, where Vite's error only counts them", () => {
    const file = `${ROOT}/src/format.ts`
    const reason = { message: '[PARSE_ERROR] Unexpected token\n   ╭─[ src/format.ts:4:16 ]\n   │\n 4 │   return (1 +\n───╯\n', id: file, loc: { file, line: 5, column: 0 } }
    const failed = (first: object) => Object.assign(new Error('Transform failed with 2 errors:\n\n[PARSE_ERROR] …'), { id: file, loc: { file, line: 7249, column: 23 }, plugin: 'vite:oxc', errors: [first, reason] })
    expect(moduleProblem(failed(reason), ROOT, '/src/format.ts')).toEqual({ level: 'error', kind: 'module', file: 'src/format.ts', line: 5, column: 0, message: 'Unexpected token' })
    // One with no place of its own, as before svelte-kit sync
    const unfound = { message: "[TSCONFIG_ERROR] Failed to load tsconfig '$app/tsconfig': Tsconfig not found\n", id: undefined, loc: undefined }
    expect(moduleProblem(failed(unfound), ROOT, '/src/format.ts')).toEqual({ level: 'error', kind: 'module', file: 'src/format.ts', message: "Failed to load tsconfig '$app/tsconfig': Tsconfig not found" })
  })

  test('without a file in the error, the module asked for; outside the root, the whole path', () => {
    expect(moduleProblem(new Error('Failed to resolve import "./gone.ts"'), ROOT, '/src/Poll Two.ts?lang.ts')).toEqual({
      level: 'error',
      kind: 'module',
      file: 'src/Poll Two.ts',
      message: 'Failed to resolve import "./gone.ts"',
    })
    expect(moduleProblem({ message: 'nope', id: '/elsewhere/lib.ts' }, ROOT, '/@fs/elsewhere/lib.ts').file).toBe('/elsewhere/lib.ts')
  })

  test("takes the place of the story's \"didn't load\" and of the request it explains", () => {
    const problem = moduleProblem(viteError, ROOT, '/src/Typo.svelte')
    const problems: Problem[] = [
      { level: 'error', kind: 'story', while: 'loading', message: 'TypeError: Failed to fetch dynamically imported module: /src/Typo.stories.ts' },
      { level: 'error', kind: 'load', url: '/src/Typo.svelte', type: 'script', failure: 'HTTP 500' },
      { level: 'error', kind: 'load', url: '/src/Other.ts', type: 'script', failure: 'HTTP 500' },
      { level: 'error', kind: 'console', message: 'something else' },
    ]
    const cause = { url: '/src/Typo.svelte', problem }
    expect(withCauses(problems, [cause, { ...cause }])).toEqual([problem, problems[2]!, problems[3]!])
    expect(withCauses(problems, [])).toEqual(problems)
  })
})

test("a page that doesn't answer: the frame's line says what it was asked, and why that may be", async () => {
  const late = "the page didn't answer in 15 s when asked for its status (is a script in it stuck in a loop?)"
  const design = { id: 'd', url: '/d.html', name: 'd', section: 'designs', width: 390 }
  const { status, body } = await askRoute(route, { designs: ['d'] }, [design], () => Promise.reject(new TimeUp(late)))
  expect(status).toBe(200)
  expect((body as CheckLine[]).find((line) => line.type === 'design')).toEqual({ type: 'design', id: 'd', status: null, ms: 0, problems: [{ level: 'error', kind: 'check', message: late }] })
})

describe('what said() reads is what a frame says (frame-state.ts)', () => {
  type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
  // These fail the type check when one side changes and the other doesn't
  const sameStatus: Same<PageSaid['status'], FrameState['status']> = true
  const sameFailedWhile: Same<PageSaid['failedWhile'], FrameState['failedWhile']> = true
  const sameStory: Same<NonNullable<PageSaid['story']>, Pick<NonNullable<FrameState['story']>, 'id' | 'file' | 'story'>> = true

  test("the built inspector's said() reads each of them", () => {
    expect([sameStatus, sameFailedWhile, sameStory]).toEqual([true, true, true])
    const frame: FrameState = {
      status: 'error',
      story: { id: 'src-a--b', file: 'src/A.stories.ts', story: 'B', name: 'B', title: 'A' },
      error: 'TypeError: nope',
      failedWhile: 'playing',
      errors: ['TypeError: nope', 'Error: later'],
      events: [],
      render: 1,
      now: 0,
      seed: 'melzin',
      setClock: () => {},
      reseed: () => {},
    }
    const window: Record<string, unknown> = { __melzin: frame }
    const inspector = readFileSync(join(import.meta.dir, '..', 'dist', 'canvas', 'client', 'inspector.js'), 'utf8')
    new Function('window', 'document', inspector)(window, {})
    expect((window[INSPECTOR_GLOBAL] as Inspector).said()).toEqual({
      status: 'error',
      error: 'TypeError: nope',
      failedWhile: 'playing',
      errors: ['TypeError: nope', 'Error: later'],
      story: { id: 'src-a--b', file: 'src/A.stories.ts', story: 'B' },
    })
  })
})

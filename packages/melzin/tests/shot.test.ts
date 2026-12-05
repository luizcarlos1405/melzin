// `melzin shot` (commands/shot.ts, routes/shot.ts): a PNG of a story at a size and in a theme, or of
// one element in it, saved where it says, as big as it says. The story renders in a tab of the
// server's (canvas/server/pages.ts), and the inspector finds the box (canvas/client/shoot.ts). The
// layout fixture's sizes are mobile (390 × 844) and desktop (1280 × 800), in light and dark.
//
// Covered here:
// - the parts: the box cut to the frame, the scale for --max, a PNG's size, the request, the note, and
//   the answer for a page that doesn't answer
// - a story, an element, --scale, --max, a fullscreen story, --size, --theme, --json
// - what it can't shoot, and the exit codes; where a shot goes without -o, and in a folder -o names
// - a story that stopped with an error, a Melzin with no browser to drive, and one started out of sight

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { clipToFrame, pngSize, shotScale } from '../src/canvas/core/shot.ts'
import { stoppedBy, storyNote, unfinished } from '../src/commands/said.ts'
import { TimeUp } from '../src/canvas/server/pages.ts'
import { route, shotRequest } from '../src/routes/shot.ts'
import type { MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, FIXTURES, HOOK_TIMEOUT, TEST_TIMEOUT, askRoute, chromium, makeProject, runCli, serve } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const LAYOUT = join(FIXTURES, 'layout')
const LIST = 'src/List.stories.ts:Default'

const sizeOf = async (path: string) => pngSize(new Uint8Array(await readFile(path)))

describe('the parts of a shot', () => {
  test('the box is cut to the frame, in whole px around it', () => {
    const frame = { width: 390, height: 844 }
    expect(clipToFrame({ x: 16.4, y: 72.5, width: 358.2, height: 56 }, frame)).toEqual({ x: 16, y: 72, width: 359, height: 57 })
    expect(clipToFrame({ x: 0, y: 0, width: 390, height: 1200 }, frame)).toEqual({ x: 0, y: 0, width: 390, height: 844 })
    expect(clipToFrame({ x: -20, y: 800, width: 480, height: 100 }, frame)).toEqual({ x: 0, y: 800, width: 390, height: 44 })
    // None of it in the frame
    expect(clipToFrame({ x: 0, y: 1176, width: 390, height: 24 }, frame)).toBeNull()
    expect(clipToFrame({ x: 400, y: 0, width: 10, height: 10 }, frame)).toBeNull()
  })

  test('the scale is the one asked for, less when the longest side would pass --max', () => {
    const box = { width: 390, height: 272 }
    expect([shotScale(box, {}), shotScale(box, { scale: 2 }), shotScale(box, { scale: 2, max: 1000 })]).toEqual([1, 2, 2])
    expect(shotScale(box, { max: 100 })).toBeCloseTo(100 / 390)
    expect(shotScale({ width: 100, height: 400 }, { scale: 2, max: 200 })).toBe(0.5)
  })

  test("a PNG's size is in its header", () => {
    const header = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x01, 0x86, 0, 0, 0x01, 0x10]
    expect(pngSize(new Uint8Array(header))).toEqual({ width: 390, height: 272 })
    expect(pngSize(new Uint8Array(header.slice(0, 20)))).toBeNull()
    expect(pngSize(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
  })

  test('a request names a design, and a selector, a scale and a most that make sense', () => {
    expect(shotRequest({ design: 'src-list--default:mobile:light' })).toEqual({ design: 'src-list--default:mobile:light' })
    expect(shotRequest({ design: 'd', selector: '.option', scale: 2, max: 1000 })).toEqual({ design: 'd', selector: '.option', scale: 2, max: 1000 })
    expect(() => shotRequest({})).toThrow('design must be the id of a design on the canvas')
    expect(() => shotRequest({ design: 'd', selector: ' ' })).toThrow('selector must be a CSS selector')
    for (const scale of [0, -1, '2', Number.POSITIVE_INFINITY]) expect(() => shotRequest({ design: 'd', scale })).toThrow('scale must be a number above 0')
    for (const max of [0, -10, '100']) expect(() => shotRequest({ design: 'd', max })).toThrow('max must be a number above 0')
  })

  test("a page that doesn't answer is an error that says what it was asked", async () => {
    const late = "the page didn't answer in 15 s when asked for the box to shoot (is a script in it stuck in a loop?)"
    const design = { id: 'd', url: '/d.html', name: 'd', section: 'designs', width: 390 }
    expect(await askRoute(route, { design: 'd' }, [design], () => Promise.reject(new TimeUp(late)))).toEqual({ status: 504, body: { error: late, reason: 'timeout' } })
  })

  test('a story that stopped says why, with the first line of its error', () => {
    const said = { status: 'error' as const, errors: [], error: '\nTypeError: no items\n    at Broken.svelte:5' }
    expect(stoppedBy({ ...said, failedWhile: 'rendering' })).toEqual({ what: 'the story threw while rendering', error: 'TypeError: no items' })
    expect(stoppedBy({ ...said, failedWhile: 'loading' })).toEqual({ what: "the story didn't load", error: 'TypeError: no items' })
    expect(stoppedBy({ status: 'error', errors: [], failedWhile: 'playing' })).toEqual({ what: "the story's play function failed" })
    expect(stoppedBy({ status: 'error', errors: [] })).toEqual({ what: 'the story failed' })
    expect([stoppedBy({ status: 'ready', errors: [] }), stoppedBy(null), stoppedBy(undefined)]).toEqual([undefined, undefined, undefined])
  })

  test("a story that didn't load says Vite's reason, with its place, and a note says what the output shows", () => {
    const said = { status: 'error' as const, errors: [], failedWhile: 'loading' as const, error: 'TypeError: Failed to fetch dynamically imported module: /src/A.stories.ts' }
    const cause = { level: 'error' as const, kind: 'module' as const, file: 'src/lib/Deep.svelte', line: 2, column: 19, message: 'Failed to resolve import "./Gone.svelte"\nmore' }
    expect(stoppedBy(said, cause)).toEqual({ what: "the story didn't load", error: 'src/lib/Deep.svelte:2:19: Failed to resolve import "./Gone.svelte"' })
    expect(stoppedBy(said, null)).toEqual({ what: "the story didn't load", error: 'TypeError: Failed to fetch dynamically imported module: /src/A.stories.ts' })
    expect(storyNote(said, cause, 'the shot shows')).toBe("the story didn't load, and the shot shows its error: src/lib/Deep.svelte:2:19: Failed to resolve import \"./Gone.svelte\"")
    expect(storyNote(said, cause)).toBe("the story didn't load: src/lib/Deep.svelte:2:19: Failed to resolve import \"./Gone.svelte\"")
    expect(storyNote({ status: 'playing', errors: [] }, null, 'the shot shows')).toBe("the story's play function didn't finish in time, and the shot shows it as it was")
    expect(storyNote({ status: 'ready', errors: [] }, null, 'the shot shows')).toBeUndefined()
  })

  test("a story that wasn't done when its time ran out says where it was", () => {
    expect(unfinished({ status: 'playing', errors: [] })).toBe("the story's play function didn't finish in time")
    expect(unfinished({ status: 'rendering', errors: [] })).toBe('the story was still rendering when its time ran out')
    expect(unfinished({ status: 'loading', errors: [] })).toBe('the story was still loading when its time ran out')
    expect([unfinished({ status: 'ready', errors: [] }), unfinished({ status: 'error', errors: [] }), unfinished(null)]).toEqual([undefined, undefined, undefined])
  })
})

test("mistakes in the arguments are found before any Melzin is looked for", async () => {
  const mistakes: [string[], string][] = [
    [[], 'name a story to shoot, like src/Poll.stories.ts:AsDesigned'],
    [[LIST, 'src/Spill.stories.ts:Default'], 'name one story, not 2'],
    [[LIST, '-s', ' '], '--selector needs a CSS selector'],
    [[LIST, '--scale', '5'], "--scale must be a number above 0 and at most 4, like 2, and '5' isn't one"],
    [[LIST, '--scale', 'big'], "--scale must be a number above 0 and at most 4, like 2, and 'big' isn't one"],
    [[LIST, '--max', '0'], "--max must be a whole number of px, like 1000, and '0' isn't one"],
    [[LIST, '--max', '99.5'], "--max must be a whole number of px, like 1000, and '99.5' isn't one"],
    [[LIST, '-o', ' '], '--output needs a .png file or a folder'],
    [[LIST, '-o', 'list.jpg'], "--output must be a .png file or a folder, and 'list.jpg' is neither (a new folder ends with /)"],
    [[LIST, '-o', 'shots'], "--output must be a .png file or a folder, and 'shots' is neither (a new folder ends with /)"],
  ]
  for (const [argv, error] of mistakes) {
    expect(await runCli(['shot', ...argv], { cwd: LAYOUT })).toEqual({ code: 2, out: '', err: `melzin shot: ${error} (melzin shot --help)` })
  }
})

describe.skipIf(BROWSER_PATH === undefined)('melzin shot', () => {
  let server: MelzinServer
  let port: string
  /** Where -o puts the shots: a folder of the test's own. */
  let folder: string
  const shoot = (...argv: string[]) => runCli(['shot', ...argv, '--port', port], { cwd: LAYOUT })

  beforeAll(async () => {
    server = await serve('layout', { browser: chromium() })
    port = new URL(server.url).port
    folder = await mkdtemp(join(tmpdir(), 'melzin-shots-test-'))
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (folder !== undefined) await rm(folder, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('a story: as wide as its size and as tall as it is, saved where -o says', async () => {
    const path = join(folder, 'list.png')
    expect(await shoot(LIST, '-o', path)).toEqual({ code: 0, out: `${LIST} at mobile · light: ${path} (390 × 272)`, err: '' })
    expect(await sizeOf(path)).toEqual({ width: 390, height: 272 })
  })

  test("-o names a folder for the shot, by the name it has without -o; a file it can't save is a line", async () => {
    const named = 'src-list--default.mobile.light.png'
    expect(await shoot(LIST, '-o', folder)).toEqual({ code: 0, out: `${LIST} at mobile · light: ${join(folder, named)} (390 × 272)`, err: '' })
    expect(await sizeOf(join(folder, named))).toEqual({ width: 390, height: 272 })
    // A new one ends with a slash
    const made = join(folder, 'made')
    expect(await shoot(LIST, '-o', `${made}/`)).toEqual({ code: 0, out: `${LIST} at mobile · light: ${join(made, named)} (390 × 272)`, err: '' })
    expect(await sizeOf(join(made, named))).toEqual({ width: 390, height: 272 })
    // In a folder where a file is: why, in a line
    await writeFile(join(folder, 'plain'), '')
    const { code, out, err } = await shoot(LIST, '-o', join(folder, 'plain', 'list.png'))
    expect({ code, out }).toEqual({ code: 2, out: '' })
    expect(err).toStartWith(`melzin shot: couldn't save ${join(folder, 'plain', 'list.png')}: `)
    expect(err).not.toContain('\n')
  })

  test('one element: the first the selector matches, sharper at --scale', async () => {
    const path = join(folder, 'option.png')
    expect(await shoot(LIST, '-s', '.option', '-o', path)).toEqual({ code: 0, out: `${LIST} at mobile · light, .option (the first of 3 matches): ${path} (358 × 56)`, err: '' })
    expect(await sizeOf(path)).toEqual({ width: 358, height: 56 })
    expect((await shoot(LIST, '-s', '.option', '--scale', '2', '-o', path)).out).toEndWith(`: ${path} (716 × 112)`)
    expect(await sizeOf(path)).toEqual({ width: 716, height: 112 })
    // A selector only one element matches says no more
    expect((await shoot(LIST, '-s', 'h1', '-o', path)).out).toBe(`${LIST} at mobile · light, h1: ${path} (358 × 40)`)
  })

  test('--max: the longest side at most that, and it says the size it made', async () => {
    const path = join(folder, 'small.png')
    const { code, out } = await shoot(LIST, '--max', '100', '-o', path)
    const size = await sizeOf(path)
    expect(code).toBe(0)
    expect(size?.width).toBe(100)
    expect(Math.abs(size!.height - (272 * 100) / 390)).toBeLessThan(1)
    expect(out).toEndWith(`(${size?.width} × ${size?.height})`)
  })

  test('a fullscreen story is as tall as its size, and an element below the frame is an error', async () => {
    const path = join(folder, 'tall.png')
    expect((await shoot('src/Tall.stories.ts:Default', '-o', path)).out).toBe(`src/Tall.stories.ts:Default at mobile · light: ${path} (390 × 844)`)
    expect(await sizeOf(path)).toEqual({ width: 390, height: 844 })
    expect((await shoot('src/Tall.stories.ts:Default', '--size', 'desktop', '-o', path)).out).toBe(`src/Tall.stories.ts:Default at desktop · light: ${path} (1280 × 800)`)
    expect(await sizeOf(path)).toEqual({ width: 1280, height: 800 })
    expect(await shoot('src/Tall.stories.ts:Default', '-s', 'footer.end', '-o', path)).toEqual({
      code: 1,
      out: '',
      err: 'melzin shot: the first element footer.end matches is outside the frame, at 0,1176 (the frame is 390 × 844)',
    })
  })

  test('--theme, and --json says where the shot went and what it shows', async () => {
    const path = join(folder, 'dark.png')
    const { code, out, err } = await shoot(LIST, '--theme', 'dark', '--json', '-o', path)
    expect({ code, err }).toEqual({ code: 0, err: '' })
    expect(JSON.parse(out)).toEqual({
      path,
      story: LIST,
      file: 'src/List.stories.ts',
      design: 'src-list--default:mobile:dark',
      size: 'mobile',
      theme: 'dark',
      selector: null,
      matches: 1,
      width: 390,
      height: 272,
      box: { x: 0, y: 0, width: 390, height: 272 },
      scale: 1,
      status: 'ready',
    })
  })

  test("what it can't shoot: 1 for what isn't there, 2 for a size it doesn't know", async () => {
    expect(await shoot(LIST, '-s', '.nope')).toEqual({ code: 1, out: '', err: 'melzin shot: no element matches .nope' })
    expect(await shoot(LIST, '-s', 'li[')).toEqual({ code: 1, out: '', err: "melzin shot: li[ isn't a CSS selector" })
    expect(await shoot(LIST, '-s', 'head')).toEqual({ code: 1, out: '', err: 'melzin shot: the first element head matches has no size: is it hidden?' })
    expect(await shoot('src/List.stories.ts:Nope')).toEqual({ code: 1, out: '', err: "melzin shot: there's no story src/List.stories.ts:Nope" })
    expect(await shoot(LIST, '--size', 'phone')).toEqual({ code: 2, out: '', err: 'melzin shot: there\'s no size "phone": the sizes are mobile and desktop (melzin shot --help)' })
  })

  test("without -o: in Melzin's cache in the project, named after what it shows", async () => {
    // The fixture has no node_modules of its own: the shot makes it
    const made = join(LAYOUT, 'node_modules')
    const there = existsSync(made)
    try {
      const shown = 'node_modules/.cache/melzin/shots/src-list--default--option.mobile.light.png'
      expect(await shoot(LIST, '-s', '.option')).toEqual({ code: 0, out: `${LIST} at mobile · light, .option (the first of 3 matches): ${shown} (358 × 56)`, err: '' })
      expect(await sizeOf(join(await realpath(LAYOUT), shown))).toEqual({ width: 358, height: 56 })
    } finally {
      if (!there) await rm(made, { recursive: true, force: true })
    }
  })

  test("a story that didn't load: a note says Vite's reason, also when there's no element to shoot", async () => {
    const path = join(folder, 'unresolved.png')
    const reason = "melzin shot: note: the story didn't load"
    const place = 'src/Unresolved.svelte:2:19: Failed to resolve import "./Gone.svelte" from "'
    const shot = await shoot('src/Unresolved.stories.ts:Default', '-o', path)
    expect(shot.code).toBe(0)
    expect(shot.err).toStartWith(`${reason}, and the shot shows its error: ${place}`)
    const part = await shoot('src/Unresolved.stories.ts:Default', '-s', '.card', '-o', path)
    expect(part.code).toBe(1)
    expect(part.err).toStartWith(`${reason}: ${place}`)
    expect(part.err).toEndWith('\nmelzin shot: no element matches .card')
  })

  test('a story that stopped with an error: the shot shows the error, and a note says so', async () => {
    const path = join(folder, 'broken.png')
    const { code, out, err } = await shoot('src/Broken.stories.ts:MissingItems', '-o', path)
    expect(code).toBe(0)
    expect(out).toStartWith(`src/Broken.stories.ts:MissingItems at mobile · light: ${path} (390 × `)
    expect(err).toBe("melzin shot: note: the story threw while rendering, and the shot shows its error: TypeError: Cannot read properties of undefined (reading 'length')")
    expect((await sizeOf(path))?.width).toBe(390)
  })
})

describe('melzin shot on a Melzin with no browser to drive', () => {
  let server: MelzinServer
  beforeAll(async () => {
    server = await serve('layout')
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
  }, HOOK_TIMEOUT)

  test('says what it needs', async () => {
    expect(await runCli(['shot', LIST, '--port', new URL(server.url).port], { cwd: LAYOUT })).toEqual({
      code: 2,
      out: '',
      err: 'melzin shot: needs Chrome, Chromium or Edge: none was found (MELZIN_BROWSER names one, by its path or its command)',
    })
  })
})

describe.skipIf(BROWSER_PATH === undefined)('melzin shot with no Melzin running', () => {
  let root: string
  afterAll(async () => {
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  })

  test('starts one out of sight, with a browser to shoot in', async () => {
    root = await makeProject({
      'src/Note.svelte': '<script>let { text } = $props()</script>\n<p>{text}</p>\n',
      'src/Note.stories.js': "import Note from './Note.svelte'\nexport default { component: Note, args: { text: 'Hi' } }\nexport const Typical = {}\n",
    })
    // No themes here. The path is from the cwd, since the PNG is in it.
    expect(await runCli(['shot', 'src/Note.stories.js:Typical', '-o', 'note.png'], { cwd: root })).toEqual({
      code: 0,
      out: 'src/Note.stories.js:Typical at mobile: note.png (390 × 100)',
      err: '',
    })
    expect(await sizeOf(join(root, 'note.png'))).toEqual({ width: 390, height: 100 })
  }, HOOK_TIMEOUT)
})

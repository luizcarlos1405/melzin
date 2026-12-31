// `melzin inspect` (commands/inspect.ts, routes/inspect.ts): a story's elements as rows of text, with
// the selectors that find them, their boxes, their text, the styles asked for and what's wrong with
// them. The story renders in a tab of the server's (canvas/server/pages.ts), and the inspector
// measures it (canvas/client/inspect.ts, whose rows page-checks.test.ts tests). The layout fixture's
// sizes are mobile (390 × 844) and desktop (1280 × 800), in light and dark.
//
// Covered here:
// - the text: what was inspected, a row each, indented by its depth, nothing, and how many more
// - the request, the answer for a page that doesn't answer, and mistakes in the arguments
// - an outline, an element with styles, --depth, the selector after the story or with -s
// - rows with problems: text cut off or spilling out, past the frame's edge, low contrast in a theme
// - --json, what it can't inspect and the exit codes, a story that stopped with an error, and a
//   Melzin with no browser to drive

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { join } from 'node:path'
import { formatInspection } from '../src/commands/inspect.ts'
import { TimeUp } from '../src/canvas/server/pages.ts'
import { inspectRequest, route } from '../src/routes/inspect.ts'
import type { MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, FIXTURES, HOOK_TIMEOUT, TEST_TIMEOUT, askRoute, chromium, runCli, serve } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const LAYOUT = join(FIXTURES, 'layout')
const LIST = 'src/List.stories.ts:Default'

describe('the text', () => {
  const ROW = { depth: 0, selector: 'li.option:nth-child(1)', x: 16, y: 72, width: 358, height: 56 }
  const NONE = { width: 390, height: 100, rows: [], more: 0 }

  test('says what was inspected, then a row for each element, indented by its depth', () => {
    const rows = [
      { ...ROW, text: 'P Pizza Vote', styles: { gap: '8px', 'font-size': '' } },
      { depth: 1, selector: 'li.option:nth-child(1) .name', x: 68, y: 88, width: 222, height: 24, problems: ['cuts text off (overflow: hidden)', 'text spills out of it'] },
    ]
    expect(formatInspection(LIST, 'mobile · light', { kind: 'element', selector: '.option', matches: 3, width: 390, height: 272, rows, more: 0 })).toBe(
      [
        `${LIST} at mobile · light (390 × 272): .option (the first of 3 matches)`,
        'li.option:nth-child(1)  16,72 358×56  "P Pizza Vote"  gap: 8px; font-size: -',
        '  li.option:nth-child(1) .name  68,88 222×24  ! cuts text off (overflow: hidden); text spills out of it',
      ].join('\n'),
    )
    // A selector only one element matches says no more
    expect(formatInspection(LIST, 'mobile · light', { ...NONE, kind: 'element', selector: 'h1', matches: 1, rows: [ROW] }).split('\n')[0]).toBe(`${LIST} at mobile · light (390 × 100): h1`)
  })

  test('an outline, the first levels, an HTML design, nothing in it, and how many more', () => {
    expect(formatInspection('src/Note.stories.js:Typical', 'mobile', { ...NONE, kind: 'outline' })).toBe(
      'src/Note.stories.js:Typical at mobile (390 × 100): its outline (landmarks, headings, lists, tables, forms and buttons)\nnothing shows in it',
    )
    expect(formatInspection('design/home.html', '', { ...NONE, kind: 'levels', rows: [ROW], more: 12 })).toBe(
      [
        'design/home.html (390 × 100): its first levels (it has no landmarks or headings to outline)',
        'li.option:nth-child(1)  16,72 358×56',
        'and 12 more (a selector, or a smaller --depth, lists fewer)',
      ].join('\n'),
    )
  })

  test("a page that doesn't answer is an error that says what it was asked", async () => {
    const late = "the page didn't answer in 15 s when asked for its elements (is a script in it stuck in a loop?)"
    const design = { id: 'd', url: '/d.html', name: 'd', section: 'designs', width: 390 }
    expect(await askRoute(route, { design: 'd' }, [design], () => Promise.reject(new TimeUp(late)))).toEqual({ status: 504, body: { error: late, reason: 'timeout' } })
  })

  test('a request names a design, and a selector, styles and a depth that make sense', () => {
    expect(inspectRequest({ design: 'd' })).toEqual({ design: 'd' })
    expect(inspectRequest({ design: 'd', selector: '.option', styles: ['gap'], depth: 0 })).toEqual({ design: 'd', selector: '.option', styles: ['gap'], depth: 0 })
    expect(() => inspectRequest({ selector: '.option' })).toThrow('design must be the id of a design on the canvas')
    expect(() => inspectRequest({ design: 'd', selector: '' })).toThrow('selector must be a CSS selector')
    for (const styles of ['gap', [''], [3]]) expect(() => inspectRequest({ design: 'd', styles })).toThrow('styles must be a list of CSS properties')
    for (const depth of [-1, 1.5, '2']) expect(() => inspectRequest({ design: 'd', depth })).toThrow('depth must be a whole number of levels')
  })
})

test('mistakes in the arguments are found before any Melzin is looked for', async () => {
  const mistakes: [string[], string][] = [
    [[], 'name a story to inspect, like src/Poll.stories.ts:AsDesigned'],
    [[LIST, '.option', 'h1'], 'name one story and one selector, not 3 things'],
    [[LIST, '.option', '-s', 'h1'], 'give the selector once: after the story, or with -s'],
    [[LIST, ' '], '--selector needs a CSS selector'],
    [[LIST, '--styles', ' , '], '--styles needs the names of styles, like --styles font-size,gap'],
    [[LIST, '--depth', 'all'], "--depth must be a whole number of levels, like 3, and 'all' isn't one"],
    [[LIST, '--depth=-1'], "--depth must be a whole number of levels, like 3, and '-1' isn't one"],
    [[LIST, '--size', 'mobile', '--size', 'desktop'], '--size takes one name here, not mobile and desktop'],
    [[LIST, '--theme', 'light,dark'], '--theme takes one name here, not light and dark'],
    [[LIST, '--size', ','], '--size takes names, like --size mobile'],
  ]
  for (const [argv, error] of mistakes) {
    expect(await runCli(['inspect', ...argv], { cwd: LAYOUT })).toEqual({ code: 2, out: '', err: `melzin inspect: ${error} (melzin inspect --help)` })
  }
})

describe('melzin inspect on a Melzin with no browser to drive', () => {
  let server: MelzinServer
  beforeAll(async () => {
    server = await serve('layout')
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
  }, HOOK_TIMEOUT)

  test('says what it needs', async () => {
    expect(await runCli(['inspect', LIST, '--port', new URL(server.url).port], { cwd: LAYOUT })).toEqual({
      code: 2,
      out: '',
      err: 'melzin inspect: needs Chrome, Chromium or Edge: none was found (MELZIN_BROWSER names one, by its path or its command)',
    })
  })
})

describe.skipIf(BROWSER_PATH === undefined)('melzin inspect', () => {
  let server: MelzinServer
  let port: string
  const inspect = (...argv: string[]) => runCli(['inspect', ...argv, '--port', port], { cwd: LAYOUT })

  beforeAll(async () => {
    server = await serve('layout', { browser: chromium() })
    port = new URL(server.url).port
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
  }, HOOK_TIMEOUT)

  test("without a selector: the story's outline", async () => {
    expect(await inspect(LIST)).toEqual({
      code: 0,
      out: [
        `${LIST} at mobile · light (390 × 272): its outline (landmarks, headings, lists, tables, forms and buttons)`,
        'main.page  0,0 390×272  "Lunch P Pizza Vote T Tacos Vote S Sushi…"',
        '  h1.title  16,16 358×40  "Lunch"',
        '  ul.options  16,72 358×184  "P Pizza Vote T Tacos Vote S Sushi Vote"',
        '    li.option:nth-child(1) button.vote  298,84 64×32  "Vote"',
        '    li.option:nth-child(2) button.vote  298,148 64×32  "Vote"',
        '    li.option:nth-child(3) button.vote  298,212 64×32  "Vote"',
      ].join('\n'),
      err: '',
    })
  })

  test("with one: the first element it matches and what's in it, with the styles asked for", async () => {
    const rows = [
      `${LIST} at mobile · light (390 × 272): .option (the first of 3 matches)`,
      'li.option:nth-child(1)  16,72 358×56  "P Pizza Vote"  gap: 8px; height: 56px',
      '  li.option:nth-child(1) .initial  28,84 32×32  "P"  gap: normal; height: 32px',
      '  li.option:nth-child(1) .name  68,88 222×24  "Pizza"  gap: normal; height: 24px',
      '  li.option:nth-child(1) button.vote  298,84 64×32  "Vote"  gap: normal; height: 32px',
    ]
    expect(await inspect(LIST, '.option', '--styles', 'gap,height')).toEqual({ code: 0, out: rows.join('\n'), err: '' })
    expect((await inspect(LIST, '-s', '.option', '--styles', 'gap,height')).out).toBe(rows.join('\n'))
    // --depth 0: the element alone; at desktop, wider
    expect((await inspect(LIST, '.option', '--depth', '0', '--size', 'desktop')).out).toBe(
      `${LIST} at desktop · light (1280 × 272): .option (the first of 3 matches)\nli.option:nth-child(1)  16,72 1248×56  "P Pizza Vote"`,
    )
  })

  test("rows say what's wrong with them: text cut off or spilling out, past the frame's edge, low contrast", async () => {
    expect((await inspect('src/Spill.stories.ts:Default', '.stack', '--depth', '1')).out).toBe(
      [
        'src/Spill.stories.ts:Default at mobile · light (390 × 264): .stack',
        '.stack  0,0 390×264  "Supercalifragilisticexpialidocious Pepp…"',
        '  .tile  16,16 80×24  "Supercalifragilisticexpialidocious"  ! text spills out of it',
        '  p.label  16,56 100×24  "Pepperoni with extra cheese"  ! cuts text off (overflow: hidden)',
        '  p.ellipsis  16,96 100×24  "Pepperoni with extra cheese"',
        '  p.clamped  16,136 120×48  "Pepperoni with extra cheese and mushroo…"',
        '  .scroller  16,200 80×48  "One Two Three Four"',
      ].join('\n'),
    )
    expect((await inspect('src/Beyond.stories.ts:Default', '.row', '--depth', '0')).out).toBe(
      [
        'src/Beyond.stories.ts:Default at mobile · light (390 × 100): .row',
        '.row  0,0 480×56  "Pizza Tacos Sushi"  ! cut at the right edge: it reaches 480 (the frame is 390 px wide)',
      ].join('\n'),
    )
    // Low contrast in the dark theme only; no landmarks or headings, so its first levels
    expect((await inspect('src/Faint.stories.ts:Default', '--theme', 'dark')).out).toBe(
      [
        'src/Faint.stories.ts:Default at mobile · dark (390 × 100): its first levels (it has no landmarks or headings to outline)',
        '.card  0,0 390×80  "What should we eat? Results show after …"',
        '  p.question  16,16 358×24  "What should we eat?"',
        '  p.hint  16,40 358×24  "Results show after you vote"  ! contrast 2.6:1, needs 4.5 (#636363 on #222222)',
      ].join('\n'),
    )
    expect((await inspect('src/Faint.stories.ts:Default', 'p.hint')).out).toBe(`src/Faint.stories.ts:Default at mobile · light (390 × 100): p.hint\np.hint  16,40 358×24  "Results show after you vote"`)
  })

  test('--json: the rows, and what they are of', async () => {
    const { code, out, err } = await inspect(LIST, 'main', '--json', '--depth', '0', '--theme', 'dark')
    expect({ code, err }).toEqual({ code: 0, err: '' })
    expect(JSON.parse(out)).toEqual({
      story: LIST,
      file: 'src/List.stories.ts',
      design: 'src-list--default:mobile:dark',
      size: 'mobile',
      theme: 'dark',
      status: 'ready',
      width: 390,
      height: 272,
      kind: 'element',
      selector: 'main',
      matches: 1,
      rows: [{ depth: 0, selector: 'main.page', x: 0, y: 0, width: 390, height: 272, text: 'Lunch P Pizza Vote T Tacos Vote S Sushi…' }],
      more: 0,
    })
  })

  test("what it can't inspect: 1 for what isn't there, 2 for a theme it doesn't know", async () => {
    expect(await inspect(LIST, '.nope')).toEqual({ code: 1, out: '', err: 'melzin inspect: no element matches .nope' })
    expect(await inspect(LIST, 'li[')).toEqual({ code: 1, out: '', err: "melzin inspect: li[ isn't a CSS selector" })
    expect(await inspect('src/Nope.stories.ts:Default')).toMatchObject({ code: 1, out: '' })
    expect(await inspect(LIST, '--theme', 'sepia')).toEqual({ code: 2, out: '', err: 'melzin inspect: there\'s no theme "sepia": the themes are light and dark (melzin inspect --help)' })
  })

  test("a story that didn't load: a note says Vite's reason", async () => {
    const { code, err } = await inspect('src/Unresolved.stories.ts:Default')
    expect(code).toBe(0)
    expect(err).toStartWith(`melzin inspect: note: the story didn't load: src/Unresolved.svelte:2:19: Failed to resolve import "./Gone.svelte" from "`)
  })

  test('a story that stopped with an error: what its frame shows, and a note says why', async () => {
    const { code, out, err } = await inspect('src/Broken.stories.ts:MissingItems')
    expect(code).toBe(0)
    expect(out).toMatch(/^src\/Broken\.stories\.ts:MissingItems at mobile · light \(390 × \d+\): its first levels \(it has no landmarks or headings to outline\)\nnothing shows in it$/)
    expect(err).toBe("melzin inspect: note: the story threw while rendering: TypeError: Cannot read properties of undefined (reading 'length')")
  })
})

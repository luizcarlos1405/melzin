// check's report (commands/check-report.ts): the frames' problems merged by story, where each was
// found, the order, the text and the JSON, the exit code, and --quiet. No server: the results are
// written as the check route answers them.

import { describe, expect, test } from 'bun:test'
import type { Problem } from '../src/canvas/core/checks.ts'
import type { Design } from '../src/canvas/core/types.ts'
import type { IndexStory, Known } from '../src/commands/addresses.ts'
import { buildReport, describeProblem, exitCodeOf, formatCheck, mergeFrames, whereText, type Found, type FrameOutcome, type ReportInput, type Where } from '../src/commands/check-report.ts'
import { limitText, type LimitProblem } from '../src/commands/limits-text.ts'
import type { RuleProblem, RulesJson } from '../src/rules/types.ts'

const SIZES = ['mobile', 'desktop']
const THEMES = ['light', 'dark']

function story(file: string, name: string): IndexStory {
  const id = `${file.replace(/\.stories\.ts$/, '').replace(/\W+/g, '-').toLowerCase()}--${name.toLowerCase()}`
  return { id, file, story: name, name, title: file, url: `/__melzin/frame?file=${encodeURIComponent(file)}&story=${name}` }
}

/** A story's designs, at every size in every theme, as the board makes them. */
function designsOf(entry: IndexStory, sizes = SIZES, themes = THEMES): Design[] {
  return sizes.flatMap((size) =>
    themes.map((theme) => ({ id: `${entry.id}:${size}:${theme}`, url: `${entry.url}&theme=${theme}`, name: entry.name, section: entry.file, width: 390, column: entry.id, size, theme, scheme: theme as 'light' | 'dark' })),
  )
}

const BROKEN = story('src/Broken.stories.ts', 'MissingProps')
const FINE = story('src/Fine.stories.ts', 'Default')
const NOISY = story('src/Noisy.stories.ts', 'Default')
const FAINT = story('src/Faint.stories.ts', 'Default')
const HOME: Design = { id: 'home', url: '/designs/home.html', name: 'home', section: 'designs', width: 1280 }
const STORIES = [BROKEN, FINE, NOISY, FAINT]
const DESIGNS = [...STORIES.flatMap((entry) => designsOf(entry)), HOME]
const KNOWN: Known = { root: '/home/someone/app', stories: STORIES, designs: DESIGNS, storyFiles: [...STORIES.map((entry) => entry.file), 'src/NoDefault.stories.ts'].sort() }

const THREW: Problem = { level: 'error', kind: 'story', while: 'rendering', message: "TypeError: Cannot read properties of undefined (reading 'length')", source: 'src/List.svelte' }
const NOISE: Problem = { level: 'error', kind: 'console', message: 'No icon for Pizza in the dark theme' }
const CLOCK: RuleProblem = { level: 'error', kind: 'rule', rule: 'melzin/no-clock', line: 3, column: 15, message: 'Date.now() is the clock. Take the time as a prop.' }
const FAINT_TEXT: Problem = { level: 'note', kind: 'contrast', ratio: 2.8, needs: 4.5, color: '#6b6b6b', background: '#222222', selector: '.hint', text: 'Results show after you vote' }

/** What the route answered for each design: problems by design id, the rest fine. */
function results(problems: Record<string, Problem[]>): Map<string, FrameOutcome> {
  return new Map(DESIGNS.map((design) => [design.id, { status: design.size === undefined ? null : 'ready', ms: 100, problems: problems[design.id] ?? [] }]))
}

function input(more: Partial<ReportInput> = {}): ReportInput {
  return {
    version: '0.2.0',
    root: KNOWN.root,
    server: { url: 'http://127.0.0.1:39211/', own: true },
    browser: 'Chrome 142',
    known: KNOWN,
    checked: DESIGNS,
    results: results({
      ...Object.fromEntries(designsOf(BROKEN).map((design) => [design.id, [THREW]])),
      [`${NOISY.id}:mobile:dark`]: [NOISE],
      [`${NOISY.id}:desktop:dark`]: [NOISE],
      [`${FAINT.id}:desktop:dark`]: [FAINT_TEXT],
    }),
    fileProblems: [{ file: 'src/NoDefault.stories.ts', message: 'it has no default export: export default { component: YourComponent }' }],
    rules: { views: [], imported: [] },
    ...more,
  }
}

describe('whereText', () => {
  const all: Where[] = SIZES.flatMap((size) => THEMES.map((theme) => ({ size, theme })))
  const at = (...frames: string[]) => frames.map((frame) => ({ size: frame.split(' · ')[0]!, theme: frame.split(' · ')[1]! }))

  test('nothing for every frame; the sizes when in every theme; the themes when at every size', () => {
    expect(whereText(all, all)).toBe('')
    expect(whereText(all, at('mobile · light', 'mobile · dark'))).toBe('mobile')
    expect(whereText(all, at('mobile · dark', 'desktop · dark'))).toBe('dark')
  })

  test('some sizes in some themes, or each frame', () => {
    const three = ['mobile', 'tablet', 'desktop'].flatMap((size) => THEMES.map((theme) => ({ size, theme })))
    expect(whereText(three, at('mobile · dark', 'tablet · dark'))).toBe('mobile, tablet · dark')
    expect(whereText(three, at('mobile · light', 'mobile · dark', 'tablet · light', 'tablet · dark'))).toBe('mobile, tablet')
    expect(whereText(all, at('mobile · dark'))).toBe('mobile · dark')
    expect(whereText(all, at('mobile · dark', 'desktop · light'))).toBe('mobile · dark, desktop · light')
  })

  test('without themes, the sizes', () => {
    const sizes = ['mobile', 'tablet', 'desktop'].map((size) => ({ size, theme: null }))
    expect(whereText(sizes, [{ size: 'tablet', theme: null }])).toBe('tablet')
    expect(whereText(sizes, sizes)).toBe('')
  })
})

describe('mergeFrames', () => {
  const frame = (size: string, theme: string, problems: Problem[]) => ({ design: `a:${size}:${theme}`, size, theme, status: 'ready', ms: 1, problems })

  test("the same problem in several frames once, with where; the most times a frame had it; in the report's order", () => {
    const merged = mergeFrames([
      frame('mobile', 'light', [NOISE, FAINT_TEXT]),
      frame('mobile', 'dark', [{ ...NOISE, count: 3 }, THREW]),
      // The same, its fields in another order
      frame('desktop', 'dark', [{ message: NOISE.message, kind: 'console', level: 'error' } as Problem]),
    ])
    expect(merged).toEqual([
      { ...THREW, at: [{ size: 'mobile', theme: 'dark' }] },
      { ...NOISE, count: 3, at: [{ size: 'mobile', theme: 'light' }, { size: 'mobile', theme: 'dark' }, { size: 'desktop', theme: 'dark' }] },
      { ...FAINT_TEXT, at: [{ size: 'mobile', theme: 'light' }] },
    ])
  })
})

describe('describeProblem', () => {
  test.each<[Problem, string]>([
    [{ level: 'error', kind: 'file', message: 'it has no default export' }, 'it has no default export'],
    [CLOCK, 'Date.now() is the clock. Take the time as a prop. (melzin/no-clock)'],
    [{ level: 'error', kind: 'blank' }, 'the page shows nothing'],
    [{ level: 'error', kind: 'timeout', seconds: 10 }, 'still loading after 10 s, checked as it was'],
    [{ level: 'error', kind: 'timeout', seconds: 10, while: 'rendering' }, 'still rendering after 10 s, checked as it was'],
    [{ level: 'error', kind: 'timeout', seconds: 10, while: 'playing' }, "play didn't finish in 10 s, checked as it was"],
    [{ level: 'error', kind: 'check', message: 'the browser stopped' }, "couldn't check it: the browser stopped"],
    [{ level: 'error', kind: 'module', file: 'src/Typo.svelte', line: 4, column: 3, message: 'Unexpected token' }, "didn't load: src/Typo.svelte:4:3: Unexpected token"],
    [{ level: 'error', kind: 'module', file: 'src/a.ts', message: 'Expected ";"' }, `didn't load: src/a.ts: Expected ";"`],
    [{ level: 'error', kind: 'story', while: 'loading', message: 'Error: nope' }, "didn't load: Error: nope"],
    [THREW, "threw while rendering: TypeError: Cannot read properties of undefined (reading 'length') (in src/List.svelte)"],
    [{ level: 'error', kind: 'story', while: 'playing', message: 'Unable to find a button\nwith the name Vote', source: 'src/Poll.stories.ts' }, 'play failed: Unable to find a button (in src/Poll.stories.ts)\nwith the name Vote'],
    [{ level: 'error', kind: 'script', message: 'Error: boom', source: 'src/List.svelte', count: 2 }, 'Error: boom (in src/List.svelte) (2 times)'],
    [{ level: 'error', kind: 'console', message: 'oops' }, 'console.error: oops'],
    [{ level: 'error', kind: 'element', tag: 'my-widget' }, "<my-widget> isn't defined: nothing registered it with customElements.define"],
    [{ level: 'error', kind: 'missing', path: '/logo.png', type: 'image' }, 'missing file: /logo.png (image)'],
    [{ level: 'error', kind: 'icon', path: '/icons.svg', id: 'star' }, 'missing icon: /icons.svg#star (<use>)'],
    [{ level: 'error', kind: 'icon', id: 'star', count: 2 }, 'missing icon: #star, in the page (<use>) (2 times)'],
    [{ level: 'error', kind: 'load', url: 'https://fonts.example/inter.woff2', type: 'font', failure: 'net::ERR_NAME_NOT_RESOLVED' }, "couldn't load https://fonts.example/inter.woff2 (font): net::ERR_NAME_NOT_RESOLVED"],
    [{ level: 'error', kind: 'font', family: 'Inter' }, 'font "Inter" didn\'t load'],
    [{ level: 'layout', kind: 'beyond', frame: 390, elements: [{ selector: '.row', right: 412 }], more: 2 }, 'cut at the right edge (the frame is 390 px wide): .row reaches 412, and 2 more'],
    [{ level: 'layout', kind: 'cut', selector: '.label', overflow: 'hidden', text: 'Pepperoni with extra…', count: 3 }, 'text cut off by .label (overflow: hidden): "Pepperoni with extra…" and 2 more'],
    [{ level: 'layout', kind: 'cut', more: 1 }, 'and 1 more box cut text off'],
    [{ level: 'layout', kind: 'spill', selector: '.tile', text: 'Supercalifragilistic…' }, 'text spills out of .tile: "Supercalifragilistic…"'],
    [{ level: 'layout', kind: 'spill', more: 4 }, 'and 4 more boxes with text spilling out'],
    [{ level: 'note', kind: 'below', bottom: 1203, frame: 844 }, 'content goes on below the frame, down to 1203 px (the frame is 844 px tall)'],
    [FAINT_TEXT, 'contrast 2.8:1, needs 4.5 (#6b6b6b on #222222): .hint "Results show after you vote"'],
    [{ level: 'note', kind: 'contrast', unmeasured: true, selector: '.hero h1', text: 'Vote' }, 'contrast not measured over an image: .hero h1 "Vote"'],
    [{ level: 'note', kind: 'contrast', more: 2 }, 'and 2 more pairs of colors with low contrast'],
  ])('%j', (problem, text) => {
    expect(describeProblem(problem)).toBe(text)
  })

  test('a kind it doesn\'t know: its message, or its fields', () => {
    expect(describeProblem({ level: 'error', kind: 'isolation', message: 'Poll.svelte imports the store' } as unknown as Problem)).toBe('Poll.svelte imports the store')
    expect(describeProblem({ level: 'layout', kind: 'drift', pixels: 12 } as unknown as Problem)).toBe('drift: {"pixels":12}')
  })
})

describe('the report', () => {
  test('every story checked, with its frames and its problems merged; the HTML designs; the files', () => {
    const report = buildReport(input())
    expect(report.summary).toEqual({ stories: 4, designs: 1, frames: 16, failing: 2, noted: 1, files: 1 })
    expect(report.stories.map((entry) => entry.story)).toEqual(['src/Broken.stories.ts:MissingProps', 'src/Fine.stories.ts:Default', 'src/Noisy.stories.ts:Default', 'src/Faint.stories.ts:Default'])
    expect(report.stories[0]).toMatchObject({ file: 'src/Broken.stories.ts', export: 'MissingProps', id: BROKEN.id, name: 'MissingProps', title: 'src/Broken.stories.ts' })
    expect(report.stories[0]!.frames[0]).toEqual({ design: `${BROKEN.id}:mobile:light`, size: 'mobile', theme: 'light', status: 'ready', ms: 100 })
    expect(report.stories[0]!.problems).toEqual([{ ...THREW, at: designsOf(BROKEN).map(({ size, theme }) => ({ size: size!, theme: theme! })) }])
    expect(report.stories[1]!.problems).toEqual([])
    expect(report.designs).toEqual([{ file: 'designs/home.html', design: 'home', name: 'home', status: null, ms: 100, problems: [] }])
    expect(report.files).toEqual([{ file: 'src/NoDefault.stories.ts', problems: [{ level: 'error', kind: 'file', message: 'it has no default export: export default { component: YourComponent }' }] }])
    // As --json prints it
    expect(JSON.parse(JSON.stringify(report))).toEqual(report)
    expect(exitCodeOf(report)).toBe(1)
  })

  test('as text: what was checked and found, then each file, story and HTML design with problems, those that fail first', () => {
    expect(formatCheck(buildReport(input()))).toBe(
      [
        'Checked 4 stories (16 frames: mobile, desktop · light, dark) and 1 HTML design, in headless',
        'Chrome 142, on a Melzin started for the check: 1 file and 2 stories with problems, 1 with notes.',
        '',
        'src/NoDefault.stories.ts',
        '  error  it has no default export: export default { component: YourComponent }',
        '',
        'src/Broken.stories.ts:MissingProps',
        "  error  threw while rendering: TypeError: Cannot read properties of undefined (reading 'length') (in src/List.svelte)",
        '',
        'src/Noisy.stories.ts:Default',
        '  error  [dark] console.error: No icon for Pizza in the dark theme',
        '',
        'src/Faint.stories.ts:Default',
        '  note   [desktop · dark] contrast 2.8:1, needs 4.5 (#6b6b6b on #222222): .hint "Results show after you vote"',
      ].join('\n'),
    )
    // A story with notes alone comes after one that fails, whatever their order in the report
    const faintFirst = buildReport(input({ checked: [...designsOf(FAINT), ...designsOf(BROKEN)], fileProblems: [] }))
    expect(faintFirst.stories.map((entry) => entry.story)).toEqual(['src/Faint.stories.ts:Default', 'src/Broken.stories.ts:MissingProps'])
    expect(formatCheck(faintFirst).split('\n').filter((line) => line.startsWith('src/'))).toEqual(['src/Broken.stories.ts:MissingProps', 'src/Faint.stories.ts:Default'])
  })

  test("a message's other lines go under its text", () => {
    const typo: Problem = { level: 'error', kind: 'module', file: 'src/Typo.svelte', line: 6, column: 1, message: 'Unexpected block closing tag\nhttps://svelte.dev/e/block_unexpected_close' }
    const text = formatCheck(buildReport(input({ checked: designsOf(FINE), results: results(Object.fromEntries(designsOf(FINE).map((design) => [design.id, [typo]]))), fileProblems: [] })))
    expect(text.split('\n').slice(-3)).toEqual([
      'src/Fine.stories.ts:Default',
      "  error  didn't load: src/Typo.svelte:6:1: Unexpected block closing tag",
      '         https://svelte.dev/e/block_unexpected_close',
    ])
  })

  test('nothing wrong: one line, and exit 0; notes alone pass too', () => {
    const fine = buildReport(input({ checked: designsOf(FINE), results: results({}), fileProblems: [], server: { url: 'http://localhost:4321/', own: false } }))
    expect(formatCheck(fine)).toBe('Checked 1 story (4 frames: mobile, desktop · light, dark), in headless Chrome 142, on the Melzin at\nhttp://localhost:4321/: no problems found.')
    expect(exitCodeOf(fine)).toBe(0)
    const noted = buildReport(input({ checked: [...designsOf(FAINT), HOME], fileProblems: [] }))
    expect(formatCheck(noted).split('\n')[1]).toBe('on a Melzin started for the check: no problems found, 1 with notes.')
    expect(exitCodeOf(noted)).toBe(0)
  })

  test('--changed: what the files changed touch, or everything and why, before what was checked', () => {
    const fine: Partial<ReportInput> = { checked: designsOf(FINE), results: results({}), fileProblems: [] }
    const text = (more: Partial<ReportInput>) => formatCheck(buildReport(input({ ...fine, ...more }))).replace(/\s+/g, ' ')
    expect(text({ changed: { since: 'HEAD', files: 3 } })).toBe(
      'Checked what the 3 files changed since HEAD touch: 1 story (4 frames: mobile, desktop · light, dark), in headless Chrome 142, on a Melzin started for the check: no problems found.',
    )
    expect(text({ changed: { since: 'main', files: 1 } })).toStartWith('Checked what the one file changed since main touches: 1 story (4 frames')
    const all = { file: 'src/app.css', why: 'the preview file loads it' }
    expect(text({ changed: { since: 'HEAD', files: 2, all } })).toStartWith('Checked everything, as src/app.css changed since HEAD and the preview file loads it: 1 story (4 frames')
    expect(buildReport(input({ ...fine, changed: { since: 'HEAD', files: 2, all } })).changed).toEqual({ since: 'HEAD', files: 2, all })
    // Nothing changed: nothing checked, on no Melzin, and it passes
    const none = buildReport(input({ checked: [], results: new Map(), fileProblems: [], browser: null, server: null, changed: { since: 'HEAD', files: 0 } }))
    expect(none).toMatchObject({ server: null, browser: null, changed: { since: 'HEAD', files: 0 }, summary: { stories: 0, designs: 0, frames: 0, failing: 0, files: 0 } })
    expect(exitCodeOf(none)).toBe(0)
  })

  test('--quiet leaves the notes out of the text and the JSON', () => {
    const quiet = buildReport(input(), { quiet: true })
    expect(quiet.stories.find((entry) => entry.id === FAINT.id)!.problems).toEqual([])
    expect(quiet.summary.noted).toBe(0)
    expect(formatCheck(quiet)).not.toContain('contrast')
  })

  test("a file's problems fail the check, and an HTML design's are listed under its file", () => {
    const files = buildReport(input({ checked: [], results: new Map(), browser: null }))
    expect(formatCheck(files)).toBe(
      'Checked 0 stories, on a Melzin started for the check: 1 file with problems.\n\nsrc/NoDefault.stories.ts\n  error  it has no default export: export default { component: YourComponent }',
    )
    expect(exitCodeOf(files)).toBe(1)
    const missing: Problem = { level: 'error', kind: 'missing', path: '/logo.png', type: 'image' }
    const html = buildReport(input({ checked: [HOME], results: results({ home: [missing] }), fileProblems: [] }))
    expect(formatCheck(html)).toBe(
      'Checked 1 HTML design, in headless Chrome 142, on a Melzin started for the check: 1 HTML design with\nproblems.\n\ndesigns/home.html\n  error  missing file: /logo.png (image)',
    )
  })

  describe('what breaks the isolation rules', () => {
    const NAV: RuleProblem = { level: 'error', kind: 'rule', rule: 'melzin/no-app-imports', line: 1, column: 22, message: '$app/navigation only exists inside a SvelteKit app.' }
    const at = (...lines: number[]): RuleProblem[] => lines.map((line) => ({ ...CLOCK, line }))
    const rules: RulesJson = {
      views: [
        { file: 'src/Faint.svelte', stories: ['src/Faint.stories.ts:Default'], problems: at(3), imports: [] },
        { file: 'src/Fine.svelte', stories: ['src/Fine.stories.ts:Default'], problems: [...at(3), { ...NAV, line: 5 }, ...at(9, 12)], imports: [{ file: 'src/nav.ts', through: ['src/menu.ts'] }] },
      ],
      imported: [{ file: 'src/nav.ts', problems: [NAV] }],
    }
    const fine = { checked: designsOf(FINE), results: results({}), fileProblems: [], rules }

    test('is told by file, for the stories checked, and what one rule says of several places is one line', () => {
      expect(formatCheck(buildReport(input(fine)))).toBe(
        [
          'Checked 1 story (4 frames: mobile, desktop · light, dark), in headless Chrome 142, on a Melzin',
          'started for the check: 2 files with problems.',
          '',
          'src/nav.ts (imported by src/Fine.svelte through src/menu.ts)',
          '  error  1:22: $app/navigation only exists inside a SvelteKit app. (melzin/no-app-imports)',
          '',
          'src/Fine.svelte',
          '  error  3:15, 9:15 and 12:15: Date.now() is the clock. Take the time as a prop. (melzin/no-clock)',
          '  error  5:22: $app/navigation only exists inside a SvelteKit app. (melzin/no-app-imports)',
        ].join('\n'),
      )
    })

    test('a line lists 8 places at most', () => {
      const places = (...lines: number[]) => {
        const views = [{ file: 'src/Fine.svelte', stories: ['src/Fine.stories.ts:Default'], problems: at(...lines), imports: [] }]
        return formatCheck(buildReport(input({ ...fine, rules: { views, imported: [] } }))).split('\n').at(-1)
      }
      expect(places(1, 2, 3, 4, 5, 6, 7, 8)).toStartWith('  error  1:15, 2:15, 3:15, 4:15, 5:15, 6:15, 7:15 and 8:15: Date.now()')
      expect(places(1, 2, 3, 4, 5, 6, 7, 8, 9)).toStartWith('  error  1:15, 2:15, 3:15, 4:15, 5:15, 6:15, 7:15 and 2 more: Date.now()')
    })

    test('fails the check, and the JSON lists every place', () => {
      const report = buildReport(input(fine))
      expect(exitCodeOf(report)).toBe(1)
      expect(report.summary).toEqual({ stories: 1, designs: 0, frames: 4, failing: 0, noted: 0, files: 2 })
      expect(report.files).toEqual([
        { file: 'src/nav.ts', importedBy: [{ view: 'src/Fine.svelte', through: ['src/menu.ts'] }], problems: [NAV] },
        { file: 'src/Fine.svelte', problems: [...at(3), { ...NAV, line: 5 }, ...at(9, 12)] },
      ])
    })

    test("is why a story didn't load: the text points there, and the JSON has Vite's reason whole", () => {
      const stoppedBy = (problem: Problem) => buildReport(input({ ...fine, results: results(Object.fromEntries(designsOf(FINE).map((design) => [design.id, [problem]]))) }))
      const unresolved: Problem = { level: 'error', kind: 'module', file: 'src/nav.ts', line: 1, column: 21, message: 'Failed to resolve import "$app/navigation" from "src/nav.ts". Does the file exist?', plugin: 'vite:import-analysis' }
      const report = stoppedBy(unresolved)
      expect(formatCheck(report)).toEndWith("\n\nsrc/Fine.stories.ts:Default\n  error  didn't load, because of src/nav.ts:1 above")
      expect(report.stories[0]!.problems).toEqual([expect.objectContaining(unresolved)])
      // A reason no rule found is told in the text too
      expect(formatCheck(stoppedBy({ ...unresolved, line: 2, message: 'Unexpected token' }))).toEndWith("\n  error  didn't load: src/nav.ts:2:21: Unexpected token")
    })

    test("can't always be had: the report says why, and the check doesn't pass", () => {
      const failed = { ...fine, rules: { error: 'Melzin itself failed: boom' } }
      const report = buildReport(input(failed))
      expect(report).toMatchObject({ rulesError: 'Melzin itself failed: boom', files: [] })
      expect(formatCheck(report)).toEndWith(": no problems found.\n\nThe isolation rules weren't checked, because Melzin itself failed: boom")
      expect(exitCodeOf(report)).toBe(2)
      // With problems in the stories, those come first
      expect(exitCodeOf(buildReport(input({ ...failed, results: results({ [`${FINE.id}:mobile:light`]: [NOISE] }) })))).toBe(1)
    })

    test("isn't looked for in an HTML design", () => {
      expect(buildReport(input({ ...fine, checked: [HOME] })).files).toEqual([])
      const failed = buildReport(input({ ...fine, checked: [HOME], rules: { error: 'Melzin itself failed: boom' } }))
      expect(failed).not.toHaveProperty('rulesError')
      expect(exitCodeOf(failed)).toBe(0)
    })
  })
})

describe("a view's limits", () => {
  const spill = (selector: string, text = 'Lunch'): Problem => ({ level: 'layout', kind: 'spill', selector, text })
  const limit = (args: string[], more: Partial<LimitProblem>): Problem => ({ level: 'note', kind: 'limit', args, change: 'text', problem: spill('.head'), ...more })
  /** The lines of a story with these problems in its frames, by design id. */
  const linesOf = (problems: Record<string, Problem[]>) => {
    const text = formatCheck(buildReport(input({ results: results(problems), fileProblems: [] })))
    return text.split('\n').filter((line) => /^ {2}\w/.test(line))
  }

  test('say what changed, and how far it can go', () => {
    const say = (args: string[], more: Partial<LimitProblem>) => limitText(limit(args, more) as LimitProblem)
    expect(say(['title'], { holds: 25 })).toBe('title over 25 characters')
    expect(say(['title'], { holds: 1 })).toBe('title over 1 character')
    expect(say(['title'], { change: 'word', holds: 17 })).toBe('title with a word over 17 letters')
    expect(say(['options'], { change: 'items', holds: 5 })).toBe('options over 5 items')
    expect(say(['labels', 'values'], { change: 'items', holds: 1 })).toBe('labels and values over 1 item')
    expect([0, 1, 2].map((items) => say(['options'], { change: 'items', items }))).toEqual(['no items in options', 'one item in options', 'only 2 items in options'])
    expect(say(['note'], { change: 'without' })).toBe('without note')
    expect([say(['kind'], { change: 'value', value: 'refund' }), say(['open'], { change: 'value', value: false }), say(['paidAt'], { change: 'value', value: null })]).toEqual(['kind "refund"', 'open false', 'paidAt null'])
    // Several that only break it together were tried as far as real data goes
    expect([say(['a', 'b'], {}), say(['a', 'b'], { change: 'word' }), say(['a', 'b'], { change: 'items' })]).toEqual(['long texts in a and b', 'long words in a and b', 'many items in a and b'])
    expect(say(['title'], { holds: 18, declared: [25] })).toBe('title over 18 characters (limits says up to 25)')
    expect(say(['options'], { change: 'items', items: 2, declared: [2] })).toBe('only 2 items in options (limits says as few as 2)')
    expect(say(['title', 'note', 'name'], { declared: [60, 160, 60] })).toBe('long texts in title, note and name (limits says up to 60 and 160)')
  })

  test("say what couldn't be tried of what the file says, and why, apart from what the view can't hold", () => {
    const lost: Problem = { level: 'error', kind: 'story', while: 'playing', message: 'Unable to find role="button"' }
    const untried = (args: string[], more: Partial<LimitProblem>) => limit(args, { problem: lost, untried: true, ...more })
    const say = (args: string[], more: Partial<LimitProblem>) => limitText(untried(args, more) as LimitProblem)
    expect([say(['title'], { declared: [40] }), say(['tags'], { change: 'items', declared: [8] })]).toEqual(['title up to 40 characters', 'tags up to 8 items'])
    expect([1, 2].map((items) => say(['tags'], { change: 'items', items, declared: [items] }))).toEqual(['tags as few as 1 item', 'tags as few as 2 items'])
    const problems = [untried(['title'], { declared: [40] }), untried(['tags'], { change: 'items', declared: [8] }), limit(['note'], { change: 'without', problem: lost })]
    expect(linesOf({ [`${NOISY.id}:mobile:light`]: problems })).toEqual([
      '  note   [mobile] couldn\'t try what limits says, title up to 40 characters and tags up to 8 items: play failed: Unable to find role="button"',
      '  note   [mobile] without note: play failed: Unable to find role="button"',
    ])
    // One that could be tried in another frame is another matter
    const frames = { [`${NOISY.id}:mobile:light`]: [limit(['title'], { holds: 9 })], [`${NOISY.id}:desktop:light`]: [untried(['title'], { declared: [40] })] }
    expect(linesOf(frames)).toEqual(['  note   [mobile] title over 9 characters: text spills out of .head: "Lunch"', '  note   [desktop] couldn\'t try what limits says, title up to 40 characters: play failed: Unable to find role="button"'])
    // Why it wasn't looked into at all, and what a page that stopped answering was tried with
    const twice: Problem = { level: 'note', kind: 'limit', message: "couldn't try what limits says, as the story doesn't render twice in its page", problem: lost }
    const stuck = limit(['marks'], { change: 'items', items: 0, problem: { level: 'error', kind: 'check', message: "the page didn't answer in 15 s" } })
    expect(linesOf({ [`${NOISY.id}:mobile:light`]: [twice, stuck] })).toEqual([
      '  note   [mobile] couldn\'t try what limits says, as the story doesn\'t render twice in its page: play failed: Unable to find role="button"',
      "  note   [mobile] no items in marks: the page didn't answer in 15 s",
    ])
  })

  test('are said once for a story, as in the frame that holds the least, with the others', () => {
    const at = (holds: number) => [limit(['title'], { holds, problem: spill('.head', 'x'.repeat(holds)) })]
    const frames = (sizes: Record<string, number>) => Object.entries(sizes).map(([size, holds]) => ({ design: size, size, theme: 'light', status: 'ready', ms: 1, problems: at(holds) }))
    expect(mergeFrames(frames({ desktop: 60, mobile: 25 }))).toEqual([
      { level: 'note', kind: 'limit', args: ['title'], change: 'text', holds: 25, problem: spill('.head', 'x'.repeat(25)), at: [{ size: 'desktop', theme: 'light', holds: 60 }, { size: 'mobile', theme: 'light', holds: 25 }] },
    ] as Found[])
    expect(linesOf({ [`${NOISY.id}:desktop:light`]: at(60), [`${NOISY.id}:mobile:light`]: at(3) })).toEqual(['  note   [mobile] title over 3 characters (60 at desktop): text spills out of .head: "xxx"'])
    // They're looked for in one theme, and hold in both
    expect(linesOf({ [`${NOISY.id}:desktop:light`]: at(3), [`${NOISY.id}:mobile:light`]: at(3) })).toEqual(['  note   title over 3 characters: text spills out of .head: "xxx"'])
  })

  test('are other ones when something else changes, and one line when they break the same way', () => {
    const beyond = (right: number): Problem => ({ level: 'layout', kind: 'beyond', frame: 390, elements: [{ selector: '.panel', right }] })
    const problems = [
      limit(['title'], { holds: 25 }),
      limit(['title'], { change: 'word', holds: 17, problem: beyond(402) }),
      limit(['rows.a'], { change: 'items', holds: 5, problem: beyond(397) }),
      limit(['kind'], { change: 'value', value: 'refund' }),
      limit(['kind'], { change: 'value', value: 'fee', problem: THREW }),
    ]
    expect(linesOf({ [`${NOISY.id}:mobile:light`]: problems })).toEqual([
      '  note   [mobile] title over 25 characters and kind "refund": text spills out of .head: "Lunch"',
      '  note   [mobile] title with a word over 17 letters and rows.a over 5 items: cut at the right edge (the frame is 390 px wide): .panel reaches 402',
      "  note   [mobile] kind \"fee\": threw while rendering: TypeError: Cannot read properties of undefined (reading 'length') (in src/List.svelte)",
    ])
    // No items and one are two limits, whose texts break the same box, and other boxes, other ways and other sizes have lines of their own
    const said = linesOf({
      [`${NOISY.id}:mobile:light`]: [
        limit(['rows'], { change: 'items', items: 0, problem: spill('.head', 'None') }),
        limit(['rows'], { change: 'items', items: 1, problem: spill('.head', 'One') }),
        limit(['title'], { holds: 9, problem: { level: 'layout', kind: 'cut', selector: '.head', overflow: 'hidden', text: 'Lunch' } }),
        limit(['note'], { holds: 8, problem: spill('.note') }),
        limit(['name'], { level: 'layout', holds: 7, declared: [12], problem: spill('.note') }),
      ],
      [`${NOISY.id}:desktop:light`]: [limit(['price'], { holds: 6, problem: spill('.note') })],
    })
    expect(said).toEqual([
      '  layout [mobile] name over 7 characters (limits says up to 12): text spills out of .note: "Lunch"',
      '  note   [mobile] no items in rows and one item in rows: text spills out of .head: "None"',
      '  note   [mobile] title over 9 characters: text cut off by .head (overflow: hidden): "Lunch"',
      '  note   [mobile] note over 8 characters: text spills out of .note: "Lunch"',
      '  note   [desktop] price over 6 characters: text spills out of .note: "Lunch"',
    ])
  })

  test('are five in a line at most', () => {
    const problems = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name) => limit([name], { change: 'without', problem: THREW }))
    expect(linesOf({ [`${NOISY.id}:mobile:light`]: problems })[0]).toStartWith('  note   [mobile] without a, without b, without c, without d and 3 more: threw while rendering: ')
  })

  test('go in the order of their levels, and fail the check only past what the file says the app sends', () => {
    const mobile = `${NOISY.id}:mobile:light`
    expect(linesOf({ [mobile]: [FAINT_TEXT, limit(['name'], { holds: 9 }), limit(['title'], { level: 'layout', holds: 18, declared: [25], problem: spill('.title') })] }).map((line) => line.slice(0, 40))).toEqual([
      '  layout [mobile] title over 18 characte',
      '  note   [mobile · light] contrast 2.8:1',
      '  note   [mobile] name over 9 characters',
    ])
    const code = (problem: Problem) => exitCodeOf(buildReport(input({ results: results({ [mobile]: [problem] }), fileProblems: [] })))
    expect([code(limit(['name'], { holds: 9 })), code(limit(['title'], { level: 'layout', holds: 18, declared: [25] }))]).toEqual([0, 1])
  })

  test('end the report with what to do about them, when there are some', () => {
    const text = (problems: Problem[]) => formatCheck(buildReport(input({ results: results({ [`${NOISY.id}:mobile:light`]: problems }), fileProblems: [] })))
    expect(text([limit(['title'], { holds: 25 })])).toContain('\n\nWhat a view can hold comes from rendering its story again')
    expect(text([FAINT_TEXT])).not.toContain('What a view can hold')
    const stopped: Problem = { level: 'note', kind: 'limit', message: "stopped looking for what it can't hold after 20 s" }
    expect(text([stopped])).toEndWith("\nsrc/Noisy.stories.ts:Default\n  note   [mobile] stopped looking for what it can't hold after 20 s")
  })
})

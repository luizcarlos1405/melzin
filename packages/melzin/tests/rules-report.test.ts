// What breaks the isolation rules, in check's report (commands/rules-report.ts): the files listed for the
// stories checked, what heads each, and when a rule says why a story didn't load. The server's answer is
// written by hand.

import { describe, expect, test } from 'bun:test'
import { explainedByRule, fileHeading, ruleFiles } from '../src/commands/rules-report.ts'
import type { CheckedView, RuleProblem, RulesJson } from '../src/rules/types.ts'

const CLOCK: RuleProblem = { level: 'error', kind: 'rule', rule: 'melzin/no-clock', line: 3, column: 15, message: 'Date.now() is the clock.' }
const APP: RuleProblem = { level: 'error', kind: 'rule', rule: 'melzin/no-app-imports', line: 1, column: 22, message: '$app/navigation only exists inside a SvelteKit app.' }

/** A view with one story, beside it. */
function view(name: string, more: Partial<CheckedView> = {}): CheckedView {
  return { file: `src/${name}.svelte`, stories: [`src/${name}.stories.ts:Default`], problems: [], imports: [], ...more }
}

/** The files listed when these views' stories are checked. */
function listed(rules: RulesJson, ...names: string[]) {
  return ruleFiles(rules, new Set(names.map((name) => `src/${name}.stories.ts:Default`)))
}

describe('the files that break the rules', () => {
  const rules: RulesJson = {
    views: [
      view('Back', { imports: [{ file: 'src/nav.ts', through: ['src/links.ts', 'src/menu.ts'] }] }),
      view('Fine'),
      view('Menu', { imports: [{ file: 'src/nav.ts', through: ['src/menu.ts'] }] }),
      view('Poll', { problems: [CLOCK], imports: [{ file: 'src/nav.ts', through: [] }] }),
      view('Vote', { stories: ['src/Vote.stories.ts:Default', 'src/Vote.stories.ts:Open'], problems: [CLOCK] }),
    ],
    imported: [{ file: 'src/nav.ts', problems: [APP] }],
  }

  test('what the views import comes first, with who imports it, the nearest view first, and then the views', () => {
    expect(listed(rules, 'Back', 'Fine', 'Menu', 'Poll', 'Vote')).toEqual([
      {
        file: 'src/nav.ts',
        importedBy: [
          { view: 'src/Poll.svelte', through: [] },
          { view: 'src/Menu.svelte', through: ['src/menu.ts'] },
          { view: 'src/Back.svelte', through: ['src/links.ts', 'src/menu.ts'] },
        ],
        problems: [APP],
      },
      { file: 'src/Poll.svelte', problems: [CLOCK] },
      { file: 'src/Vote.svelte', problems: [CLOCK] },
    ])
  })

  test('only the views of the stories checked count, and what they import', () => {
    expect(listed(rules, 'Vote')).toEqual([{ file: 'src/Vote.svelte', problems: [CLOCK] }])
    expect(listed(rules, 'Fine', 'Menu')).toEqual([{ file: 'src/nav.ts', importedBy: [{ view: 'src/Menu.svelte', through: ['src/menu.ts'] }], problems: [APP] }])
    expect(listed(rules, 'Fine')).toEqual([])
    expect(listed(rules)).toEqual([])
  })

  test("a view that another one imports is told once, as a view, unless its own stories aren't checked", () => {
    const shared: RulesJson = {
      views: [view('Nav', { problems: [APP, CLOCK] }), view('Page', { imports: [{ file: 'src/Nav.svelte', through: [] }] })],
      imported: [{ file: 'src/Nav.svelte', problems: [APP] }],
    }
    expect(listed(shared, 'Nav', 'Page')).toEqual([{ file: 'src/Nav.svelte', problems: [APP, CLOCK] }])
    expect(listed(shared, 'Page')).toEqual([{ file: 'src/Nav.svelte', importedBy: [{ view: 'src/Page.svelte', through: [] }], problems: [APP] }])
  })
})

describe("a file's heading", () => {
  const back = { view: 'src/Back.svelte', through: [] }
  const menu = { view: 'src/Menu.svelte', through: ['src/menu.ts'] }

  test("a view, or a file Melzin can't read: its path", () => {
    expect(fileHeading({ file: 'src/Vote.svelte' })).toBe('src/Vote.svelte')
  })

  test('an imported file: the nearest view that imports it, what it goes through, and how many more views', () => {
    const heading = (...importedBy: { view: string; through: string[] }[]) => fileHeading({ file: 'src/nav.ts', importedBy })
    expect(heading(back)).toBe('src/nav.ts (imported by src/Back.svelte)')
    expect(heading(back, menu)).toBe('src/nav.ts (imported by src/Back.svelte and 1 more view)')
    expect(heading(menu)).toBe('src/nav.ts (imported by src/Menu.svelte through src/menu.ts)')
    expect(heading(menu, ...Array.from({ length: 11 }, () => menu))).toBe('src/nav.ts (imported by src/Menu.svelte through src/menu.ts, and 11 more views)')
    expect(heading({ view: 'src/Page.svelte', through: ['src/Menu.svelte', 'src/menu.ts'] })).toBe('src/nav.ts (imported by src/Page.svelte through src/Menu.svelte and src/menu.ts)')
  })
})

describe("a module that didn't load", () => {
  // import { goto } from '$app/navigation'; export const opened = Date.now()
  const files = [{ file: 'src/nav.ts', problems: [APP, { ...CLOCK, line: 1, column: 63 }] }]

  test("is explained by what a rule found in the same place, where Vite's column can be one less", () => {
    expect(explainedByRule({ file: 'src/nav.ts', line: 1, column: 22 }, files)).toBe(true)
    expect(explainedByRule({ file: 'src/nav.ts', line: 1, column: 21 }, files)).toBe(true)
  })

  test("isn't by what a rule found elsewhere, on the same line too", () => {
    expect(explainedByRule({ file: 'src/nav.ts', line: 1, column: 40 }, files)).toBe(false)
    expect(explainedByRule({ file: 'src/nav.ts', line: 2, column: 22 }, files)).toBe(false)
    expect(explainedByRule({ file: 'src/menu.ts', line: 1, column: 22 }, files)).toBe(false)
    expect(explainedByRule({ file: 'src/nav.ts' }, files)).toBe(false)
  })
})

// What breaks the isolation rules, in the check's report: the files with findings, of the views whose
// stories were checked and of what those import. The server answers for every view (rules.json). Pure.

import type { Problem } from '../canvas/core/checks.ts'
import type { CheckedView, RuleProblem, RulesJson } from '../rules/types.ts'
import { count, list } from './text.ts'

/** A file that breaks the rules: a view or, with `importedBy`, a file that views import. */
export interface RuleFile {
  file: string
  importedBy?: Importer[]
  problems: RuleProblem[]
}

/** A view that imports a file, and the files in between. */
export interface Importer {
  view: string
  through: string[]
}

/**
 * The files that break the rules, for these stories (`file:Export`): what their views import, then the
 * views. A fix in a file that many views import fixes them all, so those come first.
 */
export function ruleFiles(rules: RulesJson, stories: ReadonlySet<string>): RuleFile[] {
  const views = rules.views.filter((view) => view.stories.some((story) => stories.has(story)))
  const viewFiles = new Set(views.map((view) => view.file))
  const imported = rules.imported
    .filter(({ file }) => !viewFiles.has(file)) // a view that another imports is told once, as a view
    .map(({ file, problems }) => ({ file, importedBy: importersOf(file, views), problems }))
    .filter(({ importedBy }) => importedBy.length > 0)
  const broken = views.filter((view) => view.problems.length > 0).map(({ file, problems }) => ({ file, problems }))
  return [...imported, ...broken]
}

/** The views that import a file, the nearest first. */
function importersOf(file: string, views: readonly CheckedView[]): Importer[] {
  return views
    .flatMap((view) => view.imports.filter((each) => each.file === file).map(({ through }) => ({ view: view.file, through })))
    .sort((a, b) => a.through.length - b.through.length)
}

/** A file's name and who brings it in: 'src/nav.ts (imported by src/Menu.svelte through src/menu.ts, and 11 more views)'. */
export function fileHeading({ file, importedBy = [] }: { file: string; importedBy?: readonly Importer[] }): string {
  const [nearest, ...others] = importedBy
  if (nearest === undefined) return file
  const through = nearest.through.length === 0 ? '' : ` through ${list(nearest.through)}`
  const more = others.length === 0 ? '' : `${through === '' ? '' : ','} and ${count(others.length, 'more view')}`
  return `${file} (imported by ${nearest.view}${through}${more})`
}

/** Whether a rule found something right where a module stopped loading: then it says why, and what to write instead. */
export function explainedByRule(stopped: { file: string; line?: number; column?: number }, files: readonly { file: string; problems: readonly Problem[] }[]): boolean {
  const found = files.filter((each) => each.file === stopped.file).flatMap((each) => each.problems)
  // Another mistake on the same line isn't why. For the same place, Vite's column is the rule's or one
  // less: it counts from 0, and points at an import's quote or just past it
  const isThere = (line: number, column: number) => stopped.line === line && (stopped.column === column || stopped.column === column - 1)
  return found.some((problem) => problem.kind === 'rule' && isThere(problem.line, problem.column))
}

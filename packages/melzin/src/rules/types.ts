// What GET /__melzin/rules.json answers: what breaks the isolation rules, by file.

import type { Problem } from '../canvas/core/checks.ts'

/** What breaks a rule, named as ESLint names it: 'melzin/no-clock'. */
export type RuleProblem = Extract<Problem, { kind: 'rule' }>

export interface RulesJson {
  /** Every view the story files show, by file. */
  views: CheckedView[]
  /** The other files with problems that views import, each once, by file. */
  imported: CheckedFile[]
}

export interface CheckedFile {
  /** From the project's root. */
  file: string
  problems: RuleProblem[]
}

export interface CheckedView extends CheckedFile {
  /** Its stories, as `file:Export`. */
  stories: string[]
  /** The files of `imported` it loads, with the files in between. */
  imports: { file: string; through: string[] }[]
}

// What breaks the isolation rules in the views. The files come through `Project`, so this reads nothing
// itself.

import type { SourceRead } from '../analyzer/index.ts'
import { withoutSilenced } from '../analyzer/rules/comments.ts'
import { placesIn } from '../analyzer/rules/text.ts'
import type { Finding } from '../analyzer/types.ts'
import type { CheckedView, RuleProblem, RulesJson } from './types.ts'

/** Where an import leads: to a file of the project's, to one the rules don't read (a package's, or one a plugin makes), or to nothing. */
export type Target = { file: string } | 'elsewhere' | 'nowhere'

export interface Project {
  /** A file read for the rules, undefined when it can't be. */
  read(file: string): Promise<SourceRead | undefined>
  resolve(specifier: string, importer: string): Promise<Target>
  /** A file's path as the report shows it: from the root. */
  show(file: string): string
}

/** `views`: each view's file, with its stories. */
export async function checkRules(views: ReadonlyMap<string, readonly string[]>, project: Project): Promise<RulesJson> {
  const checked: CheckedView[] = []
  for (const [view, stories] of views) {
    const own = await project.read(view)
    checked.push({ file: project.show(view), stories: [...stories], problems: problemsIn(own, own?.findings ?? []), imports: [] })
  }
  return { views: checked.sort(byFile), imported: [] }
}

/** What's left of a file's findings after its comments, as the report says them, in order. */
function problemsIn(own: SourceRead | undefined, findings: readonly Finding[]): RuleProblem[] {
  if (own === undefined) return []
  const placeOf = placesIn(own.source)
  return withoutSilenced(own.source, findings)
    .sort((a, b) => a.start - b.start)
    .map(({ rule, start, message }) => ({ level: 'error', kind: 'rule', rule: `melzin/${rule}`, ...placeOf(start), message }))
}

function byFile(a: { file: string }, b: { file: string }): number {
  return a.file < b.file ? -1 : a.file > b.file ? 1 : 0
}

// What breaks the isolation rules, in the views and in the project's files that they load, at any depth:
// - in a view, any rule, and an import of a function that calls the network
// - in a component that a view uses, a call to the network, and such an import
// - in any file that a view loads, an import of the app's modules that aren't there: neither can load then
// A file is told once, with the views that load it. The files come through `Project`, so this reads
// nothing itself.

import { isView } from '../analyzer/index.ts'
import { withoutSilenced } from '../analyzer/rules/comments.ts'
import { appImports, missingImports } from '../analyzer/rules/script/imports.ts'
import { networkImport } from '../analyzer/rules/script/network.ts'
import { placesIn } from '../analyzer/rules/text.ts'
import type { Finding } from '../analyzer/types.ts'
import { loadedBy, loadedFiles, usedBy, written, type Files, type Project, type ProjectFile, type Written } from './graph.ts'
import type { CheckedView, RuleProblem, RulesJson } from './types.ts'

export type { Project, Target } from './graph.ts'

/**
 * `views`: each view's file, with its stories. `others`: the project's other views, when only some are
 * checked: what's found in the views checked and in the files they load is then what a check of every
 * view finds there. A view they load is still a view, which can't have the app's modules. And a file
 * they load but don't use, and that can't load, is one to leave out of the file that exports it,
 * unless another view uses it: then what every view uses decides.
 */
export async function checkRules(views: ReadonlyMap<string, readonly string[]>, project: Project, others: ReadonlySet<string> = new Set()): Promise<RulesJson> {
  const every = new Set([...views.keys(), ...others])
  const files = await loadedFiles(new Set(views.keys()), project, every)
  let used = usedBy([...views.keys()].map(project.show), files)
  if (others.size > 0 && [...files.values()].some((each) => each.missing.length > 0 && !used.has(each.file))) {
    used = usedBy([...every].map(project.show), await loadedFiles(every, project))
  }
  const whenLoaded = new Map([...files.values()].map((each) => [each.file, problemsWhenLoaded(each, used.has(each.file), files)]))
  const checked = [...views].map(([path, stories]): CheckedView => {
    const file = project.show(path)
    return { file, stories: [...stories], problems: problemsAsView(files.get(file), files), imports: importsOf(file, files, whenLoaded) }
  })
  const imported = new Set(checked.flatMap((view) => view.imports.map(({ file }) => file)))
  return {
    views: checked.sort(byFile),
    imported: [...imported].map((file) => ({ file, problems: whenLoaded.get(file)! })).sort(byFile),
  }
}

/** What's wrong in a view. Nothing when it can't be read: its stories say why. */
function problemsAsView(view: ProjectFile | undefined, files: Files): RuleProblem[] {
  return view === undefined ? [] : problemsIn(view, [...view.findings, ...networkImports(view, files)])
}

/** What's wrong in a file for the views that load it. `isUsed`: one of them uses it. */
function problemsWhenLoaded(file: ProjectFile, isUsed: boolean, files: Files): RuleProblem[] {
  if (!isUsed || !isView(file.file)) return problemsIn(file, missingImports(file.missing, isUsed))
  const calls = file.findings.filter((each) => each.rule === 'no-network')
  return problemsIn(file, [...appImports(file.missing), ...calls, ...networkImports(file, files)])
}

/** The files a view loads whose problems are its own too: any problem in a file that it uses, and in the others only what keeps them from loading. */
function importsOf(view: string, files: Files, whenLoaded: ReadonlyMap<string, RuleProblem[]>): CheckedView['imports'] {
  const used = usedBy([view], files)
  const isItsOwn = (file: string) => whenLoaded.get(file)?.some(({ rule }) => used.has(file) || rule === 'melzin/no-app-imports')
  return [...loadedBy(view, files)].filter(([file]) => isItsOwn(file)).map(([file, through]) => ({ file, through }))
}

/** A component's imports of functions that call the network: one finding for each import. */
function networkImports({ imports, targets }: ProjectFile, files: Files): Finding[] {
  return imports.flatMap((each) => {
    const calls = each.names.flatMap((name) => {
      const where = networkCall(written(targets.get(each.specifier), name, files), files)
      return where === undefined ? [] : [{ name, where }]
    })
    return calls.length === 0 ? [] : [networkImport(each, calls.map(({ name }) => name), calls[0]!.where)]
  })
}

/** Where a function calls the network, itself or in one that it uses, like `fetch() at src/api.ts:2`. `seen`: those tried, since functions can use each other. */
function networkCall(from: Written | undefined, files: Files, seen = new Set<string>()): string | undefined {
  if (from === undefined || seen.has(`${from.name} ${from.file}`)) return undefined
  seen.add(`${from.name} ${from.file}`)
  const module = files.get(from.file)
  const exported = module?.exports?.byName.get(from.name)
  if (module === undefined || exported === undefined || 'specifier' in exported) return undefined
  if ('calls' in exported) return `${exported.calls.what} at ${module.file}:${placesIn(module.source)(exported.calls.start).line}`
  for (const { specifier, name } of exported.uses) {
    const call = networkCall(written(module.targets.get(specifier), name, files), files, seen)
    if (call !== undefined) return call
  }
  return undefined
}

/** What's left of a file's findings after its comments, as the report says them, in order. */
function problemsIn(file: ProjectFile, findings: readonly Finding[]): RuleProblem[] {
  const placeOf = placesIn(file.source)
  return withoutSilenced(file.source, findings)
    .sort((a, b) => a.start - b.start)
    .map(({ rule, start, message }) => ({ level: 'error', kind: 'rule', rule: `melzin/${rule}`, ...placeOf(start), message }))
}

function byFile(a: { file: string }, b: { file: string }): number {
  return a.file < b.file ? -1 : a.file > b.file ? 1 : 0
}

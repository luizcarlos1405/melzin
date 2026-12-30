// Reads a view's file for what the catalog lists, with the analyzer its extension calls for, and
// says what else the catalog needs to know of the views' framework: which files are views, and the
// icon packages made for them. It reads any of the project's files for the isolation rules too (rules/).
// Only Svelte's analyzer exists (decision 11): it's loaded when a view needs it, so nothing else loads
// Svelte's compiler.

import { parseSync } from 'vite'
import { eachKeys, type ListKey } from './each-keys.ts'
import { loadsOf, type SourceLoads } from './loads.ts'
import { moduleImports, valueImports, type ValueImport } from './rules/script/imports.ts'
import { exportedFunctions, type ModuleExports } from './rules/script/network.ts'
import type { Node } from './rules/script/tree.ts'
import type { DeclaredType, TakenTypes, TypeNames } from './shape.ts'
import { typeNames } from './type-names.ts'
import type { Finding, IconPackage, ViewInfo, ViewProblem } from './types.ts'

export type { IconPackage, ViewInfo, ViewProblem }

/** The extensions of the files the analyzer reads as views. */
export const VIEW_EXTENSIONS: readonly string[] = ['.svelte']

/** The icon packages made for the views, by the name they're imported by. */
export const ICON_PACKAGES: readonly IconPackage[] = [
  { name: '@lucide/svelte' },
  { name: 'lucide-svelte' },
  { name: '@tabler/icons-svelte' },
  { name: 'phosphor-svelte' },
  { name: '@iconify/svelte' },
  // Its Icon takes the icon as a prop
  { name: 'svelte-hero-icons', helpers: ['Icon'] },
]

/** Whether a file is a view's, one the analyzer reads. */
export function isView(file: string): boolean {
  return VIEW_EXTENSIONS.some((extension) => file.endsWith(extension))
}

/**
 * What a view's file says: `file` is its path (from the project's root, for the messages), `source`
 * its text, and `root` the project's root, whose own Svelte reads it. Never throws: a view it can't
 * read at all is a problem, in a sentence.
 */
export async function analyzeView(file: string, source: string, root: string): Promise<ViewInfo | ViewProblem> {
  if (!isView(file)) return { problem: "it isn't a .svelte file: Melzin reads Svelte views only" }
  const { analyzeSvelte, loadCompiler } = await import('./svelte.ts')
  let compiler: Awaited<ReturnType<typeof loadCompiler>>
  try {
    compiler = await loadCompiler(root)
  } catch (error) {
    return { problem: `Svelte's compiler couldn't load from ${root}: ${messageOf(error)}` }
  }
  try {
    return analyzeSvelte(compiler, source, file)
  } catch (error) {
    return { problem: messageOf(error) }
  }
}

/** A file of the project's as the rules read it: a component, or a module of plain JavaScript or TypeScript. */
export interface SourceRead {
  source: string
  /** What breaks the rules in a component, if it's a view. Empty for a module: what counts there is what it loads and exports. */
  findings: Finding[]
  /** What it loads, as the rules count it. */
  imports: ValueImport[]
  /** All it loads when it runs, for what a change touches. */
  loads: SourceLoads
  /** What a module's functions do, for who imports them. */
  exports?: ModuleExports
  /** Its types, for the shapes of what the views that import them take (shape.ts). */
  types: TypeNames
  /** What a component takes, by its types. */
  takes?: TakenTypes
  /** What a component tells its lists' items apart by (each-keys.ts). */
  keys?: readonly ListKey[]
}

/**
 * Reads a file for the rules. `file`: its path, for its name in a fix. `root`: whose Svelte reads it.
 * Undefined for a file that isn't code, or doesn't parse: a story that shows it says why.
 */
export async function readSource(file: string, source: string, root: string): Promise<SourceRead | undefined> {
  if (isView(file)) {
    const [{ loadCompiler, readView }, { codeOf, viewFindings }] = await Promise.all([import('./svelte.ts'), import('./rules/svelte/index.ts')])
    const compiler = await loadCompiler(root)
    const view = parsed(() => readView(compiler, source, file))
    if (view === undefined) return undefined
    const roots = codeOf(view)
    return {
      source: view.reading.source,
      findings: viewFindings(view, file),
      imports: valueImports(roots),
      loads: loadsOf(roots, view.reading.source),
      types: typeNames(view.body, view.reading.declared),
      takes: view.takes,
      keys: eachKeys(view.ast.fragment, view.body),
    }
  }
  if (!/\.[cm]?[jt]sx?$/.test(file)) return undefined
  const module = parsed(() => parseSync(file, source))
  if (module === undefined || module.errors.length > 0) return undefined
  const program = module.program as unknown as Node
  return {
    source,
    findings: [],
    imports: moduleImports(program),
    loads: loadsOf(program),
    exports: exportedFunctions(program),
    types: typeNames(program.body, await typedefsIn(source, module.comments as unknown as Node[], root)),
  }
}

/** The types a module's JSDoc declares. */
async function typedefsIn(source: string, comments: readonly Node[], root: string): Promise<ReadonlyMap<string, DeclaredType>> {
  if (!comments.some((comment) => /@typedef\b/.test(comment.value))) return new Map()
  const { loadCompiler, typedefsOf } = await import('./svelte.ts')
  return typedefsOf(await loadCompiler(root), source, comments)
}

/** What a parser makes of a file, undefined when it can't. Only the parser's errors: a rule's own would be a bug. */
function parsed<T>(parse: () => T): T | undefined {
  try {
    return parse()
  } catch {
    return undefined
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

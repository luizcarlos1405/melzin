// Melzin's rules for ESLint, as `melzin/eslint`: the analyzer's, under the names and with the messages
// `melzin check` uses, and a config that runs them on a project's views. ESLint isn't imported, since a
// plugin is a plain object. Nor is Vite: what's wrong across files, which takes its resolver, only
// `melzin check` says.
//
// ESLint gives each component to the config's processor, then to the rules, and then gives the processor
// what they all said. So the processor tells whether a component is a view, and reads it once for all of
// Melzin's rules, which report what it found. It also leaves out what two rules of eslint-plugin-svelte say
// of a view: a config can only turn them off by a file's path, which doesn't tell a view from a page. And
// it leaves out that a comment is unused when `melzin check` needs it.

import { existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { viewFindings } from './analyzer/rules/svelte/index.ts'
import { readView, requireCompiler, type ReadView } from './analyzer/svelte.ts'
import { RULES, type Finding, type RuleName } from './analyzer/types.ts'
import { inDirections } from './explore.ts'
import { isProjectRoot, VERSION } from './package.ts'

export interface Plugin {
  /** ESLint's cache goes by them, so a newer Melzin lints every file again. */
  meta: { name: string; version: string }
  rules: Record<string, Rule>
  /**
   * The config for a project's views, to put after all of eslint-plugin-svelte's: `melzin.views(svelte)`.
   * `svelte` is eslint-plugin-svelte, whose processor this config's builds on. The views are the components
   * with their stories beside them. When the stories are elsewhere, `files` says which components are views.
   * Either way, those that stand in for them in a direction are too, and a ! glob leaves some out.
   */
  views<P extends Processor>(svelte: { processors: { svelte: P } }, files?: string[]): ViewsConfig<P>
}

export interface Rule {
  meta: { type: 'problem'; schema: [] }
  create(context: any): Record<string, () => void>
}

export interface ViewsConfig<P> {
  name: string
  files: (string | string[])[]
  plugins: { melzin: Plugin }
  processor: P
  rules: Record<string, 'error'>
}

export interface Processor {
  preprocess(text: string, file: string): unknown[]
  postprocess(messages: any[][], file: string): { ruleId: string | null; message: string }[]
}

/** What the rules use of ESLint's context. */
interface Context {
  filename: string
  sourceCode: { getLocFromIndex(index: number): Position }
  report(problem: { loc: { start: Position; end: Position }; message: string }): void
}

/** As ESLint counts it: the line from 1, the column from 0. */
interface Position {
  line: number
  column: number
}

const COMPONENTS = '**/*.svelte'

const plugin: Plugin = {
  meta: { name: 'melzin', version: VERSION },
  rules: Object.fromEntries(RULES.map((name) => [name, rule(name)])),
  views: (svelte, files = []) => {
    const named = files.filter((glob) => !glob.startsWith('!'))
    // To ESLint, a ! glob by itself would be every other file, so each of the others has them all
    const leftOut = inDirections(files.filter((glob) => glob.startsWith('!')).map((glob) => glob.slice(1))).map((glob) => `!${glob}`)
    return {
      name: 'melzin/views',
      files: (named.length === 0 ? [COMPONENTS] : inDirections(named)).map((glob) => [COMPONENTS, glob, ...leftOut]),
      plugins: { melzin: plugin },
      processor: viewsProcessor(svelte.processors.svelte, named.length === 0 ? hasStories : () => true),
      rules: Object.fromEntries(RULES.map((name) => [`melzin/${name}`, 'error' as const])),
    }
  },
}

export default plugin

/**
 * Whether a component has its stories beside it: Poll.svelte, with Poll.stories.ts or Poll.stories.js. One in a
 * direction has those of the one it stands in for.
 */
function hasStories(component: string): boolean {
  const places = [component, ...inPlace(component)]
  return places.some((file) => ['ts', 'js'].some((extension) => existsSync(file.replace(/svelte$/, `stories.${extension}`))))
}

/**
 * Where a file that is in a direction goes: without the direction's folder, which is in an explore/ at a project's root. ESLint
 * doesn't say the project's, and an app can have an explore/ of its own further down, so it's any that has a project's files.
 */
function inPlace(file: string): string[] {
  const folders = [...file.matchAll(/(?<=[\\/])(?=(explore[\\/][^\\/]+[\\/]))/g)].filter(({ index }) => isProjectRoot(file.slice(0, index)))
  return folders.map(({ index, 1: folder = '' }) => file.slice(0, index) + file.slice(index + folder.length))
}

const UNFIT_FOR_VIEWS = new Set<string | null>([
  'svelte/no-navigation-without-resolve', // a view's links come in as props, which its host has resolved
  'svelte/require-each-key', // melzin/each-key asks for a key too, but only where one row's state could end up on another
])

/**
 * What ESLint says of a comment that silences what only `melzin check` finds: the network and the app's
 * modules behind a view's imports. ESLint's --fix would delete it.
 */
const UNUSED_HERE = /^Unused eslint-disable[\w-]* directive .*'melzin\/no-(network|app-imports)'/

/** What breaks the rules in the component ESLint is at, for them to report: nothing when it isn't a view. */
const findingsIn = new Map<string, Finding[]>()

/** `processor` is eslint-plugin-svelte's, which applies the comments in the markup. */
function viewsProcessor<P extends Processor>(processor: P, isView: (file: string) => boolean): P {
  return {
    ...processor,
    meta: { name: 'melzin/views', version: VERSION },
    preprocess(text: string, file: string) {
      findingsIn.set(file, isView(file) ? check(text, file) : [])
      return processor.preprocess(text, file)
    },
    postprocess(messages: any[][], file: string) {
      findingsIn.delete(file)
      const said = processor.postprocess(messages, file).filter(({ message }) => !UNUSED_HERE.test(message))
      return isView(file) ? said.filter(({ ruleId }) => !UNFIT_FOR_VIEWS.has(ruleId)) : said
    },
  }
}

/** What breaks the rules in a view. When Melzin fails on it, ESLint shows the error there, and goes on with the others. */
function check(text: string, file: string): Finding[] {
  try {
    const view = read(text, file)
    return view === undefined ? [] : viewFindings(view, file)
  } catch (error) {
    throw new Error(`Melzin couldn't check its rules: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
}

/** A view, read with the project's own Svelte. Undefined when it doesn't parse: ESLint's own parser says why, or the build. */
function read(text: string, file: string): ReadView | undefined {
  const compiler = requireCompiler(dirname(file))
  try {
    return readView(compiler, text, file)
  } catch {
    return undefined
  }
}

function rule(name: RuleName): Rule {
  return {
    meta: { type: 'problem', schema: [] },
    create(context: Context): ReturnType<Rule['create']> {
      const { filename, sourceCode } = context
      if (!filename.endsWith('.svelte')) return {}
      const findings = findingsIn.get(filename)
      if (findings === undefined) {
        throw new Error("Put melzin.views(svelte) after all of eslint-plugin-svelte's configs, svelte.configs.prettier too. Each has a processor for components, and ESLint uses the last one.")
      }
      return {
        Program() {
          for (const { start, end, message } of findings.filter((each) => each.rule === name)) {
            context.report({ loc: { start: sourceCode.getLocFromIndex(start), end: sourceCode.getLocFromIndex(end) }, message })
          }
        },
      }
    },
  }
}

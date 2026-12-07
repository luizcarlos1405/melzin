// Why a story didn't load: Vite's reason for each of the server's modules that answered 500, with the
// file from the root, the line and the column. Check puts it in place of the story's "didn't load",
// and shot and inspect say it in their note.

import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { ViteDevServer } from 'vite'
import { queryWithout, shownUrl, trimMessage, type PageFacts, type Problem, type Where } from '../canvas/core/checks.ts'
import type { PageSaid } from '../canvas/core/inspector.ts'
import type { OpenPage } from '../canvas/server/pages.ts'
import type { RoutesContext } from './index.ts'
import { NAMING, whereOf } from './served.ts'

export type ModuleProblem = Extract<Problem, { kind: 'module' }>

/** Why a module didn't load: its request, as the report shows it, and Vite's reason. */
export interface Cause {
  url: string
  problem: ModuleProblem
}

/**
 * What a design's page says about itself (`said`, null for a page that isn't a Melzin frame), for
 * shot's and inspect's answers, and `cause`: Vite's reason when its story didn't load, else null.
 */
export async function frameSays(page: OpenPage, context: RoutesContext): Promise<{ said: PageSaid | null; cause: ModuleProblem | null }> {
  const said = await page.call('said')
  if (said?.failedWhile !== 'loading') return { said, cause: null }
  const [first] = await causesOf(context.vite(), whereOf(context), page.facts)
  return { said, cause: first?.problem ?? null }
}

/**
 * Why the server's modules that answered 500 didn't load: Vite says it again when asked to transform
 * them, with the file, line and column. A failed transform isn't kept, so asking again is safe.
 */
export async function causesOf(vite: ViteDevServer, where: Where, facts: PageFacts): Promise<Cause[]> {
  const origin = new URL(where.origin).origin
  const causes: Cause[] = []
  const asked = new Set<string>()
  for (const request of facts.requests) {
    if (request.status === undefined || request.status < 500) continue
    let url: URL
    try {
      url = new URL(request.url)
    } catch {
      continue
    }
    if (url.origin !== origin) continue
    // The module as Vite's middleware asks for it: decoded, without the time it adds after a save, or `import`
    let module: string
    try {
      module = decodeURI(`${url.pathname}${queryWithout(url.search, where.addedQuery ?? [])}`)
    } catch {
      continue
    }
    if (asked.has(module)) continue
    asked.add(module)
    try {
      await vite.environments.client.transformRequest(module)
    } catch (error) {
      causes.push({ url: shownUrl(request.url, where), problem: moduleProblem(error, where.root, module) })
    }
  }
  return causes
}

/**
 * Vite's error for a module that didn't transform, as a problem: the file from the root, the line and
 * column it says, and its message without the place, which the problem says, or the plugin's name.
 * `module`: the module asked for, decoded ('/src/Poll.svelte'), for an error that names no file.
 */
export function moduleProblem(error: unknown, root: string, module: string): ModuleProblem {
  const { message, loc, id, plugin } = (error !== null && typeof error === 'object' ? reasonOf(error) : {}) as {
    message?: unknown
    loc?: { file?: unknown; line?: unknown; column?: unknown }
    id?: unknown
    plugin?: unknown
  }
  // Once Svelte has parsed a component, its errors name it from the folder the process runs in, as
  // their id, their place's file and their message's start: 'src/Poll.svelte'. It's the module asked for
  const named = typeof id === 'string' ? id : undefined
  const own = named !== undefined && isAbsolute(named) ? named.replace(/\?.*$/, '') : moduleFile(module, root)
  // Any other place's file is absolute, or from the module's own folder when a source map named it: a
  // .svelte file's import that doesn't resolve is in 'Deep.svelte'
  const placed = typeof loc?.file !== 'string' || loc.file === named ? own : resolve(dirname(own), loc.file)
  const text = typeof message === 'string' ? message : error instanceof Error ? error.message : String(error)
  const reason = withoutPlace(text, named === undefined ? [placed] : [placed, named])
  const problem: ModuleProblem = { level: 'error', kind: 'module', file: fromRoot(placed, root), message: trimMessage(reason) || text.trim() }
  if (typeof loc?.line === 'number') problem.line = loc.line
  if (typeof loc?.column === 'number') problem.column = loc.column
  if (typeof plugin === 'string') problem.plugin = plugin
  return problem
}

/**
 * What says why, in an error of Vite's. For a module that doesn't parse, the error itself only says "Transform
 * failed with 1 error:", and has the reasons beside it, each "[PARSE_ERROR] Unexpected token" over a drawing of the line.
 */
function reasonOf(error: { errors?: { message: string }[] }): object {
  const [first] = error.errors ?? []
  return first === undefined ? error : { ...first, message: first.message.replace(/^\[\w+\] |\n[^]*/g, '') }
}

/**
 * A frame's problems with the causes of the modules that didn't load: each cause, in place of the
 * story's "didn't load" and of the failed request it explains.
 */
export function withCauses(problems: readonly Problem[], causes: readonly Cause[]): Problem[] {
  if (causes.length === 0) return [...problems]
  const explained = new Set(causes.map((cause) => cause.url))
  const modules = new Map(causes.map((cause) => [JSON.stringify(cause.problem), cause.problem]))
  return [
    ...modules.values(),
    ...problems.filter((problem) => !(problem.kind === 'story' && problem.while === 'loading') && !(problem.kind === 'load' && explained.has(problem.url))),
  ]
}

/** The file of a module asked for: '/src/A.svelte' in the root, '/@fs/elsewhere/a.ts' where it says. */
function moduleFile(module: string, root: string): string {
  const path = module.replace(/[?#].*$/, '')
  return path.startsWith(NAMING.filePaths) ? `/${path.slice(NAMING.filePaths.length)}`.replace(/^\/(?=[A-Za-z]:\/)/, '') : join(root, path)
}

/** A file from the root, with forward slashes, without a query; as it is when it's outside the root. */
function fromRoot(file: string, root: string): string {
  const path = file.replace(/\?.*$/, '')
  const from = relative(root, path)
  if (from === '' || from === '..' || from.startsWith(`..${sep}`) || isAbsolute(from)) return path.split(sep).join('/')
  return from.split(sep).join('/')
}

/**
 * A message without the plugin and the place it starts with: "[plugin:x] /app/src/A.svelte?lang.ts:4:3:
 * Unexpected token". `files`: the names the place's file can go by.
 */
function withoutPlace(message: string, files: readonly string[]): string {
  const text = message.replace(/^\[plugin:[^\]]*\]\s*/, '')
  const path = files.map((file) => file.replace(/\?.*$/, '')).find((file) => text.startsWith(file))
  if (path === undefined) return text
  return text.slice(path.length).replace(/^(?:\?\S*?)?(?::\d+){0,2}:?\s+/, '')
}

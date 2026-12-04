// POST /__melzin/check: checks designs, each in a tab of its own of the browser out of sight
// (canvas/server/pages.ts), and answers with a line for each as it's done (NDJSON), in any order:
//
//   {"type":"start","browser":"Chrome 142","designs":36,"tabs":3}
//   {"type":"design","id":"src-poll--as-designed:mobile:light","status":"ready","ms":640,"problems":[]}
//   {"type":"end","ms":5230}
//
// A frame's problems are what the browser saw of its page and what the page says of itself
// (canvas/core/checks.ts), then what the inspector's checks find in it. A story that didn't load
// because a module didn't compile gets Vite's reason instead: the file, the line and the error. A
// line {"type":"error"} before the end says the check stopped: the browser couldn't be opened again.
// When the asker goes (Ctrl+C in the command), the frames left aren't loaded.

import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { ViteDevServer } from 'vite'
import { factsProblems, moduleQuery, shownUrl, trimMessage, type PageFacts, type Problem } from '../canvas/core/checks.ts'
import type { Design } from '../canvas/core/types.ts'
import { NoBrowser, type Pages } from '../canvas/server/pages.ts'
import { lines, readJson, sendJson } from './http.ts'
import type { RoutesContext, Shared } from './index.ts'

/** The longest a page can be given to load. */
const MOST_MS = 120_000
/** The ids an answer of 404 names, at most. */
const MOST_UNKNOWN = 5

/** A line of the answer. */
export type CheckLine =
  | { type: 'start'; browser: string; designs: number; tabs: number }
  /** `status`: the frame's (ready, error, or where it was when its time ran out), null for a page that isn't a frame. */
  | { type: 'design'; id: string; status: string | null; ms: number; problems: Problem[] }
  | { type: 'error'; error: string }
  | { type: 'end'; ms: number }

type ModuleProblem = Extract<Problem, { kind: 'module' }>

/** Why a module didn't load: its request, as the report shows it, and Vite's reason. */
export interface Cause {
  url: string
  problem: ModuleProblem
}

const ASK = 'say which designs to check, as JSON: {"designs": ["<design id>", …]}'

export async function route(request: IncomingMessage, response: ServerResponse, context: RoutesContext, shared: Shared): Promise<void> {
  let body: Record<string, unknown>
  try {
    body = await readJson(request)
  } catch {
    sendJson(response, 400, { error: ASK })
    return
  }
  const { designs: asked, timeoutMs } = body
  if (!Array.isArray(asked) || asked.some((id) => typeof id !== 'string')) {
    sendJson(response, 400, { error: ASK })
    return
  }
  if (timeoutMs !== undefined && (typeof timeoutMs !== 'number' || !(timeoutMs > 0) || timeoutMs > MOST_MS)) {
    sendJson(response, 400, { error: `timeoutMs is how long a page has to load, in ms, at most ${MOST_MS}` })
    return
  }
  const ids = [...new Set(asked as string[])]
  const board = new Map(context.board().designs.map((design) => [design.id, design]))
  const unknown = ids.filter((id) => !board.has(id))
  if (unknown.length > 0) {
    const named = unknown.slice(0, MOST_UNKNOWN).join(', ') + (unknown.length > MOST_UNKNOWN ? ` and ${unknown.length - MOST_UNKNOWN} more` : '')
    sendJson(response, 404, { error: `the board has no design ${named}: it changed meanwhile, so check again`, unknown })
    return
  }
  const designs = ids.map((id) => board.get(id)!)

  const pages = shared.pages()
  let browser: string
  try {
    browser = await pages.browser()
  } catch (error) {
    if (!(error instanceof NoBrowser)) throw error
    sendJson(response, 503, { error: needs(error) })
    return
  }

  const out = lines(response)
  const send = (line: CheckLine) => out.send(line)
  // The frames left stop when the asker goes, or when the browser can't be opened again
  const stop = new AbortController()
  out.signal.addEventListener('abort', () => stop.abort(out.signal.reason), { once: true })
  const started = performance.now()
  let failure: string | undefined
  send({ type: 'start', browser, designs: designs.length, tabs: pages.tabs })
  await Promise.all(
    designs.map(async (design) => {
      try {
        const line = await checkDesign(design, pages, context, { signal: stop.signal, ...(timeoutMs === undefined ? {} : { timeoutMs: timeoutMs as number }) })
        if (!stop.signal.aborted) send(line)
      } catch (error) {
        if (stop.signal.aborted) return
        if (error instanceof NoBrowser) {
          failure = needs(error)
          stop.abort(error)
          return
        }
        send({ type: 'design', id: design.id, status: null, ms: 0, problems: [{ level: 'error', kind: 'check', message: messageOf(error) }] })
      }
    }),
  )
  if (out.signal.aborted) return
  if (failure !== undefined) send({ type: 'error', error: failure })
  send({ type: 'end', ms: Math.round(performance.now() - started) })
  out.end()
}

/** One design, loaded and checked: what's wrong with it. */
async function checkDesign(
  design: Design,
  pages: Pages,
  context: RoutesContext,
  options: { signal: AbortSignal; timeoutMs?: number },
): Promise<Extract<CheckLine, { type: 'design' }>> {
  const result = await pages.use(design, { scheme: design.scheme ?? 'light', ...options }, async (page) => {
    const start = performance.now()
    const said = await page.call('said')
    // A frame that stopped with an error shows only its error
    const inPage = said?.status === 'error' ? [] : await page.call('check', { fixedHeight: design.height !== undefined })
    return { facts: page.facts, said, inPage, ms: page.facts.ms + performance.now() - start }
  })
  const where = { origin: context.origin(), root: context.root }
  let problems: Problem[] = [...factsProblems(result.facts, result.said, where), ...result.inPage]
  if (result.said?.failedWhile === 'loading') problems = withCauses(problems, await causesOf(context.vite(), where, result.facts))
  return { type: 'design', id: design.id, status: result.said?.status ?? null, ms: Math.round(result.ms), problems }
}

/**
 * Why the server's modules that answered 500 didn't load: Vite says it again when asked to transform
 * them, with the file, line and column. A failed transform isn't kept, so asking again is safe.
 */
async function causesOf(vite: ViteDevServer, where: { origin: string; root: string }, facts: PageFacts): Promise<Cause[]> {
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
      module = decodeURI(`${url.pathname}${moduleQuery(url.search)}`)
    } catch {
      continue
    }
    if (asked.has(module)) continue
    asked.add(module)
    try {
      await vite.environments.client.transformRequest(module)
    } catch (error) {
      causes.push({ url: shownUrl(request.url, where.origin), problem: moduleProblem(error, where.root, module) })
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
  const { message, loc, id, plugin } = (error !== null && typeof error === 'object' ? error : {}) as {
    message?: unknown
    loc?: { file?: unknown; line?: unknown; column?: unknown }
    id?: unknown
    plugin?: unknown
  }
  // The place's file is absolute, or from the module's own folder when a source map named it: a
  // .svelte file's import that doesn't resolve is in 'Deep.svelte'
  const own = typeof id === 'string' ? id.replace(/\?.*$/, '') : moduleFile(module, root)
  const placed = typeof loc?.file === 'string' ? (isAbsolute(loc.file) ? loc.file : resolve(dirname(own), loc.file)) : undefined
  const absolute = placed ?? (typeof id === 'string' ? id : undefined)
  const file = absolute === undefined ? module.replace(/[?#].*$/, '').replace(/^\/+/, '') : fromRoot(absolute, root)
  const text = typeof message === 'string' ? message : error instanceof Error ? error.message : String(error)
  const problem: ModuleProblem = { level: 'error', kind: 'module', file, message: trimMessage(withoutPlace(text, absolute)) || text.trim() }
  if (typeof loc?.line === 'number') problem.line = loc.line
  if (typeof loc?.column === 'number') problem.column = loc.column
  if (typeof plugin === 'string') problem.plugin = plugin
  return problem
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
  return path.startsWith('/@fs/') ? path.slice('/@fs'.length).replace(/^\/(?=[A-Za-z]:\/)/, '') : join(root, path)
}

/** A file from the root, with forward slashes, without a query; as it is when it's outside the root. */
function fromRoot(file: string, root: string): string {
  const path = file.replace(/\?.*$/, '')
  const from = relative(root, path)
  if (from === '' || from === '..' || from.startsWith(`..${sep}`) || isAbsolute(from)) return path.split(sep).join('/')
  return from.split(sep).join('/')
}

/** A message without the plugin and the place it starts with: "[plugin:x] /app/src/A.svelte?lang.ts:4:3: Unexpected token". */
function withoutPlace(message: string, file: string | undefined): string {
  const text = message.replace(/^\[plugin:[^\]]*\]\s*/, '')
  const path = file?.replace(/\?.*$/, '')
  if (path === undefined || !text.startsWith(path)) return text
  return text.slice(path.length).replace(/^(?:\?\S*?)?(?::\d+){0,2}:?\s+/, '')
}

/** What the server lacks, for the command to say after its name: "melzin check: needs Chrome, …". */
function needs(error: NoBrowser): string {
  return `needs Chrome, Chromium or Edge: ${error.message}`
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

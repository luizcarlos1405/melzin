// POST /__melzin/check: checks designs, each in a tab of its own of the browser out of sight
// (canvas/server/pages.ts), and answers with a line for each as it's done (NDJSON), in any order:
//
//   {"type":"start","browser":"Chrome 142","designs":36,"tabs":3}
//   {"type":"design","id":"src-poll--as-designed:mobile:light","status":"ready","ms":640,"problems":[]}
//   {"type":"end","ms":5230}
//
// A frame's problems are what the browser saw of its page and what the page says of itself
// (canvas/core/checks.ts), then what the inspector's checks find in it. A story that didn't load
// because a module didn't compile gets Vite's reason instead (causes.ts): the file, the line and the
// error. A line {"type":"error"} before the end says the check stopped: the browser couldn't be
// opened again. When the asker goes (Ctrl+C in the command), the frames left aren't loaded.
//
// In a frame of each stories file at each size, it then looks for what its view can't hold (limits.ts),
// and says it as notes, and it holds each story to the limits said for it. {"quiet": true}, as nobody reads
// the notes, only does that.

import type { IncomingMessage, ServerResponse } from 'node:http'
import { factsProblems, type Problem, type Where } from '../canvas/core/checks.ts'
import type { Served } from '../canvas/core/inspector.ts'
import type { Design } from '../canvas/core/types.ts'
import { NoBrowser, type OpenPage, type Pages } from '../canvas/server/pages.ts'
import type { StoryFile } from '../stories.ts'
import { causesOf, withCauses } from './causes.ts'
import { lines, readJson, sendJson } from './http.ts'
import type { RoutesContext, Shared } from './index.ts'
import { limitsIn, searchedDesigns } from './limits.ts'
import { servedOf, whereOf } from './served.ts'
import { takenBy } from './takes.ts'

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

const ASK = 'say which designs to check, as JSON: {"designs": ["<design id>", …]}, and "quiet": true to leave out most notes'

export async function route(request: IncomingMessage, response: ServerResponse, context: RoutesContext, shared: Shared): Promise<void> {
  let body: Record<string, unknown>
  try {
    body = await readJson(request)
  } catch {
    sendJson(response, 400, { error: ASK })
    return
  }
  const { designs: asked, timeoutMs, quiet } = body
  if (!Array.isArray(asked) || asked.some((id) => typeof id !== 'string')) {
    sendJson(response, 400, { error: ASK })
    return
  }
  if (timeoutMs !== undefined && (typeof timeoutMs !== 'number' || !(timeoutMs > 0) || timeoutMs > MOST_MS)) {
    sendJson(response, 400, { error: `timeoutMs is how long a page has to load, in ms, at most ${MOST_MS}` })
    return
  }
  const ids = [...new Set(asked as string[])]
  const board = context.board()
  const byId = new Map(board.designs.map((design) => [design.id, design]))
  const unknown = ids.filter((id) => !byId.has(id))
  if (unknown.length > 0) {
    const named = unknown.slice(0, MOST_UNKNOWN).join(', ') + (unknown.length > MOST_UNKNOWN ? ` and ${unknown.length - MOST_UNKNOWN} more` : '')
    sendJson(response, 404, { error: `the board has no design ${named}: it changed meanwhile, so check again`, unknown })
    return
  }
  const designs = ids.map((id) => byId.get(id)!)
  const served = servedOf(board)
  const where = whereOf(context)
  const searched = searchedDesigns(designs, context.index.files())
  const taken = new Map<StoryFile, ReturnType<typeof takenBy>>()
  /** What a stories file's view takes, read once; its stories' values say enough when it can't be. */
  const takes = (file: StoryFile) => {
    if (!taken.has(file)) taken.set(file, takenBy(file, context, shared).catch(() => undefined))
    return taken.get(file)!
  }
  const limits = (design: Design) => {
    const story = searched.get(design.id)
    if (story === undefined) return undefined
    const { file, main, isMain } = story
    return (page: OpenPage) => limitsIn(page, { main, takes: () => takes(file), served, where, declaredOnly: quiet === true || !isMain })
  }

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
        const line = await checkDesign(design, pages, context, { served, where, limits: limits(design) }, { signal: stop.signal, ...(timeoutMs === undefined ? {} : { timeoutMs: timeoutMs as number }) })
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

/** What it takes to check a design. */
interface Checking {
  /** What the inspector is told of its page. */
  served: Served
  where: Where
  /** Looks for what its view can't hold, in the designs where that's looked for. */
  limits: ((page: OpenPage) => Promise<Problem[]>) | undefined
}

/** One design, loaded and checked: what's wrong with it. */
async function checkDesign(
  design: Design,
  pages: Pages,
  context: RoutesContext,
  { served, where, limits }: Checking,
  options: { signal: AbortSignal; timeoutMs?: number },
): Promise<Extract<CheckLine, { type: 'design' }>> {
  const result = await pages.use(design, { scheme: design.scheme ?? 'light', ...options }, async (page) => {
    const start = performance.now()
    const said = await page.call('said')
    // A frame that stopped with an error shows only its error
    const inPage = said?.status === 'error' ? [] : await page.call('check', { fixedHeight: design.height !== undefined, ...served })
    const problems: Problem[] = [...factsProblems(page.facts, said, where), ...inPage]
    // What's wrong with the story as it is comes first: what else its view can't hold is looked for once it works
    if (limits !== undefined && !problems.some(({ level }) => level === 'error')) problems.push(...(await limits(page)))
    return { facts: page.facts, said, problems, ms: page.facts.ms + performance.now() - start }
  })
  const { facts, said, ms } = result
  const problems = said?.failedWhile === 'loading' ? withCauses(result.problems, await causesOf(context.vite(), where, facts)) : result.problems
  return { type: 'design', id: design.id, status: said?.status ?? null, ms: Math.round(ms), problems }
}

/** What the server lacks, for the command to say after its name: "melzin check: needs Chrome, …". */
function needs(error: NoBrowser): string {
  return `needs Chrome, Chromium or Edge: ${error.message}`
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

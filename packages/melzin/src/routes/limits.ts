// What a story's view can't hold, looked for in the page that the check has just loaded it in: the story
// rendered again with each of its hostile states (hostile/states.ts), until it's known what breaks it and
// from how far on (hostile/search.ts). It's looked for in one story of each stories file, the one that shows its
// view as designed, at each size: a view holds the same whatever its story and its theme. The file's other
// stories are held to what they say that the app sends (hostile/held.ts).

import type { Fields } from '../analyzer/shape.ts'
import { factsProblems, type PageFacts, type Problem, type Where } from '../canvas/core/checks.ts'
import { buildHeightOf } from '../canvas/core/fit.ts'
import type { Served } from '../canvas/core/inspector.ts'
import type { Design } from '../canvas/core/types.ts'
import { TimeUp, type OpenPage } from '../canvas/server/pages.ts'
import { sayHowMuch } from '../hostile/held.ts'
import type { StoryOutline } from '../hostile/outline.ts'
import { brokenBoxes, limitProblem, nowhereProblem, stuckProblem, untriedProblem } from '../hostile/problems.ts'
import { searchLimits, type Findings, type Outcome, type Render } from '../hostile/search.ts'
import { hostileStates, type State } from '../hostile/states.ts'
import { viewFields } from '../shapes.ts'
import type { StoryFile } from '../stories.ts'
import { packageOf, pathsFrom, resolvedFile, storyComponent } from '../views.ts'
import type { RoutesContext, Shared } from './index.ts'

/** The longest it looks in one page. Most views take a fraction of a second. */
const MOST_MS = 20_000
/** The broken boxes told apart in a page, at most. */
const MOST_BOXES = 50

/** The story that shows its view as designed, by its export name. */
const AS_DESIGNED = 'AsDesigned'

/** A design to look in: its stories file, the name of the story there that shows the view as designed, and whether it's this one. */
export interface Searched {
  file: StoryFile
  main: string
  isMain: boolean
}

/** The designs to look in, of those checked, by id: each story of a stories file, once at each size. */
export function searchedDesigns(designs: readonly Design[], files: readonly StoryFile[]): Map<string, Searched> {
  const stories = new Map<string, Searched>()
  for (const file of files) {
    // A view with no stories file takes no args
    if (file.view !== undefined) continue
    const main = (file.stories.find(({ story }) => story === AS_DESIGNED) ?? file.stories[0])?.story ?? ''
    for (const { story } of file.stories) stories.set(`${file.file}:${story}`, { file, main, isMain: story === main })
  }
  const searched = new Map<string, Searched>()
  const seen = new Set<string>()
  for (const { id, ref = '', size } of designs) {
    const story = stories.get(ref)
    const place = `${ref} ${size}`
    if (story === undefined || seen.has(place)) continue
    seen.add(place)
    searched.set(id, story)
  }
  return searched
}

/** What the view that a stories file shows takes, by its types; undefined when they can't be read. */
export async function takenBy(file: StoryFile, context: RoutesContext, shared: Shared): Promise<Fields | undefined> {
  const vite = context.vite()
  const paths = pathsFrom(context)
  const view = (await storyComponent(vite, paths.root, file)).files.at(-1)
  if (view === undefined) return undefined
  return viewFields(view, {
    read: (path) => shared.reads().read(path, paths.show(path)),
    async resolve(specifier, importer) {
      const path = await resolvedFile(vite, specifier, importer, { ofTypes: true })
      return path === undefined || packageOf(path) !== undefined ? undefined : path
    },
  })
}

export interface LimitsOptions {
  /** The name of the file's story that shows the view as designed. */
  main: string
  /** What the view takes (takenBy), read when there's a story to change. */
  takes(): Promise<Fields | undefined>
  served: Served
  where: Where
  /** Only what the stories file says the app sends: the notes on the rest aren't wanted, or another story has them. */
  declaredOnly: boolean
}

/** What the story in the page can't hold, as problems. It leaves the page as the last state it tried made it. */
export async function limitsIn(page: OpenPage, { main, takes, served, where, declaredOnly }: LimitsOptions): Promise<Problem[]> {
  const outline = (await page.call('ask', 'outline', main)) as StoryOutline | null
  if (outline === null) return []
  const { limits } = outline
  const problems = outline.nowhere.map(nowhereProblem)
  if (declaredOnly && !sayHowMuch(limits)) return problems
  const isDeclared = ({ trials }: State) => trials.some((trial) => trial.declared === true)
  const states = hostileStates(outline, await takes()).filter((state) => !declaredOnly || isDeclared(state))
  if (states.length === 0) return problems

  const findings: Findings<Problem> = { limits: [], untried: [] }
  const stopped = (why: string): Problem => ({ level: 'note', kind: 'limit', message: `stopped looking for what it can't hold ${why}` })
  const steps = searchLimits(states, findings)
  let step = steps.next()
  try {
    // In a window as tall as its size, as it was first rendered, for what's as tall as the window
    const tall = buildHeightOf(page.design)
    if (page.height !== tall) await page.resize(tall)
    const render = renderer(page, served, where)
    const until = performance.now() + MOST_MS
    while (step.done !== true && performance.now() <= until) step = steps.next(await render(step.value))
  } catch (error) {
    // A state it's stuck in, like a loop that never ends
    if (!(error instanceof TimeUp) || step.done === true) throw error
    const { trials } = step.value
    problems.push(trials.length === 0 ? stopped(`as ${error.message}`) : stuckProblem(trials, `${error.message}, and nothing more was tried`, limits))
    step = { done: true, value: undefined }
  }
  if (step.done !== true) problems.push(stopped(`after ${MOST_MS / 1000} s`))
  else if (step.value?.left.some(isDeclared)) {
    const [why] = step.value.why.values()
    problems.push({ level: 'note', kind: 'limit', message: "couldn't try what limits says, as the story doesn't render twice in its page", ...(why === undefined ? {} : { problem: why }) })
  }
  return [...problems, ...findings.untried.map((each) => untriedProblem(each, limits)), ...findings.limits.map((each) => limitProblem(each, limits))]
}

/** What the browser saw of a page where all went well: what a render says is the frame's own. */
const FINE: PageFacts = { url: '', ms: 0, finished: true, reloads: 0, exceptions: [], console: [], log: [], requests: [] }

/** Renders the story in its page as it's asked to, and says what's wrong then: why it stopped, or the boxes broken in it. */
function renderer(page: OpenPage, served: Served, where: Where): (render: Render) => Promise<Outcome<Problem>> {
  let isAtRest = true
  return async ({ changes, atRest }) => {
    // What the render before has left to do, in a timer say, isn't this one's
    if (atRest && !isAtRest) await page.call('settle')
    isAtRest = atRest
    const isData = await page.call('ask', 'renderWith', changes)
    if (atRest) await page.call('settle')
    const said = await page.call('said')
    const because = (message: string): Problem => ({ level: 'error', kind: 'check', message })
    if (said === null || isData !== true) return stoppedBy('lost', because(said === null ? 'its frame went away' : 'copies of its items have the same key'))
    const [error] = factsProblems(FINE, said, where)
    if (error !== undefined) return stoppedBy(said.status === 'ready' || said.failedWhile === 'rendering' ? 'threw' : 'lost', error)
    return { wrong: brokenBoxes(await page.call('check', { fixedHeight: false, layoutOnly: true, most: MOST_BOXES, ...served })) }
  }
}

function stoppedBy(stopped: 'threw' | 'lost', problem: Problem): Outcome<Problem> {
  return { stopped, wrong: new Map([[JSON.stringify(problem), problem]]) }
}

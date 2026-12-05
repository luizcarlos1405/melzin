// What `melzin check` found, as a report: each story with its frames and its problems, the same
// problem in several frames once, saying where; then the HTML designs, and the files Melzin couldn't
// read. formatCheck puts it in a few lines of text, as htmlboard's check does, listing only what has
// problems; --json prints it as it is. Pure.

import { problemOrder, type Problem } from '../canvas/core/checks.ts'
import type { Design } from '../canvas/core/types.ts'
import { addressOf, htmlFileOf, storyOf, type Known } from './addresses.ts'
import { count, list, wrap } from './text.ts'

/** A frame of a story, as checked. */
export interface FrameResult {
  design: string
  size: string | null
  theme: string | null
  /** The frame's: ready, error, or where it was when its time ran out. */
  status: string | null
  ms: number
}

/** Where a frame is: its size and theme. */
export interface Where {
  size: string | null
  theme: string | null
}

/** A problem of a story, with the frames it was found in. */
export type Found = Problem & { at: Where[] }

export interface StoryReport {
  /** 'src/Poll.stories.ts:AsDesigned' */
  story: string
  file: string
  export: string
  id: string
  name: string
  title: string
  frames: FrameResult[]
  problems: Found[]
}

export interface DesignReport {
  file: string
  design: string
  name: string
  /** null: an HTML design isn't a frame that says where it is. */
  status: string | null
  ms: number
  problems: Problem[]
}

export interface FileReport {
  file: string
  problems: Problem[]
}

export interface CheckReport {
  version: string
  root: string
  server: { url: string; own: boolean }
  /** The browser the pages loaded in; null when there were none to load. */
  browser: string | null
  /** failing and noted: the stories and HTML designs with problems, and with notes only. */
  summary: { stories: number; designs: number; frames: number; failing: number; noted: number; files: number }
  stories: StoryReport[]
  designs: DesignReport[]
  files: FileReport[]
}

/** What the server found in a frame. */
export interface FrameOutcome {
  status: string | null
  ms: number
  problems: Problem[]
}

export interface ReportInput {
  version: string
  root: string
  server: { url: string; own: boolean }
  browser: string | null
  known: Known
  /** The designs checked, in the board's order. */
  checked: readonly Design[]
  /** What the server found, by design id. */
  results: ReadonlyMap<string, FrameOutcome>
  /** What's wrong in the story files checked, and in the preview file. */
  fileProblems: readonly { file: string; message: string }[]
}

/** The continuation of a problem's line: under its text, past the level. */
const INDENT = ' '.repeat(9)
/** A space the headline isn't wrapped at, so the browser's name stays whole: "Chrome 142". */
const WHOLE = ' '

/** The report of a check: every story and HTML design checked, and the files' problems. `quiet` leaves the notes out. */
export function buildReport(input: ReportInput, options: { quiet?: boolean } = {}): CheckReport {
  const kept = (problems: readonly Problem[]) => (options.quiet === true ? problems.filter((problem) => problem.level !== 'note') : [...problems])
  const outcome = (design: Design): FrameOutcome =>
    input.results.get(design.id) ?? { status: null, ms: 0, problems: [{ level: 'error', kind: 'check', message: 'the server said nothing of it' }] }

  const stories = new Map<string, StoryReport & { checked: (FrameResult & { problems: Problem[] })[] }>()
  const designs: DesignReport[] = []
  for (const design of input.checked) {
    const { status, ms, problems } = outcome(design)
    const story = storyOf(design, input.known)
    if (story === undefined) {
      designs.push({ file: htmlFileOf(design) ?? design.url.replace(/^\/+/, ''), design: design.id, name: design.name, status, ms, problems: sorted(kept(problems)) })
      continue
    }
    let entry = stories.get(story.id)
    if (entry === undefined) {
      entry = { story: addressOf(story), file: story.file, export: story.story, id: story.id, name: story.name, title: story.title, frames: [], problems: [], checked: [] }
      stories.set(story.id, entry)
    }
    const frame: FrameResult = { design: design.id, size: design.size ?? null, theme: design.theme ?? null, status, ms }
    entry.frames.push(frame)
    entry.checked.push({ ...frame, problems: kept(problems) })
  }
  const storyReports = [...stories.values()].map(({ checked, ...story }) => ({ ...story, problems: mergeFrames(checked) }))

  const byFile = new Map<string, Problem[]>()
  for (const { file, message } of input.fileProblems) {
    const problems = byFile.get(file) ?? []
    if (!problems.some((problem) => problem.kind === 'file' && problem.message === message)) problems.push({ level: 'error', kind: 'file', message })
    byFile.set(file, problems)
  }
  const files = [...byFile].map(([file, problems]) => ({ file, problems }))

  const checked = [...storyReports, ...designs]
  return {
    version: input.version,
    root: input.root,
    server: input.server,
    browser: input.browser,
    summary: {
      stories: storyReports.length,
      designs: designs.length,
      frames: storyReports.reduce((sum, story) => sum + story.frames.length, 0),
      failing: checked.filter((each) => failing(each.problems)).length,
      noted: checked.filter((each) => each.problems.length > 0 && !failing(each.problems)).length,
      files: files.length,
    },
    stories: storyReports,
    designs,
    files,
  }
}

/**
 * A story's problems, from its frames': the same problem (everything equal but where, and how many
 * times) once, with every frame it was found in, and the most times one frame had it. In the report's
 * order: by level, then kind.
 */
export function mergeFrames(frames: readonly (FrameResult & { problems: readonly Problem[] })[]): Found[] {
  const merged = new Map<string, Found>()
  for (const frame of frames) {
    const at: Where = { size: frame.size, theme: frame.theme }
    for (const problem of frame.problems) {
      const { count: times, ...rest } = problem as Problem & { count?: number }
      const key = stableKey(rest)
      const found = merged.get(key) as (Found & { count?: number }) | undefined
      if (found === undefined) {
        merged.set(key, { ...problem, at: [at] })
        continue
      }
      if (!found.at.some((each) => each.size === at.size && each.theme === at.theme)) found.at.push(at)
      if (times !== undefined && times > (found.count ?? 1)) found.count = times
    }
  }
  return sorted([...merged.values()])
}

/**
 * Where a story's problem was found, of all the frames checked: '' in every one; its sizes
 * ('mobile, tablet') when it's in every theme there; its themes ('dark') when it's at every size;
 * 'mobile, tablet · dark' for some sizes in some themes; else each frame ('mobile · dark, desktop · light').
 */
export function whereText(all: readonly Where[], at: readonly Where[]): string {
  const has = (frames: readonly Where[], frame: Where) => frames.some((each) => each.size === frame.size && each.theme === frame.theme)
  const found = all.filter((frame) => has(at, frame)).filter((frame, index, frames) => frames.findIndex((each) => each.size === frame.size && each.theme === frame.theme) === index)
  if (all.every((frame) => has(found, frame))) return ''
  const sizes = unique(all.map((frame) => frame.size))
  const themes = unique(all.map((frame) => frame.theme))
  const foundSizes = sizes.filter((size) => found.some((frame) => frame.size === size))
  const foundThemes = themes.filter((theme) => found.some((frame) => frame.theme === theme))
  const grid = found.length === foundSizes.length * foundThemes.length
  const names = (items: readonly (string | null)[]) => items.filter((item): item is string => item !== null).join(', ')
  if (grid && foundThemes.length === themes.length) return names(foundSizes)
  if (grid && foundSizes.length === sizes.length) return names(foundThemes)
  if (grid) return [names(foundSizes), names(foundThemes)].filter((part) => part !== '').join(' · ')
  return found.map((frame) => [frame.size, frame.theme].filter((part) => part !== null).join(' · ')).join(', ')
}

/** Where a module's problem is: its file, and its line and column when it says them, like src/Typo.svelte:6:1. */
export function placeOf(problem: { file: string; line?: number | undefined; column?: number | undefined }): string {
  return [problem.file, problem.line, problem.line === undefined ? undefined : problem.column].filter((part) => part !== undefined).join(':')
}

/** A problem in words, as htmlboard puts them. A kind this doesn't know says its message, or its fields. */
export function describeProblem(problem: Problem): string {
  const times = 'count' in problem && problem.count !== undefined && problem.count > 1 ? ` (${problem.count} times)` : ''
  const others = (n: number | undefined) => (n !== undefined && n > 1 ? ` and ${n - 1} more` : '')
  const source = (file: string | undefined) => (file === undefined ? '' : ` (in ${file})`)
  switch (problem.kind) {
    case 'file':
      return problem.message
    case 'blank':
      return 'the page shows nothing'
    case 'timeout':
      if (problem.while === 'playing') return `play didn't finish in ${problem.seconds} s, checked as it was`
      return `still ${problem.while ?? 'loading'} after ${problem.seconds} s, checked as it was`
    case 'check':
      return `couldn't check it: ${problem.message}`
    case 'module':
      return `didn't load: ${placeOf(problem)}: ${problem.message}`
    case 'story': {
      const what = problem.while === 'loading' ? "didn't load" : problem.while === 'rendering' ? 'threw while rendering' : 'play failed'
      return withSource(`${what}: ${problem.message}`, source(problem.source))
    }
    case 'script':
      return withSource(problem.message, `${source(problem.source)}${times}`)
    case 'console':
      return withSource(`console.error: ${problem.message}`, times)
    case 'element':
      return `<${problem.tag}> isn't defined: nothing registered it with customElements.define`
    case 'missing':
      return `missing file: ${problem.path} (${problem.type})${times}`
    case 'icon':
      return `missing icon: ${problem.path === undefined ? `#${problem.id}, in the page` : `${problem.path}#${problem.id}`} (<use>)${times}`
    case 'load':
      return `couldn't load ${problem.url} (${problem.type}): ${problem.failure}${times}`
    case 'font':
      return `font "${problem.family}" didn't load`
    case 'beyond': {
      const elements = problem.elements.map((element) => `${element.selector} reaches ${element.right}`).join(', ')
      return `cut at the right edge (the frame is ${problem.frame} px wide): ${elements}${problem.more ? `, and ${problem.more} more` : ''}`
    }
    case 'cut':
      if (problem.more) return `and ${boxes(problem.more)} cut text off`
      return `text cut off by ${problem.selector} (overflow: ${problem.overflow}): "${problem.text}"${others(problem.count)}`
    case 'spill':
      if (problem.more) return `and ${boxes(problem.more)} with text spilling out`
      return `text spills out of ${problem.selector}: "${problem.text}"${others(problem.count)}`
    case 'below':
      return `content goes on below the frame, down to ${problem.bottom} px (the frame is ${problem.frame} px tall)`
    case 'contrast':
      if (problem.more) return `and ${count(problem.more, 'more pair')} of colors with low contrast`
      if (problem.unmeasured) return `contrast not measured over an image: ${problem.selector} "${problem.text}"${others(problem.count)}`
      return `contrast ${problem.ratio}:1, needs ${problem.needs} (${problem.color} on ${problem.background}): ${problem.selector} "${problem.text}"${others(problem.count)}`
    default: {
      const { level: _level, kind, ...fields } = problem as { level: string; kind: string; message?: unknown }
      return typeof fields.message === 'string' ? fields.message : `${kind}: ${JSON.stringify(fields)}`
    }
  }
}

/**
 * The report as text: a line on what was checked and what was found, then each story, HTML design
 * and file with problems, followed by its problems, a level padded to 6 columns first. Those that
 * fail the check come first and those with notes alone after, so the first lines say what to fix.
 */
export function formatCheck(report: CheckReport): string {
  const lines = [wrap(headline(report)).replaceAll(WHOLE, ' ')]
  const found = [
    ...report.stories.map((story) => {
      const all = story.frames.map(({ size, theme }) => ({ size, theme }))
      return { name: story.story, problems: story.problems, lines: story.problems.map((problem) => problemLine(problem, whereText(all, problem.at))) }
    }),
    ...report.designs.map((design) => ({ name: design.file, problems: design.problems, lines: design.problems.map((problem) => problemLine(problem, '')) })),
    ...report.files.map((file) => ({ name: file.file, problems: file.problems, lines: file.problems.map((problem) => problemLine(problem, '')) })),
  ].filter((each) => each.problems.length > 0)
  for (const each of [...found.filter((one) => failing(one.problems)), ...found.filter((one) => !failing(one.problems))]) lines.push('', each.name, ...each.lines)
  return lines.join('\n')
}

/** 1 when a problem isn't a note, the files' problems included; 0 otherwise. */
export function exitCodeOf(report: CheckReport): 0 | 1 {
  const all = [...report.stories, ...report.designs, ...report.files]
  return all.some((each) => failing(each.problems)) ? 1 : 0
}

/** "Checked 6 stories (24 frames: mobile, desktop · light, dark) and 1 HTML design, in headless Chrome 142, on …: 3 stories with problems." */
function headline(report: CheckReport): string {
  const frames = report.stories.flatMap((story) => story.frames)
  const shown = [unique(frames.map((frame) => frame.size)), unique(frames.map((frame) => frame.theme))]
    .map((names) => names.filter((name): name is string => name !== null).join(', '))
    .filter((names) => names !== '')
    .join(' · ')
  const checked = [
    ...(report.stories.length > 0 || report.designs.length === 0 ? [`${count(report.stories.length, 'story', 'stories')}${frames.length === 0 ? '' : ` (${count(frames.length, 'frame')}${shown === '' ? '' : `: ${shown}`})`}`] : []),
    ...(report.designs.length > 0 ? [count(report.designs.length, 'HTML design')] : []),
  ]
  const browser = report.browser === null ? '' : `, in headless ${report.browser.replaceAll(' ', WHOLE)}`
  const server = report.server.own ? 'on a Melzin started for the check' : `on the Melzin at ${report.server.url}`

  const failingStories = report.stories.filter((story) => failing(story.problems)).length
  const failingDesigns = report.designs.filter((design) => failing(design.problems)).length
  const problems = [
    ...(failingStories > 0 ? [count(failingStories, 'story', 'stories')] : []),
    ...(failingDesigns > 0 ? [count(failingDesigns, 'HTML design')] : []),
    ...(report.files.length > 0 ? [count(report.files.length, 'file')] : []),
  ]
  const found = problems.length === 0 ? 'no problems found' : `${list(problems)} with problems`
  const noted = report.summary.noted > 0 ? `, ${report.summary.noted} with notes` : ''
  return `Checked ${list(checked)}${browser}, ${server}: ${found}${noted}.`
}

/** '  error  [dark] console.error: …', its message's other lines under it. */
function problemLine(problem: Problem, where: string): string {
  const [first = '', ...rest] = describeProblem(problem).split('\n')
  return [`  ${problem.level.padEnd(6)} ${where === '' ? '' : `[${where}] `}${first}`, ...rest.map((line) => `${INDENT}${line}`)].join('\n')
}

/** A message and what follows it, which goes on its first line: '(in src/List.svelte)'. */
function withSource(message: string, after: string): string {
  if (after === '') return message
  const [first = '', ...rest] = message.split('\n')
  return [`${first}${after}`, ...rest].join('\n')
}

function failing(problems: readonly { level: string }[]): boolean {
  return problems.some((problem) => problem.level !== 'note')
}

function sorted<T extends { level: string; kind: string }>(problems: T[]): T[] {
  return problems.map((problem, index) => ({ problem, index })).sort((a, b) => problemOrder(a.problem) - problemOrder(b.problem) || a.index - b.index).map(({ problem }) => problem)
}

function unique<T>(items: readonly T[]): T[] {
  return [...new Set(items)]
}

function boxes(n: number): string {
  return `${n} more ${n === 1 ? 'box' : 'boxes'}`
}

/** A value as JSON with its objects' keys in order: the same for equal values, whatever order their fields came in. */
function stableKey(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item !== null && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item,
  )
}

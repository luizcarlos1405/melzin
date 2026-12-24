// What `melzin check` found, as a report: each story with its frames and its problems, the same
// problem in several frames once, saying where; then the HTML designs, and the files Melzin couldn't
// read or that break the isolation rules. formatCheck puts it in a few lines of text, as htmlboard's
// check does, listing only what has problems; --json prints it as it is. Pure.

import { listed } from '../analyzer/rules/text.ts'
import { problemOrder, type Level, type Problem } from '../canvas/core/checks.ts'
import type { Design } from '../canvas/core/types.ts'
import type { RulesJson } from '../rules/types.ts'
import { addressOf, htmlFileOf, storyOf, type Known } from './addresses.ts'
import { isLimit, limitText, WHAT_LIMITS_ARE, type LimitProblem } from './limits-text.ts'
import { explainedByRule, fileHeading, ruleFiles, type Importer } from './rules-report.ts'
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

/** A problem of a story, with the frames it was found in: a limit's with the most it holds in each. */
export type Found = Problem & { at: (Where & { holds?: number })[] }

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
  /** For a file that breaks the isolation rules and isn't a view: the views checked that import it, the nearest first. */
  importedBy?: Importer[]
  problems: Problem[]
}

/** What --changed or --staged found: since which ref, how many files changed, and one that touches every design, if one did. */
export interface ChangedReport {
  since: string
  /** With --staged: the files changed are those staged, since HEAD. */
  staged?: true
  /** The files changed since then, deleted and untracked ones included; with --staged, those staged. */
  files: number
  /** A file that every design loads, or that says how they build, and why: then everything named was checked. */
  all?: { file: string; why: string }
}

export interface CheckReport {
  version: string
  root: string
  /** null when there was no need for one: nothing changed since --changed's ref, or nothing is staged. */
  server: { url: string; own: boolean } | null
  /** The browser the pages loaded in; null when there were none to load. */
  browser: string | null
  /** With --changed or --staged: what changed, which narrowed what was checked to what that touches. */
  changed?: ChangedReport
  /** Why the isolation rules couldn't be checked in the stories' views, like "Melzin itself failed: …"; without it, they were. */
  rulesError?: string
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
  server: { url: string; own: boolean } | null
  browser: string | null
  changed?: ChangedReport
  known: Known
  /** The designs checked, in the board's order. */
  checked: readonly Design[]
  /** What the server found, by design id. */
  results: ReadonlyMap<string, FrameOutcome>
  /** What's wrong in the story files checked, and in the preview file. */
  fileProblems: readonly { file: string; message: string }[]
  /** What breaks the isolation rules, in every view, or why that can't be had. */
  rules: RulesJson | { error: string }
}

/** The continuation of a problem's line: under its text, past the level. */
const INDENT = ' '.repeat(9)
/** The most places in a file that a line lists. */
const MOST_PLACES = 8
/** The most limits with one cause that a line lists. */
const MOST_LIMITS = 5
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
  const files: FileReport[] = [
    ...[...byFile].map(([file, problems]) => ({ file, problems })),
    ...('error' in input.rules ? [] : ruleFiles(input.rules, new Set(storyReports.map((story) => story.story)))),
  ]

  const checked = [...storyReports, ...designs]
  return {
    version: input.version,
    root: input.root,
    server: input.server,
    browser: input.browser,
    ...(input.changed === undefined ? {} : { changed: input.changed }),
    ...('error' in input.rules && storyReports.length > 0 ? { rulesError: input.rules.error } : {}),
    summary: {
      stories: storyReports.length,
      designs: designs.length,
      frames: storyReports.reduce((sum, story) => sum + story.frames.length, 0),
      failing: checked.filter((each) => failing(each.problems)).length,
      noted: checked.filter((each) => onlyNotes(each.problems)).length,
      files: files.length,
    },
    stories: storyReports,
    designs,
    files,
  }
}

/**
 * A story's problems, from its frames': the same problem (everything equal but where, and how many
 * times) once, with every frame it was found in, and the most times one frame had it. A limit is the same
 * one when the same change goes past it, and is said as it is in the frame that holds the least. In the
 * report's order: by level, then kind.
 */
export function mergeFrames(frames: readonly (FrameResult & { problems: readonly Problem[] })[]): Found[] {
  const merged = new Map<string, Found>()
  for (const frame of frames) {
    const at: Where = { size: frame.size, theme: frame.theme }
    for (const problem of frame.problems) {
      if (isLimit(problem)) {
        const { args, change, items, value, untried, holds } = problem
        const key = stableKey({ args, change, items, value, untried })
        const found = merged.get(key)
        const places = [...(found?.at ?? []), { ...at, ...(holds === undefined ? {} : { holds }) }]
        const isLeast = found === undefined || (isLimit(found) && (holds ?? 0) < (found.holds ?? 0))
        merged.set(key, { ...(isLeast ? problem : found), at: places })
        continue
      }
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

/**
 * A problem in words, as htmlboard puts them. Where it was found, in a story's frames or in a file, goes
 * before them. A kind this doesn't know says its message, or its fields.
 */
export function describeProblem(problem: Problem): string {
  const times = 'count' in problem && problem.count !== undefined && problem.count > 1 ? ` (${problem.count} times)` : ''
  const others = (n: number | undefined) => (n !== undefined && n > 1 ? ` and ${n - 1} more` : '')
  const source = (file: string | undefined) => (file === undefined ? '' : ` (in ${file})`)
  switch (problem.kind) {
    case 'file':
      return problem.message
    case 'rule':
      return `${problem.message} (${problem.rule})`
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
    case 'limit':
      if (isLimit(problem)) return limitWith(limitText(problem), problem)
      return problem.problem === undefined ? problem.message : `${problem.message}: ${describeProblem(problem.problem)}`
    default: {
      const { level: _level, kind, ...fields } = problem as { level: string; kind: string; message?: unknown }
      return typeof fields.message === 'string' ? fields.message : `${kind}: ${JSON.stringify(fields)}`
    }
  }
}

/** A limit's words, `what` changes and what happens then. What kept it from being tried says so itself. */
function limitWith(what: string, { untried, problem }: LimitProblem): string {
  return `${untried ? "couldn't try what limits says, " : ''}${what}: ${problem.kind === 'check' ? problem.message : describeProblem(problem)}`
}

/**
 * The report as text: a line on what was checked and what was found, and one when the isolation rules
 * couldn't be checked. Then each file, story and HTML design with problems, followed by its problems, a
 * level padded to 6 columns first. Files come first, as a fix there can fix many stories. What has notes
 * alone comes last, so the first lines say what to fix.
 */
export function formatCheck(report: CheckReport): string {
  const sections = [...report.files.map(fileSection), ...report.stories.map((story) => storySection(story, report.files)), ...report.designs.map(designSection)]
  const failed = sections.filter((section) => failing(section.problems))
  const noted = sections.filter((section) => onlyNotes(section.problems))
  return [
    wrap(headline(report)).replaceAll(WHOLE, ' '),
    ...(report.rulesError === undefined ? [] : [wrap(`The isolation rules weren't checked, because ${report.rulesError}`)]),
    ...[...failed, ...noted].map(({ heading, lines }) => [heading, ...lines].join('\n')),
    ...(sections.some(({ problems }) => problems.some(isLimit)) ? [wrap(WHAT_LIMITS_ARE)] : []),
  ].join('\n\n')
}

/** What the text lists of a file, a story or an HTML design: its name, and its problems' lines. */
interface Section {
  heading: string
  problems: readonly Problem[]
  lines: string[]
}

/** A file's problems. What a rule says of several places is one line: "5:23, 6:23 and 7:23: on:click is Svelte 4's. …" */
function fileSection(file: FileReport): Section {
  const lines = [...Map.groupBy(file.problems, describeProblem)].map(([what, same]) => {
    const places = same.flatMap((problem) => (problem.kind === 'rule' ? [`${problem.line}:${problem.column}`] : []))
    return problemLine(same[0]!.level, places.length === 0 ? what : `${listed(places, MOST_PLACES)}: ${what}`)
  })
  return { heading: fileHeading(file), problems: file.problems, lines }
}

/** A story's problems, each with the frames it was found in, unless it's in them all: '[dark] console.error: …' */
function storySection(story: StoryReport, files: readonly FileReport[]): Section {
  const frames = story.frames.map(({ size, theme }) => ({ size, theme }))
  const lines = story.problems.flatMap((problem) => {
    if (isLimit(problem)) return []
    // It's looked for in one theme: the frames in the others needn't have it
    const looked = problem.kind === 'limit' ? frames.filter(({ theme }) => theme === problem.at[0]?.theme) : frames
    const where = whereText(looked, problem.at)
    return [{ level: problem.level, kind: problem.kind, text: `${where === '' ? '' : `[${where}] `}${storyText(problem, files)}` }]
  })
  const all = sorted([...lines, ...limitLines(story.problems.filter(isLimit), frames)])
  return { heading: story.story, problems: story.problems, lines: all.map(({ level, text }) => problemLine(level, text)) }
}

/**
 * A story's limits, a line for all that break it the same way: '[mobile] title over 25 characters (60 at tablet), name
 * over 40 characters: text spills out of …'. They're looked for in one theme, so only its frames count for where.
 */
function limitLines(limits: readonly (Found & LimitProblem)[], all: readonly Where[]): { level: Level; kind: 'limit'; text: string }[] {
  const said = limits.map((limit) => {
    const frames = all.filter(({ theme }) => theme === limit.at[0]?.theme)
    const byMost = Map.groupBy(limit.at, ({ holds }) => holds)
    const others = [...byMost].flatMap(([holds, at]) => (holds === limit.holds ? [] : [`${holds} at ${whereText(frames, at)}`]))
    return { limit, where: whereText(frames, byMost.get(limit.holds)!), text: `${limitText(limit)}${others.length === 0 ? '' : ` (${list(others)})`}` }
  })
  const alike = Map.groupBy(said, ({ limit, where }) => JSON.stringify([limit.level, where, limit.untried === true, causeOf(limit.problem)]))
  return [...alike.values()].map((same) => {
    const { limit, where } = same[0]!
    return { level: limit.level, kind: limit.kind, text: `${where === '' ? '' : `[${where}] `}${limitWith(listed(same.map(({ text }) => text), MOST_LIMITS), limit)}` }
  })
}

/** What breaks, however far: the box, or why it threw. */
function causeOf(problem: Problem): string {
  if (problem.kind === 'beyond') return `beyond ${problem.elements.map(({ selector }) => selector).join()}`
  return problem.kind === 'cut' || problem.kind === 'spill' ? `${problem.kind} ${problem.selector}` : describeProblem(problem)
}

/** A story's problem in words. When a rule says why a module didn't load, in a file listed above, this only points there. */
function storyText(problem: Problem, files: readonly FileReport[]): string {
  if (problem.kind === 'module' && explainedByRule(problem, files)) return `didn't load, because of ${problem.file}:${problem.line} above`
  return describeProblem(problem)
}

function designSection(design: DesignReport): Section {
  return { heading: design.file, problems: design.problems, lines: design.problems.map((problem) => problemLine(problem.level, describeProblem(problem))) }
}

/**
 * 1 when a problem isn't a note, the files' problems included. Else 2 when the isolation rules couldn't
 * be checked, so CI doesn't pass on half a check, and 0 when they were.
 */
export function exitCodeOf(report: CheckReport): 0 | 1 | 2 {
  const all = [...report.stories, ...report.designs, ...report.files]
  if (all.some((each) => failing(each.problems))) return 1
  return report.rulesError === undefined ? 0 : 2
}

/**
 * "Checked 6 stories (24 frames: mobile, desktop · light, dark) and 1 HTML design, in headless Chrome 142, on …: 3 stories with
 * problems." With --changed: "Checked what the 3 files changed since HEAD touch: 2 stories (…", or "Checked everything, as …
 * changed since HEAD and …: 6 stories (…".
 */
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
  const server = report.server === null ? '' : report.server.own ? ', on a Melzin started for the check' : `, on the Melzin at ${report.server.url}`

  const failingStories = report.stories.filter((story) => failing(story.problems)).length
  const failingDesigns = report.designs.filter((design) => failing(design.problems)).length
  const problems = [
    ...(report.files.length > 0 ? [count(report.files.length, 'file')] : []),
    ...(failingStories > 0 ? [count(failingStories, 'story', 'stories')] : []),
    ...(failingDesigns > 0 ? [count(failingDesigns, 'HTML design')] : []),
  ]
  const found = problems.length === 0 ? 'no problems found' : `${list(problems)} with problems`
  const noted = report.summary.noted > 0 ? `, ${report.summary.noted} with notes` : ''
  return `Checked ${scopeOf(report.changed)}${list(checked)}${browser}${server}: ${found}${noted}.`
}

/** What --changed or --staged narrowed the check to, before what was checked: "what the 3 files changed since HEAD touch: ". */
function scopeOf(changed: ChangedReport | undefined): string {
  if (changed === undefined) return ''
  if (changed.all !== undefined) return `everything, as ${changed.all.file} ${changed.staged ? 'is staged' : `changed since ${changed.since}`} and ${changed.all.why}: `
  return `what ${filesChanged(changed)}: `
}

/** "the one file changed since HEAD touches", "the 3 files changed since HEAD touch", "the 3 files staged touch" */
export function filesChanged(changed: Pick<ChangedReport, 'since' | 'files' | 'staged'>): string {
  const which = changed.staged ? 'staged' : `changed since ${changed.since}`
  return changed.files === 1 ? `the one file ${which} touches` : `the ${changed.files} files ${which} touch`
}

/** '  error  console.error: …', the text's other lines under it. */
function problemLine(level: Level, text: string): string {
  const [first = '', ...rest] = text.split('\n')
  return [`  ${level.padEnd(6)} ${first}`, ...rest.map((line) => `${INDENT}${line}`)].join('\n')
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

function onlyNotes(problems: readonly { level: string }[]): boolean {
  return problems.length > 0 && !failing(problems)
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

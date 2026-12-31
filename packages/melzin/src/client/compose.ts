// Turns a story file's exports and the preview file's into one story to render, as Storybook
// composes CSF: args merge shallowly, parameters deeply, and decorators stack from the story's own
// (innermost) to the preview file's (outermost). Mistakes come back as StoryErrors that say what to
// write instead.

import { autoTitle, idBaseOf, isExportStory, storyNameFromExport, toId, type StoryFilters } from '../csf.ts'
import { limitsProblem, type Limits } from '../hostile/limits.ts'
import type { AnyComponent, Args, Decorator, Parameters, PlayFunction, Preview } from '../types.ts'
import type { LabeledDecorator } from './decorate.ts'
import { StoryError } from './errors.ts'

export interface ComposedStory {
  id: string
  /** The story file, from the project's root. */
  file: string
  /** The story's export name. */
  exportName: string
  name: string
  title: string
  component: AnyComponent
  args: Args
  parameters: Parameters
  /** From the innermost to the outermost. */
  decorators: LabeledDecorator[]
  play?: PlayFunction
  /** The preview file's `context`, if it has one. */
  context?: Preview['context']
  /**
   * The frozen clock's instant from `now`: in milliseconds, or as text, which the frame reads in the
   * story's time zone. Undefined keeps the default.
   */
  now?: number | string
  /** The time zone from `timeZone`; undefined is the machine's. */
  timeZone?: string
  /** What the app sends the view at most, by its file's `limits` and by its own. */
  limits: { file: Limits | undefined; own: Limits | undefined }
}

export interface ComposeInput {
  file: string
  exportName: string
  /** The story file's module. */
  stories: Record<string, unknown>
  /** The preview file's module, or an empty object when there's none. */
  preview: Record<string, unknown>
}

type Annotations = Record<string, unknown>

/** Storybook features that change what a story renders, which Melzin doesn't run yet. */
const UNSUPPORTED = ['render', 'loaders', 'beforeEach', 'beforeAll', 'mount'] as const

export function composeStory({ file, exportName, stories, preview }: ComposeInput): ComposedStory {
  const meta = stories.default
  if (!isPlainObject(meta)) {
    throw new StoryError(
      `${file} has no default export. A story file's default export names the component its stories ` +
        "render: export default { component: Poll }. It's a Svelte component imported from its .svelte file.",
    )
  }
  const filters = meta as StoryFilters
  const storyNames = Object.keys(stories).filter((name) => isExportStory(name, filters))
  const listed = storyNames.length > 0 ? `Its stories: ${storyNames.join(', ')}.` : 'It has no stories yet: add a named export, like export const AsDesigned = {}.'
  if (exportName === '') throw new StoryError(`The frame's address names no story (?story=…). ${listed}`)
  if (!Object.hasOwn(stories, exportName) || !isExportStory(exportName, filters)) {
    throw new StoryError(`${file} has no story named ${exportName}. ${listed}`)
  }
  const story = stories[exportName]
  if (typeof story === 'function') {
    throw new StoryError(
      `${exportName} in ${file} is a function, a CSF 2 story. Melzin renders CSF 3 stories, which are objects: ` +
        `export const ${exportName} = { args: { … } }.`,
    )
  }
  if (!isPlainObject(story)) throw new StoryError(`${exportName} in ${file} isn't a story: a story is an object, like { args: { … } }.`)

  const component = meta.component
  if (component === undefined || component === null) {
    throw new StoryError(
      `The default export of ${file} has no component. Name the one its stories render: ` +
        "export default { component: Poll }, with Poll imported from './Poll.svelte'.",
    )
  }
  if (typeof component !== 'function') {
    throw new StoryError(`The component in the default export of ${file} isn't a Svelte component: it's ${describeValue(component)}.`)
  }

  const project = previewAnnotations(preview)
  const levels: [string, Annotations][] = [
    ['the preview file', project],
    [`the default export of ${file}`, meta],
    [`the story ${exportName}`, story],
  ]
  for (const [where, annotations] of levels) {
    for (const key of UNSUPPORTED) {
      if (annotations[key] !== undefined) {
        throw new StoryError(`${capitalize(where)} sets ${key}, which Melzin doesn't support yet. Melzin renders the component with the story's args.`)
      }
    }
  }

  const args = { ...argsOf(project, 'the preview file'), ...argsOf(meta, `the default export of ${file}`), ...argsOf(story, `the story ${exportName}`) }
  const parameters = mergeParameters(project.parameters, meta.parameters, story.parameters)
  const decorators = [
    ...decoratorsOf(story, `the story ${exportName}`),
    ...decoratorsOf(meta, `the default export of ${file}`),
    ...decoratorsOf(project, 'the preview file'),
  ]
  const play = story.play ?? meta.play
  if (play !== undefined && typeof play !== 'function') {
    throw new StoryError(`play in ${story.play === undefined ? `the default export of ${file}` : `the story ${exportName}`} isn't a function.`)
  }
  const context = project.context as Preview['context']
  const title = typeof meta.title === 'string' && meta.title.trim() !== '' ? meta.title : autoTitle(file)
  const idBase = idBaseOf(file, typeof meta.id === 'string' && meta.id.trim() !== '' ? meta.id : undefined, title)
  const composed: ComposedStory = {
    id: toId(idBase, exportName),
    file,
    exportName,
    name: typeof story.name === 'string' && story.name.trim() !== '' ? story.name : storyNameFromExport(exportName),
    title,
    component: component as AnyComponent,
    args,
    parameters,
    decorators,
    limits: { file: limitsOf(meta, `the default export of ${file}`), own: limitsOf(story, `the story ${exportName}`) },
  }
  if (play !== undefined) composed.play = play as PlayFunction
  if (context !== undefined) composed.context = context
  const now = clockOf(levels)
  if (now !== undefined) composed.now = now
  const timeZone = timeZoneOf(levels)
  if (timeZone !== undefined) composed.timeZone = timeZone
  return composed
}

/**
 * What the preview file sets for every story. Like Storybook, it can be a default export
 * (`export default { decorators }`) or named exports (`export const decorators = …`).
 */
export function previewAnnotations(module: Record<string, unknown>): Annotations {
  const { default: fromDefault, ...named } = module
  return { ...named, ...(isPlainObject(fromDefault) ? fromDefault : {}) }
}

function argsOf(annotations: Annotations, where: string): Args {
  const args = annotations.args
  if (args === undefined) return {}
  if (!isPlainObject(args)) throw new StoryError(`args in ${where} isn't an object of props.`)
  return args
}

function limitsOf({ limits }: Annotations, where: string): Limits | undefined {
  const problem = limitsProblem(limits)
  if (problem !== undefined) throw new StoryError(`limits in ${where} ${problem}.`)
  return limits as Limits | undefined
}

function decoratorsOf(annotations: Annotations, where: string): LabeledDecorator[] {
  const value = annotations.decorators
  if (value === undefined) return []
  const list = Array.isArray(value) ? value : [value]
  return list.map((decorator, index) => {
    const label = `${where}'s decorator ${index + 1}`
    if (typeof decorator !== 'function') {
      throw new StoryError(`${capitalize(label)} isn't a function. A decorator is (story, context) => YourWrapper.`)
    }
    return { decorator: decorator as Decorator, label }
  })
}

/**
 * Storybook's merge for parameters: objects merge key by key at every depth, and anything else
 * (arrays included) replaces what came before. Undefined values are skipped.
 */
export function mergeParameters(...sources: unknown[]): Parameters {
  const merged: Record<string, unknown> = {}
  for (const source of sources) {
    if (!isPlainObject(source)) continue
    for (const [key, value] of Object.entries(source)) {
      if (value === undefined) continue
      const previous = merged[key]
      merged[key] = isPlainObject(value) && isPlainObject(previous) ? mergeParameters(previous, value) : isPlainObject(value) ? mergeParameters(value) : value
    }
  }
  return merged
}

/**
 * The frozen clock's instant: the story's `now`, else its file's, else the preview file's. Melzin's
 * settings are at the top of a story, so `parameters.melzin.now` says where it went.
 */
function clockOf(levels: readonly [string, Annotations][]): number | string | undefined {
  for (const [where, annotations] of levels) {
    const melzin = isPlainObject(annotations.parameters) ? annotations.parameters.melzin : undefined
    if (isPlainObject(melzin) && melzin.now !== undefined) {
      const value = typeof melzin.now === 'string' ? JSON.stringify(melzin.now).replaceAll('"', "'") : '…'
      throw new StoryError(`${capitalize(where)} sets parameters.melzin.now, which is now at the top, next to args: now: ${value}.`)
    }
  }
  for (const [where, annotations] of [...levels].reverse()) {
    const now = annotations.now
    if (now === undefined) continue
    const time = now instanceof Date ? now.getTime() : typeof now === 'number' ? now : typeof now === 'string' ? Date.parse(now) : Number.NaN
    if (!Number.isFinite(time)) {
      throw new StoryError(`now in ${where} isn't a date: it's ${describeValue(now)}. Use a Date, an ISO string like '2026-03-01T09:00:00Z', or milliseconds.`)
    }
    return typeof now === 'string' ? now : time
  }
  return undefined
}

/** The time zone the frame's local time is in: the story's `timeZone`, else its file's, else the preview file's. */
function timeZoneOf(levels: readonly [string, Annotations][]): string | undefined {
  for (const [where, annotations] of [...levels].reverse()) {
    const timeZone = annotations.timeZone
    if (timeZone === undefined) continue
    if (typeof timeZone !== 'string' || !isTimeZone(timeZone)) {
      throw new StoryError(`timeZone in ${where} isn't a time zone this browser knows: it's ${describeValue(timeZone)}. Use an IANA name like 'America/Sao_Paulo', or 'UTC'.`)
    }
    return timeZone
  }
  return undefined
}

function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name })
    return true
  } catch {
    return false
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function describeValue(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value)
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'an array'
  if (value instanceof Date) return 'an invalid Date'
  return typeof value === 'object' ? 'an object' : `${typeof value} ${String(value)}`
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

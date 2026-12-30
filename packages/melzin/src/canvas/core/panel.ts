// The panel at the canvas's right, for the design selected (#9): the args of its story, which an edit
// changes in every frame of the story, and what happened in its frame, the callbacks its view called
// and the links, forms and pages it would have gone to, which a frame logs rather than follows.
//
// A frame says what happens in it on `window.__melzin`: its events so far, and a `melzin:event` on its
// window for each new one; and its story's args, with `__melzin.args()`. The shell reads them, and the
// core keeps them: a log for each design, which goes on as its page loads again, and the args each
// frame said last. The edits are by story (a design's ref, as Melzin's commands name it): the shell
// writes them on every frame of the story, which takes them as it renders and as they change (its
// <iframe>'s `data-args`, and `data-without` for those left out). They're the tab's: kept in its
// session, so the canvas and the page a design opens on by itself (opened.ts) both have them, and
// dropped as the tab reloads.
//
// A frame also says what its view takes, for each arg to have a control of its own (args.ts), and what to
// try the view with, which it may not hold: long texts, no items. The canvas knows nothing of either but
// a name and the edits that do it.
//
// A page can say anything: what it says is read as data (eventSaid, argsSaid), and what isn't left out.

import type { ListKey } from './another.ts'
import type { Known } from './args.ts'
import { editOver, type Json } from './json.ts'
import { canStart, type ArgField, type ArgFields } from './shapes.ts'
import type { Design } from './types.ts'

/** The most entries a design's log keeps: the last ones, as a frame keeps its last 500 events. */
export const LOG_SIZE = 500
/** px: a window at least this wide shows the panel at first, beside the list and the canvas. */
export const PANEL_WIDE = 1200
/** The longest text of an event kept, in characters: a page could say a lot. */
const MOST_TEXT = 2000
/** The most fields of a form kept. */
const MOST_FIELDS = 50
/** The most args of a story kept. */
const MOST_ARGS = 200
/** The most there is to try a story with, and the longest name of one, in characters. */
const MOST_TRIES = 20
const MOST_LABEL = 40

/** What every event a frame logs says, besides what happened. The frame's side is frame-state.ts. */
interface Logged {
  /** Its place in the frame's log, from 1: a window that loads again starts again. */
  seq: number
  /** When it happened, in milliseconds since 1970, by the real clock. */
  time: number
  /** The story's play did it, rather than someone using the design. */
  play: boolean
}

/** What happened in a frame, as it says: a callback called, a link, a form or a page not followed, an error, a render after a save. */
export type FrameEvent = Logged &
  (
    | { type: 'call'; prop: string; shown: string }
    | { type: 'link'; url: string; label: string; target?: string }
    | { type: 'form'; url: string; method: 'GET' | 'POST'; fields: [string, string][]; target?: string }
    | { type: 'navigation'; url: string; target?: string }
    | { type: 'error'; message: string }
    /** `edit`: an edit rendered the story again, after one its view couldn't show, rather than a save. */
    | { type: 'render'; edit?: true }
  )

/** An entry of a design's log: what its frame said, or that its page loaded again, at `time`. Each has its number, `n`. */
export type LogEntry = { n: number } & (FrameEvent | { type: 'loaded'; time: number })

/** What happened in a design's frame, as the canvas keeps it. */
export interface FrameLog {
  /** Oldest first: the last LOG_SIZE. */
  entries: readonly LogEntry[]
  /** The number the next entry takes: each has its own, for the panel to tell them apart. */
  next: number
  /** The last event heard from the frame's window, by its `seq`: one heard again is left out. */
  seq: number
}

export const NO_LOG: FrameLog = { entries: [], next: 1, seq: 0 }

/** One of a story's args, as its frame says it: its value as JSON, or why JSON can't hold it. */
export interface StoryArg {
  name: string
  /** Its value as JSON, as the frame writes it: a Date as an object with its instant (json.ts). */
  json?: string
  /** What it is, when JSON can't hold it, so it can't be edited: `a function`, `holds a function at [1].icon`. */
  fixed?: string
  /** Only an edit sets it: the story doesn't. */
  added?: true
}

/** Args by their names, as edits set them: undefined for one left out. */
export type EditedArgs = Readonly<Record<string, unknown>>

/** The edits to a story's args. */
export interface StoryEdits {
  args: EditedArgs
  /** The name of what the story is tried with, when the edits started from that: others may have gone over it. */
  tried?: string
}

/** The edits to the stories' args: each story's, by its ref. */
export type Edits = ReadonlyMap<string, StoryEdits>

export const NO_EDITS: StoryEdits = { args: {} }

/** Something to try a story's view with, which it may not hold: its name, as a button says it, and the edits that do it. */
export interface StoryTry {
  label: string
  edits: EditedArgs
}

/** What a design's frame offers its panel, beside the args: what its view takes, null when it can't tell, and what to try it with. */
export interface Offers {
  takes: ArgFields | null
  /** What its view keys its lists by: a new item has its own of it. */
  keys: readonly ListKey[]
  /** Its story's time zone, when it sets one. */
  timeZone?: string | undefined
  tries: readonly StoryTry[]
}

/**
 * A design's log, with what its frame said. `fresh`: all it said since its page loaded, which has
 * just happened (at `time`): it goes after a mark that the page loaded again, when the log has
 * entries from before.
 */
export function logged(log: FrameLog, events: readonly FrameEvent[], fresh: boolean, time: number): FrameLog {
  let entries = log.entries
  let { next, seq } = log
  if (fresh) {
    seq = 0
    const last = entries.at(-1)
    // Loaded again with nothing said since it last did: the mark says when it last did
    if (last?.type === 'loaded') entries = [...entries.slice(0, -1), { ...last, time }]
    else if (last !== undefined) entries = [...entries, { type: 'loaded', time, n: next++ }]
  }
  const heard: LogEntry[] = []
  for (const event of events) {
    if (event.seq <= seq) continue
    seq = event.seq
    heard.push({ ...event, n: next++ })
  }
  if (entries === log.entries && heard.length === 0 && seq === log.seq) return log
  if (heard.length > 0) entries = [...entries, ...heard]
  return { entries: entries.length > LOG_SIZE ? entries.slice(-LOG_SIZE) : entries, next, seq }
}

/** A design's log emptied: what its frame says next goes on from there. */
export function cleared(log: FrameLog): FrameLog {
  return log.entries.length === 0 ? log : { ...log, entries: [] }
}

/**
 * The edits with one of a story's args set to a value, or left out (undefined). `now`: the arg as its frame says it.
 * One that has the value already takes it again when its view has changed it since: the story's edits are others then,
 * though they say the same.
 */
export function withEdit(edits: Edits, ref: string, name: string, value: unknown, now?: StoryArg): Edits {
  const story = edits.get(ref) ?? NO_EDITS
  if (Object.hasOwn(story.args, name) && sameJson(story.args[name], value) && (now === undefined || sameJson(valueOf(now), value))) return edits
  return new Map(edits).set(ref, { ...story, args: { ...story.args, [name]: value } })
}

/**
 * The edits with one made in the panel to one of a story's args. `was`: the args that the panel showed. `now`: those
 * that its frame says as it's made, since the view can have changed some itself.
 */
export function withEditOver(edits: Edits, ref: string, name: string, value: unknown, was: readonly StoryArg[] | null | undefined, now: readonly StoryArg[] | null | undefined): Edits {
  const [before, current] = [was, now].map((args) => args?.find((arg) => arg.name === name))
  const over = value === undefined || before === undefined || current === undefined ? value : editOver(value as Json, valueOf(before), valueOf(current))
  return withEdit(edits, ref, name, over, current)
}

/** The edits with a story's args put back as it sets them: those named, or every one (null). */
export function withoutEdits(edits: Edits, ref: string, names: readonly string[] | null): Edits {
  const story = edits.get(ref)
  if (story === undefined) return edits
  const kept = Object.entries(story.args).filter(([name]) => names !== null && !names.includes(name))
  if (kept.length === Object.keys(story.args).length) return edits
  const next = new Map(edits)
  if (kept.length === 0) next.delete(ref)
  else next.set(ref, { ...story, args: Object.fromEntries(kept) })
  return next
}

/** The edits with one of a story's args left out: without its edit it isn't there when only an edit sets it. */
export function withoutArg(edits: Edits, ref: string, arg: StoryArg): Edits {
  return arg.added === true ? withoutEdits(edits, ref, [arg.name]) : withEdit(edits, ref, arg.name, undefined, arg)
}

/**
 * The edits with a story tried with something its frame offers, which takes the place of all its edits, for its
 * frames to show that and nothing else. Tried with the same again, the story has its args as it sets them.
 */
export function withTry(edits: Edits, ref: string, one: StoryTry): Edits {
  return isTriedWith(edits.get(ref) ?? NO_EDITS, one) ? withoutEdits(edits, ref, null) : new Map(edits).set(ref, { args: one.edits, tried: one.label })
}

/** Whether a story is tried with this still: while one of the args that it changes is edited, whatever to. */
function isTriedWith({ args, tried }: StoryEdits, one: StoryTry): boolean {
  return tried === one.label && Object.keys(one.edits).some((name) => Object.hasOwn(args, name))
}

/**
 * A story's args as its frame will say them once it shows these edits. The panel shows them meanwhile, so
 * the next edit goes over this one: to another member of an object, or a letter further in a text.
 */
export function argsEdited(args: readonly StoryArg[], edits: EditedArgs): StoryArg[] {
  const names = new Set([...args.map(({ name }) => name), ...Object.keys(edits)])
  return [...names].flatMap((name): StoryArg[] => {
    const said = args.find((arg) => arg.name === name)
    if (!Object.hasOwn(edits, name)) return said === undefined ? [] : [said]
    if (edits[name] === undefined) return []
    return [{ name, json: JSON.stringify(edits[name], null, 2), ...(said?.added === true ? { added: true } : {}) }]
  })
}

/** The edits to a story's args as JSON has them, which has no word for one left out: the values set, and the names of those left out. */
export interface EditsJson {
  args: Record<string, unknown>
  without: string[]
  tried?: string
}

function jsonOf({ args, tried }: StoryEdits): EditsJson {
  const names = Object.keys(args)
  return {
    args: Object.fromEntries(names.filter((name) => args[name] !== undefined).map((name) => [name, args[name]])),
    without: names.filter((name) => args[name] === undefined),
    ...(tried === undefined ? {} : { tried }),
  }
}

/** The edits to a story's args as its frames take them: JSON of each kind there is. */
export interface WrittenEdits {
  args?: string
  without?: string
}

/** The edits to a story's args as its frames take them: nothing for a story without any. */
export function editsWritten(story: StoryEdits = NO_EDITS): WrittenEdits {
  const { args, without } = jsonOf(story)
  return { ...(Object.keys(args).length === 0 ? {} : { args: JSON.stringify(args) }), ...(without.length === 0 ? {} : { without: JSON.stringify(without) }) }
}

/** The edits as the tab keeps them, for JSON: each story's by its ref. */
export function editsKept(edits: Edits): Record<string, EditsJson> {
  return Object.fromEntries([...edits].map(([ref, story]) => [ref, jsonOf(story)]))
}

/** The edits the tab kept, as JSON gave them back: each story's that says them; none otherwise. */
export function keptEdits(value: unknown): Edits {
  const edits = new Map<string, StoryEdits>()
  if (!isObject(value)) return edits
  for (const [ref, story] of Object.entries(value)) {
    if (!isObject(story)) continue
    const without: readonly unknown[] = Array.isArray(story.without) ? story.without : []
    const args = { ...(isObject(story.args) ? story.args : {}), ...Object.fromEntries(without.map((name) => [String(name), undefined])) }
    if (Object.keys(args).length > 0) edits.set(ref, { args, ...(typeof story.tried === 'string' ? { tried: story.tried } : {}) })
  }
  return edits
}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)

/** Whether two lists of a story's args say the same. */
export function sameArgs(a: readonly StoryArg[] | null | undefined, b: readonly StoryArg[] | null | undefined): boolean {
  if (a === b) return true
  if (a == null || b == null || a.length !== b.length) return false
  return a.every((arg, index) => {
    const other = b[index]!
    return arg.name === other.name && arg.json === other.json && arg.fixed === other.fixed && arg.added === other.added
  })
}

/** What a frame said happened, if it's an event the canvas knows; null otherwise. */
export function eventSaid(value: unknown): FrameEvent | null {
  if (value === null || typeof value !== 'object') return null
  const said = value as Record<string, unknown>
  const { seq, time } = said
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 1 || typeof time !== 'number' || !Number.isFinite(time)) return null
  const logged: Logged = { seq, time, play: said.play === true }
  const text = (key: string) => {
    const value = said[key]
    return typeof value === 'string' ? cut(value) : null
  }
  const target = text('target')
  const targeted = target === null || target === '' ? {} : { target }
  switch (said.type) {
    case 'call': {
      const prop = text('prop')
      const shown = text('shown')
      return prop === null || shown === null ? null : { ...logged, type: 'call', prop, shown }
    }
    case 'link': {
      const url = text('url')
      return url === null ? null : { ...logged, type: 'link', url, label: text('label') ?? '', ...targeted }
    }
    case 'form': {
      const url = text('url')
      const method = said.method === 'POST' ? 'POST' : said.method === 'GET' ? 'GET' : null
      if (url === null || method === null || !Array.isArray(said.fields)) return null
      const fields = said.fields
        .filter((field): field is [string, string] => Array.isArray(field) && typeof field[0] === 'string' && typeof field[1] === 'string')
        .slice(0, MOST_FIELDS)
        .map(([name, value]): [string, string] => [cut(name), cut(value)])
      return { ...logged, type: 'form', url, method, fields, ...targeted }
    }
    case 'navigation': {
      const url = text('url')
      return url === null ? null : { ...logged, type: 'navigation', url, ...targeted }
    }
    case 'error': {
      const message = text('message')
      return message === null ? null : { ...logged, type: 'error', message }
    }
    case 'render':
      return { ...logged, type: 'render', ...(said.edit === true ? { edit: true as const } : {}) }
    default:
      return null
  }
}

/** What a frame said happened, of a list it gave: the events the canvas knows. */
export function eventsSaid(value: unknown): FrameEvent[] {
  if (!Array.isArray(value)) return []
  return value.map(eventSaid).filter((event) => event !== null)
}

/** A story's args, as a frame said them, if it said a list; null otherwise: a page has none. */
export function argsSaid(value: unknown): StoryArg[] | null {
  if (!Array.isArray(value)) return null
  const args: StoryArg[] = []
  const names = new Set<string>()
  for (const item of value.slice(0, MOST_ARGS)) {
    if (item === null || typeof item !== 'object') continue
    const { name, json, fixed, added } = item as Record<string, unknown>
    if (typeof name !== 'string' || name === '' || names.has(name)) continue
    names.add(name)
    const only = added === true ? { added: true as const } : {}
    if (typeof json === 'string') args.push({ name, json, ...only })
    else if (typeof fixed === 'string') args.push({ name, fixed: cut(fixed), ...only })
  }
  return args
}

/** What there is to try a story with, as its frame says it: each with a name of its own, and edits that JSON can hold. */
export function triesSaid(value: unknown): StoryTry[] {
  if (!Array.isArray(value)) return []
  const tries = new Map<string, StoryTry>()
  for (const item of value.slice(0, MOST_TRIES)) {
    if (!isObject(item) || typeof item.label !== 'string' || !isObject(item.edits)) continue
    const label = cut(item.label.trim(), MOST_LABEL)
    const edits = editsSaid(item.edits)
    if (label !== '' && edits !== null && !tries.has(label)) tries.set(label, { label, edits })
  }
  return [...tries.values()]
}

/** Edits as a page says them, as JSON has their values; null when it can't hold one, and for none. */
function editsSaid(value: Record<string, unknown>): EditedArgs | null {
  const edits = Object.entries(value).slice(0, MOST_ARGS)
  try {
    return edits.length === 0 ? null : Object.fromEntries(edits.map(([name, edit]) => [name, edit === undefined ? undefined : JSON.parse(JSON.stringify(edit))]))
  } catch {
    return null
  }
}

/** What the panel shows (ui/DesignPanel.svelte's props, but its buttons'). */
export interface PanelView {
  /**
   * The design selected, as the panel names it: its story's name (its name without its size and
   * theme), its section, size and theme, and its ref. Null when none is selected.
   */
  design: { name: string; frame: string; ref: string | null } | null
  /** Whether it's in use: clicks and keys go to its page. */
  using: boolean
  args: PanelArgs
  /** What happened in its frame, oldest first. */
  events: PanelEntry[]
  /** How many events: the marks between them left out. */
  count: number
}

export type PanelArgs =
  /** It has none: a page, or a page on another site. */
  | { kind: 'none' }
  /** Its frame hasn't said them yet: they show once its page has loaded. */
  | { kind: 'waiting' }
  /** Its story's args, and whether any is edited. */
  | {
      kind: 'shown'
      list: PanelArg[]
      /** What else their controls go by. */
      known: Known
      /** Its view's callbacks, by their names: what they're called with shows in the events. */
      callbacks: string[]
      /** What there is to try the story with, each by its name, and whether it's tried with it now. */
      tries: { label: string; tried: boolean }[]
      edited: boolean
    }

export interface PanelArg extends StoryArg {
  /** Its value, undefined when it isn't set, or can't be said (`fixed`). */
  value: Json | undefined
  /** What it can be, by its view's types. */
  field: ArgField
  /** An edit sets it, or leaves it out, rather than the story. */
  edited: boolean
}

/** An entry of the log as the panel shows it, with its time as the clock on the wall says it. */
export type PanelEntry = { key: number; time: string } & (
  | { kind: 'call'; prop: string; shown: string; play: boolean }
  | { kind: 'link'; url: string; label: string; target: string | null; play: boolean }
  | { kind: 'form'; method: string; url: string; fields: string; target: string | null; play: boolean }
  | { kind: 'navigation'; url: string; target: string | null; play: boolean }
  | { kind: 'error'; message: string; play: boolean }
  /** A mark between events: the page loaded again, or the story rendered again after a save. */
  | { kind: 'mark'; text: string }
)

/** What the panel shows with no design selected. */
export const NO_PANEL: PanelView = { design: null, using: false, args: { kind: 'none' }, events: [], count: 0 }

/** Whether the panel shows as the canvas opens: as it did last time (`kept`), else in a wide window. */
export function panelShownAtStart(kept: unknown, width: number): boolean {
  return typeof kept === 'boolean' ? kept : width >= PANEL_WIDE
}

/** What the panel shows of a design, from what the canvas knows of it. */
export interface PanelParts {
  design: Design | null
  /** The name of its section. */
  section: string
  using: boolean
  log: FrameLog
  /** What its frame said its args are: null, it has none; undefined, it hasn't said. */
  args: readonly StoryArg[] | null | undefined
  /** What it offers beside them, once it said. */
  offers?: Offers | undefined
  /** The edits to its story's args. */
  edits: StoryEdits
}

/** The panel's view, from what the canvas knows of the design selected. `timeText` says a time (ms since 1970) as the panel shows it. */
export function panelView({ design, section, using, log, args, offers, edits }: PanelParts, timeText: (time: number) => string): PanelView {
  if (design === null) return NO_PANEL
  const frame = [section, design.size, design.theme].filter((part) => part !== undefined && part !== '').join(' · ')
  const events = log.entries.map((entry) => entryOf(entry, timeText))
  return {
    design: { name: storyName(design), frame, ref: design.ref ?? null },
    using,
    args: argsOf(design, args, offers, edits),
    events,
    count: events.filter((entry) => entry.kind !== 'mark').length,
  }
}

function argsOf(design: Design, args: readonly StoryArg[] | null | undefined, offers: Offers | undefined, edits: StoryEdits): PanelArgs {
  // A design no command names has no story to edit
  if (design.ref === undefined || args === null) return { kind: 'none' }
  if (args === undefined) return { kind: 'waiting' }
  const { takes, keys, timeZone, tries }: Offers = offers ?? { takes: null, keys: [], tries: [] }
  const callbacks = callbacksOf(args, takes ?? {})
  const list = placed(args, takes ?? {}, edits.args).filter(({ name }) => !callbacks.includes(name))
  const known = { keys, args: Object.fromEntries(list.flatMap(({ name, value }) => (value === undefined ? [] : [[name, value]]))), timeZone }
  return { kind: 'shown', list, known, callbacks, tries: tries.map((one) => ({ label: one.label, tried: isTriedWith(edits, one) })), edited: Object.keys(edits.args).length > 0 }
}

/** A callback's name. */
const CALLBACK = /^on[A-Za-z]/

/**
 * The view's callbacks, which its frame logs: those that the story sets, and those of its types that the story leaves
 * to the frame. Another function, like one that formats a number, says nothing as it's called.
 */
function callbacksOf(args: readonly StoryArg[], takes: ArgFields): string[] {
  const typed = Object.entries(takes).filter(([name, { shape }]) => shape.is === 'unknown' && !args.some((arg) => arg.name === name && arg.fixed !== 'a function'))
  const set = args.filter(({ fixed }) => fixed === 'a function')
  return [...new Set([...typed.map(([name]) => name), ...set.map(({ name }) => name)])].filter((name) => CALLBACK.test(name))
}

/** The type of what a view's types say nothing of. */
const UNTYPED: ArgField = { shape: { is: 'unknown' } }

/**
 * The args in the order the view's types name them, whatever sets them, so that one stays in its place as
 * it's left out and set again; then the others, as the story sets them. With those that aren't set and can
 * be, and those that an edit leaves out.
 */
function placed(args: readonly StoryArg[], takes: ArgFields, edits: EditedArgs): PanelArg[] {
  const said = new Map(args.map((arg) => [arg.name, arg]))
  const names = new Set([...Object.keys(takes), ...said.keys(), ...Object.keys(edits)])
  return [...names].flatMap((name): PanelArg[] => {
    const field = Object.hasOwn(takes, name) ? takes[name]! : UNTYPED
    const edited = Object.hasOwn(edits, name)
    const arg = said.get(name)
    // One that the story sets to undefined, to show its view without it, isn't set
    if (arg !== undefined && arg.fixed !== 'undefined') return [{ ...arg, value: valueOf(arg), field, edited }]
    return arg !== undefined || edited || canStart(field.shape) ? [{ name, value: undefined, field, edited }] : []
  })
}

function valueOf({ json }: StoryArg): Json | undefined {
  try {
    return json === undefined ? undefined : (JSON.parse(json) as Json)
  } catch {
    return undefined // the page's own JSON
  }
}

function entryOf(entry: LogEntry, timeText: (time: number) => string): PanelEntry {
  const shown = { key: entry.n, time: timeText(entry.time) }
  switch (entry.type) {
    case 'call':
      return { ...shown, kind: 'call', prop: entry.prop, shown: entry.shown, play: entry.play }
    case 'link':
      return { ...shown, kind: 'link', url: entry.url, label: entry.label, target: entry.target ?? null, play: entry.play }
    case 'form':
      return { ...shown, kind: 'form', method: entry.method, url: entry.url, fields: fieldsText(entry.fields), target: entry.target ?? null, play: entry.play }
    case 'navigation':
      return { ...shown, kind: 'navigation', url: entry.url, target: entry.target ?? null, play: entry.play }
    case 'error':
      return { ...shown, kind: 'error', message: entry.message, play: entry.play }
    case 'render':
      return { ...shown, kind: 'mark', text: `Rendered again after ${entry.edit === true ? 'an edit' : 'a save'}` }
    case 'loaded':
      return { ...shown, kind: 'mark', text: 'Loaded again' }
  }
}

/** A form's fields on a line, as they'd be sent: `option: "Ramen", note: ""`. */
function fieldsText(fields: readonly [string, string][]): string {
  return cut(fields.map(([name, value]) => `${name}: ${JSON.stringify(value)}`).join(', '), 300)
}

/** A design's name without its size and theme, which the panel says apart: its story's name. */
function storyName(design: Design): string {
  let name = design.name
  for (const part of [design.theme, design.size]) {
    if (part !== undefined && part !== '' && name.endsWith(` · ${part}`)) name = name.slice(0, -` · ${part}`.length)
  }
  return name
}

function cut(text: string, room = MOST_TEXT): string {
  return text.length > room ? `${text.slice(0, room - 1)}…` : text
}

function sameJson(one: unknown, other: unknown): boolean {
  try {
    return JSON.stringify(one) === JSON.stringify(other)
  } catch {
    return false
  }
}

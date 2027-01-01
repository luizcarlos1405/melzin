// What a frame says about itself on `window.__melzin` and `<html data-melzin-status>`, for whatever
// drives it: the canvas, `melzin check`, a test. The inline script at the top of every frame starts it
// (see determinism.ts), the next ones add its time zone (time-zone.ts) and its event log (frame-log.ts),
// and the frame's runtime fills it in.

import type { ListKey } from './analyzer/each-keys.ts'
import type { Fields } from './analyzer/shape.ts'
import type { Change } from './hostile/change.ts'
import type { StoryOutline } from './hostile/outline.ts'

/** Where a frame is: loading modules, rendering, running `play`, done, or stopped by an error. */
export type FrameStatus = 'loading' | 'rendering' | 'playing' | 'ready' | 'error'

/** What every event in a frame's log says, besides what happened. */
export interface Logged {
  /** Its place in the frame's log, from 1. */
  seq: number
  /** When it happened, in milliseconds since 1970, by the real clock: the frame's own is frozen. */
  time: number
  /** The render it happened in, from 1: a save renders the story again, in place. */
  render: number
  /** Whether `play` was running: the story did it, rather than someone using the design. */
  play: boolean
}

/** A callback the view called: a logger the story didn't set, or the story's own. */
export interface CallEvent extends Logged {
  type: 'call'
  /** The prop without `on`: `vote` for `onvote`. */
  name: string
  prop: string
  /** What the view passed, usually one object: `[{ optionId: 'pizza' }]`. */
  args: unknown[]
  /** The args in one line, as JavaScript would write them, cut short: `{ optionId: "pizza" }`. */
  shown: string
}

/** A link clicked, which the frame logs instead of following. */
export interface LinkEvent extends Logged {
  type: 'link'
  /** Its address, as the view wrote it: `/polls`. */
  url: string
  /** Its text, or what names it. */
  label: string
  /** Where it would have opened, when not in the frame itself: `_blank`. */
  target?: string
}

/** A form sent, which the frame logs instead of sending. */
export interface FormEvent extends Logged {
  type: 'form'
  /** Its address, as the view wrote it; empty for the page's own. */
  url: string
  method: 'GET' | 'POST'
  /** Its fields, as they would be sent, a file by its name. */
  fields: [string, string][]
  target?: string
}

/** A script that would have taken the frame to another page, with `location.href` or `window.open`; the frame stays. */
export interface NavigationEvent extends Logged {
  type: 'navigation'
  /** The address, from the root on this site, whole on another. */
  url: string
  target?: string
}

/** An error, while the story rendered or after it was ready. */
export interface ErrorEvent extends Logged {
  type: 'error'
  message: string
}

/** The story rendered again, in place, after a save. */
export interface RenderEvent extends Logged {
  type: 'render'
  /** An edit to its args did it, after one that its view couldn't show. */
  edit?: true
}

/** What happened in a frame, in its log. */
export type FrameEvent = CallEvent | LinkEvent | FormEvent | NavigationEvent | ErrorEvent | RenderEvent

/** An event to log: the log adds when and where it happened. */
export type NewFrameEvent = FrameEvent extends infer Event ? (Event extends FrameEvent ? Omit<Event, keyof Logged> : never) : never

/** One of the story's args as it is now, as a panel shows and edits it. */
export interface FrameArg {
  name: string
  /** Its value as JSON, two spaces deep, when JSON can hold it, with a Date as an object: { "$date": "2026-02-01T18:30:00.000Z" }. */
  json?: string
  /** What it is when JSON can't hold it, so it can't be edited: `a function`, `a Map`, `holds a function at options[0].icon`. */
  fixed?: string
  /** Whether an edit sets it, rather than the story. */
  edited: boolean
  /** The story doesn't set it at all: without its edit it isn't there. */
  added?: true
}

/** What a story's view takes, as its files say it. */
export interface FrameTakes {
  /** What each prop can be, by its types; left out when they can't be read. */
  props?: Fields | undefined
  /** What the view tells the items of its lists apart by, and the views it uses. */
  keys: readonly ListKey[]
}

/** Something to try the story's view with, which it may not hold: long texts, no items, many. */
export interface FrameTry {
  /** What it is, as a button says it: `Long texts`. */
  label: string
  /** The edits that do it, for `setEdits`. */
  edits: Record<string, unknown>
}

/** The attribute on a frame's <iframe> that edits its story's args, as JSON: the frame reads it as it renders, and as it changes. */
export const ARGS_ATTRIBUTE = 'data-args'
/** The one that leaves some of them out, by their names, as a JSON list: JSON has no word for what isn't there. */
export const WITHOUT_ATTRIBUTE = 'data-without'

/** The event the frame's window gets for each event logged, with the event as its `detail`. */
export const EVENT_NAME = 'melzin:event'

export interface FrameState {
  status: FrameStatus
  /** The story the frame shows, once its file has loaded. */
  story?: { id: string; file: string; story: string; name: string; title: string }
  /** The first error, which the frame shows. */
  error?: string
  /** Where the frame was when that error stopped it: a failed load can't be told from a failed render by `status` alone. */
  failedWhile?: 'loading' | 'rendering' | 'playing'
  /** Every error the story's render saw, including those after it was ready. */
  errors: string[]
  /** What happened in the frame since it loaded, the last 500 events: a save that renders the story again keeps them. */
  events: FrameEvent[]
  /** How many times the story has rendered in this window: 1 at first, one more after each save. */
  render: number
  /** The instant the frozen clock shows, in milliseconds. */
  now: number
  /** The time zone the story sets, as it's written, like `America/Sao_Paulo`. Without it, the machine's. */
  timeZone?: string | undefined
  /** The text Math.random and crypto's random values are seeded from. */
  seed: string
  setClock(now: number): void
  /** Puts the frame in a time zone (time-zone.ts), or back in the machine's. A story's frame has it, a page's doesn't. */
  setTimeZone?(timeZone: string | undefined): void
  reseed(seed: string): void
  /** Logs an event, and sends it to the window as a `melzin:event` (frame-log.ts). */
  record?(event: NewFrameEvent): FrameEvent
  /** The story's args as they are now, for a panel. A story's frame has them, once its file has loaded; a page's doesn't. */
  args?(): FrameArg[]
  /**
   * Edits the story's args, as a panel does: each one named takes its value, JSON as the panel writes it, over what
   * the story sets, and one named with `undefined` is left out. One edited before and not named now goes back to the
   * story's. The frame's `data-args` does the same, and its `data-without` leaves some out.
   */
  setEdits?(edits: Record<string, unknown>): void
  /** What the view takes, for a panel to edit an arg with a control of its own. As `args`, a story's frame has it. */
  takes?(): Promise<FrameTakes>
  /** What to try the view with, as edits to the story's args. As `args`, a story's frame has it. */
  tries?(): Promise<FrameTry[]>
  /**
   * What the story has, as data, for the check that looks for what its view can't hold: null when it has nothing to try it
   * with. `main`: the name of its file's story that shows the view as designed. As `args`, a story's frame has it.
   */
  outline?(main: string): Promise<StoryOutline | null>
  /**
   * Renders the story again with changes to its args, in place, until it renders again. False when they make data that
   * no app has, like two items with one key, so what it shows says nothing of the view. As `args`, a story's frame has it.
   */
  renderWith?(changes: readonly Change[]): Promise<boolean>
  /**
   * Where an element of the page is written, when the renderer can tell: the canvas names the element
   * picked with it. A story's frame has it, a plain HTML page's doesn't yet.
   */
  sourceOf?(element: Element): SourceLocation | null
}

/** A place in a file: its path from the project's root (or whole, outside it), and its line and column, from 1. */
export interface SourceLocation {
  file: string
  line: number
  column: number
}

/** What the server tells the pages open, through Vite, for the frames of these files to load again. */
export const RELOAD_EVENT = 'melzin:reload'
export interface ReloadEvent {
  /** The story files, from the project's root. */
  files: string[]
  /** Only those with this stylesheet in their page, by the id that Vite gives it there. */
  stylesheet?: string
  /** And those that have loaded one of these modules, by their addresses: nothing imports them, so the server can't tell whose they are. */
  modules?: string[]
}

/** An error of Vite's, which it sends to every page open, with what the server adds. */
export interface ViteError {
  err: {
    /** The story files whose frames load the file it's in, from the project's root: undefined when nothing says which file that is. */
    frames?: string[] | undefined
  }
}

/** The attribute on `<html>` that mirrors `status`, for CSS and selectors: `html[data-melzin-status="ready"]`. */
export const STATUS_ATTRIBUTE = 'data-melzin-status'

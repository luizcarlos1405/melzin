// The page a design opens on by itself (#9, ui/Opened.svelte), at `/__melzin/design#<id>`: the
// canvas's Open and Enter go there, in the same tab. It shows the design's page in a window of its
// size, live as any page is, beside the panel for it (panel.ts): its story's args, which an edit
// changes, and what happens in its frame. Its hash names the design as the canvas's links do
// (links.ts), and the edits are the tab's, as on the canvas, so they go back and forth with it.
//
// A design with no height of its own, which grows to fit its page on the canvas, has a window as tall
// as it builds in there (fit.ts): a screen of its size, where its page scrolls, and where what it
// opens goes as it would on that screen.

import { NO_FILTERS } from './filters.ts'
import { buildHeightOf } from './fit.ts'
import { hashOf, linkedDesign } from './links.ts'
import { cleared, logged, NO_LOG, NO_PANEL, panelView, sameArgs, withEdit, withoutEdits, type Edits, type FrameEvent, type FrameLog, type PanelView, type StoryArg } from './panel.ts'
import type { Board, Design } from './types.ts'

export interface OpenedState {
  board: Board
  /** What the address's hash names, decoded, without `#`. */
  name: string
  /** The design it names on the board; null for none. */
  design: Design | null
  /** What happened in its frame (panel.ts). */
  log: FrameLog
  /** Its story's args, as its frame said them last: null, it has none; undefined, it hasn't said. */
  args: readonly StoryArg[] | null | undefined
  /** The tab's edits to the stories' args, by story. */
  edits: Edits
}

export type OpenedEvent =
  /** The board changed: the design may have been renamed, resized or removed. */
  | { type: 'board'; board: Board }
  /** The address names another design. */
  | { type: 'name'; name: string }
  /** What the design's frame said happened: all it said since its page loaded (`fresh`), which has just happened (at `time`), or what it says now. */
  | { type: 'frame-events'; events: readonly FrameEvent[]; fresh: boolean; time: number }
  /** Its story's args, as its frame says them now: null for a page, which has none. */
  | { type: 'args'; args: StoryArg[] | null }
  /** An arg of its story edited in the panel: JSON's value. */
  | { type: 'edit'; name: string; value: unknown }
  /** Its story's args put back as the story sets them: those named, or every one (null). */
  | { type: 'reset-args'; names: readonly string[] | null }
  /** Its log emptied. */
  | { type: 'clear-events' }

/** What the page shows (ui/Opened.svelte's props, but its buttons'), and the tab's title. */
export interface OpenedView {
  /** The design, named as on the canvas, and its window's size. */
  design: { name: string; width: number; height: number } | null
  /** The canvas, on the design. */
  canvas: string
  /** The design's page by itself. */
  page: string | null
  /** Why no design shows. */
  notice: string | null
  panel: PanelView
  title: string
}

/** The page as it opens, on the design its hash names, with the edits the tab kept. */
export function openedState(board: Board, name: string, edits: Edits): OpenedState {
  return { board, name, design: designNamed(board, name), log: NO_LOG, args: undefined, edits }
}

export function openedUpdate(state: OpenedState, event: OpenedEvent): OpenedState {
  switch (event.type) {
    case 'board': {
      const design = designNamed(event.board, state.name)
      const was = state.design
      // Another design: what the frame said was another story's. The same at another address: its page loads again
      if (design === null || was === null || design.id !== was.id) return { ...state, board: event.board, design, log: NO_LOG, args: undefined }
      return { ...state, board: event.board, design, args: design.url === was.url ? state.args : undefined }
    }
    case 'name':
      return event.name === state.name ? state : openedState(state.board, event.name, state.edits)
    case 'frame-events': {
      if (state.design === null) return state
      const log = logged(state.log, event.events, event.fresh, event.time)
      return log === state.log ? state : { ...state, log }
    }
    case 'args':
      return state.design === null || sameArgs(state.args, event.args) ? state : { ...state, args: event.args }
    case 'edit': {
      const ref = state.design?.ref
      const edits = ref === undefined ? state.edits : withEdit(state.edits, ref, event.name, event.value)
      return edits === state.edits ? state : { ...state, edits }
    }
    case 'reset-args': {
      const ref = state.design?.ref
      const edits = ref === undefined ? state.edits : withoutEdits(state.edits, ref, event.names)
      return edits === state.edits ? state : { ...state, edits }
    }
    case 'clear-events': {
      const log = cleared(state.log)
      return log === state.log ? state : { ...state, log }
    }
  }
}

/** What the page shows. `timeText` says a time (ms since 1970) as the panel's log shows it. */
export function openedView(state: OpenedState, timeText: (time: number) => string): OpenedView {
  const { board, design } = state
  const melzin = board.title === '' ? 'Melzin' : `${board.title} · Melzin`
  if (design === null) return { design: null, canvas: '/', page: null, notice: noticeOf(state.name), panel: NO_PANEL, title: melzin }
  const section = board.sections.find((each) => each.id === design.section)?.name ?? ''
  const edits = design.ref === undefined ? {} : (state.edits.get(design.ref) ?? {})
  return {
    design: { name: design.name, width: design.width, height: buildHeightOf(design) },
    canvas: `/${hashOf(design.id)}`,
    page: design.url,
    notice: null,
    panel: panelView({ design, section, using: false, log: state.log, args: state.args, edits }, timeText),
    title: `${design.name} · ${melzin}`,
  }
}

/** The design a hash names on the board, as the canvas's links name them; null for none. */
function designNamed(board: Board, name: string): Design | null {
  const designs = new Map(board.designs.map((design) => [design.id, design]))
  const id = linkedDesign({ designs, order: board.designs.map((design) => design.id), filters: NO_FILTERS }, name)
  return id === null ? null : (designs.get(id) ?? null)
}

function noticeOf(name: string): string {
  return name === '' ? 'The address names no design. Open one from the canvas.' : `The canvas has no design “${name}”. Its story may have been renamed or removed.`
}

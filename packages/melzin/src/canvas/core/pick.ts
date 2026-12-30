// Picking, and what the canvas shows. A click inside the design selected picks the element under
// the pointer, which the canvas outlines with its selector above it, as htmlboard does. The canvas
// tells Melzin's server what it shows (a StateReport), and `melzin state` prints it, so an AI agent
// knows what the person means by "this". Ctrl + C copies a reference to it instead, a line the person
// pastes to an agent, named as the commands name it.
//
// The core decides and the shell reads the page: a click on the design selected, while its page
// shows, asks for the element at a point of that page (`picking`, in the page's px), and the shell
// answers with what it found there (a `picked` event). A pick lasts while its design stays selected.
// It follows its element by its selector: once the page has loaded or built itself again, the shell
// finds the element again and says where it is now, or that it's gone. A story's frame also says
// where the element is written (`source`), and the report and the reference say it too.

import { toCanvas, toScreen } from './camera.ts'
import { optionsOf } from './filters.ts'
import { hiddenOn } from './list.ts'
import type { CanvasState } from './state.ts'
import type { Point, Rect } from './types.ts'

/** The longest path a page can say an element is written in. */
const MOST_PATH = 500

/** An element of a design's page, as the shell found it: named as `melzin inspect` names it. */
export interface PageElement {
  /** The shortest CSS selector that finds it alone in its page. */
  selector: string
  /** A bit of its text. */
  text: string
  /** Its box, in the page's px. */
  box: Rect
  /** Where it's written, when its page says. */
  source?: Source
}

/** Where an element is written, as its page says: a file from the project's root (or whole), and a line and column from 1. */
export interface Source {
  file: string
  line: number
  column: number
}

/** The element picked, in a design's page. */
export interface Picked extends PageElement {
  /** The design's id. */
  id: string
}

/** A click asked for the element at a point of the selected design's page, in the page's px. */
export interface Picking {
  id: string
  point: Point
}

/** What a canvas shows, as it tells the server: the report `melzin state` prints. */
export interface StateReport {
  /** The design selected, with its frame's size now (a page's measured height). */
  selected: { id: string; url: string; name: string; size?: string; theme?: string; width: number; height: number } | null
  /** The element picked in it, and where it's written (`src/Poll.svelte:47:5`) when its page says. */
  element: { selector: string; text: string; source?: string } | null
  /** The search's words, as it looks for them: in lower case, without accents. */
  search: string
  /** The sizes and themes the filters hide, and the sections hidden from the canvas, by id: in the board's order. */
  hidden: { sizes: string[]; themes: string[]; sections: string[] }
}

/** What Escape does, one thing at a time. */
export type EscapeStep = 'help' | 'stop-using' | 'unpick' | 'deselect' | 'search'

/** Whether a design's page shows, live: loaded and drawn a moment, not its picture instead (zoomed out). */
export function showsPage(state: CanvasState, id: string): boolean {
  return state.pages.get(id)?.shown === true && !isPictured(state, id)
}

/** Whether a design is to show as a picture: zoomed out, unless none can be made out of sight, or its story is edited. */
export function isPictured(state: CanvasState, id: string): boolean {
  return state.zoomedOut && !state.failed.has(id) && !isEdited(state, id)
}

/** Whether a design's story is edited: its picture is of the story as it is, so its page shows, zoomed out too. */
export function isEdited({ designs, edits }: CanvasState, id: string): boolean {
  return edits.has(designs.get(id)?.ref ?? '')
}

/**
 * The point of a design's page under a point of the screen, in the page's px; null when its page
 * doesn't show there: off its frame (on its name, say), or while its picture shows.
 */
export function pagePoint(state: CanvasState, id: string, point: Point): Point | null {
  const place = state.layout.designs.get(id)
  if (place === undefined || !showsPage(state, id)) return null
  const at = toCanvas(state.view, point)
  const x = at.x - place.x
  const y = at.y - place.y
  return x < 0 || y < 0 || x > place.width || y > place.height ? null : { x, y }
}

/**
 * The element the shell found in a design's page (null: none there, or it's gone): where a click
 * asked (`picking`), or again by its selector. It counts only for the design selected, when a click
 * asked for it or it's the one picked there; the same element where it was changes nothing.
 */
export function withPicked(state: CanvasState, id: string, element: PageElement | null): CanvasState {
  if (id !== state.selected || (state.picking?.id !== id && state.picked?.id !== id)) return state
  const picked = element === null ? null : { id, selector: element.selector, text: element.text, box: element.box, ...(element.source === undefined ? {} : { source: element.source }) }
  if (state.picking === null && samePicked(picked, state.picked)) return state
  return { ...state, picking: null, picked }
}

/** The pick, and a click's ask, only while their design is selected. */
export function keptPick(state: CanvasState): CanvasState {
  const picked = state.picked !== null && state.picked.id !== state.selected ? null : state.picked
  const picking = state.picking !== null && state.picking.id !== state.selected ? null : state.picking
  return picked === state.picked && picking === state.picking ? state : { ...state, picked, picking }
}

/** The element picked on the screen, with its selector as its name; null while its page doesn't show, or it has no size. */
export function pickedOverlay(state: CanvasState): (Rect & { name: string }) | null {
  const { picked } = state
  if (picked === null || !showsPage(state, picked.id)) return null
  const place = state.layout.designs.get(picked.id)
  const { box } = picked
  if (place === undefined || (box.width <= 0 && box.height <= 0)) return null
  return { ...toScreen(state.view, { x: place.x + box.x, y: place.y + box.y, width: box.width, height: box.height }), name: picked.selector }
}

/** What the canvas shows, for the server to keep: the same state gives the same report. */
export function stateReport(state: CanvasState): StateReport {
  const design = state.selected === null ? undefined : state.designs.get(state.selected)
  const place = design === undefined ? undefined : state.layout.designs.get(design.id)
  const selected =
    design === undefined || place === undefined
      ? null
      : {
          id: design.id,
          url: design.url,
          name: design.name,
          ...(design.size === undefined ? {} : { size: design.size }),
          ...(design.theme === undefined ? {} : { theme: design.theme }),
          width: place.width,
          height: place.height,
        }
  const { picked, board } = state
  const hidden = hiddenOn(state.hidden, board)
  return {
    selected,
    element:
      picked === null || picked.id !== selected?.id
        ? null
        : { selector: picked.selector, text: picked.text, ...(picked.source === undefined ? {} : { source: sourceName(picked.source) }) },
    search: state.query.join(' '),
    hidden: {
      sizes: optionsOf(board, 'sizes').filter((name) => state.filters.sizes.includes(name)),
      themes: optionsOf(board, 'themes').filter((name) => state.filters.themes.includes(name)),
      sections: board.sections.filter((section) => hidden.has(section.id)).map((section) => section.id),
    },
  }
}

/**
 * The reference Ctrl + C copies, for the person to paste to an AI agent: the element picked, else the
 * design selected, named as Melzin's commands name them, on one line that reads in a sentence. Null
 * when nothing is selected.
 *
 *   h1.title "Lunch" in src/Note.stories.ts:Typical at mobile (src/Note.svelte:6:3)
 *   src/Poll.stories.ts:LongQuestion at mobile · dark
 *   design/landing.html
 */
export function referenceOf(state: CanvasState): string | null {
  const design = state.selected === null ? undefined : state.designs.get(state.selected)
  if (design === undefined) return null
  const frame = [design.size, design.theme].filter((name) => name !== undefined).join(' · ')
  // A design from a source that doesn't name it for the commands goes by its name, which has its frame
  const named = design.ref === undefined ? design.name : `${design.ref}${frame === '' ? '' : ` at ${frame}`}`
  const { picked } = state
  if (picked === null || picked.id !== design.id) return oneLine(named)
  const text = picked.text === '' ? '' : ` "${picked.text}"`
  const source = picked.source === undefined ? '' : ` (${sourceName(picked.source)})`
  return oneLine(`${picked.selector}${text} in ${named}${source}`)
}

/**
 * What Escape does: closes the shortcuts, else stops using the design in use, else drops the element
 * picked, else deselects, else clears the search. `help`: the shortcuts show.
 */
export function escapeOf(state: CanvasState, { help }: { help: boolean }): EscapeStep | null {
  if (help) return 'help'
  if (state.using !== null) return 'stop-using'
  if (state.picked !== null) return 'unpick'
  if (state.selected !== null) return 'deselect'
  if (state.search !== '') return 'search'
  return null
}

/** A text on one line, whatever its parts held: a page's text is the page's to say. */
function oneLine(text: string): string {
  return text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
}

/** A place in a file as editors and agents name it: `src/Poll.svelte:47:5`. */
export function sourceName({ file, line, column }: Source): string {
  return `${file}:${line}:${column}`
}

/**
 * What a page says of where an element is written, if it's a place: a file, with nothing that would
 * break the line it's named on, and a line and column from 1. A page can say anything.
 */
export function sourceSaid(value: unknown): Source | null {
  if (value === null || typeof value !== 'object') return null
  const { file, line, column } = value as Record<string, unknown>
  if (typeof file !== 'string' || file === '' || file.length > MOST_PATH || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(file)) return null
  if (typeof line !== 'number' || typeof column !== 'number' || !Number.isInteger(line) || !Number.isInteger(column) || line < 1 || column < 1) return null
  return { file, line, column }
}

function samePicked(a: Picked | null, b: Picked | null): boolean {
  if (a === null || b === null) return a === b
  return (
    a.id === b.id &&
    a.selector === b.selector &&
    a.text === b.text &&
    a.box.x === b.box.x &&
    a.box.y === b.box.y &&
    a.box.width === b.box.width &&
    a.box.height === b.box.height &&
    a.source?.file === b.source?.file &&
    a.source?.line === b.source?.line &&
    a.source?.column === b.source?.column
  )
}

// The list beside the canvas: the board's designs by section, in the order the canvas reads, as the
// size and theme filters and the search keep them, with the filters' menus under the search. A board
// of more than one section can fold one in the list, and hide one from the canvas: its designs leave
// the canvas, their pages unload, and the list shows them faded, so they can be found and shown again.
// While a search runs, sections open to show what it finds, and one folded then stays folded until
// the search ends.

import { filterMenuOf, isShown, type FilterMenu } from './filters.ts'
import { heightOf } from './layout.ts'
import { found } from './search.ts'
import type { CanvasState } from './state.ts'
import type { Board } from './types.ts'

export interface ListItem {
  id: string
  name: string
  /** Its size, like "390 × 844". */
  size: string
  description?: string
  selected: boolean
}

export interface ListSection {
  id: string
  name: string
  description?: string
  /** Hidden from the canvas. */
  hidden: boolean
  /** Folded: only its title shows. */
  folded: boolean
  /** It holds the design selected. */
  selected: boolean
  /** Its designs the filters and the search keep, in the order the canvas reads. */
  items: ListItem[]
}

export interface List {
  /** The board's title, or "Designs". */
  title: string
  /** What was typed in the search. */
  search: string
  /** The first design the search finds, which Enter goes to (see firstFound); null when it finds none. */
  first: string | null
  /** The design selected, which the list scrolls to when it's selected; null with none. */
  selected: string | null
  /** The size filter's menu and the theme filter's, each when the board has more than one of its kind. */
  filters: FilterMenu[]
  /** Its sections can be folded and hidden: it has more than one. */
  grouped: boolean
  /** The sections with a design the filters and the search keep. */
  sections: ListSection[]
  /** Every section's id, for the buttons that show or hide them all. */
  all: string[]
  /** How many designs are on the canvas: "12", or "5 of 12" when some are left out or not found. */
  count: string
  /** The search finds none of them. */
  noMatch: boolean
  /** What the buttons for every section can do: unfold one, fold one, show one, hide one. */
  can: { unfold: boolean; fold: boolean; show: boolean; hide: boolean }
  /** Why the canvas shows nothing, when every design is in a hidden section; otherwise null. */
  empty: string | null
}

/** The list until the designs come: titled "Designs", with nothing in it or to filter, and no count yet. */
export const LOADING_LIST: List = {
  title: 'Designs',
  search: '',
  first: null,
  selected: null,
  filters: [],
  grouped: false,
  sections: [],
  all: [],
  count: '',
  noMatch: false,
  can: { unfold: false, fold: false, show: false, hide: false },
  empty: null,
}

/** A screen narrower than this, as a phone's, starts with the list put away: the canvas needs the room. */
export const NARROW = 720

/** Whether the list shows when the canvas opens: as it did last time (`kept`, when that's known), else unless the screen is narrow. */
export function listShownAtStart(kept: unknown, width: number): boolean {
  return typeof kept === 'boolean' ? kept : width >= NARROW
}

/** Whether a board's sections can be folded and hidden: it has more than one. */
export function isGrouped(board: Board): boolean {
  return board.sections.length > 1
}

/** The sections hidden from the canvas, as the board has them: none when it has only one. */
export function hiddenOn(hidden: ReadonlySet<string>, board: Board): ReadonlySet<string> {
  return isGrouped(board) ? hidden : NONE
}

/** The sections folded in the list now: while a search runs, the ones folded since it started. */
export function foldedNow(state: CanvasState): ReadonlySet<string> {
  return state.query.length > 0 ? state.searchFolded : state.folded
}

export function listOf(state: CanvasState): List {
  const { board } = state
  const grouped = isGrouped(board)
  const hidden = hiddenOn(state.hidden, board)
  const folded = grouped ? foldedNow(state) : NONE
  const kept = (id: string) => isShown(state.filters, state.designs.get(id)!) && !state.unfound.has(id)
  const bySection = new Map<string, string[]>()
  for (const id of state.order) {
    if (!kept(id)) continue
    const section = state.designs.get(id)!.section
    const ids = bySection.get(section)
    if (ids === undefined) bySection.set(section, [id])
    else ids.push(id)
  }
  const selectedIn = state.selected === null ? undefined : state.designs.get(state.selected)?.section
  const sections: ListSection[] = []
  for (const section of board.sections) {
    const ids = bySection.get(section.id)
    if (ids === undefined) continue
    const items = ids.map((id): ListItem => {
      const design = state.designs.get(id)!
      const height = state.layout.designs.get(id)?.height ?? heightOf(design, state.heights)
      const item: ListItem = { id, name: design.name, size: `${design.width} × ${height}`, selected: id === state.selected }
      if (design.description !== undefined) item.description = design.description
      return item
    })
    const listed: ListSection = { id: section.id, name: section.name, hidden: hidden.has(section.id), folded: folded.has(section.id), selected: section.id === selectedIn, items }
    if (section.description !== undefined) listed.description = section.description
    sections.push(listed)
  }

  const total = board.designs.length
  let shown = 0
  for (const id of state.layout.designs.keys()) if (!state.unfound.has(id)) shown++
  const narrowed = shown < total
  const searching = state.query.length > 0
  const allHidden = grouped && board.sections.every((section) => hidden.has(section.id))
  return {
    title: board.title === '' ? 'Designs' : board.title,
    search: state.search,
    first: firstFound(state),
    selected: state.selected,
    filters: (['sizes', 'themes'] as const).flatMap((kind) => filterMenuOf(board, state.filters, kind) ?? []),
    grouped,
    sections,
    all: board.sections.map((section) => section.id),
    count: narrowed ? `${shown} of ${total}` : String(total),
    noMatch: searching && sections.length === 0,
    can: {
      unfold: grouped && sections.some((section) => section.folded),
      fold: grouped && sections.some((section) => !section.folded),
      show: grouped && board.sections.some((section) => hidden.has(section.id)),
      hide: grouped && !allHidden,
    },
    empty:
      total === 0 || state.layout.designs.size > 0 || hidden.size === 0
        ? null
        : allHidden
          ? 'Every section is hidden.'
          : 'The designs the filters show are all in hidden sections.',
  }
}

/** The first design the search finds: on the canvas, else in a hidden section; null when it finds none. */
export function firstFound(state: CanvasState): string | null {
  let hiddenOne: string | null = null
  for (const id of state.order) {
    if (state.unfound.has(id) || !isShown(state.filters, state.designs.get(id)!)) continue
    if (state.layout.designs.has(id)) return id
    hiddenOne ??= id
  }
  return hiddenOne
}

const NONE: ReadonlySet<string> = new Set()

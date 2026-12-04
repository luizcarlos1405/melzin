// The size and theme filters: they show all of a board's sizes and themes, or only some. The designs
// of a size or a theme they hide aren't on the canvas: their rows close up, and their pages and
// pictures aren't loaded or made. A design without a size or a theme is never hidden by that filter,
// and one size and one theme always stay shown.

import type { Board, Design } from './types.ts'

/** The sizes and themes the filters hide, by name. */
export interface Filters {
  sizes: readonly string[]
  themes: readonly string[]
}

export type FilterKind = keyof Filters

export const NO_FILTERS: Filters = { sizes: [], themes: [] }

/** Whether the filters show a design: they hide neither its size nor its theme. */
export function isShown(filters: Filters, design: Design): boolean {
  return !(design.size !== undefined && filters.sizes.includes(design.size)) && !(design.theme !== undefined && filters.themes.includes(design.theme))
}

/** The sizes or the themes the board's designs have, in order. */
export function optionsOf(board: Board, kind: FilterKind): string[] {
  return kind === 'sizes' ? (board.sizes ?? []).map((size) => size.name) : [...(board.themes ?? [])]
}

/**
 * The filters with a size or a theme shown or hidden; the same filters when it's so already, or
 * when hiding it would hide every one of its kind the board has.
 */
export function toggled(filters: Filters, board: Board, kind: FilterKind, name: string, shown: boolean): Filters {
  const hidden = filters[kind]
  if (shown !== hidden.includes(name)) return filters
  const next = shown ? hidden.filter((other) => other !== name) : [...hidden, name]
  const options = optionsOf(board, kind)
  if (!shown && options.length > 0 && options.every((option) => next.includes(option))) return filters
  return { ...filters, [kind]: next }
}

/** The filters on a board: what would hide every size, or every theme, the board has hides none. */
export function filtersOn(filters: Filters, board: Board): Filters {
  let next = filters
  for (const kind of ['sizes', 'themes'] as const) {
    const options = optionsOf(board, kind)
    if (next[kind].length > 0 && options.length > 0 && options.every((option) => next[kind].includes(option))) next = { ...next, [kind]: [] }
  }
  return next
}

/** The filters with a design's size and theme shown: the same filters when they show them already. */
export function showing(filters: Filters, design: Design): Filters {
  if (isShown(filters, design)) return filters
  const without = (hidden: readonly string[], name: string | undefined) => hidden.filter((other) => other !== name)
  return { sizes: without(filters.sizes, design.size), themes: without(filters.themes, design.theme) }
}

/** Filters kept from before (as JSON gave them back), or none. */
export function keptFilters(value: unknown): Filters {
  if (value === null || typeof value !== 'object') return NO_FILTERS
  const names = (list: unknown) => (Array.isArray(list) ? list.filter((name): name is string => typeof name === 'string') : [])
  const { sizes, themes } = value as Partial<Record<FilterKind, unknown>>
  return { sizes: names(sizes), themes: names(themes) }
}

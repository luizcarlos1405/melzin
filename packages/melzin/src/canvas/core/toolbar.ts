// What the toolbar shows that the core works out: the size and theme filters' menus, and how far the
// pictures made out of sight have got. The toolbar's view (ui/Toolbar.svelte) shows them as they are.

import { optionsOf, type FilterKind, type Filters } from './filters.ts'
import type { Progress } from './pictures.ts'
import type { Board } from './types.ts'

/** A filter's menu: its button's label, and the board's sizes or themes, checked as the filters show them. */
export interface FilterMenu {
  kind: FilterKind
  /** "Sizes", or "Sizes 2/3" while the filters hide some of them. */
  label: string
  /** The filters hide some of them. */
  filtered: boolean
  options: FilterOption[]
}

/** A size or a theme in its filter's menu. */
export interface FilterOption {
  name: string
  /** A size's width × height, in CSS px; null for a theme. */
  note: string | null
  shown: boolean
  /** The last one shown, which stays shown. */
  last: boolean
}

/** A size or a theme shown or hidden in a filter's menu. */
export interface FilterChange {
  kind: FilterKind
  name: string
  shown: boolean
}

const WORDS: Record<FilterKind, string> = { sizes: 'Sizes', themes: 'Themes' }

/** A filter's menu, or null when the board has one or none of its kind, so there's nothing to choose. */
export function filterMenuOf(board: Board, filters: Filters, kind: FilterKind): FilterMenu | null {
  const names = optionsOf(board, kind)
  if (names.length < 2) return null
  const shown = names.filter((name) => !filters[kind].includes(name))
  const options = names.map((name): FilterOption => {
    const size = kind === 'sizes' ? board.sizes?.find((each) => each.name === name) : undefined
    const isShown = shown.includes(name)
    return { name, note: size === undefined ? null : `${size.width} × ${size.height}`, shown: isShown, last: isShown && shown.length === 1 }
  })
  const filtered = shown.length < names.length
  return { kind, label: filtered ? `${WORDS[kind]} ${shown.length}/${names.length}` : WORDS[kind], filtered, options }
}

/** What the toolbar says of the pictures made out of sight while they're made; null when none are left to make. */
export function picturesNote({ done, total }: Progress): string | null {
  return total > 0 && done < total ? `Pictures ${done} of ${total}` : null
}

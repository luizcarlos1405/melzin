// The canvas's keys, as htmlboard has them: what each does, and the design an arrow goes to. The
// arrows step through the designs on the canvas the search finds: ← and → in the order the canvas
// reads them, round from one end to the other; ↑ and ↓ to the row above or below, to the same story's
// design there when it has one, else to the one nearest along the row.

import type { CanvasState } from './state.ts'

export type Direction = 'previous' | 'next' | 'up' | 'down'

export type Command =
  | 'fit-all'
  | 'fit-selected'
  | 'actual-size'
  | 'zoom-in'
  | 'zoom-out'
  | Direction
  /** Opens the design selected on its own, beside its panel (opened.ts). */
  | 'open'
  /** Copies the design selected, else the one under the pointer, as an image. */
  | 'copy'
  /** Copies a reference to the element picked, else to the design selected, for an AI agent (Ctrl + C). */
  | 'copy-reference'
  /** Saves it as an image, in the folder chosen before, or in one to choose. */
  | 'save'
  | 'save-elsewhere'
  | 'reload'
  | 'search'
  | 'list'
  | 'help'
  /** Uses the design selected, so clicks and keys go to its page, or stops using it. */
  | 'use'
  /** Shows or hides the panel for the design selected. */
  | 'panel'
  /** Closes the shortcuts, else stops using the design, else drops the element picked, else deselects, else clears the search. */
  | 'escape'

export interface Key {
  /** The key's value, as KeyboardEvent.key has it: `+`, `F`, `ArrowLeft`… */
  key: string
  /** The key's place on the keyboard, as KeyboardEvent.code has it: `Digit1`, `NumpadAdd`… */
  code: string
  shift: boolean
  /** Ctrl, or ⌘ on a Mac, is held. */
  ctrl: boolean
}

/** What a key does on the canvas, or null for nothing. */
export function commandOf({ key, code, shift, ctrl }: Key): Command | null {
  // With Ctrl or ⌘, only C is the canvas's: the others are the browser's, and Ctrl + Shift + C too
  if (ctrl) return !shift && (key === 'c' || key === 'C') ? 'copy-reference' : null
  if ((shift && code === 'Digit1') || key === 'f' || key === 'F') return 'fit-all'
  if (shift && code === 'Digit2') return 'fit-selected'
  if ((shift && code === 'Digit0') || key === '0') return 'actual-size'
  if (key === '+' || key === '=' || code === 'NumpadAdd') return 'zoom-in'
  if (key === '-' || key === '_' || code === 'NumpadSubtract') return 'zoom-out'
  if (key === 'ArrowLeft') return 'previous'
  if (key === 'ArrowRight') return 'next'
  if (key === 'ArrowUp') return 'up'
  if (key === 'ArrowDown') return 'down'
  if (key === 'Enter') return 'open'
  if (key === 'c' || key === 'C') return 'copy'
  if (key === 's' || key === 'S') return shift ? 'save-elsewhere' : 'save'
  if (key === 'r' || key === 'R') return 'reload'
  if (key === '/') return 'search'
  if (key === '\\' || key === '[' || key === ']') return 'list'
  if (key === '?') return 'help'
  if (key === 'u' || key === 'U') return 'use'
  if (key === 'p' || key === 'P') return 'panel'
  if (key === 'Escape') return 'escape'
  return null
}

/**
 * The design an arrow goes to from the one selected, or null when there's none that way. With none
 * selected, → and ↓ go to the first design, ← and ↑ to the last.
 */
export function steppedTo(state: CanvasState, direction: Direction): string | null {
  const { layout, designs } = state
  const ids = state.order.filter((id) => layout.designs.has(id) && !state.unfound.has(id))
  if (ids.length === 0) return null
  const forward = direction === 'next' || direction === 'down'
  const at = state.selected === null ? -1 : ids.indexOf(state.selected)
  if (at < 0) return forward ? ids[0]! : ids[ids.length - 1]!
  if (direction === 'previous' || direction === 'next') return ids[(at + (forward ? 1 : -1) + ids.length) % ids.length]!

  // The row above or below: the designs whose tops are nearest past this one's
  const from = layout.designs.get(ids[at]!)!
  let top: number | null = null
  for (const id of ids) {
    const { y } = layout.designs.get(id)!
    if (forward ? y > from.y && (top === null || y < top) : y < from.y && (top === null || y > top)) top = y
  }
  if (top === null) return null
  const row = ids.filter((id) => layout.designs.get(id)!.y === top)
  const design = designs.get(ids[at]!)!
  const same = row.find((id) => {
    const other = designs.get(id)!
    return design.column !== undefined && other.column === design.column && other.section === design.section
  })
  if (same !== undefined) return same
  const middle = from.x + from.width / 2
  let nearest = row[0]!
  let distance = Number.POSITIVE_INFINITY
  for (const id of row) {
    const rect = layout.designs.get(id)!
    const away = Math.abs(rect.x + rect.width / 2 - middle)
    if (away < distance) {
      nearest = id
      distance = away
    }
  }
  return nearest
}

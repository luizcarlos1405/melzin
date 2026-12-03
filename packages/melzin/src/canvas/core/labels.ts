// What the canvas draws over the designs in screen px, so it stays sharp at any zoom: each section's
// title, each design's name, and the dot grid behind them.
//
// Above a section's first row go its title, then its designs' names. Zoomed far out, the gap above it
// gets thin: the names give way, and the title shrinks to fit the gap, down to TITLE_MIN px. Further
// out it keeps that size and goes over the top of its own designs, since finding a section matters
// more then than seeing the top of its designs. The names of a later row show while the gap between
// rows has room for them.

import { clamp } from './camera.ts'
import { ROW_GAP, SECTION_GAP, type Layout } from './layout.ts'
import type { Board, Size, View } from './types.ts'

/** Screen px above a design for its name. */
export const NAME_SPACE = 24
/** Screen px a design has to be wide to show its name. */
export const MIN_NAMED = 56
/** Screen px above a section for its title and the names under it. */
export const TITLE_SPACE = 56
/** A section's title, in screen px, when there's room for it. */
export const TITLE_FONT = 20
/** The smallest a title gets, zoomed far out. */
export const TITLE_MIN = 13
/** Screen px from the top of a row up to the top of its names, and to the top of its section's title. */
const NAME_ABOVE = 22
const TITLE_ABOVE = 54

/** A section's title, its top left corner on the screen. `over`: it covers the top of its designs. */
export interface Title {
  id: string
  x: number
  y: number
  font: number
  line: number
  over: boolean
}

/** A design's name, its top left corner on the screen, as wide as its design. */
export interface Name {
  id: string
  x: number
  y: number
  width: number
}

export interface Labels {
  /** The titles that show: of the sections on the canvas that have a name. */
  titles: Title[]
  /** The names that show, on or near the screen. */
  names: Name[]
}

export function labels(board: Board, layout: Layout, view: View, screen: Size): Labels {
  const { x, y, z } = view
  const titles: Title[] = []
  const named = new Set<string>()
  let first = true
  for (const section of board.sections) {
    const place = layout.sections.get(section.id)
    if (place === undefined) continue
    const room = first ? Infinity : SECTION_GAP * z
    first = false
    if (room >= TITLE_SPACE + 2) named.add(section.id)
    if (section.name === '') continue
    const top = Math.round(y + place.y * z)
    const roomy = room >= TITLE_SPACE + 2
    const font = roomy ? TITLE_FONT : Math.round(clamp((room - 6) / 1.2, TITLE_MIN, TITLE_FONT) * 2) / 2
    const line = Math.round(font * 1.2)
    const titleTop = roomy ? top - TITLE_ABOVE : Math.max(top - line - 4, Math.round(top - room + 2))
    titles.push({ id: section.id, x: Math.round(x + place.x * z), y: titleTop, font, line, over: titleTop + line > top })
  }

  const rowsNamed = ROW_GAP * z >= NAME_SPACE + 2
  const names: Name[] = []
  for (const design of board.designs) {
    const place = layout.designs.get(design.id)
    if (place === undefined) continue
    const width = place.width * z
    if (width < MIN_NAMED) continue
    const firstRow = place.y === layout.sections.get(design.section)?.y
    if (!(firstRow ? named.has(design.section) : rowsNamed)) continue
    const left = Math.round(x + place.x * z)
    const top = Math.round(y + place.y * z) - NAME_ABOVE
    if (left > screen.width || left + width < 0 || top > screen.height || top + NAME_SPACE < 0) continue
    names.push({ id: design.id, x: left, y: top, width: Math.round(width) })
  }
  return { titles, names }
}

/** The dot grid: a dot every 32 canvas px, doubled or halved to stay 16 to 64 screen px apart. */
export function gridOf(view: View): { size: number; x: number; y: number } {
  let size = 32 * view.z
  while (size < 16) size *= 2
  while (size >= 64) size /= 2
  return { size, x: view.x, y: view.y }
}

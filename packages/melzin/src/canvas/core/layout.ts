// Where each design goes on the canvas. Sections are bands, top to bottom. Inside one, rows go top to
// bottom with their tops aligned, and each row's designs go left to right in the order of the
// section's columns. A column with no design in a row leaves its place empty there, as wide as the
// row's widest design, so rows of designs of the same width line their columns up.

import type { Board, Design, Rect } from './types.ts'

/** Canvas px between the designs of a row. */
export const FRAME_GAP = 120
/** Canvas px between the rows of a section: room for the names above a row. */
export const ROW_GAP = 160
/** Canvas px between sections: room for a section's title and the names above its first row. */
export const SECTION_GAP = 560
/** How tall a design without a height starts, until its page is measured. */
export const START_HEIGHT = 800

export interface Layout {
  /** Where each design on the canvas goes, by id. */
  designs: ReadonlyMap<string, Rect>
  /** The sections that have designs on the canvas, by id. A section without any takes no room. */
  sections: ReadonlyMap<string, Rect>
  /** The rows that have designs on the canvas, by section, in order. */
  rows: ReadonlyMap<string, readonly RowPlace[]>
}

export interface RowPlace extends Rect {
  /** The row's id, '' for a section without rows. */
  id: string
}

/** A design's height on the canvas: its own, else its page's as measured, else how tall it starts. */
export function heightOf(design: Design, heights: ReadonlyMap<string, number>): number {
  return design.height ?? heights.get(design.id) ?? design.startHeight ?? START_HEIGHT
}

/**
 * Places the designs `shown` keeps (by default all of them). `heights` holds what the pages of the
 * designs without a height measured.
 */
export function layout(board: Board, heights: ReadonlyMap<string, number>, shown: (design: Design) => boolean = () => true): Layout {
  const bySection = new Map<string, Design[]>()
  for (const design of board.designs) {
    if (!shown(design)) continue
    const list = bySection.get(design.section)
    if (list === undefined) bySection.set(design.section, [design])
    else list.push(design)
  }

  const designs = new Map<string, Rect>()
  const sections = new Map<string, Rect>()
  const rows = new Map<string, RowPlace[]>()
  let top = 0
  for (const section of board.sections) {
    const own = bySection.get(section.id)
    if (own === undefined) continue

    // The section's rows in its order, then any its designs name that it doesn't list.
    const order = (section.rows ?? []).map((row) => row.id)
    const byRow = new Map<string, Design[]>(order.map((id) => [id, []]))
    const columns = new Map<string, number>()
    for (const design of own) {
      const row = design.row ?? ''
      const list = byRow.get(row)
      if (list === undefined) byRow.set(row, [design])
      else list.push(design)
      const column = design.column ?? design.id
      if (!columns.has(column)) columns.set(column, columns.size)
    }

    let y = top
    let width = 0
    const placedRows: RowPlace[] = []
    for (const [id, list] of byRow) {
      if (list.length === 0) continue
      const cells = new Map(list.map((design) => [columns.get(design.column ?? design.id)!, design]))
      const empty = Math.max(...list.map((design) => design.width))
      let height = 0
      let x = 0
      let right = 0
      for (let column = 0; column < columns.size; column++) {
        const design = cells.get(column)
        if (design !== undefined) {
          const h = heightOf(design, heights)
          designs.set(design.id, { x, y, width: design.width, height: h })
          height = Math.max(height, h)
          right = x + design.width
        }
        x += (design?.width ?? empty) + FRAME_GAP
      }
      placedRows.push({ id, x: 0, y, width: right, height })
      width = Math.max(width, right)
      y += height + ROW_GAP
    }
    const height = y - ROW_GAP - top
    sections.set(section.id, { x: 0, y: top, width, height })
    rows.set(section.id, placedRows)
    top += height + SECTION_GAP
  }
  return { designs, sections, rows }
}

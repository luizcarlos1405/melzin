// Links to the canvas. The address follows it: `#<id>` names the design selected, and the query says
// which sizes and themes show, as `?sizes=mobile,desktop&themes=dark`, when the filters hide some.
// Opened, or changed by hand, the address takes the canvas there. Its hash names a design by its id,
// a story by its id (its first design the filters show), or an HTML design by its file, from the
// project's folder or the end of its path, with or without `.html`, as htmlboard's links named them.
// The page a design opens on by itself (opened.ts) names it the same way.

import { isShown, optionsOf, type FilterKind, type Filters } from './filters.ts'
import type { CanvasState } from './state.ts'
import type { Board, Design } from './types.ts'

const KINDS: readonly FilterKind[] = ['sizes', 'themes']

/** The design a link's hash names (decoded, without `#`), by id; null when it names none. */
export function linkedDesign(state: Pick<CanvasState, 'designs' | 'order' | 'filters'>, name: string): string | null {
  if (name === '') return null
  if (state.designs.has(name)) return name
  // A story: its first design the filters show, else its first
  let first: string | null = null
  for (const id of state.order) {
    const design = state.designs.get(id)!
    if (design.column !== name) continue
    if (isShown(state.filters, design)) return id
    first ??= id
  }
  if (first !== null) return first
  // An HTML design's file
  const wanted = bare(name.replace(/^\/+/, ''))
  for (const id of state.order) {
    const file = fileOf(state.designs.get(id)!)
    if (file === null) continue
    const path = bare(file)
    if (path === wanted || path.endsWith(`/${wanted}`)) return id
  }
  return null
}

/**
 * The filters a link's query asks for: `sizes` and `themes` list the ones that show, and a kind it
 * doesn't list shows all of them. Null when it lists none the board has: the canvas's own then apply.
 */
export function linkFilters(board: Board, query: Readonly<Record<FilterKind, string | null>>): Filters | null {
  let asked = false
  const filters: Record<FilterKind, string[]> = { sizes: [], themes: [] }
  for (const kind of KINDS) {
    const options = optionsOf(board, kind)
    const shown = (query[kind] ?? '')
      .split(',')
      .map((name) => name.trim())
      .filter((name) => options.includes(name))
    if (shown.length === 0) continue
    asked = true
    filters[kind] = options.filter((option) => !shown.includes(option))
  }
  return asked ? filters : null
}

/** The address's query and hash for the canvas as it is: the sizes and themes shown when some are hidden, and the design selected. */
export function linkOf(state: CanvasState): string {
  const parts: string[] = []
  for (const kind of KINDS) {
    const options = optionsOf(state.board, kind)
    const hidden = state.filters[kind]
    if (!options.some((option) => hidden.includes(option))) continue
    const shown = options.filter((option) => !hidden.includes(option))
    parts.push(`${kind}=${shown.map(encodeURIComponent).join(',')}`)
  }
  const query = parts.length === 0 ? '' : `?${parts.join('&')}`
  return query + (state.selected === null ? '' : hashOf(state.selected))
}

/** The hash that names a design, by its id: `#src-poll--as-designed:mobile`. */
export function hashOf(id: string): string {
  // `:`, `/` and `@` can stay as they are in a hash, which keeps a story's design readable
  return `#${encodeURIComponent(id).replace(/%(3A|2F|40)/gi, (code) => decodeURIComponent(code))}`
}

/** The file of an HTML design, from the project's folder, as its address has it; null for another design. */
function fileOf(design: Design): string | null {
  let file: string
  try {
    file = decodeURI(design.url)
  } catch {
    file = design.url
  }
  file = file.replace(/^\/+/, '')
  return /\.html?(?=$|\?)/i.test(file) ? file : null
}

/** A file without `.html`. */
function bare(file: string): string {
  return file.replace(/\.html?(?=$|\?)/i, '')
}

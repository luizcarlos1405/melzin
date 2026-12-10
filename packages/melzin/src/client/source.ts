// Where an element of a story is written, for the canvas to name with the element picked. Svelte's
// development build marks each element it makes with its file, line and column, and with the blocks
// and components around it, up to the root (`__svelte_meta`). That isn't Svelte's public API, so only
// the renderer reads it (decision 11): an element without the marks, or a Svelte that stops making
// them, gives nothing.

import type { SourceLocation } from '../frame-state.ts'

/** A place Svelte marks, as far as it's read here: the element's own, or a block's or component's around it. */
interface Mark {
  file?: unknown
  line?: unknown
  column?: unknown
  parent?: Mark | null
}

/** What Svelte puts on an element it makes, in development. */
interface Marks {
  loc?: Mark
  parent?: Mark | null
}

/** A file in a package, which isn't the project's to change. */
const PACKAGE = /(?:^|\/)node_modules\//

/**
 * Where an element is written: its own line, or, for one made in a package's component, the line
 * where the project uses that component, nearest first. An element Svelte didn't mark, as one deep in
 * what `{@html}` added (Svelte marks the top of it with the `{@html}`'s place), gives the nearest
 * element around it that Svelte marked. `runtime`: the folder of Melzin's own components (Frame.svelte,
 * Layer.svelte), named as Svelte names it, which wrap the story and aren't the project's either. Null
 * when nothing marks it.
 */
export function sourceOf(element: Element, runtime?: string): SourceLocation | null {
  const theirs = (file: string) => PACKAGE.test(file) || (runtime !== undefined && runtime !== '' && file.startsWith(`${runtime}/`))
  for (let el: Element | null = element; el !== null; el = el.parentElement) {
    const marks = (el as Element & { __svelte_meta?: Marks }).__svelte_meta
    const own = located(marks?.loc)
    if (own === null) continue
    if (!theirs(own.file)) return own
    for (let around = marks?.parent; around != null; around = around.parent) {
      const used = located(around)
      if (used !== null && !theirs(used.file)) return used
    }
    return null
  }
  return null
}

/** A mark's place, with its column from 1, as editors count it (Svelte counts from 0); null when it isn't one. */
function located(mark: Mark | undefined): SourceLocation | null {
  if (mark === undefined) return null
  const { file, line, column } = mark
  if (typeof file !== 'string' || file === '' || typeof line !== 'number' || typeof column !== 'number') return null
  if (!Number.isInteger(line) || !Number.isInteger(column) || line < 1 || column < 0) return null
  return { file, line, column: column + 1 }
}

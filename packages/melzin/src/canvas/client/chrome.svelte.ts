// The canvas's page and its controls, which are Svelte views (../ui, decision 17), mounted in the
// canvas's document. A .svelte.ts module: Melzin's build compiles it, and the views, with its own
// Svelte (build.ts), never the project's. This module and the views are the only parts of the canvas
// that know Svelte.
//
// The shell sets what the page shows through the props this module gives back, as it writes the stage:
// each is Svelte's raw state, so a new value shows in the page a microtask later, unless the shell asks
// for it at once (`writeNow`), and the core's objects aren't made deeply reactive.

import { flushSync, mount } from 'svelte'
import { LOADING_LIST, type List } from '../core/list.ts'
import type { FilterChange, FilterMenu } from '../core/toolbar.ts'
import Canvas from '../ui/Canvas.svelte'

/** What the canvas's page shows, and what a click or a key in it does: ui/Canvas.svelte's props. */
export interface CanvasProps {
  list: List
  listShown: boolean
  sizes: FilterMenu | null
  themes: FilterMenu | null
  zoom: number
  open: string | null
  pictures: string | null
  help: boolean
  toast: { text: string; shown: boolean }
  notice: string | null
  onGo: (design: { id: string }) => void
  onFold: (sections: { ids: readonly string[]; folded: boolean }) => void
  onHide: (sections: { ids: readonly string[]; hidden: boolean }) => void
  onSolo: (section: { id: string }) => void
  onSearch: (search: { text: string }) => void
  onToggleList: () => void
  onFilter: (change: FilterChange) => void
  onZoomOut: () => void
  onActualSize: () => void
  onZoomIn: () => void
  onFitAll: () => void
  onReload: () => void
  onHelp: () => void
  onCopy: () => void
  onSave: (save: { choose: boolean }) => void
}

const nothing = () => {}

/**
 * Puts the canvas's page in the document's body, as it is until the designs come: the list without
 * them (LOADING_LIST), the toolbar at 100% with nothing to filter or open, and buttons that do nothing
 * until the shell says what they do.
 */
export function mountCanvas(body: HTMLElement): CanvasProps {
  const props = live<CanvasProps>({
    list: LOADING_LIST,
    listShown: true,
    sizes: null,
    themes: null,
    zoom: 100,
    open: null,
    pictures: null,
    help: false,
    toast: { text: '', shown: false },
    notice: null,
    onGo: nothing,
    onFold: nothing,
    onHide: nothing,
    onSolo: nothing,
    onSearch: nothing,
    onToggleList: nothing,
    onFilter: nothing,
    onZoomOut: nothing,
    onActualSize: nothing,
    onZoomIn: nothing,
    onFitAll: nothing,
    onReload: nothing,
    onHelp: nothing,
    onCopy: nothing,
    onSave: nothing,
  })
  mount(Canvas, { target: body, props })
  return props
}

/** Writes what the shell has set in the page now, rather than a microtask later: for it to measure the page then. */
export function writeNow(): void {
  flushSync()
}

/** Props that the shell sets and a view shows: for each, an accessor over Svelte's raw state. */
function live<T extends object>(initial: T): T {
  const props = {} as T
  for (const key of Object.keys(initial) as (keyof T)[]) {
    let value = $state.raw(initial[key])
    Object.defineProperty(props, key, {
      enumerable: true,
      get: () => value,
      set: (next: T[keyof T]) => {
        value = next
      },
    })
  }
  return props
}

// The canvas's controls that are Svelte views (../ui, decision 17), mounted in the canvas's page. A
// .svelte.ts module: Melzin's build compiles it, and the views, with its own Svelte (build.ts), never
// the project's. This module and the views are the only parts of the canvas that know Svelte.
//
// The shell sets what a view shows through the props this module gives back, as it writes the stage:
// each is Svelte's raw state, so a new value shows in the page a microtask later, and the core's
// objects aren't made deeply reactive.

import { mount } from 'svelte'
import { LOADING_LIST, type List } from '../core/list.ts'
import type { FilterChange, FilterMenu } from '../core/toolbar.ts'
import DesignList from '../ui/DesignList.svelte'
import Shortcuts from '../ui/Shortcuts.svelte'
import Toolbar from '../ui/Toolbar.svelte'

/** What the list beside the canvas shows, and what a click or a key there does: ui/DesignList.svelte's props. */
export interface ListProps {
  list: List
  onGo: (design: { id: string }) => void
  onFold: (sections: { ids: readonly string[]; folded: boolean }) => void
  onHide: (sections: { ids: readonly string[]; hidden: boolean }) => void
  onSolo: (section: { id: string }) => void
  onSearch: (search: { text: string }) => void
}

/** What the toolbar shows, and what its buttons do: ui/Toolbar.svelte's props. */
export interface ToolbarProps {
  listShown: boolean
  sizes: FilterMenu | null
  themes: FilterMenu | null
  zoom: number
  open: string | null
  pictures: string | null
  help: boolean
  onToggleList: () => void
  onFilter: (change: FilterChange) => void
  onZoomOut: () => void
  onActualSize: () => void
  onZoomIn: () => void
  onFitAll: () => void
  onReload: () => void
  onHelp: () => void
}

const nothing = () => {}

/**
 * Puts the toolbar in the canvas, before `before`, as it is until the designs come: at 100%, with
 * nothing to filter and nothing selected, and buttons that do nothing until the shell says what they do.
 */
export function mountToolbar(canvas: HTMLElement, before: Element): ToolbarProps {
  const props = live<ToolbarProps>({
    listShown: true,
    sizes: null,
    themes: null,
    zoom: 100,
    open: null,
    pictures: null,
    help: false,
    onToggleList: nothing,
    onFilter: nothing,
    onZoomOut: nothing,
    onActualSize: nothing,
    onZoomIn: nothing,
    onFitAll: nothing,
    onReload: nothing,
    onHelp: nothing,
  })
  mount(Toolbar, { target: canvas, anchor: before, props })
  return props
}

/**
 * Puts the list in the canvas's page, before `before`, as it is until the designs come (LOADING_LIST),
 * with buttons and a search that do nothing until the shell says what they do.
 */
export function mountList(app: HTMLElement, before: Element): ListProps {
  const props = live<ListProps>({
    list: LOADING_LIST,
    onGo: nothing,
    onFold: nothing,
    onHide: nothing,
    onSolo: nothing,
    onSearch: nothing,
  })
  mount(DesignList, { target: app, anchor: before, props })
  return props
}

/** Puts the shortcuts in the canvas, before `before`, hidden until ? shows them, and gives their box. */
export function mountShortcuts(canvas: HTMLElement, before: Element): HTMLElement {
  mount(Shortcuts, { target: canvas, anchor: before })
  const help = canvas.querySelector<HTMLElement>('#help')
  if (help === null) throw new Error('The shortcuts have no #help')
  help.hidden = true
  return help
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

// The canvas's page and its controls, which are Svelte views (../ui, decision 17), mounted in the
// canvas's document; and the page a design opens on by itself (ui/Opened.svelte), in its own. A
// .svelte.ts module: Melzin's build compiles it, and the views, with its own Svelte (build.ts), never
// the project's. This module and the views are the only parts of the canvas that know Svelte.
//
// The shell sets what the page shows through the props this module gives back, as it writes the stage:
// each is Svelte's raw state, so a new value shows in the page a microtask later, unless the shell asks
// for it at once (`writeNow`), and the core's objects aren't made deeply reactive.

import { flushSync, mount } from 'svelte'
import type { FilterChange } from '../core/filters.ts'
import { LOADING_LIST, type List } from '../core/list.ts'
import { NO_PANEL, type PanelView } from '../core/panel.ts'
import Canvas from '../ui/Canvas.svelte'
import Opened from '../ui/Opened.svelte'

/** What the canvas's page shows, and what a click or a key in it does: ui/Canvas.svelte's props. */
export interface CanvasProps {
  list: List
  listShown: boolean
  zoom: number
  open: string | null
  pictures: string | null
  help: boolean
  toast: { text: string; shown: boolean }
  notice: string | null
  panelShown: boolean
  panel: PanelView
  inUse: boolean
  onGo: (design: { id: string }) => void
  onFold: (sections: { ids: readonly string[]; folded: boolean }) => void
  onHide: (sections: { ids: readonly string[]; hidden: boolean }) => void
  onSolo: (section: { id: string }) => void
  onSearch: (search: { text: string }) => void
  onFilter: (change: FilterChange) => void
  onToggleList: () => void
  onZoomOut: () => void
  onZoomTo: (zoom: { text: string }) => void
  onZoomIn: () => void
  onFitAll: () => void
  onReload: () => void
  onHelp: () => void
  onCopy: () => void
  onSave: (save: { choose: boolean }) => void
  onUse: () => void
  onTogglePanel: () => void
  onPanelUse: () => void
  onClosePanel: () => void
  onEditArg: (edit: { name: string; value: unknown }) => void
  onLeaveOut: (arg: { name: string }) => void
  onResetArg: (arg: { name: string }) => void
  onResetArgs: () => void
  onTry: (one: { label: string }) => void
  onClearEvents: () => void
}

const nothing = () => {}

/**
 * Puts the canvas's page in the document's body, as it is until the designs come: the list without
 * them (LOADING_LIST), with nothing to filter, the toolbar at 100%, the panel put away, and buttons
 * that do nothing until the shell says what they do.
 */
export function mountCanvas(body: HTMLElement): CanvasProps {
  const props = live<CanvasProps>({
    list: LOADING_LIST,
    listShown: true,
    zoom: 100,
    open: null,
    pictures: null,
    help: false,
    toast: { text: '', shown: false },
    notice: null,
    panelShown: false,
    panel: NO_PANEL,
    inUse: false,
    onGo: nothing,
    onFold: nothing,
    onHide: nothing,
    onSolo: nothing,
    onSearch: nothing,
    onFilter: nothing,
    onToggleList: nothing,
    onZoomOut: nothing,
    onZoomTo: nothing,
    onZoomIn: nothing,
    onFitAll: nothing,
    onReload: nothing,
    onHelp: nothing,
    onCopy: nothing,
    onSave: nothing,
    onUse: nothing,
    onTogglePanel: nothing,
    onPanelUse: nothing,
    onClosePanel: nothing,
    onEditArg: nothing,
    onLeaveOut: nothing,
    onResetArg: nothing,
    onResetArgs: nothing,
    onTry: nothing,
    onClearEvents: nothing,
  })
  mount(Canvas, { target: body, props })
  return props
}

/** What the page a design opens on by itself shows, and what a click or a key in it does: ui/Opened.svelte's props. */
export interface OpenedProps {
  design: { name: string; width: number; height: number } | null
  canvas: string
  page: string | null
  notice: string | null
  panelShown: boolean
  panel: PanelView
  onReload: () => void
  onTogglePanel: () => void
  onClosePanel: () => void
  onEditArg: (edit: { name: string; value: unknown }) => void
  onLeaveOut: (arg: { name: string }) => void
  onResetArg: (arg: { name: string }) => void
  onResetArgs: () => void
  onTry: (one: { label: string }) => void
  onClearEvents: () => void
}

/**
 * Puts the page a design opens on by itself in the document's body, as it is until the board comes:
 * no design yet, the panel put away, and buttons that do nothing until the shell says what they do.
 */
export function mountOpened(body: HTMLElement): OpenedProps {
  const props = live<OpenedProps>({
    design: null,
    canvas: '/',
    page: null,
    notice: null,
    panelShown: false,
    panel: NO_PANEL,
    onReload: nothing,
    onTogglePanel: nothing,
    onClosePanel: nothing,
    onEditArg: nothing,
    onLeaveOut: nothing,
    onResetArg: nothing,
    onResetArgs: nothing,
    onTry: nothing,
    onClearEvents: nothing,
  })
  mount(Opened, { target: body, props })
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

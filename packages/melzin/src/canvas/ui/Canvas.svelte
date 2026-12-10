<!--
  The canvas's page: the list beside the canvas, and the canvas with its controls. The stage, which
  draws the designs, their names and the outlines over them, is plain DOM (client/stage.ts): this view
  only gives it its empty places, which it fills and moves, as it shows and places the buttons over the
  design under the pointer. Over the stage, the toolbar, the shortcuts, what was just done, why the
  canvas shows nothing when every design is in a hidden section, and why the designs couldn't load.
-->
<script lang="ts">
  import type { List } from '../core/list.ts'
  import type { FilterChange, FilterMenu } from '../core/toolbar.ts'
  import DesignList from './DesignList.svelte'
  import Icon from './Icon.svelte'
  import Shortcuts from './Shortcuts.svelte'
  import Toolbar from './Toolbar.svelte'

  interface Props {
    /** The list beside the canvas, as the core says it (core/list.ts). */
    list: List
    /** Whether the list shows: put away, the canvas takes its place. */
    listShown: boolean
    /** The toolbar's size filter: null when the board has one size or none. */
    sizes: FilterMenu | null
    /** The toolbar's theme filter: null when the board has one theme or none. */
    themes: FilterMenu | null
    /** The zoom, in %. */
    zoom: number
    /** The address of the design under the buttons over the canvas, which their Open link opens; null with none. */
    open: string | null
    /** How far the pictures made out of sight have got while they're made, like "Pictures 3 of 8". */
    pictures: string | null
    /** Whether the shortcuts show. */
    help: boolean
    /** What was just done, said for a moment: it shows while `shown`, and stays as it fades. */
    toast: { text: string; shown: boolean }
    /** Why the designs couldn't load; null when they did, or until they do. */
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
    /** Copies the design under the buttons as an image. */
    onCopy: () => void
    /** Saves it as an image; `choose`: Shift was held, to choose the folder first. */
    onSave: (save: { choose: boolean }) => void
  }

  let {
    list,
    listShown,
    sizes,
    themes,
    zoom,
    open,
    pictures,
    help,
    toast,
    notice,
    onGo,
    onFold,
    onHide,
    onSolo,
    onSearch,
    onToggleList,
    onFilter,
    onZoomOut,
    onActualSize,
    onZoomIn,
    onFitAll,
    onReload,
    onHelp,
    onCopy,
    onSave,
  }: Props = $props()
</script>

<div class="app" class:is-collapsed={!listShown} id="app">
  <DesignList {list} {onGo} {onFold} {onHide} {onSolo} {onSearch} />
  <main class="viewport" id="viewport" tabindex="-1" aria-label="Canvas">
    <!-- The stage's, which it fills and moves: these stay as they're written here -->
    <div class="world" id="world"></div>
    <div class="overlay" id="overlay" aria-hidden="true">
      <div class="labels" id="labels"></div>
      <div class="outline outline--hover" id="hover" hidden></div>
      <div class="outline outline--selected" id="selection" hidden></div>
      <div class="size" id="size" hidden></div>
      <div class="outline outline--picked" id="picked" hidden></div>
      <div class="picked-name" id="picked-name" hidden></div>
    </div>
    <div class="actions" id="actions" role="toolbar" aria-label="The design" hidden>
      <button class="mini" id="copy-image" type="button" title="Copy as an image (C)" aria-label="Copy as an image" onclick={() => onCopy()}><Icon name="copy" /></button>
      <button class="mini" id="save-image" type="button" title="Save as an image (S); Shift + click: choose the folder" aria-label="Save as an image" onclick={(event) => onSave({ choose: event.shiftKey })}><Icon name="save" /></button>
      <a class="mini" id="open" href={open} target="_blank" rel="noopener" title="Open on its own, in a new tab (Enter)" aria-label="Open on its own"><Icon name="open" /></a>
    </div>
    <Toolbar {listShown} {sizes} {themes} {zoom} {pictures} {help} {onToggleList} {onFilter} {onZoomOut} {onActualSize} {onZoomIn} {onFitAll} {onReload} {onHelp} />
    {#if help}
      <Shortcuts />
    {/if}
    <div class="toast" class:is-on={toast.shown} id="toast" role="status">{toast.text}</div>
    <div class="empty" id="empty" hidden={list.empty === null}>
      <p id="empty-text">{list.empty}</p>
      <button class="empty-show" id="empty-show" type="button" onclick={() => onHide({ ids: list.all, hidden: false })}>Show every section</button>
    </div>
    <div class="notice" id="notice" role="alert" hidden={notice === null}>{notice}</div>
  </main>
</div>

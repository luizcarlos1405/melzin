<!--
  The toolbar at the bottom of the canvas: the list's button, the size and theme filters, the zoom,
  fit everything, open the design selected, reload the designs, how far the pictures have got, and
  the shortcuts' button. The core says what it shows (core/toolbar.ts), and the shell what each
  button does.
-->
<script lang="ts">
  import type { FilterChange, FilterMenu as Menu } from '../core/toolbar.ts'
  import FilterMenu from './FilterMenu.svelte'
  import Icon from './Icon.svelte'

  interface Props {
    /** Whether the list beside the canvas shows. */
    listShown: boolean
    /** The size filter's menu; null when the board has one size or none. */
    sizes: Menu | null
    /** The theme filter's menu; null when the board has one theme or none. */
    themes: Menu | null
    /** The zoom, in %. */
    zoom: number
    /** The design selected's address, to open it on its own; null with none selected. */
    open: string | null
    /** How far the pictures made out of sight have got while they're made, like "Pictures 3 of 8". */
    pictures: string | null
    /** Whether the shortcuts show. */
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

  let { listShown, sizes, themes, zoom, open, pictures, help, onToggleList, onFilter, onZoomOut, onActualSize, onZoomIn, onFitAll, onReload, onHelp }: Props = $props()
</script>

<div class="toolbar" role="toolbar" aria-label="View">
  <button class="tool" id="toggle-list" type="button" title="Show or hide the list (\)" aria-label="Show or hide the list" aria-pressed={listShown} onclick={onToggleList}><Icon name="list" /></button>
  <span class="sep" aria-hidden="true"></span>
  {#if sizes !== null}<FilterMenu menu={sizes} {onFilter} />{/if}
  {#if themes !== null}<FilterMenu menu={themes} {onFilter} />{/if}
  {#if sizes !== null || themes !== null}<span class="sep" aria-hidden="true"></span>{/if}
  <button class="tool" id="zoom-out" type="button" title="Zoom out (−)" aria-label="Zoom out" onclick={onZoomOut}><Icon name="minus" /></button>
  <button class="tool zoom" id="zoom" type="button" title="Actual size (Shift + 0)" aria-label="Actual size" onclick={onActualSize}>{zoom}%</button>
  <button class="tool" id="zoom-in" type="button" title="Zoom in (+)" aria-label="Zoom in" onclick={onZoomIn}><Icon name="plus" /></button>
  <span class="sep" aria-hidden="true"></span>
  <button class="tool" id="fit-all" type="button" title="Fit everything (Shift + 1)" aria-label="Fit everything" onclick={onFitAll}><Icon name="fit" /></button>
  <a class="tool" id="open" href={open} target="_blank" rel="noopener" title="Open the design selected on its own (Enter)" aria-disabled={open === null}><Icon name="open" /><span>Open</span></a>
  <button class="tool" id="reload" type="button" title="Reload the designs (R)" aria-label="Reload the designs" onclick={onReload}><Icon name="reload" /></button>
  <!-- A live region stays in the page while it's hidden, so that screen readers say what's new in it -->
  <span class="pictures-note" id="pictures-note" role="status" title="Pictures of the designs, made out of sight to show them zoomed out" hidden={pictures === null}>{pictures}</span>
  <button class="tool" id="help-toggle" type="button" title="Shortcuts (?)" aria-label="Shortcuts" aria-expanded={help} aria-controls="help" onclick={onHelp}><Icon name="help" /></button>
</div>

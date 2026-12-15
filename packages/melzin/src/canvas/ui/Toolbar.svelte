<!--
  The toolbar at the bottom of the canvas: the list's button, the zoom, which a click lets you type,
  fit everything, reload the designs, how far the pictures have got, the shortcuts' button, and the
  panel's. The core says what it shows (core/toolbar.ts), and the shell what each button does.
-->
<script lang="ts">
  import Icon from './Icon.svelte'

  interface Props {
    /** Whether the list beside the canvas shows. */
    listShown: boolean
    /** The zoom, in %. */
    zoom: number
    /** How far the pictures made out of sight have got while they're made, like "Pictures 3 of 8". */
    pictures: string | null
    /** Whether the shortcuts show. */
    help: boolean
    /** Whether the panel for the design selected shows, at the canvas's right. */
    panelShown: boolean
    onToggleList: () => void
    onZoomOut: () => void
    /** Zooms to what was typed in the zoom's field, in %, once Enter or a click elsewhere ends it. */
    onZoomTo: (zoom: { text: string }) => void
    onZoomIn: () => void
    onFitAll: () => void
    onReload: () => void
    onHelp: () => void
    onTogglePanel: () => void
  }

  let { listShown, zoom, pictures, help, panelShown, onToggleList, onZoomOut, onZoomTo, onZoomIn, onFitAll, onReload, onHelp, onTogglePanel }: Props = $props()

  type ZoomEvent<E extends Event> = E & { currentTarget: HTMLInputElement }

  /**
   * The zoom the field said as it got the focus, which it keeps saying while one is typed: the canvas
   * can zoom meanwhile, as when it fits pages that grow, and what's typed stays. Null without the focus.
   */
  let held: string | null = $state(null)

  /** A click on the zoom selects it all, to type over it; once it's being typed, a click moves the caret. */
  function onZoomDown(event: ZoomEvent<MouseEvent>): void {
    if (event.button !== 0 || event.currentTarget.matches(':focus')) return
    event.preventDefault()
    event.currentTarget.focus()
    event.currentTarget.select()
  }

  /** Enter zooms to what was typed, Escape puts the zoom back: either way, the field lets go of the keyboard. */
  function onZoomKey(event: ZoomEvent<KeyboardEvent>): void {
    if (event.key === 'Escape') event.currentTarget.value = held ?? `${zoom}%`
    else if (event.key !== 'Enter') return
    event.preventDefault()
    event.currentTarget.blur()
  }

  /** Done typing: a zoom typed goes to the shell, which says the zoom it gives. */
  function onZoomDone(event: ZoomEvent<FocusEvent>): void {
    const typed = event.currentTarget.value
    if (held !== null && typed !== held) onZoomTo({ text: typed })
    held = null
    event.currentTarget.value = `${zoom}%`
  }
</script>

<div class="toolbar" role="toolbar" aria-label="View">
  <button class="tool" id="toggle-list" type="button" title="Show or hide the list (\)" aria-label="Show or hide the list" aria-pressed={listShown} onclick={onToggleList}><Icon name="list" /></button>
  <span class="sep" aria-hidden="true"></span>
  <button class="tool" id="zoom-out" type="button" title="Zoom out (−)" aria-label="Zoom out" onclick={onZoomOut}><Icon name="minus" /></button>
  <input class="tool zoom" id="zoom" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value={held ?? `${zoom}%`} title="Type a zoom, in % (Shift + 0: actual size)" aria-label="Zoom" onmousedown={onZoomDown} onfocus={(event) => (held = event.currentTarget.value)} onkeydown={onZoomKey} onblur={onZoomDone} />
  <button class="tool" id="zoom-in" type="button" title="Zoom in (+)" aria-label="Zoom in" onclick={onZoomIn}><Icon name="plus" /></button>
  <span class="sep" aria-hidden="true"></span>
  <button class="tool" id="fit-all" type="button" title="Fit everything (Shift + 1)" aria-label="Fit everything" onclick={onFitAll}><Icon name="fit" /></button>
  <button class="tool" id="reload" type="button" title="Reload the designs (R)" aria-label="Reload the designs" onclick={onReload}><Icon name="reload" /></button>
  <!-- A live region stays in the page while it's hidden, so that screen readers say what's new in it -->
  <span class="pictures-note" id="pictures-note" role="status" title="Pictures of the designs, made out of sight to show them zoomed out" hidden={pictures === null}>{pictures}</span>
  <button class="tool" id="help-toggle" type="button" title="Shortcuts (?)" aria-label="Shortcuts" aria-expanded={help} aria-controls="help" onclick={onHelp}><Icon name="help" /></button>
  <span class="sep" aria-hidden="true"></span>
  <button class="tool" id="toggle-panel" type="button" title="Show or hide the panel (P)" aria-label="Show or hide the panel" aria-pressed={panelShown} onclick={onTogglePanel}><Icon name="panel" /></button>
</div>

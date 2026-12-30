<!--
  A design opened on its own (#9), as Enter or the Open button over a design opens it: its page at
  its size, as tall as the size too, and scaled down only as far as the window needs, beside the
  panel for it. The page is live, as any page is: it takes clicks and keys with no use to start. The
  shell puts its <iframe> in the screen this view leaves for it, and says what the panel shows
  (core/panel.ts). The toolbar goes back to the canvas, on this design, loads the page again, opens
  the page by itself, and shows or hides the panel.
-->
<script lang="ts">
  import type { PanelView } from '../core/panel.ts'
  import DesignPanel from './DesignPanel.svelte'
  import Icon from './Icon.svelte'

  interface Props {
    /** The design, named as on the canvas, and its size, which is its page's window. Null until the board says it, or when it has no such design. */
    design: { name: string; width: number; height: number } | null
    /** The canvas, on this design. */
    canvas: string
    /** The design's page by itself, with nothing of Melzin's around it; null with no design. */
    page: string | null
    /** Why no design shows: the address names none on the board. Null while it loads, and once it shows. */
    notice: string | null
    /** Whether the panel shows, at the right. */
    panelShown: boolean
    /** What it shows, as the core says it (core/panel.ts). */
    panel: PanelView
    /** Loads the design's page again, with its edits. */
    onReload: () => void
    onTogglePanel: () => void
    onClosePanel: () => void
    /** An arg of the design's story, edited in the panel: JSON's value. */
    onEditArg: (edit: { name: string; value: unknown }) => void
    onLeaveOut: (arg: { name: string }) => void
    onResetArg: (arg: { name: string }) => void
    onResetArgs: () => void
    onTry: (one: { label: string }) => void
    onClearEvents: () => void
  }

  let { design, canvas, page, notice, panelShown, panel, onReload, onTogglePanel, onClosePanel, onEditArg, onLeaveOut, onResetArg, onResetArgs, onTry, onClearEvents }: Props = $props()

  /** px: the room around the screen: at its sides, above it for its name, and below it for its size and the toolbar. */
  const ABOVE = 44
  const BELOW = 100
  let roomWidth = $state(0)
  let roomHeight = $state(0)
  const side = $derived(roomWidth > 600 ? 32 : 12)
  /** The screen's scale: its size, down to the room there is, never up. */
  const scale = $derived(design === null || roomWidth === 0 ? 1 : Math.max(0.1, Math.min(1, (roomWidth - 2 * side) / design.width, (roomHeight - ABOVE - BELOW) / design.height)))
</script>

<div class="app">
  <main class="viewport opened" id="viewport" aria-label="The design" style:padding="{ABOVE}px {side}px {BELOW}px" bind:clientWidth={roomWidth} bind:clientHeight={roomHeight}>
    {#if design !== null}
      <div class="shown" style:width="{design.width * scale}px" style:height="{design.height * scale}px">
        <p class="shown-name" title={design.name}>{design.name}</p>
        <!-- The shell's, which it puts the page in: it stays empty here -->
        <div class="screen" id="screen" style:width="{design.width}px" style:height="{design.height}px" style:transform={scale === 1 ? undefined : `scale(${scale})`}></div>
        <p class="size shown-size">{design.width} × {design.height}{scale < 1 ? ` · ${Math.floor(scale * 100)}%` : ''}</p>
      </div>
    {/if}
    <div class="toolbar" role="toolbar" aria-label="The design">
      <a class="tool" id="to-canvas" href={canvas} title="Back to the canvas, on this design"><Icon name="canvas" />Canvas</a>
      <span class="sep" aria-hidden="true"></span>
      <button class="tool" id="reload" type="button" title="Load the page again; the edits stay (R)" aria-label="Load the page again" disabled={design === null} onclick={onReload}><Icon name="reload" /></button>
      <a class="tool" id="open-page" href={page} target="_blank" rel="noopener" title="Open its page by itself, in a new tab" aria-label="Open its page by itself" aria-disabled={page === null}><Icon name="open" /></a>
      <span class="sep" aria-hidden="true"></span>
      <button class="tool" id="toggle-panel" type="button" title="Show or hide the panel (P)" aria-label="Show or hide the panel" aria-pressed={panelShown && design !== null} disabled={design === null} onclick={onTogglePanel}><Icon name="panel" /></button>
    </div>
    <div class="notice" id="notice" role="alert" hidden={notice === null}>{notice}</div>
  </main>
  <!-- With no design, there's nothing for it to show: the notice says why -->
  {#if panelShown && design !== null}
    <DesignPanel {...panel} onClose={onClosePanel} onEdit={onEditArg} {onLeaveOut} {onResetArg} {onResetArgs} {onTry} onClear={onClearEvents} />
  {/if}
</div>

<style>
  /* The design in the middle of the room left by its name, its size and the toolbar */
  .opened { display: flex; align-items: center; justify-content: center; }

  .shown { position: relative; flex: none; background: #FFFFFF; box-shadow: 0 1px 3px rgb(0 0 0 / 0.5), 0 12px 40px rgb(0 0 0 / 0.4); }

  /* The page's window, at its size, scaled from its corner */
  .screen { position: absolute; left: 0; top: 0; overflow: hidden; overflow: clip; transform-origin: 0 0; }
  .screen :global(iframe) { display: block; width: 100%; height: 100%; border: 0; color-scheme: normal; }

  .shown-name {
    position: absolute;
    left: 0;
    bottom: 100%;
    max-width: 100%;
    margin: 0 0 10px;
    overflow: hidden;
    font-size: 13px;
    font-weight: 600;
    line-height: 16px;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--m-text-soft);
  }

  .shown-size { top: 100%; left: 50%; margin: 10px 0 0; transform: translateX(-50%); }

  .toolbar a { text-decoration: none; }
  .tool:disabled, .tool[aria-disabled='true'] { opacity: 0.4; cursor: default; }
  .tool:disabled:hover, .tool[aria-disabled='true']:hover { background: none; }
</style>

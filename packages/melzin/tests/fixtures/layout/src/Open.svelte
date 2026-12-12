<!-- What a story opens in play, written the way an app writes it, with boxes in px:
       - picker: a color picker anchored below its swatch, which takes its fallback above when there's
         no room below (position-try-fallbacks). Below, it's at 24,100, 168 × 40.
       - bare-picker: the picker with no card of its own, shown only by its colors, none with any blue
         in it: red, yellow, green and black. It's at 24,100, 136 × 40.
       - popover-list: a list that opens below a field near the bottom of the page, in the top layer.
       - floating-list: the same list placed absolutely, with a fallback above the field. Either way
         the list is at 16,204, 358 × 136 at mobile, and the field at 16,160.
       - dialog: a modal dialog, 280 × 200, centered in the window.
       - sheet: a modal dialog 16 px above the window's bottom, 160 tall, with 16 px on each side: at
         16,668, 358 × 160 at mobile.
       - cut-menu, spilling-menu: a menu in the top layer whose long word it cuts off, or that spills
         out of it.
       - scripted-list: the list placed absolutely by a script of its own, as Floating UI places one:
         below the field, or above it when the window has no room below, 8 px from the window's edges,
         again whenever the window changes. Below, it's at 16,204, 358 × 136 at mobile.
       - fixed-menu: a menu a script places once, fixed below its button: at 16,52, 160 × 136.
       - fixed-dialog: a dialog that isn't modal, fixed in the middle of the window over a backdrop,
         as a component library makes one: 280 × 200.
       - side-sheet: a dialog fixed to the window's right edge, as tall as the window, 300 wide.
       - window-header: a header 400 px tall in a window over 500 px tall, else 80, as it reads the
         window's height whenever it changes: the page is 112 px tall in a short window.
       - mount-height: a box as tall as half the window it's made in, read once.
       - low-picker: the picker, low in a page 1400 px tall: its swatch at 24,780, with no room for it
         below in a window 844 px tall, so it opens above, at 24,736. -->
<script lang="ts">
  type Pattern = 'picker' | 'bare-picker' | 'popover-list' | 'floating-list' | 'dialog' | 'sheet' | 'cut-menu' | 'spilling-menu'
  type Placed = 'scripted-list' | 'fixed-menu' | 'fixed-dialog' | 'side-sheet' | 'window-header' | 'mount-height' | 'low-picker'
  let { pattern }: { pattern: Pattern | Placed } = $props()

  const countries = ['Argentina', 'Brazil', 'Chile', 'Uruguay']
  const orders = ['Newest first', 'Oldest first', 'Most voted', 'Least voted']
  let open = $state(false)
  let confirm: HTMLDialogElement | undefined = $state()
  let share: HTMLDialogElement | undefined = $state()
  let field: HTMLElement | undefined = $state()
  let list: HTMLElement | undefined = $state()
  let place = $state({ x: 0, y: 0, width: 0 })
  let windowHeight = $state(0)
  const half = Math.round(innerHeight / 2)

  /** The list below its field, or above it when the window has no room below, 8 px from its edges. */
  function placeList(): void {
    if (field === undefined || list === undefined) return
    const at = field.getBoundingClientRect()
    const below = at.bottom + 4
    const above = at.top - 4 - list.offsetHeight
    const room = below + list.offsetHeight + 8 <= innerHeight || above < 8
    place = { x: at.left + scrollX, y: (room ? below : above) + scrollY, width: at.width }
  }

  $effect(() => {
    if (!open || pattern !== 'scripted-list') return
    placeList()
    addEventListener('resize', placeList)
    return () => removeEventListener('resize', placeList)
  })

  /** Opens the menu below its button, placed once. */
  function openMenu(): void {
    if (field === undefined) return
    const at = field.getBoundingClientRect()
    place = { x: at.left, y: at.bottom + 4, width: 160 }
    open = true
  }
</script>

<svelte:window bind:innerHeight={windowHeight} />

{#if pattern === 'picker'}
  <div class="page tall">
    <button class="swatch" type="button" popovertarget="picker">Color</button>
    <div id="picker" class="picker" popover>
      <span class="color" style="background: #b00020"></span>
      <span class="color" style="background: #e08a00"></span>
      <span class="color" style="background: #1d7a3a"></span>
      <span class="color" style="background: #1a5fb4"></span>
      <span class="color" style="background: #6a3d9a"></span>
    </div>
  </div>
{:else if pattern === 'bare-picker'}
  <div class="page tall">
    <button class="swatch" type="button" popovertarget="picker">Color</button>
    <div id="picker" class="picker bare" popover>
      <span class="color" style="background: #ff0000"></span>
      <span class="color" style="background: #ffcc00"></span>
      <span class="color" style="background: #008000"></span>
      <span class="color" style="background: #000000"></span>
    </div>
  </div>
{:else if pattern === 'popover-list' || pattern === 'floating-list'}
  <div class="page">
    <h1 class="title">Ship to</h1>
    <p class="hint">We ship by post or by courier.</p>
    <label class="label" for="country">Country</label>
    {#if pattern === 'popover-list'}
      <button id="country" class="field" type="button" popovertarget="countries">Brazil</button>
      <ul id="countries" class="options" popover>
        {#each countries as country (country)}
          <li>{country}</li>
        {/each}
      </ul>
    {:else}
      <button id="country" class="field" type="button" aria-expanded={open} onclick={() => (open = !open)}>Brazil</button>
      {#if open}
        <ul class="options floating">
          {#each countries as country (country)}
            <li>{country}</li>
          {/each}
        </ul>
      {/if}
    {/if}
  </div>
{:else if pattern === 'dialog'}
  <div class="page">
    <button class="delete" type="button" onclick={() => confirm?.showModal()}>Delete poll</button>
    <dialog class="confirm" bind:this={confirm}>
      <h2 class="question">Delete this poll?</h2>
      <p>Its votes go with it.</p>
      <form method="dialog"><button>Cancel</button> <button>Delete</button></form>
    </dialog>
  </div>
{:else if pattern === 'sheet'}
  <div class="page">
    <button class="share" type="button" onclick={() => share?.showModal()}>Share</button>
    <dialog class="sheet" bind:this={share}>
      <p>Share this poll</p>
      <form method="dialog"><button>Copy link</button> <button>Done</button></form>
    </dialog>
  </div>
{:else if pattern === 'scripted-list'}
  <div class="page">
    <h1 class="title">Ship to</h1>
    <p class="hint">We ship by post or by courier.</p>
    <label class="label" for="country">Country</label>
    <button id="country" class="field" type="button" bind:this={field} aria-expanded={open} onclick={() => (open = !open)}>Brazil</button>
    {#if open}
      <ul class="scripted" bind:this={list} style="left: {place.x}px; top: {place.y}px; width: {place.width}px">
        {#each countries as country (country)}
          <li>{country}</li>
        {/each}
      </ul>
    {/if}
  </div>
{:else if pattern === 'fixed-menu'}
  <div class="page">
    <button class="sort" type="button" bind:this={field} aria-expanded={open} onclick={openMenu}>Sort by</button>
    {#if open}
      <ul class="fixed-menu" role="menu" style="left: {place.x}px; top: {place.y}px">
        {#each orders as order (order)}
          <li role="menuitem">{order}</li>
        {/each}
      </ul>
    {/if}
  </div>
{:else if pattern === 'fixed-dialog'}
  <div class="page">
    <button class="delete" type="button" onclick={() => (open = true)}>Delete poll</button>
    {#if open}
      <div class="backdrop"></div>
      <div class="fixed-dialog" role="dialog" aria-label="Delete this poll?">
        <h2 class="question">Delete this poll?</h2>
        <p>Its votes go with it.</p>
      </div>
    {/if}
  </div>
{:else if pattern === 'side-sheet'}
  <div class="page">
    <button class="filters" type="button" onclick={() => (open = true)}>Filters</button>
    {#if open}
      <div class="side-sheet" role="dialog" aria-label="Filters"><p>Open polls only</p></div>
    {/if}
  </div>
{:else if pattern === 'window-header'}
  <div class="page">
    <header class="banner" style="height: {windowHeight > 500 ? 400 : 80}px">Polls</header>
  </div>
{:else if pattern === 'mount-height'}
  <div class="page">
    <div class="half" style="height: {half}px">Half the window</div>
  </div>
{:else if pattern === 'low-picker'}
  <div class="page low">
    <button class="swatch" type="button" popovertarget="picker">Color</button>
    <div id="picker" class="picker" popover>
      <span class="color" style="background: #b00020"></span>
      <span class="color" style="background: #e08a00"></span>
      <span class="color" style="background: #1d7a3a"></span>
      <span class="color" style="background: #1a5fb4"></span>
      <span class="color" style="background: #6a3d9a"></span>
    </div>
  </div>
{:else}
  <div class="page" class:spilling={pattern === 'spilling-menu'}>
    <button class="sort" type="button" popovertarget="sort">Sort by</button>
    <ul id="sort" class="menu" popover>
      <li>Newest first</li>
      <li>Supercalifragilisticexpialidocious</li>
    </ul>
  </div>
{/if}

<style>
  .page {
    padding: 16px;
  }
  .tall {
    padding: 64px 24px 24px;
  }
  button {
    height: 32px;
  }

  .swatch {
    anchor-name: --swatch;
    width: 96px;
  }
  .picker {
    position-anchor: --swatch;
    position-area: bottom span-right;
    position-try-fallbacks: flip-block;
    inset: auto;
    margin: 4px 0 0;
    box-sizing: border-box;
    display: flex;
    gap: 8px;
    height: 40px;
    padding: 8px;
    border: 0;
    background: var(--card);
    color: var(--ink);
  }
  .picker.bare {
    background: none;
  }
  .color {
    width: 24px;
    height: 24px;
    border-radius: 12px;
  }

  .title {
    margin: 0;
    height: 40px;
    font-size: 24px;
    line-height: 40px;
  }
  .hint {
    height: 48px;
    margin: 16px 0 0;
  }
  .label {
    display: block;
    margin-top: 16px;
  }
  .field {
    anchor-name: --country;
    display: block;
    width: 100%;
    height: 40px;
    text-align: left;
  }
  .options {
    position-anchor: --country;
    inset: auto;
    top: anchor(bottom);
    left: anchor(left);
    box-sizing: border-box;
    width: anchor-size(width);
    margin: 4px 0;
    padding: 4px 0;
    border: 0;
    list-style: none;
    background: var(--card);
    color: var(--ink);
  }
  .options li {
    height: 32px;
    padding: 0 12px;
    line-height: 32px;
  }
  .floating {
    position: absolute;
    top: auto;
    left: auto;
    position-area: bottom span-right;
    position-try-fallbacks: flip-block;
  }

  .confirm {
    box-sizing: border-box;
    width: 280px;
    height: 200px;
    padding: 24px;
    border: 0;
    background: var(--paper);
    color: var(--ink);
  }
  .question {
    margin: 0 0 8px;
    font-size: 20px;
  }
  .sheet {
    box-sizing: border-box;
    inset: auto 0 16px;
    width: auto;
    max-width: none;
    height: 160px;
    margin: 0 16px;
    padding: 24px;
    border: 0;
    background: var(--paper);
    color: var(--ink);
  }

  .sort {
    anchor-name: --sort;
  }
  .menu {
    position-anchor: --sort;
    inset: auto;
    top: anchor(bottom);
    left: anchor(left);
    width: 160px;
    margin: 4px 0;
    padding: 4px 0;
    border: 0;
    list-style: none;
    background: var(--card);
    color: var(--ink);
    overflow: hidden;
    white-space: nowrap;
  }
  .menu li {
    padding: 4px 12px;
  }
  .spilling .menu {
    overflow: visible;
    white-space: normal;
  }

  .scripted {
    position: absolute;
    box-sizing: border-box;
    margin: 0;
    padding: 4px 0;
    list-style: none;
    background: var(--card);
    color: var(--ink);
  }
  .scripted li {
    height: 32px;
    padding: 0 12px;
    line-height: 32px;
  }
  .fixed-menu {
    position: fixed;
    box-sizing: border-box;
    width: 160px;
    margin: 0;
    padding: 4px 0;
    list-style: none;
    background: var(--card);
    color: var(--ink);
  }
  .fixed-menu li {
    height: 32px;
    padding: 0 12px;
    line-height: 32px;
  }
  .backdrop {
    position: fixed;
    inset: 0;
    background: rgb(0 0 0 / 0.4);
  }
  .fixed-dialog {
    position: fixed;
    top: 50%;
    left: 50%;
    box-sizing: border-box;
    width: 280px;
    height: 200px;
    padding: 24px;
    transform: translate(-50%, -50%);
    background: var(--paper);
    color: var(--ink);
  }
  .side-sheet {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    box-sizing: border-box;
    width: 300px;
    padding: 24px;
    background: var(--paper);
    color: var(--ink);
  }
  .banner {
    font-size: 24px;
  }
  .low {
    box-sizing: border-box;
    height: 1400px;
    padding: 780px 24px 24px;
  }
</style>

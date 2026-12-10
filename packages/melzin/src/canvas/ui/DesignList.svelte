<!--
  The list beside the canvas, as the core says it (core/list.ts): the board's title and how many
  designs are on the canvas, the search, the size and theme filters, the buttons for every section,
  and each section with its designs. A click on a design goes to it, on a section's title folds it,
  and on its eye hides it from the canvas, or with Alt shows it alone. The list scrolls to a design
  when it's selected.
-->
<script lang="ts">
  import type { FilterChange } from '../core/filters.ts'
  import type { List, ListSection } from '../core/list.ts'
  import FilterMenu from './FilterMenu.svelte'
  import Icon from './Icon.svelte'

  interface Props {
    list: List
    /** Selects a design and shows it, with its section if that was hidden. */
    onGo: (design: { id: string }) => void
    onFold: (sections: { ids: readonly string[]; folded: boolean }) => void
    onHide: (sections: { ids: readonly string[]; hidden: boolean }) => void
    /** Shows a section alone on the canvas, or every one again when it's alone already. */
    onSolo: (section: { id: string }) => void
    onSearch: (search: { text: string }) => void
    /** Shows or hides the designs of a size or a theme. */
    onFilter: (change: FilterChange) => void
  }

  let { list, onGo, onFold, onHide, onSolo, onSearch, onFilter }: Props = $props()

  const titleOf = (section: ListSection) => (section.name === '' ? 'Top level' : section.name)
  const listed = () => list.sections.map((section) => section.id)

  function onSearchKey(event: KeyboardEvent & { currentTarget: HTMLInputElement }): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      if (event.currentTarget.value === '') event.currentTarget.blur()
      else onSearch({ text: '' })
    } else if (event.key === 'Enter') {
      // The first design it finds on the canvas, else in a hidden section, which then shows
      event.preventDefault()
      if (list.first !== null) onGo({ id: list.first })
    }
  }

  // The rows and the sections' titles, by id, to scroll to
  const rows: Record<string, HTMLElement | null> = {}
  const titles: Record<string, HTMLElement | null> = {}

  // The design selected, scrolled to once each time it's selected, so the list can be scrolled away
  // from it meanwhile: to its row, or to its section's title while that's folded
  let scrolledTo: string | null = null
  $effect(() => {
    const { selected } = list
    if (selected === scrolledTo) return
    scrolledTo = selected
    const section = list.sections.find((each) => each.items.some((item) => item.id === selected))
    if (selected === null || section === undefined) return
    ;(section.folded ? titles[section.id] : rows[selected])?.scrollIntoView({ block: 'nearest' })
  })
</script>

<aside class="sidebar" aria-label="Designs">
  <div class="brand">
    <svg class="brand-mark" viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <linearGradient id="honey" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#FDE68A" /><stop offset=".4" stop-color="#FBBF24" /><stop offset=".75" stop-color="#F59E0B" /><stop offset="1" stop-color="#D97706" />
        </linearGradient>
      </defs>
      <g class="b" fill="none" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"><path d="M36 15.4H30L10 50L30 84.6H36" /><path d="M64 15.4H70L90 50L70 84.6H64" /></g>
      <path d="M50 31C50 31 37 46 37 55A13 13 0 0 0 63 55C63 46 50 31 50 31Z" fill="url(#honey)" />
    </svg>
    <span>Melzin</span>
  </div>
  <header class="sidebar-head"><h1 id="title">{list.title}</h1><span class="count" id="count">{list.count}</span></header>
  <div class="search">
    <Icon name="search" />
    <input type="search" id="search" placeholder="Search" aria-label="Search the designs" autocomplete="off" spellcheck="false" value={list.search} oninput={(event) => onSearch({ text: event.currentTarget.value })} onkeydown={onSearchKey} />
    <kbd aria-hidden="true">/</kbd>
  </div>
  {#if list.filters.length > 0}
    <div class="filters" role="group" aria-label="Sizes and themes to show">
      {#each list.filters as menu (menu.kind)}
        <FilterMenu {menu} {onFilter} />
      {/each}
    </div>
  {/if}
  {#if list.grouped}
    <div class="sections-bar" id="sections-bar">
      <span class="sections-label">Sections</span>
      <div class="sections-tools" role="group" aria-label="Every section">
        <button class="mini" id="unfold-all" type="button" title="Unfold every section" aria-label="Unfold every section" disabled={!list.can.unfold} onclick={() => onFold({ ids: listed(), folded: false })}><Icon name="unfold" /></button>
        <button class="mini" id="fold-all" type="button" title="Fold every section" aria-label="Fold every section" disabled={!list.can.fold} onclick={() => onFold({ ids: listed(), folded: true })}><Icon name="fold" /></button>
        <span class="mini-gap" aria-hidden="true"></span>
        <button class="mini" id="show-all" type="button" title="Show every section on the canvas" aria-label="Show every section" disabled={!list.can.show} onclick={() => onHide({ ids: list.all, hidden: false })}><Icon name="eye" /></button>
        <button class="mini" id="hide-all" type="button" title="Hide every section from the canvas" aria-label="Hide every section" disabled={!list.can.hide} onclick={() => onHide({ ids: list.all, hidden: true })}><Icon name="eyeOff" /></button>
      </div>
    </div>
  {/if}
  {#if list.noMatch}
    <p class="no-match" id="no-match">No design matches the search.</p>
  {/if}
  <nav class="list" class:is-grouped={list.grouped} id="list" aria-label="Designs by section">
    {#each list.sections as section (section.id)}
      <section class="group" class:is-folded={section.folded} class:is-hidden={section.hidden} class:has-selection={section.folded && section.selected}>
        <div class="group-head">
          <button bind:this={titles[section.id]} class="group-toggle" type="button" disabled={!list.grouped} aria-expanded={!section.folded} onclick={() => onFold({ ids: [section.id], folded: !section.folded })}><Icon name="chevron" /><span class="group-name">{titleOf(section)}</span><span class="group-count">{section.items.length}</span></button>
          {#if list.grouped}
            <button
              class="mini group-eye"
              type="button"
              title="{section.hidden ? 'Show on the canvas' : 'Hide from the canvas'} (Alt + click: this section alone)"
              aria-label="{section.hidden ? 'Show' : 'Hide'} {titleOf(section)}"
              onclick={(event) => (event.altKey ? onSolo({ id: section.id }) : onHide({ ids: [section.id], hidden: !section.hidden }))}><Icon name={section.hidden ? 'eyeOff' : 'eye'} /></button>
          {/if}
        </div>
        {#if section.description !== undefined}
          <p class="section-desc">{section.description}</p>
        {/if}
        <ul>
          {#each section.items as item (item.id)}
            <!-- Its name and size touch, as they did in the canvas's page before -->
            <li><button bind:this={rows[item.id]} class="item" type="button" title={item.description} aria-current={item.selected ? 'true' : undefined} onclick={() => onGo({ id: item.id })}><span class="name">{item.name}</span><span class="dims">{item.size}</span></button></li>
          {/each}
        </ul>
      </section>
    {/each}
  </nav>
  <p class="sidebar-hint">
    Drag or scroll to move, <kbd>Ctrl</kbd> + scroll or pinch to zoom, double-click a design to fit it, and click in the one selected to pick an element. <kbd>?</kbd> lists the shortcuts.
  </p>
</aside>

<!--
  A filter in the toolbar: a button that opens a menu above it, with a checkbox for each of the
  board's sizes (or themes), checked as the filters show them. The last one shown can't be unchecked.
  The core makes the menu (core/toolbar.ts), and says what a change does.
-->
<script lang="ts">
  import type { FilterChange, FilterMenu } from '../core/toolbar.ts'
  import Icon from './Icon.svelte'

  interface Props {
    menu: FilterMenu
    onFilter: (change: FilterChange) => void
  }

  let { menu, onFilter }: Props = $props()

  const TITLES = { sizes: 'Sizes to show', themes: 'Themes to show' }

  let button: HTMLButtonElement | undefined = $state()

  /** Puts the menu above its button, which is at the bottom of the screen, as it opens. */
  function place(event: ToggleEvent & { currentTarget: HTMLElement }): void {
    if (event.newState !== 'open' || button === undefined) return
    const box = button.getBoundingClientRect()
    event.currentTarget.style.left = `${Math.round(box.left)}px`
    event.currentTarget.style.bottom = `${Math.round(innerHeight - box.top + 8)}px`
  }
</script>

<button bind:this={button} class="tool" class:is-filtered={menu.filtered} id={menu.kind} type="button" popovertarget="{menu.kind}-menu" title={TITLES[menu.kind]}>
  <Icon name={menu.kind} /><span class="tool-label">{menu.label}</span>
</button>
<div class="menu" id="{menu.kind}-menu" popover="auto" role="group" aria-label={TITLES[menu.kind]} onbeforetoggle={place}>
  {#each menu.options as option (option.name)}
    <!-- Its parts touch, as they did in the canvas's page before, where its text reads "mobile390 × 844" -->
    <label class="menu-item"><input type="checkbox" value={option.name} checked={option.shown} disabled={option.last} onchange={(event) => onFilter({ kind: menu.kind, name: option.name, shown: event.currentTarget.checked })} /><span class="menu-name">{option.name}</span>{#if option.note !== null}<span class="menu-note">{option.note}</span>{/if}</label>
  {/each}
</div>

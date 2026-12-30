<!--
  The items of a list among a story's args, under its row (ArgRow.svelte): each with buttons that move it
  and take it out, and one that's an object or a list opens to its own rows, one at a time. A long list
  shows its first items, and all of them when asked.
-->
<script lang="ts">
  import { tick } from 'svelte'
  import { controlFor, itemName, moved, type Known } from '../core/args.ts'
  import { isObject, type Json } from '../core/json.ts'
  import type { ArgShape } from '../core/shapes.ts'
  import ArgRow from './ArgRow.svelte'
  import ArgRows from './ArgRows.svelte'
  import Icon from './Icon.svelte'

  interface Props {
    /** The list's name, as its row says it. */
    name: string
    items: readonly Json[]
    /** What each can be. */
    of: ArgShape
    /** The fewest there can be: then none can be taken out. */
    least: number
    /** What else the items' controls go by. */
    known: Known
    onEdit: (edit: { items: readonly Json[] }) => void
  }

  let { name, items, of, least, known, onEdit }: Props = $props()

  /** The items a long list shows at first. */
  const FIRST = 12
  let all = $state(false)
  /** The item open, by its place. */
  let open: number | null = $state(null)
  const shown = $derived(all || items.length <= FIRST + 1 ? items : items.slice(0, FIRST))

  let entries: HTMLElement | null | undefined = $state()

  const replace = (index: number, value: Json) => onEdit({ items: items.with(index, value) })

  /** Moves an item, and the focus with it when a key did, for the next press to move it further. */
  async function move({ detail }: MouseEvent, from: number, to: number): Promise<void> {
    if (open === from) open = to
    else if (open === to) open = from
    onEdit({ items: moved(items, from, to) })
    if (detail !== 0) return
    await tick()
    const [up, down] = entries?.children[to]?.querySelectorAll<HTMLButtonElement>('.entry-tools button') ?? []
    const [way, back] = to < from ? [up, down] : [down, up]
    ;(way?.disabled === true ? back : way)?.focus()
  }

  function takeOut(index: number): void {
    if (open === index) open = null
    else if (open !== null && open > index) open -= 1
    onEdit({ items: items.toSpliced(index, 1) })
  }
</script>

<ol class="entries" aria-label={name} bind:this={entries}>
  {#each shown as item, index}
    {@const opens = item !== null && ['object', 'list'].includes(controlFor(item, of).kind)}
    {@const label = `item ${index + 1} of ${name}`}
    {#snippet tools()}
      <span class="entry-tools">
        <button class="mini" type="button" title="Move it up" aria-label="Move {label} up" disabled={index === 0} onclick={(event) => void move(event, index, index - 1)}><span class="up"><Icon name="chevron" /></span></button>
        <button class="mini" type="button" title="Move it down" aria-label="Move {label} down" disabled={index === items.length - 1} onclick={(event) => void move(event, index, index + 1)}><Icon name="chevron" /></button>
        <button class="mini" type="button" title="Take it out" aria-label="Take item {index + 1} out of {name}" disabled={items.length <= least} onclick={() => takeOut(index)}><Icon name="close" /></button>
      </span>
    {/snippet}
    <li class="entry" class:is-open={opens && open === index}>
      {#if opens}
        <div class="entry-head">
          <button class="entry-name" type="button" aria-expanded={open === index} onclick={() => (open = open === index ? null : index)}><Icon name="chevron" /><span>{itemName(item, index)}</span></button>
          {@render tools()}
        </div>
        {#if open === index}
          <div class="entry-body" role="group" aria-label={itemName(item, index)}>
            {#if isObject(item)}
              <ArgRows object={item} shape={of} {known} onEdit={({ value }) => replace(index, value)} />
            {:else}
              <ArgRow name="items" {label} field={{ shape: of }} value={item} {known} onEdit={({ value }) => replace(index, value ?? [])} />
            {/if}
          </div>
        {/if}
      {:else}
        <div class="entry-value"><ArgRow name={String(index + 1)} {label} field={{ shape: of }} value={item} {known} {tools} onEdit={({ value }) => replace(index, value ?? null)} /></div>
      {/if}
    </li>
  {/each}
  {#if shown.length < items.length}
    <li class="entry"><button class="more" type="button" onclick={() => (all = true)}>Show all {items.length}</button></li>
  {/if}
</ol>

<style>
  .entries { margin: 0; padding: 0; border: 1px solid var(--m-line-soft); border-radius: 6px; list-style: none; }
  .entry + .entry { border-top: 1px solid var(--m-line-soft); }

  .entry-head { display: flex; align-items: center; padding-right: 4px; border-radius: 5px; }
  .entry-head:hover { background: var(--m-wash); }
  .entry-name { display: flex; flex: 1; align-items: center; gap: 4px; min-width: 0; height: 30px; padding: 0 4px 0 6px; border: 0; border-radius: 5px; background: none; color: var(--m-text); font: inherit; text-align: left; cursor: pointer; }
  .entry-name:focus-visible { outline-offset: -2px; }
  .entry-name span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .entry-name :global(svg) { flex: none; width: 14px; height: 14px; fill: none; stroke: var(--m-text-faint); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; transform: rotate(-90deg); transition: transform 0.12s; }
  .entry-name[aria-expanded='true'] :global(svg) { transform: none; }

  /* What moves an item or takes it out shows on the one that's pointed at, used or open, and always where nothing can point */
  .entry-tools { display: flex; flex: none; opacity: 0; }
  .entry:is(:hover, :focus-within, .is-open) > :is(.entry-head, .entry-value) .entry-tools { opacity: 1; }
  .up { display: contents; }
  .up :global(svg) { transform: rotate(180deg); }

  .entry-body { padding: 4px 8px 10px 24px; }
  .entry-value { --name: 20px; padding: 3px 4px 3px 10px; }

  .more { display: block; width: 100%; height: 30px; padding: 0 10px 0 24px; border: 0; border-radius: 5px; background: none; color: var(--m-text-soft); font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
  .more:hover { background: var(--m-wash); color: var(--m-text); }

  @media (hover: none) {
    .entry-tools { opacity: 1; }
  }
</style>

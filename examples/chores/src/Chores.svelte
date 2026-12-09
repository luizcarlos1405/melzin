<script lang="ts">
  import { SvelteMap } from 'svelte/reactivity'
  import AddChore from './AddChore.svelte'
  import { PRIORITIES, type Priority } from './priorities.ts'
  import { emptyText, progressText, shownChores } from './week.ts'

  interface Chore {
    /** Unique in the list: the rows are keyed by it. */
    id: string
    title: string
    done: boolean
    priority: Priority
  }

  interface Props {
    /** The week's chores, in the order to show them. Keep their places when they're done: a row would move away from the pointer. */
    chores: readonly Chore[]
    /** Which chores the list shows at first. From there, the view's own buttons change it. */
    show?: 'all' | 'open' | 'done'
    /**
     * Ticks a chore off, or puts it back: `done` is what it should become. Settles once the host has
     * saved it and sent the chores again, so a row never shows a tick that didn't count. If it
     * rejects, the row says so.
     */
    ontoggle: (change: { choreId: string; done: boolean }) => Promise<void>
    /** Adds a chore, not done yet. Settles once it's one of the chores, and rejects if it couldn't be added. */
    onadd: (chore: { title: string; priority: Priority }) => Promise<void>
  }

  let { chores, show = 'all', ontoggle, onadd }: Props = $props()

  const FILTERS = [
    { id: 'all', label: 'All' },
    { id: 'open', label: 'Open' },
    { id: 'done', label: 'Done' },
  ] as const

  const shown = $derived(shownChores(chores, show))
  const progress = $derived(progressText(chores))
  const empty = $derived(emptyText(chores, show))

  /**
   * The last change to each chore that couldn't be saved, by the chore's id: what `done` should have
   * become. The row says so while it isn't. Another click forgets it, and so does a change that's
   * saved, as when a click made before the answer came worked.
   */
  const unsaved = new SvelteMap<string, boolean>()

  /** How many changes to each chore are on their way, by the chore's id. */
  const saving = new SvelteMap<string, number>()

  async function toggle({ id, done }: Chore) {
    unsaved.delete(id)
    saving.set(id, (saving.get(id) ?? 0) + 1)
    try {
      await ontoggle({ choreId: id, done: !done })
      unsaved.delete(id)
    } catch {
      unsaved.set(id, !done)
    } finally {
      saving.set(id, (saving.get(id) ?? 1) - 1)
    }
  }

  async function add(chore: { title: string; priority: Priority }) {
    await onadd(chore)
    // It isn't done yet, so a list of only the done ones wouldn't show it.
    if (show === 'done') show = 'all'
  }
</script>

<main class="page">
  <header class="head">
    <h1 class="heading">Chores this week</h1>
    <div class="progress">
      {#if chores.length > 0}
        <div class="dots" aria-hidden="true">
          {#each chores as { id, done } (id)}
            <span class="dot" class:done></span>
          {/each}
        </div>
      {/if}
      <!-- A status, so a screen reader says how the week is going after each change. -->
      <p class="label" role="status">{progress}</p>
    </div>
  </header>

  <div class="filters" role="group" aria-label="Show">
    {#each FILTERS as { id, label }}
      <button type="button" class="filter" aria-pressed={id === show} onclick={() => (show = id)}>{label}</button>
    {/each}
  </div>

  <div class="list">
    {#if shown.length > 0}
      <ul class="chores">
        {#each shown as chore (chore.id)}
          <li class="chore" data-priority={chore.priority}>
            <!-- Not a double click's second click: under Open or Done, another chore may have taken this one's place by then. -->
            <button type="button" class="toggle" aria-pressed={chore.done} aria-busy={(saving.get(chore.id) ?? 0) > 0} onclick={(event) => event.detail < 2 && toggle(chore)}>
              <span class="tick">
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>
              </span>
              <span class="title">{chore.title}</span>
            </button>
            <span class="badge">{PRIORITIES[chore.priority]}</span>
            {#if unsaved.get(chore.id) === !chore.done}
              <p class="problem" role="alert">That didn't save. Try again.</p>
            {/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p class="empty">{empty}</p>
    {/if}

    <AddChore onadd={add} />
  </div>
</main>

<style>
  .page {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    margin-inline: auto;
    width: 100%;
    max-width: 36rem;
    padding: 2rem 1rem;
  }

  .head {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .heading {
    margin: 0;
    font-size: 1.5rem;
    line-height: 2rem;
    font-weight: 600;
    letter-spacing: -0.025em;
  }

  .progress {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .dots {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }

  .dot {
    width: 0.625rem;
    height: 0.625rem;
    border-radius: 9999px;
    background: var(--zinc-300);
    transition: background-color 300ms;
  }

  .dot.done {
    background: var(--brand-500);
  }

  .label {
    flex-shrink: 0;
    margin: 0;
    color: var(--zinc-600);
    font-size: 0.875rem;
    line-height: 1.25rem;
  }

  .filters {
    display: flex;
    align-self: flex-start;
    gap: 0.25rem;
    border-radius: 9999px;
    padding: 0.25rem;
    background: var(--zinc-100);
  }

  .filter {
    cursor: pointer;
    border: 0;
    border-radius: 9999px;
    padding: 0.375rem 0.875rem;
    background: transparent;
    color: var(--zinc-600);
    font: inherit;
    font-size: 0.875rem;
    line-height: 1.25rem;
    font-weight: 500;
    transition:
      background-color 150ms,
      color 150ms;
  }

  .filter:hover {
    color: var(--zinc-900);
  }

  /* The outline shows only in forced colors, which leave out the background. */
  .filter[aria-pressed='true'] {
    outline: 2px solid transparent;
    background: white;
    color: var(--zinc-900);
    box-shadow:
      0 1px 3px 0 rgb(0 0 0 / 0.1),
      0 1px 2px -1px rgb(0 0 0 / 0.1);
  }

  .list {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .chores {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .chore {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: 0.75rem;
    border: 1px solid var(--zinc-200);
    border-left: 4px solid var(--zinc-300);
    border-radius: 0.75rem;
    padding-right: 0.75rem;
    background: white;
    box-shadow: 0 1px 2px 0 rgb(0 0 0 / 0.05);
  }

  .chore[data-priority='high'] {
    border-left-color: var(--red-500);
  }

  .chore[data-priority='low'] {
    border-left-color: var(--sky-300);
  }

  /* The tick and the title are one button, as tall as the row, so there's more to hit than a circle. */
  .toggle {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
    cursor: pointer;
    border: 0;
    border-radius: 0.5rem;
    padding: 0.75rem 0 0.75rem 0.75rem;
    background: transparent;
    color: var(--zinc-900);
    font: inherit;
    font-size: 0.9375rem;
    text-align: left;
  }

  .tick {
    display: grid;
    flex-shrink: 0;
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
    border: 2px solid var(--zinc-300);
    border-radius: 9999px;
    color: white;
    transition:
      background-color 150ms,
      border-color 150ms;
  }

  .tick svg {
    width: 0.875rem;
    height: 0.875rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
    opacity: 0;
  }

  .toggle:hover .tick {
    border-color: var(--brand-500);
  }

  .toggle[aria-pressed='true'] .tick {
    border-color: var(--brand-600);
    background: var(--brand-600);
  }

  .toggle[aria-pressed='true'] svg {
    opacity: 1;
  }

  /* While its change is on its way, the ring is dashed, and stands off a ticked one's green. */
  .toggle[aria-busy='true'] .tick {
    border-style: dashed;
    border-color: var(--brand-600);
    padding: 2px;
    background-clip: content-box;
  }

  .title {
    min-width: 0;
    overflow-wrap: anywhere;
    text-wrap: pretty;
  }

  .toggle[aria-pressed='true'] .title {
    color: var(--zinc-500);
    text-decoration: line-through;
  }

  .badge {
    flex-shrink: 0;
    border-radius: 9999px;
    padding: 0.125rem 0.5rem;
    background: var(--zinc-100);
    color: var(--zinc-600);
    font-size: 0.75rem;
    line-height: 1rem;
    font-weight: 500;
  }

  .chore[data-priority='high'] .badge {
    background: var(--red-50);
    color: var(--red-700);
  }

  .chore[data-priority='low'] .badge {
    background: var(--sky-50);
    color: var(--sky-700);
  }

  /* On a line of its own, under the title. */
  .problem {
    flex-basis: 100%;
    margin: 0;
    padding: 0 0 0.75rem 3rem;
    color: var(--red-700);
    font-size: 0.875rem;
    line-height: 1.25rem;
  }

  .filter:focus-visible,
  .toggle:focus-visible {
    outline: 2px solid var(--brand-600);
    outline-offset: 2px;
  }

  /* Inside the row, which the button fills. */
  .toggle:focus-visible {
    outline-offset: -2px;
  }

  .empty {
    margin: 0;
    border: 1px dashed var(--zinc-300);
    border-radius: 0.75rem;
    padding: 2.5rem 1rem;
    color: var(--zinc-600);
    font-size: 0.875rem;
    line-height: 1.25rem;
    text-align: center;
  }

  /* From 40rem (640px), wider than a phone. */
  @media (width >= 40rem) {
    .page {
      padding-block: 3rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .dot,
    .filter,
    .tick {
      transition: none;
    }
  }
</style>

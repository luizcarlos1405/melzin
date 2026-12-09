<script lang="ts">
  import { tick } from 'svelte'
  import { PRIORITIES, type Priority } from './priorities.ts'

  interface Props {
    /** Whether the form shows at first. From there, the view's own buttons open and close it. */
    open?: boolean
    /**
     * Adds a chore, its title trimmed and never empty. Settles once the host has it: the form then
     * clears for the next one. If it rejects, the form says so and keeps what was typed.
     */
    onadd: (chore: { title: string; priority: Priority }) => Promise<void>
  }

  let { open = false, onadd }: Props = $props()
  const id = $props.id()

  /** What stopped the last try: it had no title, or the host couldn't add it. */
  let problem = $state<'no title' | 'not added'>()
  let sending = $state(false)
  let opener = $state<HTMLButtonElement>()
  let titleField = $state<HTMLInputElement>()

  async function openForm() {
    open = true
    await tick()
    titleField?.focus()
  }

  async function closeForm() {
    open = false
    problem = undefined
    await tick()
    opener?.focus()
  }

  async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault()
    const form = event.currentTarget
    // Its named controls: the title, and the value of the priority picked.
    const { title, priority } = Object.fromEntries(new FormData(form)) as { title: string; priority: Priority }
    // To the title, for the next chore or another try: now, since the reader may be elsewhere by the answer.
    titleField?.focus()
    if (title.trim() === '') {
      problem = 'no title'
      return
    }
    problem = undefined
    sending = true
    try {
      await onadd({ title: title.trim(), priority })
      form.reset()
    } catch {
      problem = 'not added'
    } finally {
      sending = false
    }
  }
</script>

{#if open}
  <!-- novalidate, so a missing title gets the message below, which the design has, not the browser's. -->
  <form class="form" novalidate onsubmit={submit}>
    <div class="field">
      <label class="label" for="{id}-title">What needs doing?</label>
      <input
        class="input"
        id="{id}-title"
        name="title"
        required
        autocomplete="off"
        readonly={sending}
        aria-invalid={problem === 'no title'}
        aria-describedby={problem === 'no title' ? `${id}-problem` : undefined}
        oninput={() => (problem = undefined)}
        bind:this={titleField}
      />
      {#if problem === 'no title'}
        <p class="problem" id="{id}-problem" role="alert">Say what needs doing first.</p>
      {/if}
    </div>

    <fieldset class="priorities" disabled={sending}>
      <legend class="label">When?</legend>
      {#each Object.entries(PRIORITIES) as [priority, label]}
        <label class="priority" data-priority={priority}>
          <input type="radio" name="priority" value={priority} defaultChecked={priority === 'normal'} />{label}
        </label>
      {/each}
    </fieldset>

    {#if problem === 'not added'}
      <p class="problem" role="alert">That didn't get added. Try again.</p>
    {/if}

    <div class="actions">
      <button type="button" class="button cancel" disabled={sending} onclick={closeForm}>Cancel</button>
      <button class="button submit" disabled={sending}>{sending ? 'Adding…' : 'Add chore'}</button>
    </div>
  </form>
{:else}
  <button type="button" class="open" onclick={openForm} bind:this={opener}>
    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>
    Add a chore
  </button>
{/if}

<style>
  /* Its icon and text line up with the ticks and titles of the list above it. */
  .open {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    width: 100%;
    cursor: pointer;
    border: 0;
    border-radius: 0.75rem;
    padding: 0.75rem 0.75rem 0.75rem 1rem;
    background: transparent;
    color: var(--brand-700);
    font: inherit;
    font-size: 0.9375rem;
    font-weight: 500;
    text-align: left;
    transition: background-color 150ms;
  }

  .open svg {
    width: 1.5rem;
    height: 1.5rem;
    padding: 0.25rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
  }

  .open:hover {
    background: var(--brand-100);
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    border: 1px solid var(--zinc-200);
    border-radius: 0.75rem;
    padding: 1rem;
    background: white;
    box-shadow: 0 1px 2px 0 rgb(0 0 0 / 0.05);
  }

  .label {
    display: block;
    margin-bottom: 0.375rem;
    padding: 0;
    color: var(--zinc-600);
    font-size: 0.875rem;
    line-height: 1.25rem;
    font-weight: 500;
  }

  /* 1rem, so a phone doesn't zoom in on it. */
  .input {
    width: 100%;
    border: 1px solid var(--zinc-300);
    border-radius: 0.5rem;
    padding: 0.5rem 0.75rem;
    background: white;
    color: var(--zinc-900);
    font: inherit;
    font-size: 1rem;
    line-height: 1.5rem;
  }

  .problem {
    margin: 0;
    color: var(--red-700);
    font-size: 0.875rem;
    line-height: 1.25rem;
  }

  .input + .problem {
    margin-top: 0.375rem;
  }

  .priorities {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: 0;
    border: 0;
    padding: 0;
    min-width: 0;
  }

  .priority {
    position: relative;
    cursor: pointer;
    border: 1px solid var(--zinc-300);
    border-radius: 9999px;
    padding: 0.375rem 0.875rem;
    color: var(--zinc-600);
    font-size: 0.875rem;
    line-height: 1.25rem;
    font-weight: 500;
    transition:
      background-color 150ms,
      border-color 150ms,
      color 150ms;
  }

  /* The radio is the whole pill, unseen: the pill shows which one is chosen, and which has the focus. */
  .priority input {
    position: absolute;
    inset: 0;
    margin: 0;
    cursor: pointer;
    appearance: none;
    border-radius: inherit;
    outline-offset: 3px;
  }

  .priority:hover {
    color: var(--zinc-900);
  }

  /* The outline shows only in forced colors, which leave out the background. */
  .priority:has(:checked) {
    outline: 2px solid transparent;
    border-color: var(--zinc-600);
    background: var(--zinc-100);
    color: var(--zinc-900);
  }

  .priority[data-priority='high']:has(:checked) {
    border-color: var(--red-500);
    background: var(--red-50);
    color: var(--red-700);
  }

  .priority[data-priority='low']:has(:checked) {
    border-color: var(--sky-700);
    background: var(--sky-50);
    color: var(--sky-700);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }

  .button {
    cursor: pointer;
    border: 0;
    border-radius: 0.5rem;
    padding: 0.5rem 1rem;
    font: inherit;
    font-size: 0.875rem;
    line-height: 1.25rem;
    font-weight: 600;
    transition: background-color 150ms;
  }

  .cancel {
    background: transparent;
    color: var(--zinc-600);
  }

  .cancel:hover {
    background: var(--zinc-100);
  }

  /* About as wide as "Add chore", so it stays as it is while it says "Adding…". */
  .submit {
    min-width: 6.25rem;
    background: var(--brand-700);
    color: white;
  }

  .submit:hover {
    background: var(--brand-800);
  }

  .button:disabled {
    cursor: default;
    opacity: 0.6;
  }

  .open:focus-visible,
  .input:focus-visible,
  .priority input:focus-visible,
  .button:focus-visible {
    outline: 2px solid var(--brand-600);
  }

  .input[aria-invalid='true'] {
    border-color: var(--red-500);
    outline-color: var(--red-500);
  }

  .button:focus-visible {
    outline-offset: 2px;
  }

  @media (prefers-reduced-motion: reduce) {
    .open,
    .priority,
    .button {
      transition: none;
    }
  }
</style>

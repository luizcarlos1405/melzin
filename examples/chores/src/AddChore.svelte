<script lang="ts">
  import { tick } from 'svelte'
  import { PRIORITIES } from './priorities.ts'

  interface Props {
    /** Whether the form shows at first. From there, the view's own buttons open and close it. */
    open?: boolean
  }

  let { open = false }: Props = $props()
  const id = $props.id()

  /** Whether the reader tried to add a chore without saying what it is. */
  let missing = $state(false)
  let opener = $state<HTMLButtonElement>()
  let titleField = $state<HTMLInputElement>()

  async function openForm() {
    open = true
    await tick()
    titleField?.focus()
  }

  async function closeForm() {
    open = false
    missing = false
    await tick()
    opener?.focus()
  }

  function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault()
    const { title } = Object.fromEntries(new FormData(event.currentTarget)) as { title: string }
    missing = title.trim() === ''
    if (missing) titleField?.focus()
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
        aria-invalid={missing}
        aria-describedby={missing ? `${id}-problem` : undefined}
        oninput={() => (missing = false)}
        bind:this={titleField}
      />
      {#if missing}
        <p class="problem" id="{id}-problem" role="alert">Say what needs doing first.</p>
      {/if}
    </div>

    <fieldset class="priorities">
      <legend class="label">When?</legend>
      {#each Object.entries(PRIORITIES) as [priority, label]}
        <label class="priority" data-priority={priority}>
          <input type="radio" name="priority" value={priority} defaultChecked={priority === 'normal'} />{label}
        </label>
      {/each}
    </fieldset>

    <div class="actions">
      <button type="button" class="button cancel" onclick={closeForm}>Cancel</button>
      <button class="button submit">Add chore</button>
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
    margin: 0.375rem 0 0;
    color: var(--red-700);
    font-size: 0.875rem;
    line-height: 1.25rem;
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

  .priority:has(:checked) {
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

  .submit {
    background: var(--brand-700);
    color: white;
  }

  .submit:hover {
    background: var(--brand-800);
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

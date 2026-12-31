<!--
  The args of a design's story in the panel (#9, #16), which an edit changes in every frame of the story:
  each has a control for what its type says it can be (ArgRow.svelte), or shows as JSON (ArgJson.svelte).
  The buttons over them try the view with data that it may not hold, in the same frames: long texts, no
  items, many, nothing that can be missing. One pressed stays so while its args are edited further, and
  pressed again puts the story's back.
-->
<script lang="ts">
  import type { Json } from '../core/json.ts'
  import type { PanelArgs } from '../core/panel.ts'
  import ArgJson from './ArgJson.svelte'
  import ArgRow from './ArgRow.svelte'
  import { keepFocus } from './keep-focus.ts'

  interface Props {
    /** The story, by its ref: another one's rows start afresh, with nothing open or half typed. */
    story: string | null
    /** Its args, each edited or not, and a wait until its frame says them. */
    args: PanelArgs
    onEdit: (edit: { name: string; value: Json }) => void
    onLeaveOut: (arg: { name: string }) => void
    onReset: (arg: { name: string }) => void
    onResetAll: () => void
    onTry: (one: { label: string }) => void
  }

  let { story, args, onEdit, onLeaveOut, onReset, onResetAll, onTry }: Props = $props()

  let asJson = $state(false)
  /** How many times all of them changed at once: what's half typed as JSON goes then. */
  let changes = $state(0)

  function edit(name: string, value: Json | undefined): void {
    if (value === undefined) onLeaveOut({ name })
    else onEdit({ name, value })
  }
</script>

<!-- The listener is for the buttons in it, which a key clicks too -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<section class="args" aria-labelledby="args-title" onclick={keepFocus}>
  <div class="args-head">
    <h3 id="args-title">Args</h3>
    <span class="args-note">every frame of the story</span>
    {#if args.kind === 'shown' && args.list.length > 0}
      <button class="text-button" type="button" aria-pressed={asJson} title={asJson ? 'Show a control for each' : 'Edit them as JSON'} onclick={() => (asJson = !asJson)}>JSON</button>
    {/if}
    {#if args.kind === 'shown' && args.edited}
      <button class="text-button" type="button" title="Put every arg back as the story sets it" onclick={() => { changes += 1; onResetAll() }}>Reset</button>
    {/if}
  </div>

  {#if args.kind === 'waiting'}
    <p class="args-empty">They show once its page has loaded.</p>
  {:else if args.kind === 'shown'}
    {#if args.tries.length > 0}
      <div class="tries" role="group" aria-label="Try the view with">
        {#each args.tries as { label, tried } (label)}
          <button class="try" type="button" aria-pressed={tried} title={tried ? 'Put the story’s args back' : `Try the view with it: ${label.toLowerCase()}`} onclick={() => { changes += 1; onTry({ label }) }}>{label}</button>
        {/each}
      </div>
    {/if}

    {#if args.list.length === 0 && args.callbacks.length === 0}
      <p class="args-empty">The story sets none.</p>
    {:else}
      <div class="fields">
        {#key story}
          {#if asJson}
            {#each args.list as arg (`${changes}\n${arg.name}`)}
              <ArgJson name={arg.name} json={arg.value === undefined ? undefined : arg.json} fixed={arg.fixed} edited={arg.edited} onEdit={({ value }) => edit(arg.name, value)} onReset={() => onReset({ name: arg.name })} />
            {/each}
          {:else}
            {#each args.list as arg (arg.name)}
              <ArgRow name={arg.name} field={arg.field} value={arg.value} known={args.known} fixed={arg.fixed} edited={arg.edited} onEdit={({ value }) => edit(arg.name, value)} onReset={() => onReset({ name: arg.name })} />
            {/each}
          {/if}
        {/key}
        {#if args.callbacks.length > 0}
          <p class="callbacks">
            {#each args.callbacks as name, index (name)}{index === 0 ? '' : ', '}<code>{name}</code>{/each}: what {args.callbacks.length === 1 ? 'it’s' : 'they’re'} called with shows in the events.
          </p>
        {/if}
      </div>
    {/if}
  {/if}
</section>

<style>
  .args { --name: 102px; display: flex; flex-direction: column; min-height: 0; }

  .args-head { display: flex; flex: none; align-items: baseline; gap: 4px; padding: 10px 12px 6px 16px; }
  .args-head h3 { margin: 0 4px 0 0; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--m-text-soft); }
  .args-note { flex: 1; font-size: 12px; color: var(--m-text-faint); }

  .text-button { padding: 2px 6px; border: 0; border-radius: 5px; background: none; color: var(--m-text-soft); font: inherit; font-size: 12px; cursor: pointer; }
  .text-button:hover { background: var(--m-wash); color: var(--m-text); }
  .text-button[aria-pressed='true'] { background: var(--m-accent-wash); color: var(--m-accent-text); }

  /* What to try the view with: one at a time, pressed while it's what the frames show */
  .tries { display: flex; flex: none; flex-wrap: wrap; gap: 6px; padding: 2px 12px 12px 16px; }
  .try { height: 24px; padding: 0 9px; border: 1px solid var(--m-line); border-radius: 12px; background: none; color: var(--m-text-soft); font: inherit; font-size: 12px; cursor: pointer; }
  .try:hover { border-color: var(--m-text-faint); color: var(--m-text); }
  .try[aria-pressed='true'] { border-color: transparent; background: var(--m-accent); color: var(--m-on-accent); }

  /* A row for each arg: its name, and its control at the right of it */
  .fields { display: flex; flex-direction: column; gap: 6px; min-height: 0; overflow-y: auto; padding: 0 12px 12px 16px; scrollbar-width: thin; scrollbar-color: var(--m-line) transparent; }
  .callbacks { flex: none; margin: 6px 0 0; font-size: 12px; line-height: 1.5; color: var(--m-text-faint); overflow-wrap: anywhere; }
  .callbacks code { font: 12px/1.5 var(--mono); color: var(--m-text-soft); }
  .args-empty { margin: 0; padding: 0 16px 12px; font-size: 12px; line-height: 1.5; color: var(--m-text-faint); }

  /* A phone's sheet scrolls as a whole */
  @media (max-width: 600px) {
    .fields { overflow: visible; }
  }
</style>

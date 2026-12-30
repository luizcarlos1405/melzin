<!--
  The panel for a design (#9), at the canvas's right for the design selected, and beside a design
  opened on its own: its story's args (ArgControls.svelte), which an edit changes in every frame of the
  story until the tab reloads, and what happened in its frame, the callbacks its view called and the
  links, forms and pages it would have gone to. The core says what it shows (core/panel.ts), and the
  shell what its buttons do.
-->
<script lang="ts">
  import type { PanelArgs, PanelEntry, PanelView } from '../core/panel.ts'
  import ArgControls from './ArgControls.svelte'
  import Icon from './Icon.svelte'

  interface Props {
    /** The design selected, as the panel names it; null when none is. */
    design: PanelView['design']
    /** Whether it's in use on the canvas: clicks and keys go to its page. */
    using: boolean
    /** Its story's args, each edited or not; none for a page, and a wait until its frame says them. */
    args: PanelArgs
    /** What happened in its frame, oldest first, with marks where its page loaded or its story rendered again. */
    events: PanelEntry[]
    /** How many events, the marks left out. */
    count: number
    /** Uses the design, or stops using it; none where its page always takes clicks and keys, as opened on its own. */
    onUse?: () => void
    onClose: () => void
    /** An arg edited: what its control says, as JSON's value. */
    onEdit: (edit: { name: string; value: unknown }) => void
    /** An arg left out, as one that can be missing is. */
    onLeaveOut: (arg: { name: string }) => void
    onResetArg: (arg: { name: string }) => void
    onResetArgs: () => void
    /** The story tried with something its frame offers, by its name, or no more. */
    onTry: (one: { label: string }) => void
    onClear: () => void
  }

  let { design, using, args, events, count, onUse, onClose, onEdit, onLeaveOut, onResetArg, onResetArgs, onTry, onClear }: Props = $props()

  /** The log, which follows what's added at its end while it's scrolled there. */
  let log: HTMLElement | null | undefined = $state() // null once it's gone, with no design selected
  let atEnd = true
  $effect.pre(() => {
    void events.length
    if (log != null) atEnd = log.scrollTop + log.clientHeight >= log.scrollHeight - 8
  })
  $effect(() => {
    void events.length
    if (log != null && atEnd) log.scrollTop = log.scrollHeight
  })
</script>

<aside class="panel" id="panel" aria-label="The design selected">
  {#if design === null}
    <header class="panel-head">
      <div class="panel-name">
        <h2>No design selected</h2>
        <p>Click one on the canvas</p>
      </div>
      <button class="mini" type="button" title="Hide the panel (P)" aria-label="Hide the panel" onclick={() => onClose()}><Icon name="close" /></button>
    </header>
    <p class="panel-empty">Its story’s args show here, to edit, and what happens in its frame: the callbacks its view calls, and the links and forms it would follow.</p>
  {:else}
    <header class="panel-head">
      <div class="panel-name">
        <h2>{design.name}</h2>
        {#if design.frame !== ''}<p>{design.frame}</p>{/if}
      </div>
      {#if onUse !== undefined}
        <button class="use" type="button" aria-pressed={using} title={using ? 'Stop using the design (U, Esc)' : 'Use the design: clicks and keys go to its page (U)'} onclick={() => onUse?.()}><Icon name="use" />Use</button>
      {/if}
      <button class="mini" type="button" title="Hide the panel (P)" aria-label="Hide the panel" onclick={() => onClose()}><Icon name="close" /></button>
    </header>
    {#if design.ref !== null}<p class="panel-ref" title={design.ref}>{design.ref}</p>{/if}

    {#if args.kind !== 'none'}
      <div class="part part--args"><ArgControls story={design.ref} {args} {onEdit} {onLeaveOut} onReset={onResetArg} onResetAll={onResetArgs} {onTry} /></div>
    {/if}

    <section class="part part--events" aria-labelledby="events-title">
      <div class="part-head">
        <h3 id="events-title">Events</h3>
        <span class="part-count">{count}</span>
        <span class="part-note">this frame</span>
        {#if events.length > 0}
          <button class="text-button" type="button" title="Empty the log: what happens next goes on" onclick={() => onClear()}>Clear</button>
        {/if}
      </div>
      <div class="log" role="log" aria-labelledby="events-title" bind:this={log}>
        {#if events.length === 0}
          <p class="part-empty">Nothing yet. The callbacks its view calls show here, and the links and forms it would follow.</p>
        {:else}
          <ol>
            {#each events as entry (entry.key)}
              {#if entry.kind === 'mark'}
                <li class="entry-break">{entry.text} · {entry.time}</li>
              {:else}
                <li class="entry" class:entry--page={entry.kind === 'link' || entry.kind === 'form' || entry.kind === 'navigation'} class:entry--error={entry.kind === 'error'}>
                  <span class="entry-what">
                    {#if entry.kind === 'call'}
                      <code class="entry-call">{entry.prop}</code><code class="entry-value"><span class="paren">(</span>{entry.shown}<span class="paren">)</span></code>
                    {:else if entry.kind === 'link'}
                      <Icon name="link" /><span class="entry-kind">Link</span> <code class="entry-value">{entry.url}</code>
                      {#if entry.label !== ''}<span class="entry-text">“{entry.label}”</span>{/if}
                      {#if entry.target !== null}<span class="entry-text">in {entry.target}</span>{/if}
                    {:else if entry.kind === 'form'}
                      <Icon name="send" /><span class="entry-kind">Form</span> <code class="entry-value">{entry.method} {entry.url === '' ? '(its own page)' : entry.url}</code>
                      {#if entry.fields !== ''}<code class="entry-value">{entry.fields}</code>{/if}
                      {#if entry.target !== null}<span class="entry-text">in {entry.target}</span>{/if}
                    {:else if entry.kind === 'navigation'}
                      <Icon name="open" /><span class="entry-kind">Page</span> <code class="entry-value">{entry.url}</code>
                      {#if entry.target !== null}<span class="entry-text">in {entry.target}</span>{/if}
                    {:else}
                      <Icon name="alert" /><span class="entry-kind">Error</span> <code class="entry-value">{entry.message}</code>
                    {/if}
                  </span>
                  {#if entry.play}<span class="tag" title="The story's play did it">play</span>{/if}
                  <time class="entry-time">{entry.time}</time>
                </li>
              {/if}
            {/each}
          </ol>
        {/if}
      </div>
    </section>

    <p class="panel-hint">{args.kind === 'shown' ? 'Edits last until the tab reloads. ' : ''}Links and forms are logged here, not followed.</p>
  {/if}
</aside>

<style>
  .panel {
    --mono: ui-monospace, SFMono-Regular, Menlo, monospace;
    --danger: #fca5a5; /* 9:1 on the panel */
    display: flex;
    flex: none;
    flex-direction: column;
    width: 340px;
    min-height: 0;
    border-left: 1px solid var(--m-line-soft);
    background: var(--m-panel);
    font-size: 13px;
  }

  /* The design's name, the size and theme of its frame, and what the commands call its story */
  .panel-head { display: flex; align-items: center; gap: 6px; padding: 14px 12px 0 16px; }
  .panel-name { flex: 1; min-width: 0; }
  .panel-name h2 { margin: 0; font-size: 16px; font-weight: 800; line-height: 1.25; overflow-wrap: anywhere; }
  .panel-name p { margin: 2px 0 0; font-size: 12px; color: var(--m-text-soft); }
  .panel-ref { margin: 6px 16px 0; overflow: hidden; font: 11px/1.5 var(--mono); color: var(--m-text-faint); white-space: nowrap; text-overflow: ellipsis; }
  .panel-empty { margin: 0; padding: 14px 16px; font-size: 13px; line-height: 1.5; color: var(--m-text-soft); }

  /* Use: while it's pressed, clicks and keys on the canvas go to the design's page */
  .use {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 10px 0 8px;
    border: 1px solid var(--m-line);
    border-radius: 14px;
    background: var(--m-raised);
    color: var(--m-text);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }

  .use:hover { border-color: var(--m-text-faint); }
  .use[aria-pressed='true'] { border-color: transparent; background: var(--m-accent); color: var(--m-on-accent); }
  .use :global(svg) { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }

  /* Its two parts, each with a title bar: the args take what they need, up to most of the panel, and the events the rest */
  .part { display: flex; flex-direction: column; min-height: 0; margin-top: 14px; border-top: 1px solid var(--m-line-soft); }
  .part--args { flex: 0 1 auto; max-height: 65%; }
  .part--events { flex: 1 1 0; }
  .part--args + .part--events { margin-top: 0; }

  .part-head { display: flex; flex: none; align-items: baseline; gap: 8px; padding: 10px 12px 6px 16px; }
  .part-head h3 { margin: 0; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--m-text-soft); }
  .part-count { font-size: 12px; color: var(--m-text-faint); font-variant-numeric: tabular-nums; }
  .part-note { flex: 1; font-size: 12px; color: var(--m-text-faint); }
  .part-empty { margin: 0; padding: 0 16px 12px; font-size: 12px; line-height: 1.5; color: var(--m-text-faint); }

  .text-button {
    padding: 2px 6px;
    border: 0;
    border-radius: 5px;
    background: none;
    color: var(--m-text-soft);
    font: inherit;
    font-size: 12px;
    cursor: pointer;
  }

  .text-button:hover { background: var(--m-wash); color: var(--m-text); }

  /* The events, oldest first, as a log reads */
  .log { flex: 1; min-height: 0; overflow-y: auto; padding: 0 12px 8px 16px; scrollbar-width: thin; scrollbar-color: var(--m-line) transparent; }
  .log .part-empty { padding: 0 0 12px; }
  .log ol { margin: 0; padding: 0; list-style: none; }

  .entry { display: flex; align-items: baseline; gap: 8px; padding: 6px 0; border-top: 1px solid var(--m-line-soft); }
  .entry:first-child { border-top: 0; }
  .entry-what { flex: 1; min-width: 0; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
  .entry-call { font: 600 12px/1.5 var(--mono); color: var(--m-accent-text); }
  .entry-value { font: 12px/1.5 var(--mono); color: var(--m-text); }
  .entry-kind { margin-right: 2px; font-weight: 600; color: var(--m-text-soft); }
  .entry-text { color: var(--m-text-soft); }
  .paren { color: var(--m-text-soft); }
  .entry-time { flex: none; font-size: 11px; color: var(--m-text-faint); font-variant-numeric: tabular-nums; }

  .entry :global(svg) {
    width: 13px;
    height: 13px;
    margin-right: 5px;
    vertical-align: -2px;
    fill: none;
    stroke: var(--m-text-soft);
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .entry--error .entry-kind, .entry--error .entry-value { color: var(--danger); }
  .entry--error :global(svg) { stroke: var(--danger); }

  /* What a story's play did, as against what was done on the canvas */
  .tag { flex: none; padding: 0 5px; border: 1px solid var(--m-line); border-radius: 4px; font-size: 11px; line-height: 16px; color: var(--m-text-soft); }

  .entry-break {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 0;
    font-size: 11px;
    color: var(--m-text-faint);
  }

  .entry-break::before, .entry-break::after { content: ''; flex: 1; height: 1px; background: var(--m-line-soft); }

  .panel-hint { flex: none; margin: 0; padding: 10px 16px 14px; border-top: 1px solid var(--m-line-soft); font-size: 12px; line-height: 1.5; color: var(--m-text-soft); }

  /* A phone's: a sheet over the canvas's lower part, which scrolls as a whole */
  @media (max-width: 600px) {
    .panel {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      width: auto;
      height: 60%;
      overflow-y: auto;
      border-top: 1px solid var(--m-line);
      border-left: 0;
      border-radius: 12px 12px 0 0;
      box-shadow: var(--m-float);
    }

    .panel > *, .part--args, .part--events { flex: none; max-height: none; }
    .log { overflow: visible; }
  }
</style>

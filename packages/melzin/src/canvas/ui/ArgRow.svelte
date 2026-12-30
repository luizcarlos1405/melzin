<!--
  A row of a story's args in the panel (#16): the name of an arg, or of a member of one, and the control
  for what it can be (core/args.ts). An object's members are rows under it, and a list's items open to
  theirs. A cross leaves out what can be missing, and what isn't set is dashed, until something is given to
  it. An arg that's edited has an arrow after its name, which says so and puts it back as the story sets it.
-->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { canGrow, cleared, controlFor, ofLength, startOf, type Known } from '../core/args.ts'
  import { isDate, isObject, type Json } from '../core/json.ts'
  import { instantOf, localText } from '../core/local-time.ts'
  import { canStart, type ArgField } from '../core/shapes.ts'
  import ArgItems from './ArgItems.svelte'
  import ArgRows from './ArgRows.svelte'
  import Icon from './Icon.svelte'

  interface Props {
    name: string
    /** What it's called in words, when it's in a list and its name only says where: 'item 2 of tags'. */
    label?: string
    /** What it can be. */
    field: ArgField
    /** What it is; undefined when it isn't set. */
    value: Json | undefined
    /** What else its control goes by. */
    known: Known
    /** What it is instead when JSON can't hold it, so it can't be edited. */
    fixed?: string | undefined
    /** An edit sets it, or leaves it out, rather than the story. */
    edited?: boolean
    /** What else there is to do with it, at the end of its row. */
    tools?: Snippet
    /** What it's to be; undefined: left out. */
    onEdit: (edit: { value: Json | undefined }) => void
    onReset?: () => void
  }

  let { name, label, field, value, known, fixed, edited = false, tools, onEdit, onReset }: Props = $props()

  const id = $props.id()
  const called = $derived(label ?? name)
  const control = $derived(controlFor(value, field.shape))
  const list = $derived(control.kind === 'list' ? { items: control.items, of: control.of, name: label === undefined ? name : undefined, among: known.args } : undefined)
  const isSet = $derived(value !== undefined && value !== null)
  const missing = $derived(value === null ? 'null' : 'not set')
  const clear = $derived(cleared(field))
  /** The instant a new date starts at. */
  const now = () => new Date().toISOString()

  /** What's typed, while it's typed: the field shows it rather than the value, which is behind when it isn't a number or a date yet. */
  let draft: string | null = $state(null)

  function typed(text: string): void {
    draft = text
    if (control.kind === 'text') return onEdit({ value: text })
    if (control.kind === 'date') {
      const instant = instantOf(text, known.timeZone)
      if (instant !== null) onEdit({ value: { $date: instant } })
    } else if (text.trim() !== '' && !Number.isNaN(Number(text))) onEdit({ value: Number(text) })
  }

  const text = $derived(draft ?? (!isSet ? '' : isDate(value) ? localText(value.$date, known.timeZone) : String(value)))

  /** The rows a text takes at about 30 characters a row, up to 8, where the browser can't fit the field to it. */
  const rowsOf = (text: string) => Math.min(8, text.split('\n').reduce((rows, line) => rows + Math.max(1, Math.ceil(line.length / 30)), 0))
</script>

{#snippet words()}{#each name.split(/(?<=[a-z\d])(?=[A-Z])/) as word, index (index)}{#if index > 0}<wbr />{/if}{word}{/each}{/snippet}

<div class="field" class:is-edited={edited}>
  <div class="head" class:can-reset={onReset !== undefined}>
    {#if fixed !== undefined || control.kind === 'json' || control.kind === 'list' || control.kind === 'object' || (control.kind === 'choice' && control.inRow)}
      <span class="name" id="{id}-name">{@render words()}</span>
    {:else}
      <label class="name" for={id}>{@render words()}</label>
    {/if}
    {#if edited}
      <button class="mini reset" type="button" title="Put it back as the story sets it" aria-label="Put {name} back as the story sets it" onclick={() => onReset?.()}><Icon name="reset" /></button>
    {/if}
  </div>

  <div class="value">
    {#if fixed !== undefined}
      <p class="fixed">Not JSON, so it can’t be edited here: {fixed}.</p>
    {:else if control.kind === 'json'}
      <p class="fixed">{missing}</p>
    {:else if !isSet && (control.kind === 'list' || control.kind === 'object')}
      <button class="input is-missing set" type="button" title="Set it" aria-label="Set {called}" disabled={!canStart(field.shape)} onclick={() => onEdit({ value: startOf(field.shape, now(), name) })}>{missing}<Icon name="plus" /></button>
    {:else if control.kind === 'text'}
      <textarea class="input" class:is-missing={!isSet} {id} rows={rowsOf(text)} spellcheck="false" aria-label={label} placeholder={isSet ? undefined : missing} value={text} oninput={(event) => typed(event.currentTarget.value)} onblur={() => (draft = null)}></textarea>
    {:else if control.kind === 'number'}
      <!-- The wheel scrolls the panel, rather than change the number -->
      <input class="input input--number" class:is-missing={!isSet} {id} type="number" step="any" aria-label={label} placeholder={missing} value={text} oninput={(event) => typed(event.currentTarget.value)} onblur={() => (draft = null)} onwheel={(event) => event.currentTarget.blur()} />
    {:else if control.kind === 'date'}
      <input class="input input--date" class:is-missing={!isSet} {id} type="datetime-local" step="any" aria-label={label} value={text} oninput={(event) => typed(event.currentTarget.value)} onblur={() => (draft = null)} />
    {:else if control.kind === 'switch'}
      <!-- Not set, it's as the view takes it then, so the first click changes it -->
      <input class="switch" class:is-missing={!isSet} {id} type="checkbox" role="switch" aria-label={label} aria-describedby={isSet ? undefined : `${id}-missing`} checked={(isSet ? value : field.default) === true} onchange={(event) => onEdit({ value: event.currentTarget.checked })} />
      {#if !isSet}<span class="missing" id="{id}-missing">{missing}</span>{/if}
    {:else if control.kind === 'choice' && control.inRow}
      <div class="choices" class:is-missing={!isSet} role="radiogroup" aria-labelledby="{id}-name">
        {#each control.of as one (one)}
          <label class="choice"><input type="radio" name={id} checked={one === value} onchange={() => onEdit({ value: one })} />{String(one)}</label>
        {/each}
      </div>
    {:else if control.kind === 'choice'}
      {@const of = control.of}
      <span class="select">
        <select class="input" class:is-missing={!isSet} {id} aria-label={label} value={isSet ? of.findIndex((one) => one === value) : -1} onchange={(event) => onEdit({ value: of[Number(event.currentTarget.value)] })}>
          {#if !isSet}<option value={-1} disabled>{missing}</option>{/if}
          {#each of as one, index (one)}<option value={index}>{String(one)}</option>{/each}
        </select>
        <Icon name="chevron" />
      </span>
    {:else if control.kind === 'list' && list !== undefined}
      {@const { items, least, most } = control}
      <div class="stepper" role="group" aria-labelledby="{id}-name">
        <button class="mini" type="button" title="Take the last item out" aria-label="Take the last item out of {called}" disabled={items.length <= least} onclick={() => onEdit({ value: items.slice(0, -1) })}><Icon name="minus" /></button>
        <input
          class="stepper-count"
          inputmode="numeric"
          aria-label="How many items {called} has"
          value={items.length}
          onchange={(event) => {
            const count = Number.parseInt(event.currentTarget.value, 10)
            const next = Number.isNaN(count) ? items : ofLength(list, Math.max(least, Math.min(most, count)), now(), known.keys)
            event.currentTarget.value = String(next.length)
            if (next.length !== items.length) onEdit({ value: next })
          }}
        />
        <button class="mini" type="button" title="Add an item, like the last" aria-label="Add an item to {called}, like the last" disabled={items.length >= most || !canGrow(list, known.keys)} onclick={() => onEdit({ value: ofLength(list, items.length + 1, now(), known.keys) })}><Icon name="plus" /></button>
      </div>
    {/if}

    {#if (isSet && clear.can) || tools !== undefined}
      <span class="value-end">
        {#if isSet && clear.can}
          <button class="mini leave" type="button" title={clear.to === null ? 'Make it null' : 'Leave it out'} aria-label={clear.to === null ? `Make ${called} null` : `Leave ${called} out`} onclick={() => onEdit({ value: clear.to })}><Icon name="close" /></button>
        {/if}
        {@render tools?.()}
      </span>
    {/if}
  </div>

  {#if fixed === undefined && isObject(value) && control.kind === 'object' && control.members.length > 0}
    <div class="under under--box" role="group" aria-labelledby="{id}-name"><ArgRows object={value} shape={field.shape} {known} {onEdit} /></div>
  {:else if fixed === undefined && isSet && control.kind === 'list' && control.items.length > 0}
    <div class="under"><ArgItems name={called} items={control.items} of={control.of} least={control.least} {known} onEdit={(edit) => onEdit({ value: edit.items })} /></div>
  {/if}
</div>

<style>
  .field { display: grid; flex: none; grid-template-columns: var(--name) minmax(0, 1fr); gap: 0 8px; align-items: start; }
  .head { display: flex; align-items: flex-start; min-width: 0; }
  .name { padding: 6px 0; font: 12px/18px var(--mono); color: var(--m-text-soft); overflow-wrap: anywhere; }
  .value { display: flex; align-items: center; gap: 4px; min-height: 30px; }
  .value-end { display: flex; flex: none; }
  .value-end:first-child { margin-left: auto; }
  .under { grid-column: 1 / -1; min-width: 0; margin: 4px 0 2px; }
  .under--box { padding: 8px; border: 1px solid var(--m-line-soft); border-radius: 6px; }

  /* Edited: the arrow that puts it back shows after its name, which leaves it room, so nothing moves as it's typed */
  .can-reset .name { max-width: calc(var(--name) - 22px); }
  .reset { width: 20px; margin: 3px 0 3px 2px; }
  .is-edited > .head > .name, .reset { color: var(--m-accent-text); }

  .fixed, .missing { margin: 0; font-size: 12px; line-height: 1.5; color: var(--m-text-faint); overflow-wrap: anywhere; }
  .fixed { padding: 6px 0; }
  .missing { margin-left: 6px; }
  .leave { color: var(--m-text-faint); }

  .input {
    display: block;
    width: 100%;
    min-width: 0;
    height: 30px;
    margin: 0;
    padding: 5px 8px;
    border: 1px solid var(--m-line-soft);
    border-radius: 6px;
    background: var(--m-canvas);
    color: var(--m-text);
    font: 13px/18px var(--m-font);
    font-weight: 500;
  }

  textarea.input { height: auto; max-height: 156px; resize: none; field-sizing: content; scrollbar-width: thin; scrollbar-color: var(--m-line) transparent; }
  .input:hover { border-color: var(--m-line); }
  .input:focus { border-color: var(--m-accent); outline: none; box-shadow: 0 0 0 3px var(--m-accent-wash); }
  .input::placeholder { color: var(--m-text-faint); opacity: 1; }
  .input.is-missing { border-style: dashed; border-color: var(--m-line); background: none; }
  .input.is-missing:focus { border-color: var(--m-accent); }
  .input--number { width: 88px; font-variant-numeric: tabular-nums; appearance: textfield; }
  .input--number::-webkit-inner-spin-button { appearance: none; }
  .input--date { width: auto; font-variant-numeric: tabular-nums; }
  .input--date.is-missing { color: var(--m-text-faint); }

  .set { display: flex; align-items: center; justify-content: space-between; color: var(--m-text-faint); text-align: left; cursor: pointer; }
  .set:hover:not(:disabled) { color: var(--m-text); }
  .set:disabled { cursor: default; }
  .set :global(svg) { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
  .set:disabled :global(svg) { display: none; }

  /* One of a few values: side by side when they fit, else in a menu */
  .choices { display: flex; gap: 2px; padding: 2px; border: 1px solid var(--m-line-soft); border-radius: 6px; background: var(--m-canvas); }
  .choices.is-missing { border-style: dashed; border-color: var(--m-line); background: none; }
  .choice { position: relative; padding: 3px 8px; border-radius: 4px; font-size: 12px; line-height: 18px; color: var(--m-text-soft); white-space: nowrap; cursor: pointer; }
  .choice:hover { color: var(--m-text); }
  .choice:has(:checked) { background: var(--m-line); color: var(--m-text); }
  .choice:has(:focus-visible) { outline: 2px solid var(--m-accent); outline-offset: 1px; }
  .choice input { position: absolute; opacity: 0; }

  .select { position: relative; display: block; flex: 1; min-width: 0; }
  .select .input { padding-right: 28px; text-overflow: ellipsis; appearance: none; cursor: pointer; }
  .select .input.is-missing { color: var(--m-text-faint); }
  .select :global(svg) { position: absolute; top: 8px; right: 8px; width: 14px; height: 14px; fill: none; stroke: var(--m-text-soft); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }

  .switch { position: relative; flex: none; width: 34px; height: 20px; margin: 0; border-radius: 10px; background: var(--m-line); appearance: none; cursor: pointer; transition: background 0.12s; }
  .switch::before { content: ''; position: absolute; top: 3px; left: 3px; width: 14px; height: 14px; border-radius: 50%; background: var(--m-text-soft); transition: transform 0.12s; }
  .switch:checked { background: var(--m-accent); }
  .switch:checked::before { background: var(--m-on-accent); transform: translateX(14px); }
  .switch.is-missing { background: none; outline: 1px dashed var(--m-line); outline-offset: -1px; }
  .switch.is-missing:focus-visible { outline: 2px solid var(--m-accent); outline-offset: 2px; }
  .switch.is-missing::before { background: var(--m-line); }

  /* How many items a list has */
  .stepper { display: flex; align-items: center; height: 30px; padding: 0 2px; border: 1px solid var(--m-line-soft); border-radius: 6px; background: var(--m-canvas); }
  .stepper-count { width: 34px; padding: 0; border: 0; background: none; color: var(--m-text); font: 13px/18px var(--m-font); font-weight: 500; font-variant-numeric: tabular-nums; text-align: center; outline: none; }
  .stepper:has(.stepper-count:focus) { border-color: var(--m-accent); box-shadow: 0 0 0 3px var(--m-accent-wash); }
</style>

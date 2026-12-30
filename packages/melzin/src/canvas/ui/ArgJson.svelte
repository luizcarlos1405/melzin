<!--
  A row of a story's args in the panel as JSON (#9): an arg's name, with an arrow after it that puts an
  edited one back, and its value in a field, sent as it's typed whenever it's JSON. What isn't stays in the
  field, and says why.
-->
<script lang="ts">
  import type { Json } from '../core/json.ts'
  import Icon from './Icon.svelte'

  interface Props {
    name: string
    /** Its value as JSON; undefined when it isn't set. */
    json: string | undefined
    /** What it is instead when JSON can't hold it, so it can't be edited. */
    fixed?: string | undefined
    /** An edit sets it, or leaves it out, rather than the story. */
    edited: boolean
    onEdit: (edit: { value: Json }) => void
    onReset: () => void
  }

  let { name, json, fixed, edited, onEdit, onReset }: Props = $props()

  const id = $props.id()
  /** What's typed, while it's typed or isn't JSON: the field shows it rather than the arg. */
  let draft: string | null = $state(null)
  /** Why what's typed isn't JSON. */
  let wrong: string | null = $state(null)
  const text = $derived(draft ?? json ?? '')

  function typed(text: string): void {
    draft = text
    let value: Json
    try {
      value = JSON.parse(text) as Json
    } catch (error) {
      wrong = error instanceof Error ? error.message : String(error)
      return
    }
    wrong = null
    onEdit({ value })
  }

  /** Done typing: the field shows the arg as its frame says it, unless what's typed isn't JSON. */
  function left(): void {
    if (text.trim() === '') wrong = null
    if (wrong === null) draft = null
  }

  function reset(): void {
    draft = null
    wrong = null
    onReset()
  }

  /** The rows a field takes for its text, up to 10: each line, and what it wraps to at about 42 characters a row. */
  const rowsOf = (text: string) => Math.min(10, text.split('\n').reduce((rows, line) => rows + Math.max(1, Math.ceil(line.length / 42)), 0))
</script>

<div class="arg" class:is-edited={edited} class:is-wrong={wrong !== null}>
  <div class="arg-head">
    <label class="arg-name" for={id}>{name}</label>
    {#if edited}
      <button class="mini reset" type="button" title="Put it back as the story sets it" aria-label="Put {name} back as the story sets it" onclick={reset}><Icon name="reset" /></button>
    {/if}
  </div>
  {#if fixed === undefined}
    <textarea
      class="code"
      class:is-missing={json === undefined}
      {id}
      rows={rowsOf(text)}
      spellcheck="false"
      placeholder={json === undefined ? 'not set' : undefined}
      aria-invalid={wrong !== null}
      aria-describedby={wrong === null ? undefined : `${id}-wrong`}
      value={text}
      oninput={(event) => typed(event.currentTarget.value)}
      onblur={left}
    ></textarea>
    {#if wrong !== null}
      <p class="arg-wrong" id="{id}-wrong">Not JSON: {wrong}. The frames show the last that was.</p>
    {/if}
  {:else}
    <p class="arg-fixed">Not JSON, so it can’t be edited here: {fixed}.</p>
  {/if}
</div>

<style>
  .arg { padding: 0 0 6px; }
  .arg-head { display: flex; align-items: center; min-height: 24px; }
  .arg-name { min-width: 0; font: 12px/18px var(--mono); color: var(--m-text-soft); overflow-wrap: anywhere; }
  .reset { width: 20px; margin-left: 2px; }
  .is-edited .arg-name, .reset { color: var(--m-accent-text); }
  .arg-fixed { margin: 0; font-size: 12px; line-height: 1.5; color: var(--m-text-faint); overflow-wrap: anywhere; }
  .arg-wrong { margin: 4px 0 0; font-size: 12px; line-height: 1.5; color: var(--danger); overflow-wrap: anywhere; }

  .code {
    display: block;
    box-sizing: border-box;
    width: 100%;
    margin: 0;
    padding: 6px 8px;
    border: 1px solid var(--m-line-soft);
    border-radius: 6px;
    background: var(--m-canvas);
    color: var(--m-text);
    font: 12px/1.5 var(--mono);
    resize: vertical;
    scrollbar-width: thin;
    scrollbar-color: var(--m-line) transparent;
  }

  .code::placeholder { color: var(--m-text-faint); opacity: 1; }
  .code.is-missing { border-style: dashed; border-color: var(--m-line); background: none; }
  .code:focus { border-color: var(--m-accent); outline: none; box-shadow: 0 0 0 3px var(--m-accent-wash); }
  .is-wrong .code, .is-wrong .code:focus { border-color: var(--danger); }
</style>

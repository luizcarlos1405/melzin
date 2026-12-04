<!-- Props typed in place: a default, $bindable, a snippet, a callback and a rest prop. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import Heart from './icons/Heart.svelte'

  let {
    label,
    count = 0,
    value = $bindable(''),
    children,
    onchange,
    ...rest
  }: {
    /** What the field is for. Shown above it. */
    label: string
    /** How many, so far. */
    count?: number
    value?: string
    children?: Snippet
    /** The value, each time it changes. */
    onchange?: (value: string) => void
  } = $props()
</script>

<label {...rest}>
  <Heart />
  {label} ({count})
  <input bind:value oninput={() => onchange?.(value)} />
  {@render children?.()}
</label>

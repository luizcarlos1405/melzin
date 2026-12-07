<script lang="ts">
  import type { Snippet } from 'svelte'

  interface Props {
    label: string
    votes?: number
    onvote?: (vote: { label: string }) => void
    children?: Snippet
  }
  let { label, votes = 0, onvote, children }: Props = $props()
  let open = $state(false)
  let total = $derived(`${votes} ${votes === 1 ? 'vote' : 'votes'}`)
</script>

<button type="button" onclick={() => (open = !open)}>{label}: {total}</button>
{#if open}
  <button type="button" onclick={() => onvote?.({ label })}>Vote</button>
  {@render children?.()}
{/if}

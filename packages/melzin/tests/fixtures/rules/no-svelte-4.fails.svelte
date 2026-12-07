<script lang="ts">
  import { createEventDispatcher } from 'svelte'

  export let label: string
  export let votes = 0
  let open = false
  const dispatch = createEventDispatcher()
  $: total = `${votes} ${votes === 1 ? 'vote' : 'votes'}`
</script>

<button type="button" on:click={() => (open = !open)}>{label}: {total}</button>
{#if open}
  <button type="button" on:click={() => dispatch('vote', { label })}>Vote</button>
  <slot />
{/if}

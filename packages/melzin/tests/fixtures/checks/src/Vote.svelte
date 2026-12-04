<script lang="ts">
  let { onvote }: { onvote: () => void } = $props()
  let voted = $state(false)
</script>

<button onclick={() => { voted = true; onvote() }}>Vote</button>
{#if voted}<p>Thanks!</p>{/if}

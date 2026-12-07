<script lang="ts">
  let { closesAt, now }: { closesAt: string; now: number } = $props()
  const left = $derived(new Date(closesAt).getTime() - now)
  let pressedAt = 0
</script>

<button type="button" onpointerdown={() => (pressedAt = performance.now())}>{left > 0 ? 'Open' : 'Closed'}</button>

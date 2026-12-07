<script lang="ts">
  let { closesAt }: { closesAt: number } = $props()
  const left = $derived(closesAt - Date.now())
</script>

<p>{left > 0 ? 'Open' : 'Closed'}</p>
<footer>{new Date().getFullYear()}</footer>

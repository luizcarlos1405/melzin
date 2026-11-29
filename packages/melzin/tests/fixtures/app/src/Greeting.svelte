<script lang="ts">
  import { getContext } from 'svelte'

  let { name }: { name: string } = $props()
  const greeting = getContext<string>('greeting')
</script>

<p class="greeting">{greeting}, {name}!</p>

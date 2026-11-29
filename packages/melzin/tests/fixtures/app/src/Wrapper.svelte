<script lang="ts">
  import type { Snippet } from 'svelte'

  let { name, children }: { name: string; children: Snippet } = $props()
</script>

<div class="wrapper" data-name={name}>{@render children()}</div>

<!--
  A story's view as the canvas's page holds it, for the stories of the list and the panel (a
  decorator): as tall as the window, beside a canvas with nothing on it, at its left or its right.
-->
<script lang="ts">
  import type { Snippet } from 'svelte'

  let { children, side = 'left' }: { children: Snippet; side?: 'left' | 'right' } = $props()
</script>

<div class="app">
  {#if side === 'right'}<main class="viewport" aria-label="Canvas"></main>{/if}
  {@render children()}
  {#if side === 'left'}<main class="viewport" aria-label="Canvas"></main>{/if}
</div>

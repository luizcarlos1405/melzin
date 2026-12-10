<!--
  A story's view as the canvas's page holds it, for the stories of the list (a decorator): as tall as
  the window, beside a canvas with nothing on it.
-->
<script lang="ts">
  import type { Snippet } from 'svelte'

  let { children }: { children: Snippet } = $props()
</script>

<div class="app">
  {@render children()}
  <main class="viewport" aria-label="Canvas"></main>
</div>

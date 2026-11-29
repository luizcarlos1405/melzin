<!--
  One layer of a story: a decorator with the layer it wraps as its children, or, at the core, the
  story's component with the story's args.
-->
<svelte:options runes />

<script>
  import Layer from './Layer.svelte'

  // A layer from decorate.ts: its component, its props, and the layer it wraps, if any
  let { Component, props, inner } = $props()
</script>

{#if inner}
  <Component {...props}>
    <Layer {...inner} />
  </Component>
{:else}
  <Component {...props} />
{/if}

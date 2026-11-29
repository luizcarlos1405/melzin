<!--
  The root of every frame: the story's layers inside an error boundary, so an error while the story
  renders or in its effects is reported instead of leaving a blank frame.
-->
<svelte:options runes />

<script>
  import Layer from './Layer.svelte'

  // layer: the outermost layer (see decorate.ts); onerror: called with what the boundary caught
  let { layer, onerror } = $props()
</script>

<svelte:boundary {onerror}>
  <Layer {...layer} />
</svelte:boundary>

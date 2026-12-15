<!--
  The root of every frame: the story's layers inside an error boundary, so an error while the story
  renders or in its effects is reported instead of leaving a blank frame. `show` puts new layers in
  place, as the args change: the components that stay keep their state.
-->
<svelte:options runes />

<script module>
  /**
   * The story's args as deep state, made by the project's own Svelte, as a parent's `$state` is: a
   * view that changes part of a prop, as with `items.push(item)` on a `$bindable` one, shows it.
   */
  export function stateOf(args) {
    const state = $state(args)
    return state
  }
</script>

<script>
  import { untrack } from 'svelte'
  import Layer from './Layer.svelte'

  // layer: the outermost layer at first (see decorate.ts); onerror: called with what the boundary caught
  let { layer: first, onerror } = $props()
  let layer = $state.raw(untrack(() => first))

  /** Shows these layers in place of the ones shown. */
  export function show(next) {
    layer = next
  }
</script>

<svelte:boundary {onerror}>
  <Layer {...layer} />
</svelte:boundary>

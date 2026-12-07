<script lang="ts">
  export let count = 0
</script>

<button type="button" on:click={() => (count -= 1)}>−</button>
<button type="button" on:click={() => (count = 0)}>{count}</button>
<button type="button" on:click={() => (count += 1)}>+</button>

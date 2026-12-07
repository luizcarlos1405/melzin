<script lang="ts">
  let { options }: { options: { id: string; label: string }[] } = $props()
</script>

{#each options as option}
  <label>{option.label} <input name={option.id} /></label>
{/each}

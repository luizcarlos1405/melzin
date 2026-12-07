<script lang="ts">
  interface Props {
    options: { id: string; label: string }[]
    tags: string[]
  }
  let { options, tags }: Props = $props()
  const SIZES = ['S', 'M', 'L']
</script>

{#each options as option (option.id)}
  <label>{option.label} <input name={option.id} /></label>
{/each}
{#each tags as tag}
  <span>{tag}</span>
{/each}
{#each SIZES as size}
  <button type="button">{size}</button>
{/each}

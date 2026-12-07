<script lang="ts">
  interface Props {
    id: string
    onvote: (id: string) => void
    onmove?: (id: string, to: number) => void
  }
  let { id, onvote, onmove }: Props = $props()
</script>

<button type="button" onclick={() => onvote(id)}>Vote</button>
<button type="button" onclick={() => onmove?.(id, 0)}>To the top</button>

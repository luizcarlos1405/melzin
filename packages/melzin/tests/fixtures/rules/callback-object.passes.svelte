<script lang="ts">
  interface Props {
    id: string
    onvote: (event: { id: string }) => void
    onmove?: (event: { id: string; to: number }) => void
    onkeydown?: (event: KeyboardEvent) => void
  }
  let { id, onvote, onmove, onkeydown }: Props = $props()
</script>

<button type="button" {onkeydown} onclick={() => onvote({ id })}>Vote</button>
<button type="button" onclick={() => onmove?.({ id, to: 0 })}>To the top</button>

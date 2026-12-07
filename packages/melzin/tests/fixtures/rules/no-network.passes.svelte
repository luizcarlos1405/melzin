<script lang="ts">
  let { id, votes, onvote }: { id: string; votes: number; onvote: (vote: { id: string }) => void } = $props()
</script>

<button type="button" onclick={() => onvote({ id })}>Vote ({votes})</button>

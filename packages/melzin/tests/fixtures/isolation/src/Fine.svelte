<script lang="ts">
  import { label } from './api.ts'
  let { votes, onvote }: { votes: number; onvote: (vote: { votes: number }) => void } = $props()
</script>

<button type="button" onclick={() => onvote({ votes: votes + 1 })}>{label(votes)}</button>

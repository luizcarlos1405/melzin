<script lang="ts">
  import { label, vote } from './api.ts'
  let { votes }: { votes: number } = $props()
  // eslint-disable-next-line melzin/no-random -- it's a decoration
  const tilt = Math.random()
</script>

<button type="button" style:rotate="{tilt}deg" onclick={() => vote(votes + 1)}>{label(votes)}</button>

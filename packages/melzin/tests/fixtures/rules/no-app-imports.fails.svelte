<script lang="ts">
  import { goto } from '$app/navigation'
  import { page } from '$app/state'
  import { countVotes } from '$lib/server/polls'
</script>

<button type="button" onclick={() => goto(`/polls/${page.params.id}`)}>{countVotes(page.params.id)} votes</button>

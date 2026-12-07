<script>
  import Poll from '$lib/Poll.svelte'
  let voted = $state(localStorage.getItem('voted'))
</script>

<Poll question="Lunch at noon?" all="/polls" onvote={({ answer }) => localStorage.setItem('voted', (voted = answer))} />
{#each ['Yes', 'No'] as answer}
  <p>{answer}: {voted === answer ? 1 : 0}</p>
{/each}
<a href="/polls/new">New poll</a>

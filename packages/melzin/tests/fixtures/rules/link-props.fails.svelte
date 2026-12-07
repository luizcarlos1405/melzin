<script lang="ts">
  let { polls }: { polls: { id: string; title: string }[] } = $props()
</script>

<a href="/polls">All polls</a>
{#each polls as poll (poll.id)}
  <a href={`/polls/${poll.id}`}>{poll.title}</a>
{/each}

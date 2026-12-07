<script lang="ts">
  interface Props {
    allHref?: string
    polls: { id: string; title: string; href: string }[]
  }
  let { allHref = '/polls', polls }: Props = $props()
</script>

<a href={allHref}>All polls</a>
{#each polls as poll (poll.id)}
  <a href={poll.href}>{poll.title}</a>
{/each}
<a href="https://svelte.dev">Made with Svelte</a>

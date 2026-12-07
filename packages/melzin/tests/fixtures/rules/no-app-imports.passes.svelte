<script lang="ts">
  import type { Poll } from '$lib/server/polls'
  import { plural } from './text.ts'
  let { poll, href }: { poll: Poll; href: string } = $props()
</script>

<a {href}>{poll.votes} {plural('vote', poll.votes)}</a>

<script lang="ts">
  let { votes, closesAt }: { votes: number; closesAt: Date } = $props()
  const day = new Intl.DateTimeFormat(undefined, { weekday: 'long' })
</script>

<p>{votes.toLocaleString()} votes, until {day.format(closesAt)}</p>

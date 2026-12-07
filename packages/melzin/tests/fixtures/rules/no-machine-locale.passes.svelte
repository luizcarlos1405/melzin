<script lang="ts">
  let { votes, closesAt, locale }: { votes: number; closesAt: Date; locale: string } = $props()
  const day = $derived(new Intl.DateTimeFormat(locale, { weekday: 'long' }))
</script>

<p>{votes.toLocaleString(locale)} votes, until {day.format(closesAt)}</p>

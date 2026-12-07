<script lang="ts">
  let { id }: { id: string } = $props()
  let votes = $state(0)
  $effect(() => {
    const live = new EventSource(`/polls/${id}/live`)
    live.onmessage = ({ data }) => (votes = Number(data))
    return () => live.close()
  })
  const vote = () => fetch(`/polls/${id}/votes`, { method: 'POST' })
</script>

<button type="button" onclick={vote}>Vote ({votes})</button>

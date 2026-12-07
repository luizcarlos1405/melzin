<script lang="ts">
  const tab = location.hash
</script>

<button type="button" aria-pressed={tab === '#votes'} onclick={() => (window.location.href = '/votes')}>Votes</button>
<button type="button" onclick={() => history.back()}>Back</button>

<script lang="ts">
  let open = $state(localStorage.getItem('open') === 'yes')
  const seen = document.cookie.includes('seen')
</script>

<details bind:open>
  <summary>{seen ? 'More' : 'New: more'}</summary>
</details>

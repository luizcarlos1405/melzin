<script lang="ts">
  let { onsubmit }: { onsubmit?: (event: { email: string }) => void } = $props()
  let email = $state('')
  let sent = $state(false)
</script>

<form
  onsubmit={(event) => {
    event.preventDefault()
    sent = true
    onsubmit?.({ email })
  }}
>
  <label>Email <input type="email" bind:value={email} /></label>
  <button>Subscribe</button>
  {#if sent}<p role="status">Subscribed {email}</p>{/if}
</form>

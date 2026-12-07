<script lang="ts">
  interface Props {
    open?: boolean
    ontoggle?: (details: { open: boolean }) => void
  }
  let { open = false, ontoggle }: Props = $props()
</script>

<details {open} ontoggle={(event) => ontoggle?.({ open: event.currentTarget.open })}>
  <summary>More</summary>
</details>

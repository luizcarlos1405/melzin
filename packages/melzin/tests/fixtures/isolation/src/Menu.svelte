<script lang="ts">
  import { open } from './menu.ts'
  let { label }: { label: string } = $props()
</script>

<button type="button" onclick={open}>{label}</button>

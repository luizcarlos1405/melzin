<script lang="ts">
  import { go } from './nav.ts'
  let { label }: { label: string } = $props()
</script>

<button type="button" onclick={() => go('/')}>{label}</button>

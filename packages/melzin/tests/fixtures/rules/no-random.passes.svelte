<script lang="ts">
  let { tilt = 0 }: { tilt?: number } = $props()
  const id = $props.id()
</script>

<label for={id} style:rotate="{Math.round(tilt)}deg">Name</label>
<input {id} />

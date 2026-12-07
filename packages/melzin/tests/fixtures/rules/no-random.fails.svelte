<script lang="ts">
  const id = crypto.randomUUID()
  const tilt = Math.random() * 4
</script>

<label for={id} style:rotate="{tilt}deg">Name</label>
<input {id} />

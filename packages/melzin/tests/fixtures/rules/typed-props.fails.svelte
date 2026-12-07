<script lang="ts">
  let { title, done = false } = $props()
</script>

<h2 class:done>{title}</h2>

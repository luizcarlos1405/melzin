<script lang="ts">
  let { open = false, html }: { open?: boolean; html: string } = $props()
</script>

<nav class="menu" class:open>{@html html}</nav>

<style>
  .menu {
    display: none;
  }
  .menu.open {
    display: block;
  }
  :global([data-theme='dark']) .menu {
    color: white;
  }
  .menu :global(a) {
    color: inherit;
  }
</style>

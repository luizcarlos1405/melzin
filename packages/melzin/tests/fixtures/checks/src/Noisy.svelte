<script lang="ts">
  let { label }: { label: string } = $props()
  // Something the view didn't expect, said only in the dark theme
  if (document.documentElement.dataset.theme === 'dark') console.error(`No icon for ${label} in the dark theme`)
</script>

<span>{label}</span>

<script lang="ts">
  // A prop's name, not the browser's
  let { location, backHref }: { location: { city: string }; backHref: string } = $props()
</script>

<a href={backHref}>Back</a>
<p>{location.city}</p>

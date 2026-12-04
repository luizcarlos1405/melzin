<!-- JavaScript with no types: the names come from the destructuring. -->
<script>
  let { title, items = [], header, onpick } = $props()
</script>

<section>
  {@render header?.()}
  <h2>{title}</h2>
  <svg viewBox="0 0 8 8" aria-hidden="true"><circle cx="4" cy="4" r="4" /></svg>
  <ul>
    {#each items as item}
      <li><button type="button" onclick={() => onpick(item)}>{item}</button></li>
    {/each}
  </ul>
</section>

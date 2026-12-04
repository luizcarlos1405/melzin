<script lang="ts">
  import type { CardProps } from './card.ts'

  let { title, tone = 'plain', onopen }: CardProps = $props()
</script>

<button type="button" class={tone} onclick={() => onopen?.()}>{title}</button>

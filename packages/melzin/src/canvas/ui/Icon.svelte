<!--
  An icon of the canvas's (icons.ts), stroked in the text's colour by canvas.css. It's hidden from
  screen readers: the button it's in says what it does.
-->
<script lang="ts">
  import { ICONS, type IconName } from './icons.ts'

  interface Props {
    name: IconName
  }

  let { name }: Props = $props()
</script>

<svg viewBox="0 0 24 24" aria-hidden="true">{@html ICONS[name]}</svg>

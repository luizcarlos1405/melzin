<script lang="ts">
  interface Props {
    title: string
    done?: boolean
  }
  let { title, done = false }: Props = $props()
</script>

<h2 class:done>{title}</h2>

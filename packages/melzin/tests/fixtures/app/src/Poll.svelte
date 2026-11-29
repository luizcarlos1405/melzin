<script lang="ts">
  interface Option {
    id: string
    label: string
    votes: number
  }
  interface Props {
    question: string
    options: Option[]
    tone?: string
    onvote: (event: { optionId: string }) => void
  }

  let { question, options, tone = 'plain', onvote }: Props = $props()
  let voted = $state<string | null>(null)
</script>

<section class="poll" data-tone={tone}>
  <h1>{question}</h1>
  {#if options.length === 0}
    <p class="empty">No options yet.</p>
  {:else}
    <ul>
      {#each options as option (option.id)}
        <li>
          <span class="label">{option.label}</span>
          <span class="votes">{option.votes}</span>
          <button
            type="button"
            aria-label="Vote for {option.label}"
            onclick={() => {
              voted = option.id
              onvote({ optionId: option.id })
            }}>Vote</button
          >
        </li>
      {/each}
    </ul>
  {/if}
  {#if voted}<p class="thanks">Thanks for voting for {options.find((option) => option.id === voted)?.label}!</p>{/if}
</section>

<style>
  h1 {
    color: var(--brand);
  }
</style>

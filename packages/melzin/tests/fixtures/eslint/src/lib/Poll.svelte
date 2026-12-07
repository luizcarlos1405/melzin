<script>
  /** @type {{ question: string, all: string, onvote: (vote: { answer: string }) => void }} */
  let { question, all, onvote } = $props()
  const today = new Date()
  // eslint-disable-next-line melzin/no-random -- the note never hangs quite straight
  const tilt = Math.random()
</script>

<h1 style:rotate="{tilt}deg">{question}</h1>
<!-- eslint-disable-next-line melzin/no-machine-locale -- each voter reads the date their way -->
<p>{today.toLocaleDateString()}</p>
{#each ['Yes', 'No'] as answer}
  <button onclick={() => onvote({ answer })}>{answer}</button>
{/each}
<a href={all}>All polls</a>
<a href="mailto:?body={location.href}">Share</a>

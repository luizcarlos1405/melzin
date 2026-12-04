<script lang="ts">
  interface PollOption {
    /** What a vote for it sends back, like "pizza". Unique in the poll: the rows are keyed by it. */
    id: string
    /** Like "Pizza". */
    label: string
    /** One emoji for its tile, like "🍕". */
    emoji: string
    /** Its votes, formatted for the reader, like "1,284,031". */
    votes: string
    /** Its share of all votes, like "42%". */
    percent: string
  }

  interface Props {
    question: string
    /**
     * The choices, in the poll's order. Never sort them by votes: a row would move away from the
     * pointer that's about to vote on it.
     */
    options: readonly PollOption[]
    /** Like "12 votes", or "No votes yet". */
    totalLabel: string
    /**
     * The option the reader's vote went to, by its id, once the host has it: after the server counted
     * the vote, never before. Its row says "Your vote", and the header thanks the reader for it.
     */
    votedId?: string
    /**
     * One vote for an option. Every click is a vote, so the host counts each one it gets, and marks
     * it with votedId once it has counted.
     */
    onvote: (vote: { optionId: string }) => void
  }

  let { question, options, totalLabel, votedId, onvote }: Props = $props()

  // Found by id, so the mark stays on its option when the host sends new counts or moves the options,
  // and goes while the options don't have it.
  const voted = $derived(options.find((option) => option.id === votedId))
</script>

<main class="page">
  <section class="poll">
    <div class="head">
      <p class="pill"><span class="pill-dot"></span>Quick poll</p>
      <h1 class="question">{question}</h1>
      {#if options.length > 0}
        <!-- A status, so a screen reader says the thanks after a vote. -->
        <p class="hint" role="status">
          {#if voted}
            Thanks for voting for {voted.label}! You can vote again; it's a demo.
          {:else}
            Pick one. You can vote as often as you like; it's a demo.
          {/if}
        </p>
      {/if}
    </div>

    {#if options.length === 0}
      <div class="empty">
        <span class="emoji" aria-hidden="true">🗳️</span>
        <p class="empty-title">No options yet</p>
        <p class="empty-text">The choices show up here as soon as the poll has some.</p>
      </div>
    {:else}
      <!-- Keyed by id, so new counts keep each row and its button, and the focus with it. -->
      <ul class="options">
        {#each options as option (option.id)}
          <li class="option" class:voted={option.id === voted?.id}>
            <span class="emoji" aria-hidden="true">{option.emoji}</span>
            <div class="text">
              <p class="label">{option.label}</p>
              <p class="votes">
                <svg class="icon" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                  <path d="M10 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-7 8a7 7 0 1 1 14 0H3Z" />
                </svg>
                <span class="sr-only">Votes:</span>
                <span class="count">{option.votes}</span>
                {#if option.id === voted?.id}
                  <span class="yours">
                    <svg class="yours-icon" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                      <path
                        fill-rule="evenodd"
                        d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z"
                        clip-rule="evenodd"
                      />
                    </svg>
                    Your vote
                  </span>
                {/if}
              </p>
            </div>
            <div class="side">
              <p class="percent">{option.percent}</p>
              <!-- Svelte drops the whitespace a tag starts with, so the space before "for" is an
                   expression: the name stays "Vote for Pizza" whatever the build. -->
              <button type="button" class="vote" onclick={() => onvote({ optionId: option.id })}>
                Vote<span class="sr-only">{' '}for {option.label}</span>
              </button>
            </div>
          </li>
        {/each}
      </ul>
    {/if}

    <div class="foot">
      <p class="total">{totalLabel}</p>
      <p class="live"><span class="live-dot"></span>Live results</p>
    </div>
  </section>
</main>

<style>
  .page {
    padding: 2rem 1rem;
  }

  .poll {
    margin-inline: auto;
    width: 100%;
    max-width: 32rem;
    overflow: hidden;
    border-radius: 1.5rem;
    background: white;
    box-shadow:
      0 0 0 1px color-mix(in oklab, var(--stone-900) 5%, transparent),
      0 20px 25px -5px color-mix(in oklab, var(--brand-900) 10%, transparent),
      0 8px 10px -6px color-mix(in oklab, var(--brand-900) 10%, transparent);
  }

  .head {
    padding: 1.5rem 1.5rem 1.75rem;
    background-image: linear-gradient(to bottom right in oklab, var(--brand-500), var(--brand-600), var(--brand-700));
    color: white;
  }

  .pill {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0;
    border-radius: 9999px;
    padding: 0.25rem 0.75rem;
    background: rgb(255 255 255 / 0.15);
    box-shadow: 0 0 0 1px rgb(255 255 255 / 0.2);
    color: var(--brand-50);
    font-size: 0.75rem;
    line-height: 1rem;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .pill-dot {
    width: 0.375rem;
    height: 0.375rem;
    border-radius: 9999px;
    background: white;
  }

  .question {
    margin: 1rem 0 0;
    font-size: 1.5rem;
    line-height: 1.25;
    font-weight: 600;
    letter-spacing: -0.025em;
    text-wrap: balance;
    overflow-wrap: anywhere;
  }

  .hint {
    margin: 0.5rem 0 0;
    color: var(--brand-100);
    font-size: 0.875rem;
    line-height: 1.25rem;
  }

  .options {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .option {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 1rem 1.5rem;
  }

  .option + .option {
    border-top: 1px solid var(--stone-100);
  }

  .option.voted {
    background: color-mix(in oklab, var(--brand-50) 60%, white);
  }

  .emoji {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 2.5rem;
    height: 2.5rem;
    overflow: hidden;
    border-radius: 1rem;
    background: var(--brand-50);
    font-size: 1.25rem;
    line-height: 1;
  }

  .text {
    flex: 1;
    min-width: 0;
  }

  .label {
    margin: 0;
    color: var(--stone-900);
    font-weight: 600;
    text-wrap: pretty;
    overflow-wrap: anywhere;
  }

  .votes {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.375rem;
    margin: 0.125rem 0 0;
    color: var(--stone-500);
    font-size: 0.875rem;
    line-height: 1.25rem;
  }

  .icon {
    flex-shrink: 0;
    width: 1rem;
    height: 1rem;
    color: var(--stone-400);
  }

  .count {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .yours {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: 9999px;
    padding: 0 0.5rem 0 0.375rem;
    background: var(--brand-50);
    box-shadow: 0 0 0 1px var(--brand-200);
    color: var(--brand-700);
    font-size: 0.75rem;
    line-height: 1.25rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .yours-icon {
    width: 0.875rem;
    height: 0.875rem;
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.25rem;
    padding: 2.5rem 1.5rem;
    text-align: center;
  }

  .empty .emoji {
    margin-bottom: 0.5rem;
  }

  .empty-title {
    margin: 0;
    color: var(--stone-900);
    font-weight: 600;
  }

  .empty-text {
    margin: 0;
    color: var(--stone-500);
    font-size: 0.875rem;
    line-height: 1.25rem;
    text-wrap: balance;
  }

  /* On a phone the share sits above the button, so a long label keeps most of the row: side by
     side, a long label got a column a word wide. */
  .side {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.375rem;
  }

  .percent {
    margin: 0;
    color: var(--stone-900);
    font-size: 1.125rem;
    line-height: 1.75rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  .vote {
    cursor: pointer;
    border: 0;
    border-radius: 0.75rem;
    padding: 0.5rem 1rem;
    background: var(--brand-600);
    color: white;
    font: inherit;
    font-size: 0.875rem;
    line-height: 1.25rem;
    font-weight: 600;
    box-shadow:
      0 1px 3px 0 color-mix(in oklab, var(--brand-900) 20%, transparent),
      0 1px 2px -1px color-mix(in oklab, var(--brand-900) 20%, transparent);
    transition:
      background-color 150ms cubic-bezier(0.4, 0, 0.2, 1),
      scale 150ms cubic-bezier(0.4, 0, 0.2, 1);
  }

  .vote:hover {
    background: var(--brand-500);
  }

  .vote:focus-visible {
    outline: 2px solid var(--brand-600);
    outline-offset: 2px;
  }

  .vote:active {
    scale: 0.95;
  }

  .foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    border-top: 1px solid var(--stone-100);
    padding: 1rem 1.5rem;
    background: var(--stone-50);
  }

  .total {
    margin: 0;
    color: var(--stone-700);
    font-size: 0.875rem;
    line-height: 1.25rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .live {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    margin: 0;
    color: var(--stone-400);
    font-size: 0.75rem;
    line-height: 1rem;
  }

  .live-dot {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 9999px;
    background: var(--live);
    animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
  }

  @keyframes pulse {
    50% {
      opacity: 0.5;
    }
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }

  /* From 40rem (640px), wider than a phone. */
  @media (width >= 40rem) {
    .page {
      padding-block: 3.5rem;
    }

    .question {
      font-size: 1.875rem;
    }

    .option {
      gap: 1rem;
    }

    .emoji {
      width: 3rem;
      height: 3rem;
      font-size: 1.5rem;
    }

    .side {
      flex-direction: row;
      align-items: center;
      gap: 1rem;
    }

    /* A column the shares line up in: wide enough for "100%" in any common font, as its figures are
       all as wide as a zero (tabular-nums) and its % is about one and a half. */
    .percent {
      min-width: 5ch;
      font-size: 1.25rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .live-dot {
      animation: none;
    }

    .vote {
      transition: none;
    }
  }
</style>

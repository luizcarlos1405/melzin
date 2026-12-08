<main class="page">
  <header class="head">
    <h1 class="heading">Chores this week</h1>
    <div class="progress">
      <div class="dots" aria-hidden="true">
        <span class="dot done"></span>
        <span class="dot"></span>
        <span class="dot done"></span>
        <span class="dot"></span>
        <span class="dot"></span>
      </div>
      <p class="label">2 of 5 done</p>
    </div>
  </header>

  <div class="filters" role="group" aria-label="Show">
    <button type="button" class="filter" aria-pressed="true">All</button>
    <button type="button" class="filter" aria-pressed="false">Open</button>
    <button type="button" class="filter" aria-pressed="false">Done</button>
  </div>

  <ul class="chores">
    <li class="chore" data-priority="normal">
      <button type="button" class="toggle" aria-pressed="true">
        <span class="tick">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>
        </span>
        <span class="title">Water the plants</span>
      </button>
      <span class="badge">This week</span>
    </li>
    <li class="chore" data-priority="high">
      <button type="button" class="toggle" aria-pressed="false">
        <span class="tick">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>
        </span>
        <span class="title">Take the bins out</span>
      </button>
      <span class="badge">Today</span>
    </li>
    <li class="chore" data-priority="normal">
      <button type="button" class="toggle" aria-pressed="true">
        <span class="tick">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>
        </span>
        <span class="title">Do the laundry</span>
      </button>
      <span class="badge">This week</span>
    </li>
    <li class="chore" data-priority="normal">
      <button type="button" class="toggle" aria-pressed="false">
        <span class="tick">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>
        </span>
        <span class="title">Clean the bathroom</span>
      </button>
      <span class="badge">This week</span>
    </li>
    <li class="chore" data-priority="low">
      <button type="button" class="toggle" aria-pressed="false">
        <span class="tick">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>
        </span>
        <span class="title">Buy groceries</span>
      </button>
      <span class="badge">Whenever</span>
    </li>
  </ul>

  <button type="button" class="add">
    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>
    Add a chore
  </button>
</main>

<style>
  .page {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    margin-inline: auto;
    width: 100%;
    max-width: 36rem;
    padding: 2rem 1rem;
  }

  .head {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .heading {
    margin: 0;
    font-size: 1.5rem;
    line-height: 2rem;
    font-weight: 600;
    letter-spacing: -0.025em;
  }

  .progress {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .dots {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }

  .dot {
    width: 0.625rem;
    height: 0.625rem;
    border-radius: 9999px;
    background: var(--zinc-300);
    transition: background-color 300ms;
  }

  .dot.done {
    background: var(--brand-500);
  }

  .label {
    flex-shrink: 0;
    margin: 0;
    color: var(--zinc-600);
    font-size: 0.875rem;
    line-height: 1.25rem;
  }

  .filters {
    display: flex;
    align-self: flex-start;
    gap: 0.25rem;
    border-radius: 9999px;
    padding: 0.25rem;
    background: var(--zinc-100);
  }

  .filter {
    cursor: pointer;
    border: 0;
    border-radius: 9999px;
    padding: 0.375rem 0.875rem;
    background: transparent;
    color: var(--zinc-600);
    font: inherit;
    font-size: 0.875rem;
    line-height: 1.25rem;
    font-weight: 500;
    transition:
      background-color 150ms,
      color 150ms;
  }

  .filter:hover {
    color: var(--zinc-900);
  }

  .filter[aria-pressed='true'] {
    background: white;
    color: var(--zinc-900);
    box-shadow:
      0 1px 3px 0 rgb(0 0 0 / 0.1),
      0 1px 2px -1px rgb(0 0 0 / 0.1);
  }

  .chores {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .chore {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    border: 1px solid var(--zinc-200);
    border-left: 4px solid var(--zinc-300);
    border-radius: 0.75rem;
    padding-right: 0.75rem;
    background: white;
    box-shadow: 0 1px 2px 0 rgb(0 0 0 / 0.05);
  }

  .chore[data-priority='high'] {
    border-left-color: var(--red-500);
  }

  .chore[data-priority='low'] {
    border-left-color: var(--sky-300);
  }

  /* The tick and the title are one button, as tall as the row, so there's more to hit than a circle. */
  .toggle {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
    cursor: pointer;
    border: 0;
    border-radius: 0.5rem;
    padding: 0.75rem 0 0.75rem 0.75rem;
    background: transparent;
    color: var(--zinc-900);
    font: inherit;
    font-size: 0.9375rem;
    text-align: left;
  }

  .tick {
    display: grid;
    flex-shrink: 0;
    place-items: center;
    width: 1.5rem;
    height: 1.5rem;
    border: 2px solid var(--zinc-300);
    border-radius: 9999px;
    color: white;
    transition:
      background-color 150ms,
      border-color 150ms;
  }

  .tick svg {
    width: 0.875rem;
    height: 0.875rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
    opacity: 0;
  }

  .toggle:hover .tick {
    border-color: var(--brand-500);
  }

  .toggle[aria-pressed='true'] .tick {
    border-color: var(--brand-600);
    background: var(--brand-600);
  }

  .toggle[aria-pressed='true'] svg {
    opacity: 1;
  }

  .title {
    min-width: 0;
    overflow-wrap: anywhere;
    text-wrap: pretty;
  }

  .toggle[aria-pressed='true'] .title {
    color: var(--zinc-500);
    text-decoration: line-through;
  }

  .badge {
    flex-shrink: 0;
    border-radius: 9999px;
    padding: 0.125rem 0.5rem;
    background: var(--zinc-100);
    color: var(--zinc-600);
    font-size: 0.75rem;
    line-height: 1rem;
    font-weight: 500;
  }

  .chore[data-priority='high'] .badge {
    background: var(--red-50);
    color: var(--red-700);
  }

  .chore[data-priority='low'] .badge {
    background: var(--sky-50);
    color: var(--sky-700);
  }

  /* Its icon and text line up with the rows' ticks and titles. */
  .add {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-top: -0.75rem;
    cursor: pointer;
    border: 0;
    border-radius: 0.75rem;
    padding: 0.75rem 0.75rem 0.75rem 1rem;
    background: transparent;
    color: var(--brand-700);
    font: inherit;
    font-size: 0.9375rem;
    font-weight: 500;
    text-align: left;
    transition: background-color 150ms;
  }

  .add svg {
    width: 1.5rem;
    height: 1.5rem;
    padding: 0.25rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
  }

  .add:hover {
    background: var(--brand-100);
  }

  .filter:focus-visible,
  .toggle:focus-visible,
  .add:focus-visible {
    outline: 2px solid var(--brand-600);
    outline-offset: 2px;
  }

  /* From 40rem (640px), wider than a phone. */
  @media (width >= 40rem) {
    .page {
      padding-block: 3rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .dot,
    .filter,
    .tick,
    .add {
      transition: none;
    }
  }
</style>

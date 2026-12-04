<header class="bar">
  <div class="inner">
    <span class="logo" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M7 3v8a2 2 0 0 0 2 2v8" />
        <path d="M7 3v5M11 3v5" />
        <path d="M17 21V3c-1.7 0-3 2.2-3 6s1.3 4 3 4" />
      </svg>
    </span>
    <div class="text">
      <p class="title">Team meetup</p>
      <p class="when">Friday at 7 pm, rooftop</p>
    </div>
    <span class="badge">Melzin sample</span>
  </div>
</header>

<style>
  .bar {
    border-bottom: 1px solid color-mix(in oklab, var(--stone-200) 80%, transparent);
    background: rgb(255 255 255 / 0.9);
    backdrop-filter: blur(8px);
  }

  .inner {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-inline: auto;
    width: 100%;
    max-width: 32rem;
    padding: 0.75rem 1rem;
  }

  .logo {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 2.25rem;
    height: 2.25rem;
    border-radius: 0.75rem;
    background: var(--brand-600);
    color: white;
    box-shadow:
      0 1px 3px 0 color-mix(in oklab, var(--brand-900) 20%, transparent),
      0 1px 2px -1px color-mix(in oklab, var(--brand-900) 20%, transparent);
  }

  .logo svg {
    width: 1.25rem;
    height: 1.25rem;
  }

  .text {
    flex: 1;
    min-width: 0;
  }

  .title,
  .when {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .title {
    color: var(--stone-900);
    font-size: 0.875rem;
    line-height: 1.25rem;
    font-weight: 600;
  }

  .when {
    color: var(--stone-500);
    font-size: 0.75rem;
    line-height: 1rem;
  }

  .badge {
    flex-shrink: 0;
    border-radius: 9999px;
    padding: 0.25rem 0.625rem;
    background: var(--brand-50);
    box-shadow: 0 0 0 1px var(--brand-200);
    color: var(--brand-700);
    font-size: 0.75rem;
    line-height: 1rem;
    font-weight: 500;
  }
</style>

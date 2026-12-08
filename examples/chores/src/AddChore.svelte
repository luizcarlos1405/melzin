<form class="form">
  <label class="field">
    What needs doing?
    <input class="input" name="title" autocomplete="off" />
  </label>

  <fieldset class="priorities">
    <legend class="legend">When?</legend>
    <label class="priority" data-priority="high"><input type="radio" name="priority" value="high" />Today</label>
    <label class="priority" data-priority="normal"><input type="radio" name="priority" value="normal" checked />This week</label>
    <label class="priority" data-priority="low"><input type="radio" name="priority" value="low" />Whenever</label>
  </fieldset>

  <div class="actions">
    <button type="button" class="button cancel">Cancel</button>
    <button class="button submit">Add chore</button>
  </div>
</form>

<style>
  .form {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    border: 1px solid var(--zinc-200);
    border-radius: 0.75rem;
    padding: 1rem;
    background: white;
    box-shadow: 0 1px 2px 0 rgb(0 0 0 / 0.05);
  }

  .field,
  .legend {
    color: var(--zinc-600);
    font-size: 0.875rem;
    line-height: 1.25rem;
    font-weight: 500;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }

  /* 1rem, so a phone doesn't zoom in on it. */
  .input {
    width: 100%;
    border: 1px solid var(--zinc-300);
    border-radius: 0.5rem;
    padding: 0.5rem 0.75rem;
    background: white;
    color: var(--zinc-900);
    font: inherit;
    font-size: 1rem;
    line-height: 1.5rem;
    font-weight: 400;
  }

  .priorities {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin: 0;
    border: 0;
    padding: 0;
    min-width: 0;
  }

  .legend {
    margin-bottom: 0.375rem;
    padding: 0;
  }

  .priority {
    position: relative;
    cursor: pointer;
    border: 1px solid var(--zinc-300);
    border-radius: 9999px;
    padding: 0.375rem 0.875rem;
    color: var(--zinc-600);
    font-size: 0.875rem;
    line-height: 1.25rem;
    font-weight: 500;
    transition:
      background-color 150ms,
      border-color 150ms,
      color 150ms;
  }

  /* The radio is the whole pill, unseen: the pill shows which one is chosen, and which has the focus. */
  .priority input {
    position: absolute;
    inset: 0;
    margin: 0;
    cursor: pointer;
    appearance: none;
    border-radius: inherit;
    outline-offset: 3px;
  }

  .priority:hover {
    color: var(--zinc-900);
  }

  .priority:has(:checked) {
    border-color: var(--zinc-600);
    background: var(--zinc-100);
    color: var(--zinc-900);
  }

  .priority[data-priority='high']:has(:checked) {
    border-color: var(--red-500);
    background: var(--red-50);
    color: var(--red-700);
  }

  .priority[data-priority='low']:has(:checked) {
    border-color: var(--sky-700);
    background: var(--sky-50);
    color: var(--sky-700);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }

  .button {
    cursor: pointer;
    border: 0;
    border-radius: 0.5rem;
    padding: 0.5rem 1rem;
    font: inherit;
    font-size: 0.875rem;
    line-height: 1.25rem;
    font-weight: 600;
    transition: background-color 150ms;
  }

  .cancel {
    background: transparent;
    color: var(--zinc-600);
  }

  .cancel:hover {
    background: var(--zinc-100);
  }

  .submit {
    background: var(--brand-700);
    color: white;
  }

  .submit:hover {
    background: var(--brand-800);
  }

  .input:focus-visible,
  .priority input:focus-visible,
  .button:focus-visible {
    outline: 2px solid var(--brand-600);
  }

  .button:focus-visible {
    outline-offset: 2px;
  }

  @media (prefers-reduced-motion: reduce) {
    .priority,
    .button {
      transition: none;
    }
  }
</style>

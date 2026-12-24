<!--
  The args of a design's story in the panel (#16), each with a control for what its type says it can
  be: a text, one of a few values, true or false, a number, a date, a list, an object. One that can be
  missing has a cross at its right that leaves it out, and what isn't set is dashed. The buttons over
  them try the view with data that it may not hold, in every frame of the story: long texts, no items,
  many, nothing that can be missing. A static design for now, with a made-up chore's args in the panel
  as it is around them (DesignPanel.svelte), which they're to take the place of its JSON in.
-->
<script lang="ts">
  const TRIES = ['Long texts', 'Long words', 'No items', 'One item', 'Many items', 'Nothing optional']
  /** The one that the frames show: none, with a note and an owner edited by hand. */
  const tried: string = ''
</script>

<div class="app">
  <main class="viewport" aria-label="Canvas"></main>
  <aside class="panel" aria-label="The design selected">
    <header class="panel-head">
      <div class="panel-name">
        <h2>As Designed</h2>
        <p>src/ChoreCard · mobile · light</p>
      </div>
      <button class="use" type="button" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4.1 12 6M5.1 8l-2.9-.8M6 12l-1.9 2M7.2 2.2 8 5.1" /><path d="M9.04 9.69a.5.5 0 0 1 .65-.65l11 4.5a.5.5 0 0 1-.07.95l-4.35 1.04a1 1 0 0 0-.74.74l-1.04 4.35a.5.5 0 0 1-.95.07z" /></svg>Use</button>
      <button class="mini" type="button" title="Hide the panel (P)" aria-label="Hide the panel"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg></button>
    </header>
    <p class="panel-ref">src/ChoreCard.stories.ts:AsDesigned</p>

    <section class="args" aria-labelledby="args-title">
      <div class="args-head">
        <h3 id="args-title">Args</h3>
        <span class="args-note">every frame of the story</span>
        <button class="text-button" type="button" aria-pressed="false" title="Edit them all as JSON">JSON</button>
        <button class="text-button" type="button" title="Put every arg back as the story sets it">Reset</button>
      </div>

      <div class="tries" role="group" aria-label="Try the view with">
        {#each TRIES as name (name)}
          <button class="try" type="button" aria-pressed={name === tried}>{name}</button>
        {/each}
      </div>

      <div class="fields">
        <div class="field">
          <label class="name" for="arg-title">title</label>
          <div class="value"><textarea class="input" id="arg-title" rows="2" spellcheck="false">Water the plants on the balcony and in the kitchen</textarea></div>
        </div>

        <div class="field">
          <span class="name" id="arg-priority">priority</span>
          <div class="value">
            <div class="choices" role="radiogroup" aria-labelledby="arg-priority">
              <label class="choice"><input type="radio" name="priority" value="low" />low</label>
              <label class="choice"><input type="radio" name="priority" value="normal" checked />normal</label>
              <label class="choice"><input type="radio" name="priority" value="high" />high</label>
            </div>
          </div>
        </div>

        <div class="field">
          <label class="name" for="arg-repeats">repeats</label>
          <div class="value">
            <span class="select">
              <select class="input" id="arg-repeats">
                <option>never</option>
                <option>every day</option>
                <option selected>every week</option>
                <option>every two weeks</option>
                <option>every month</option>
              </select>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
            </span>
          </div>
        </div>

        <div class="field">
          <label class="name" for="arg-done">done</label>
          <div class="value"><input class="switch" id="arg-done" type="checkbox" role="switch" checked /></div>
        </div>

        <div class="field">
          <label class="name" for="arg-minutes">minutes</label>
          <div class="value">
            <input class="input input--number" id="arg-minutes" type="number" value="15" />
            <button class="mini leave" type="button" title="Leave it out" aria-label="Leave minutes out"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg></button>
          </div>
        </div>

        <div class="field">
          <label class="name" for="arg-due">due</label>
          <div class="value">
            <input class="input input--date" id="arg-due" type="datetime-local" value="2026-02-01T18:30" />
            <button class="mini leave" type="button" title="Leave it out" aria-label="Leave due out"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg></button>
          </div>
        </div>

        <div class="field is-edited">
          <label class="name" for="arg-note">note</label>
          <div class="value">
            <input class="input is-missing" id="arg-note" placeholder="not set" />
            <button class="mini" type="button" title="Put it back as the story sets it" aria-label="Put note back as the story sets it"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /></svg></button>
          </div>
        </div>

        <div class="field field--group">
          <span class="name" id="arg-steps">steps</span>
          <div class="value">
            <div class="stepper" role="group" aria-label="Items in steps">
              <button class="mini" type="button" title="Take the last item out" aria-label="Take the last item out of steps"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg></button>
              <input class="stepper-count" value="3" inputmode="numeric" aria-label="How many items steps has" />
              <button class="mini" type="button" title="Add an item, like the last" aria-label="Add an item to steps, like the last"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
            </div>
          </div>
          <ol class="entries">
            <li class="entry">
              <button class="entry-head" type="button" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg><span class="entry-name">Fill the watering can</span></button>
            </li>
            <li class="entry">
              <button class="entry-head" type="button" aria-expanded="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg><span class="entry-name">Balcony first</span></button>
              <span class="entry-tools">
                <button class="mini" type="button" title="Move it up" aria-label="Move item 2 up"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg></button>
                <button class="mini" type="button" title="Move it down" aria-label="Move item 2 down"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>
                <button class="mini" type="button" title="Take it out" aria-label="Take item 2 out"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg></button>
              </span>
              <div class="fields fields--in">
                <div class="field">
                  <label class="name" for="arg-steps-1-id">id</label>
                  <div class="value"><input class="input" id="arg-steps-1-id" value="balcony" /></div>
                </div>
                <div class="field">
                  <label class="name" for="arg-steps-1-label">label</label>
                  <div class="value"><input class="input" id="arg-steps-1-label" value="Balcony first" /></div>
                </div>
                <div class="field">
                  <label class="name" for="arg-steps-1-done">done</label>
                  <div class="value"><input class="switch" id="arg-steps-1-done" type="checkbox" role="switch" /></div>
                </div>
              </div>
            </li>
            <li class="entry">
              <button class="entry-head" type="button" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg><span class="entry-name">Then the kitchen</span></button>
            </li>
          </ol>
        </div>

        <div class="field field--group is-edited">
          <span class="name" id="arg-owner">owner</span>
          <div class="value value--end"><button class="mini" type="button" title="Put it back as the story sets it" aria-label="Put owner back as the story sets it"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /></svg></button></div>
          <div class="fields fields--in">
            <div class="field">
              <label class="name" for="arg-owner-name">name</label>
              <div class="value"><input class="input" id="arg-owner-name" value="Ana Souza" /></div>
            </div>
            <div class="field">
              <label class="name" for="arg-owner-photo">photo</label>
              <div class="value"><input class="input is-missing" id="arg-owner-photo" placeholder="not set" /></div>
            </div>
          </div>
        </div>

        <p class="functions"><code>ontoggle</code>, <code>onrename</code>: what they’re called with shows in the events.</p>
      </div>
    </section>
  </aside>
</div>

<style>
  /* The panel, as DesignPanel.svelte has it */
  .panel { --mono: ui-monospace, SFMono-Regular, Menlo, monospace; display: flex; flex: none; flex-direction: column; width: 340px; min-height: 0; border-left: 1px solid var(--m-line-soft); background: var(--m-panel); font-size: 13px; }
  .panel-head { display: flex; align-items: center; gap: 6px; padding: 14px 12px 0 16px; }
  .panel-name { flex: 1; min-width: 0; }
  .panel-name h2 { margin: 0; font-size: 16px; font-weight: 800; line-height: 1.25; }
  .panel-name p { margin: 2px 0 0; font-size: 12px; color: var(--m-text-soft); }
  .panel-ref { margin: 6px 16px 14px; font: 11px/1.5 var(--mono); color: var(--m-text-faint); }
  .use { display: inline-flex; flex: none; align-items: center; gap: 6px; height: 28px; padding: 0 10px 0 8px; border: 1px solid var(--m-line); border-radius: 14px; background: var(--m-raised); color: var(--m-text); font: inherit; font-size: 13px; }
  .use svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }

  .args { --name: 76px; display: flex; flex-direction: column; min-height: 0; border-top: 1px solid var(--m-line-soft); }

  .args-head { display: flex; flex: none; align-items: baseline; gap: 4px; padding: 10px 12px 6px 16px; }
  .args-head h3 { margin: 0 4px 0 0; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--m-text-soft); }
  .args-note { flex: 1; font-size: 12px; color: var(--m-text-faint); }

  .text-button { padding: 2px 6px; border: 0; border-radius: 5px; background: none; color: var(--m-text-soft); font: inherit; font-size: 12px; cursor: pointer; }
  .text-button:hover { background: var(--m-wash); color: var(--m-text); }

  /* What to try the view with: one at a time, pressed while it's what the frames show */
  .tries { display: flex; flex: none; flex-wrap: wrap; gap: 6px; padding: 2px 12px 12px 16px; }

  .try {
    height: 24px;
    padding: 0 9px;
    border: 1px solid var(--m-line);
    border-radius: 12px;
    background: none;
    color: var(--m-text-soft);
    font: inherit;
    font-size: 12px;
    cursor: pointer;
  }

  .try:hover { border-color: var(--m-text-faint); color: var(--m-text); }
  .try[aria-pressed='true'] { border-color: transparent; background: var(--m-accent); color: var(--m-on-accent); }

  /* A row for each arg: its name, and its control at the right of it */
  .fields { display: flex; flex-direction: column; gap: 6px; min-height: 0; overflow-y: auto; padding: 0 12px 12px 16px; scrollbar-width: thin; scrollbar-color: var(--m-line) transparent; }
  .field { position: relative; display: grid; flex: none; grid-template-columns: var(--name) minmax(0, 1fr); gap: 0 8px; align-items: start; }
  .name { padding: 6px 0; font: 12px/18px var(--mono); color: var(--m-text-soft); overflow-wrap: anywhere; }
  .value { display: flex; align-items: center; gap: 4px; min-height: 30px; }
  .value--end { justify-content: flex-end; }

  /* Edited: a bar beside it, and a button that puts it back */
  .is-edited::before { content: ''; position: absolute; top: 4px; bottom: 4px; left: -10px; width: 3px; border-radius: 2px; background: var(--m-accent); }
  .is-edited > .name { color: var(--m-accent-text); }

  .input {
    display: block;
    width: 100%;
    min-width: 0;
    height: 30px;
    margin: 0;
    padding: 5px 8px;
    border: 1px solid var(--m-line-soft);
    border-radius: 6px;
    background: var(--m-canvas);
    color: var(--m-text);
    font: 13px/18px var(--m-font);
    font-weight: 500;
  }

  textarea.input { height: auto; resize: none; }
  .input:hover { border-color: var(--m-line); }
  .input:focus { border-color: var(--m-accent); outline: none; box-shadow: 0 0 0 3px var(--m-accent-wash); }
  .input::placeholder { color: var(--m-text-faint); opacity: 1; }
  .input.is-missing { border-style: dashed; border-color: var(--m-line); background: none; }
  .leave { color: var(--m-text-faint); }
  .input--number { width: 88px; font-variant-numeric: tabular-nums; appearance: textfield; }
  .input--number::-webkit-inner-spin-button { appearance: none; }
  .input--date { width: auto; font-variant-numeric: tabular-nums; }

  /* One of a few values: side by side when they fit, else in a menu */
  .choices { display: flex; gap: 2px; padding: 2px; border: 1px solid var(--m-line-soft); border-radius: 6px; background: var(--m-canvas); }
  .choice { position: relative; padding: 3px 8px; border-radius: 4px; font-size: 12px; line-height: 18px; color: var(--m-text-soft); cursor: pointer; }
  .choice:hover { color: var(--m-text); }
  .choice:has(:checked) { background: var(--m-line); color: var(--m-text); }
  .choice:has(:focus-visible) { outline: 2px solid var(--m-accent); outline-offset: 1px; }
  .choice input { position: absolute; opacity: 0; }

  .select { position: relative; display: block; width: 100%; }
  .select .input { padding-right: 28px; appearance: none; cursor: pointer; }
  .select svg { position: absolute; top: 8px; right: 8px; width: 14px; height: 14px; fill: none; stroke: var(--m-text-soft); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }

  .switch { position: relative; width: 34px; height: 20px; margin: 0; border-radius: 10px; background: var(--m-line); appearance: none; cursor: pointer; transition: background 0.12s; }
  .switch::before { content: ''; position: absolute; top: 3px; left: 3px; width: 14px; height: 14px; border-radius: 50%; background: var(--m-text-soft); transition: transform 0.12s; }
  .switch:checked { background: var(--m-accent); }
  .switch:checked::before { background: var(--m-on-accent); transform: translateX(14px); }

  /* A list: how many items it has, and each item under it, which opens to its own fields */
  .stepper { display: flex; align-items: center; height: 30px; padding: 0 2px; border: 1px solid var(--m-line-soft); border-radius: 6px; background: var(--m-canvas); }
  .stepper-count { width: 34px; padding: 0; border: 0; background: none; color: var(--m-text); font: 13px/18px var(--m-font); font-weight: 500; font-variant-numeric: tabular-nums; text-align: center; outline: none; }
  .stepper:has(.stepper-count:focus) { border-color: var(--m-accent); box-shadow: 0 0 0 3px var(--m-accent-wash); }

  .entries { grid-column: 1 / -1; margin: 4px 0 2px; padding: 0; border: 1px solid var(--m-line-soft); border-radius: 6px; list-style: none; }
  .entry { position: relative; }
  .entry + .entry { border-top: 1px solid var(--m-line-soft); }

  .entry-head { display: flex; align-items: center; gap: 4px; width: 100%; height: 30px; padding: 0 8px 0 6px; border: 0; border-radius: 5px; background: none; color: var(--m-text); font: inherit; text-align: left; cursor: pointer; }
  .entry-head:hover { background: var(--m-wash); }
  .entry-head svg { flex: none; width: 14px; height: 14px; fill: none; stroke: var(--m-text-faint); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; transition: transform 0.12s; }
  .entry-head[aria-expanded='true'] svg { transform: rotate(90deg); }
  .entry-name { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .entry-tools { position: absolute; top: 3px; right: 4px; display: flex; }

  .fields--in { --name: 58px; overflow: visible; padding: 4px 8px 10px 24px; }
  .field--group > .fields--in { grid-column: 1 / -1; margin-top: 2px; padding: 8px; border: 1px solid var(--m-line-soft); border-radius: 6px; }

  .functions { margin: 6px 0 0; font-size: 12px; line-height: 1.5; color: var(--m-text-faint); }
  .functions code { font: 12px/1.5 var(--mono); color: var(--m-text-soft); }

  @media (max-width: 600px) {
    .viewport { display: none; }
    .panel { flex: 1; border-left: 0; }
  }
</style>

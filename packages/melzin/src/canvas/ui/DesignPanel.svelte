<!--
  The panel at the canvas's right, for the design selected (#9): its story's args, which an edit
  changes in every frame of the story until the canvas reloads, and its frame's events, the callbacks
  its view called and the links and forms it would have followed. A static design (stage 1), with the
  poll's sample content and a log that has every kind of entry, beside a canvas with nothing on it, as
  the canvas's page will hold it.
-->
<script lang="ts">
  import Icon from './Icon.svelte'

  // The sample's text, here because Svelte reads braces in markup as code
  const question = '"What should we eat at the next team meetup?"'
  const options = `[
  {
    "id": "pizza",
    "label": "Pizza",
    "emoji": "🍕",
    "votes": "12",
    "percent": "48%"
  },
  {
    "id": "tacos",
    "label": "Tacos",
    "emoji": "🌮",
    "votes": "9",
    "percent": "36%"
  },
  {
    "id": "sushi",
    "label": "Sushi",
    "emoji": "🍣",
    "votes": "4",
    "percent": "16%"
  }
]`
  const totalLabel = '"1,284,031 votes"'
  const pizza = '{ optionId: "pizza" }'
  const sushi = '{ optionId: "sushi" }'
  const tacos = '{ optionId: "tacos" }'
</script>

<div class="app">
  <main class="viewport" aria-label="Canvas">
    <!-- Not the panel's: how the canvas shows the design in use, with a page drawn as a placeholder -->
    <div class="sketch" aria-hidden="true">
      <div class="sketch-label"><span class="sketch-badge">In use</span><span class="sketch-name">As Designed · mobile · light</span></div>
      <div class="sketch-actions">
        <span class="sketch-button is-on"><Icon name="use" /></span>
        <span class="sketch-button"><Icon name="copy" /></span>
        <span class="sketch-button"><Icon name="save" /></span>
        <span class="sketch-button"><Icon name="open" /></span>
      </div>
      <div class="sketch-frame">
        <span class="bar bar--title"></span>
        <span class="bar bar--line"></span>
        <span class="row"><span class="dot"></span><span class="bar"></span></span>
        <span class="row"><span class="dot"></span><span class="bar"></span></span>
        <span class="row"><span class="dot"></span><span class="bar"></span></span>
        <span class="bar bar--small"></span>
      </div>
    </div>
  </main>
  <aside class="panel" aria-label="The design selected">
    <header class="panel-head">
      <div class="panel-name">
        <h2>As Designed</h2>
        <p>Poll · mobile · light</p>
      </div>
      <button class="use" type="button" aria-pressed="true" title="Use the design: clicks and keys go to its page (U)"><Icon name="use" />Use</button>
      <button class="mini" type="button" title="Hide the panel (P)" aria-label="Hide the panel"><Icon name="close" /></button>
    </header>
    <p class="panel-ref">src/Poll.stories.ts:AsDesigned</p>

    <section class="part part--args" aria-labelledby="args-title">
      <div class="part-head">
        <h3 id="args-title">Args</h3>
        <span class="part-note">every frame of the story</span>
        <button class="text-button" type="button">Reset</button>
      </div>
      <div class="args">
        <div class="arg">
          <label class="arg-name" for="arg-question">question</label>
          <textarea class="code" id="arg-question" rows="2" spellcheck="false" value={question}></textarea>
        </div>
        <div class="arg">
          <label class="arg-name" for="arg-options">options</label>
          <textarea class="code" id="arg-options" rows="8" spellcheck="false" value={options}></textarea>
        </div>
        <div class="arg is-edited">
          <div class="arg-head">
            <label class="arg-name" for="arg-total">totalLabel</label>
            <span class="arg-edited">edited</span>
            <button class="mini" type="button" title="Put it back as the story has it" aria-label="Put totalLabel back as the story has it"><Icon name="reset" /></button>
          </div>
          <textarea class="code" id="arg-total" rows="1" spellcheck="false" value={totalLabel}></textarea>
        </div>
        <div class="arg">
          <span class="arg-name">onvote</span>
          <p class="arg-fixed">Not set by the story: its calls show in the events.</p>
        </div>
      </div>
    </section>

    <section class="part part--events" aria-labelledby="events-title">
      <div class="part-head">
        <h3 id="events-title">Events</h3>
        <span class="part-count">7</span>
        <span class="part-note">this frame</span>
        <button class="text-button" type="button">Clear</button>
      </div>
      <div class="log" role="log" aria-labelledby="events-title">
        <ol>
          <li class="entry">
            <span class="entry-what"><code class="entry-call">onvote</code><code class="entry-value"><span class="paren">(</span>{pizza}<span class="paren">)</span></code></span>
            <span class="tag">play</span>
            <time class="entry-time">14:03:09</time>
          </li>
          <li class="entry">
            <span class="entry-what"><code class="entry-call">onvote</code><code class="entry-value"><span class="paren">(</span>{sushi}<span class="paren">)</span></code></span>
            <time class="entry-time">14:03:12</time>
          </li>
          <li class="entry entry--page">
            <span class="entry-what"><Icon name="link" /><span class="entry-kind">Link</span> <code class="entry-value">/polls</code> <span class="entry-text">“All polls”</span></span>
            <time class="entry-time">14:03:20</time>
          </li>
          <li class="entry entry--page">
            <span class="entry-what"><Icon name="send" /><span class="entry-kind">Form</span> <code class="entry-value">POST /api/suggestions</code> <code class="entry-value">option: "Ramen"</code></span>
            <time class="entry-time">14:03:31</time>
          </li>
          <li class="entry entry--error">
            <span class="entry-what"><Icon name="alert" /><span class="entry-kind">Error</span> <code class="entry-value">TypeError: Cannot read properties of undefined (reading 'id')</code></span>
            <time class="entry-time">14:03:31</time>
          </li>
          <li class="entry-break">Rendered again after a save · 14:05:40</li>
          <li class="entry">
            <span class="entry-what"><code class="entry-call">onvote</code><code class="entry-value"><span class="paren">(</span>{tacos}<span class="paren">)</span></code></span>
            <time class="entry-time">14:05:52</time>
          </li>
        </ol>
      </div>
    </section>

    <p class="panel-hint">Edits last until the canvas reloads. Links and forms are logged here, not followed.</p>
  </aside>
</div>

<style>
  .panel {
    --mono: ui-monospace, SFMono-Regular, Menlo, monospace;
    --danger: #fca5a5; /* 9:1 on the panel */
    display: flex;
    flex: none;
    flex-direction: column;
    width: 340px;
    min-height: 0;
    border-left: 1px solid var(--m-line-soft);
    background: var(--m-panel);
    font-size: 13px;
  }

  /* The design's name, the size and theme of its frame, and what the commands call its story */
  .panel-head { display: flex; align-items: center; gap: 6px; padding: 14px 12px 0 16px; }
  .panel-name { flex: 1; min-width: 0; }
  .panel-name h2 { margin: 0; font-size: 16px; font-weight: 800; line-height: 1.25; overflow-wrap: anywhere; }
  .panel-name p { margin: 2px 0 0; font-size: 12px; color: var(--m-text-soft); }
  .panel-ref { margin: 6px 16px 0; overflow: hidden; font: 11px/1.5 var(--mono); color: var(--m-text-faint); white-space: nowrap; text-overflow: ellipsis; }

  /* Use: while it's pressed, clicks and keys on the canvas go to the design's page */
  .use {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 10px 0 8px;
    border: 1px solid var(--m-line);
    border-radius: 14px;
    background: var(--m-raised);
    color: var(--m-text);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }

  .use:hover { border-color: var(--m-text-faint); }
  .use[aria-pressed='true'] { border-color: transparent; background: var(--m-accent); color: var(--m-on-accent); }
  .use :global(svg) { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }

  /* Its two parts, each with a title bar: the args take what they need, up to half the panel, and the events the rest */
  .part { display: flex; flex-direction: column; min-height: 0; margin-top: 14px; border-top: 1px solid var(--m-line-soft); }
  .part--args { flex: 0 1 auto; max-height: 50%; }
  .part--events { flex: 1 1 0; }

  .part-head { display: flex; flex: none; align-items: baseline; gap: 8px; padding: 10px 12px 6px 16px; }
  .part-head h3 { margin: 0; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--m-text-soft); }
  .part-count { font-size: 12px; color: var(--m-text-faint); font-variant-numeric: tabular-nums; }
  .part-note { flex: 1; font-size: 12px; color: var(--m-text-faint); }

  .text-button {
    padding: 2px 6px;
    border: 0;
    border-radius: 5px;
    background: none;
    color: var(--m-text-soft);
    font: inherit;
    font-size: 12px;
    cursor: pointer;
  }

  .text-button:hover { background: var(--m-wash); color: var(--m-text); }

  /* The args, one under the other: a name, and its value as JSON to edit */
  .args { min-height: 0; overflow-y: auto; padding: 0 12px 12px 16px; scrollbar-width: thin; scrollbar-color: var(--m-line) transparent; }
  .arg { padding: 6px 0; }
  .arg-head { display: flex; align-items: center; gap: 6px; }
  .arg-name { display: block; padding: 2px 0 4px; font: 12px/1.5 var(--mono); color: var(--m-text-soft); }
  .arg-head .arg-name { flex: 1; min-width: 0; }
  .arg-edited { font-size: 11px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--m-accent-text); }
  .arg.is-edited .arg-name { color: var(--m-accent-text); }
  .arg.is-edited .code { border-color: var(--m-accent); }
  .arg-fixed { margin: 0; font-size: 12px; line-height: 1.5; color: var(--m-text-faint); }

  .code {
    display: block;
    width: 100%;
    margin: 0;
    padding: 6px 8px;
    border: 1px solid var(--m-line-soft);
    border-radius: 6px;
    background: var(--m-canvas);
    color: var(--m-text);
    font: 12px/1.5 var(--mono);
    resize: vertical;
    scrollbar-width: thin;
    scrollbar-color: var(--m-line) transparent;
  }

  .code:focus { border-color: var(--m-accent); outline: none; box-shadow: 0 0 0 3px var(--m-accent-wash); }

  /* The events, oldest first, as a log reads */
  .log { flex: 1; min-height: 0; overflow-y: auto; padding: 0 12px 8px 16px; scrollbar-width: thin; scrollbar-color: var(--m-line) transparent; }
  .log ol { margin: 0; padding: 0; list-style: none; }

  .entry { display: flex; align-items: baseline; gap: 8px; padding: 6px 0; border-top: 1px solid var(--m-line-soft); }
  .entry:first-child { border-top: 0; }
  .entry-what { flex: 1; min-width: 0; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
  .entry-call { font: 600 12px/1.5 var(--mono); color: var(--m-accent-text); }
  .entry-value { font: 12px/1.5 var(--mono); color: var(--m-text); }
  .entry-kind { margin-right: 2px; font-weight: 600; color: var(--m-text-soft); }
  .entry-text { color: var(--m-text-soft); }
  .paren { color: var(--m-text-soft); }
  .entry-time { flex: none; font-size: 11px; color: var(--m-text-faint); font-variant-numeric: tabular-nums; }

  .entry :global(svg) {
    width: 13px;
    height: 13px;
    margin-right: 5px;
    vertical-align: -2px;
    fill: none;
    stroke: var(--m-text-soft);
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .entry--error .entry-kind, .entry--error .entry-value { color: var(--danger); }
  .entry--error :global(svg) { stroke: var(--danger); }

  /* What a story's play did, as against what was done on the canvas */
  .tag { flex: none; padding: 0 5px; border: 1px solid var(--m-line); border-radius: 4px; font-size: 11px; line-height: 16px; color: var(--m-text-soft); }

  .entry-break {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 0;
    font-size: 11px;
    color: var(--m-text-faint);
  }

  .entry-break::before, .entry-break::after { content: ''; flex: 1; height: 1px; background: var(--m-line-soft); }

  .panel-hint { flex: none; margin: 0; padding: 10px 16px 14px; border-top: 1px solid var(--m-line-soft); font-size: 12px; line-height: 1.5; color: var(--m-text-soft); }

  /* The design in use on the canvas: its outline glows, its name says so, and Use is pressed among the
     buttons over it. A sketch, at 75%: the stage draws these, not this view. */
  .sketch { position: absolute; left: 50%; top: 88px; width: 293px; transform: translateX(-50%); }
  .sketch-label { display: flex; align-items: center; gap: 6px; height: 16px; margin-bottom: 8px; font-size: 12px; font-weight: 600; line-height: 16px; color: var(--m-accent); }
  .sketch-badge { padding: 0 5px; border-radius: 4px; background: var(--m-accent); color: var(--m-on-accent); font-size: 11px; }
  .sketch-actions { position: absolute; right: 0; top: -10px; display: flex; gap: 2px; padding: 2px; border: 1px solid var(--m-line); border-radius: 8px; background: var(--m-glass); box-shadow: 0 4px 16px rgb(0 0 0 / 0.4); }
  .sketch-button { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 5px; color: var(--m-text); }
  .sketch-button.is-on { background: var(--m-accent); color: var(--m-on-accent); }
  .sketch-button :global(svg) { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }

  .sketch-frame {
    display: flex;
    flex-direction: column;
    gap: 14px;
    height: 380px;
    padding: 24px 20px;
    background: #fff;
    box-shadow: 0 0 0 2px var(--m-accent), 0 0 0 7px var(--m-accent-wash), 0 12px 40px rgb(0 0 0 / 0.4);
  }

  .bar { display: block; height: 10px; border-radius: 5px; background: #e7e0d6; }
  .bar--title { width: 80%; height: 16px; background: #d6cbbb; }
  .bar--line { width: 45%; }
  .bar--small { width: 30%; margin-top: auto; }
  .row { display: flex; align-items: center; gap: 10px; padding: 10px; border: 1px solid #ece6dd; border-radius: 10px; }
  .row .bar { flex: 1; }
  .dot { flex: none; width: 22px; height: 22px; border-radius: 50%; background: #f3d9a4; }

  /* A phone's: a sheet over the canvas's lower part, which scrolls as a whole */
  @media (max-width: 600px) {
    .panel {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      width: auto;
      height: 60%;
      overflow-y: auto;
      border-top: 1px solid var(--m-line);
      border-left: 0;
      border-radius: 12px 12px 0 0;
      box-shadow: var(--m-float);
    }

    .panel > *, .part--args, .part--events { flex: none; max-height: none; }
    .args, .log { overflow: visible; }
    .sketch { top: 64px; transform: translateX(-50%) scale(0.75); transform-origin: top center; }
  }
</style>

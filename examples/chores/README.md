# Melzin example: chores

A household's chores for the week: tick them off, filter them, and add one with a form. `Chores.svelte` is the view,
and `AddChore.svelte` the form in it, with stories of its own. A small Bun server keeps the chores, and its page mounts
the view with Svelte's `mount`. It's the second example, after [the poll](../poll/README.md), and has what the poll
doesn't: state the view keeps itself, a form, and callbacks the view waits for, so it can say when one fails.

## Run it

From the repository's root, run `bun install`, which links melzin's command, and `bun run build`, which builds
melzin. Then, from `examples/chores/`:

| Command | What it does |
|---|---|
| `bun run dev` | the app on http://localhost:3000 (`PORT` overrides), on this machine only, built for development, and again on each reload |
| `bun run start` | the same with `NODE_ENV=production`: the production build, made once |
| `bun run canvas` | Melzin's canvas on http://localhost:4321, or the next free port, with every story of both views |
| `bun test` | the contract, API and page tests; the page tests drive Chrome or Chromium, from the `PATH` or `MELZIN_TEST_BROWSER`, and are skipped without one, except in CI |
| `bun run typecheck` | svelte-check over every TypeScript and Svelte file of the example, failing on any error or warning |
| `bun run check` | `melzin check`: every story at each of its sizes, and the isolation rules in both views; it drives Chrome or Chromium, from the `PATH` or `MELZIN_BROWSER` |
| `bun run lint` | ESLint on the components, with eslint-plugin-svelte's rules, and Melzin's on the views |

The chores live in memory, so restarting the server brings back the five it starts with. To see a tick or a new chore
fail, stop the server and keep its page open. After one fails, the page asks for the chores again, so once the server
is back it shows what the server has.

## Files

```
src/Chores.svelte      the week: how much is done, the filters, a row per chore, and the form
src/AddChore.svelte    the form, and the button that opens it
src/*.stories.ts       the states of each, as stories
src/priorities.ts      the three priorities, and what the screen calls them
src/week.ts            what the view works out from the chores: which show, and how the week is going, all pure
src/app.css            the app's global styles: its colors, its font and a few base rules
melzin.preview.ts      loads app.css into every story's frame, as the page does
src/contract.ts        what the API sends and takes, read from the view's props
chores.ts              the core: the week it starts with, and the rules for a change and a new chore, all pure
server.ts              the shell: Bun.serve with the API, and the page, built by Bun
index.html             the page
src/main.svelte.ts     the page's script, the view's host
src/env.d.ts           tells TypeScript that CSS imports exist, with melzin/client's types
eslint.config.js       ESLint's config: one line of it turns on Melzin's isolation rules for the views
tests/                 contract.test.ts, contract-types.ts, week.test.ts, api.test.ts and page.test.ts
```

## What it shows

- **The three stages, in the views' history** ([decision 3](../../docs/decisions/003-design-in-three-stages.md)).
  Their first three commits walk them (`git log --reverse -- src/Chores.svelte src/AddChore.svelte`):
  1. [Start the chores example as two static Svelte designs][stage-1]: the list and the form, as HTML and a `<style>`,
     with the sample content written in.
  2. [Give the chores typed props, and a story for each of their states][stage-2]: the sample chores move into
     `AsDesigned`'s args, the filters work, the form opens, closes and asks for a missing title, and each state gets a
     story.
  3. [Send out each tick and each new chore, and say when one fails][stage-3]: the callbacks, and the states that come
     with them: sending, not added and not saved.
- **State the view keeps itself** ([decision 4](../../docs/decisions/004-isolation-instead-of-purity.md), rule 4).
  Which chores show is up to the reader, and the app has no use for it. So `show` is a prop with a default that the
  view's own buttons change: the host never hears of it, and a story can start with any filter, as `OnlyDone` does with
  `show: 'done'`. The form's `open` works the same way. The view also works out what follows from the chores, such as
  "2 of 5 done", with the functions in `src/week.ts`, so the server only sends the chores themselves.
- **A form.** What's typed and picked stays in the form's own controls, with no copy of it in the component. On submit,
  `Object.fromEntries(new FormData(form))` reads the named controls, and that's what `onadd` gets, with the title
  trimmed. `form.reset()` then clears them for the next chore. A reset goes back to each control's default, so the
  priority picked at first is set with `defaultChecked={…}`. With `checked={…}`, a reset would leave none picked.
- **Callbacks the view waits for.** `ontoggle` and `onadd` return a promise that settles once the host has the answer,
  so the view never shows something that didn't happen. A row shows its tick when the host sends the chores again, with
  a dashed ring until then. The form says "Adding…", and takes no changes and no second try, until its chore is in the
  list. If the promise rejects, the row or the form says so, and what was typed is still there to send again.
- **Stories that act** ([decision 5](../../docs/decisions/005-states-are-stories.md)). No prop says what was typed or
  what failed, so those stories get there as a reader does: their `play` types and clicks, and the promise they give
  the view decides the rest. `Sending` and `Saving` give one that never settles, and `NotAdded` and `NotSaved` one that
  rejects.
  Each ends by finding what it's named after, so `melzin check` fails if that stops showing.
- **A host that sends one change at a time.** Each answer has all the chores, so one that came late would put back what
  a newer one changed. `src/main.svelte.ts` posts what the view sends in order, each once the one before is answered.
  It gives up on an answer after 10 seconds, so the view can say it failed, and after a failure it asks for the chores
  again, since the server may have lost some, as in a restart.
- **A functional core and an imperative shell**
  ([decision 12](../../docs/decisions/012-functional-core-imperative-shell.md)), as in the poll. `chores.ts` decides
  what a change does and what a request asks for, and `server.ts` keeps the chores and serves. The contract's tests
  build each story's chores through the core, so every story shows a week the server can have.

[stage-1]: https://github.com/luizcarlos1405/melzin/commit/254a866
[stage-2]: https://github.com/luizcarlos1405/melzin/commit/d8252ec
[stage-3]: https://github.com/luizcarlos1405/melzin/commit/db502ed

## API

| Route | Answer |
|---|---|
| `GET /api/chores` | the chores, as `{"chores": […]}`, never cached |
| `POST /api/chores/toggle` with `{"choreId": "bins", "done": true}`, what a row sends | ticks the chore off, or with `false` puts it back, and answers all the chores; `done` is what it should become, so sending it twice does no harm |
| `POST /api/chores` with `{"title": "Mop the kitchen", "priority": "high"}`, what the form sends | adds the chore at the end, and answers all the chores; the priority is `high`, `normal` or `low` |
| `GET /` | the page, built by Bun, with a script and a stylesheet whose names change with their content |

A request it can't take changes nothing, and gets an `{"error"}` that says why: with a 415 if its `Content-Type` isn't
`application/json`, else with a 400. Where a route takes GET, it takes HEAD too, and any other path or method is a 404.

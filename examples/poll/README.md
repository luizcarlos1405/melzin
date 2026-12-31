# Melzin example: meetup poll

A quick poll, "What should we eat at the next team meetup?", with a list of options and a Vote button on each.
`Poll.svelte` is the view, taken through Melzin's three stages, and `Header.svelte` a static view that stays at the
first. A small Bun server owns the votes, and its page mounts both views with Svelte's `mount`. The example is a
workspace of its own, and depends on melzin as a project would (`"melzin": "workspace:*"`).

## Run it

From the repository's root, run `bun install`, which links melzin's command, and `bun run build`, which builds
melzin. Then, from `examples/poll/`:

| Command | What it does |
|---|---|
| `bun run dev` | the app on http://localhost:3000 (`PORT` overrides), on this machine only, built for development, and again on each reload |
| `bun run start` | the same with `NODE_ENV=production`: the production build, made once |
| `bun run canvas` | Melzin's canvas on http://localhost:4321, or the next free port, with every story of both views; `bun run canvas --port 4400` picks the port |
| `bun test` | the contract, API and page tests, and every story on Melzin's own server; the page and story tests drive Chrome or Chromium, from the `PATH` or `MELZIN_TEST_BROWSER`, and are skipped without one, except in CI |
| `bun run typecheck` | svelte-check over every TypeScript and Svelte file of the example, stories, host and tests included, failing on any error or warning |
| `bun run check` | `melzin check`: every story at each size, and the isolation rules in both views; it drives Chrome or Chromium, from the `PATH` or `MELZIN_BROWSER` |
| `bun run lint` | ESLint on the components, with eslint-plugin-svelte's rules, and Melzin's on the views |

Use `bun run canvas` rather than `npx melzin` or `bunx melzin`: npx needs Node, and when the local melzin isn't
linked, both can fetch npm's melzin instead of this repository's.

Open the app in two tabs and vote in one: the other picks up the new counts in about 3 seconds. Votes live in memory,
so restarting the server resets the poll.

## Files

```
src/Poll.svelte         the poll: the question, a row per option with its votes, share and Vote button, the total
src/Poll.stories.ts     its states, as stories
src/Header.svelte       a static view, at stage 1 for good: it takes no props, so it needs no stories file
src/app.css             the app's global styles: its colors, its font and a few base rules
melzin.preview.ts       loads app.css into every story's frame, as the page does
melzin.config.ts        names the views, so the canvas shows Header.svelte with no stories file
src/contract.ts         the view's data and vote, read from Poll's props: what the API sends and takes
poll.ts                 the core: the poll, its counts, the adapter and the vote rules, all pure
server.ts               the shell: Bun.serve with the API, and the page, built by Bun
index.html              the page
src/main.svelte.ts      the page's script, the views' host
src/revision.ts         which counts an answer of the API shows, so the page can order the answers
src/env.d.ts            tells TypeScript that CSS imports exist, with melzin/client's types
eslint.config.js        ESLint's config: one line of it turns on Melzin's isolation rules for the views
tests/                  contract.test.ts, contract-types.ts, api.test.ts and page.test.ts
```

## What it shows

- **The three stages, in the view's history** ([decision 3](../../docs/decisions/003-design-in-three-stages.md)).
  The view's first three commits walk them (`git log --reverse -- src/Poll.svelte`):
  1. [Start the poll example as a static Svelte design][stage-1]: HTML and a `<style>`, with the sample content
     written in. Its stories file has only `AsDesigned`, since the canvas then showed story files only: now a
     view that takes no props needs none, once `views` names it, as Header.svelte does
     ([decision 16](../../docs/decisions/016-a-view-with-no-props-needs-no-stories-file.md)).
  2. [Give the poll typed props, and a story for each of its states][stage-2]: props shaped for the screen, the
     sample content moved into `AsDesigned`'s args, and a story for each state.
  3. [Send each vote out through onvote, and mark the option voted for][stage-3]: the callback, and a mark on the
     option you voted for. The view kept the mark itself at first, so a vote that failed still showed as yours;
     it's now a prop, `votedId`, that the host sets once the vote has counted.

  Then the host: `server.ts` and `src/main.svelte.ts`. `Header.svelte` has no props, and ships as it was designed:
  a view that needs no data can stop at the first stage, with no stories file. The canvas shows it as its own
  `AsDesigned`, since `melzin.config.ts` names the views.
- **The adapter.** The backend defines the poll (`MEETUP_POLL` in `poll.ts`: the question, and options with an id,
  a label and an emoji) and stores plain counts by option id. `toPollData` turns them into exactly what the view
  shows: the options in the poll's order, never sorted by votes, so a row doesn't move away from the pointer about
  to vote on it; each one's votes formatted for the reader, like "1,284,031", and its share, like "36%"; and the
  total's label, like "No votes yet" or "39 votes". The view only shows them. The adapter returns Poll's own props
  without `onvote` and `votedId`, read from the view in `src/contract.ts`, so svelte-check fails when the two
  disagree.
- **A functional core and an imperative shell**
  ([decision 12](../../docs/decisions/012-functional-core-imperative-shell.md)). `poll.ts` decides, with plain
  functions on plain data: the adapter, counting a vote, reading a vote request, and refusing a poll with two
  options that share an id, since the view keys its rows by id and Svelte checks that only in development builds.
  `server.ts` only keeps the counts, and how many votes it has counted, and serves. So the rules are tested in
  milliseconds, and the server and the page get a few tests each against the real thing.
- **The host** ([decision 4](../../docs/decisions/004-isolation-instead-of-purity.md)). `src/main.svelte.ts` mounts
  Header, and Poll with a `$state` props object: `mount(Poll, { target, props })`. Each vote's answer and each
  refresh, every 3 seconds, change that object, and the view updates in place. Its rows are keyed by id, so each
  keeps its element and its button through new counts and changed options, and the focus unless the row itself
  moves. The host marks a vote as yours, with `votedId`, only once the server has counted it, so a vote that fails
  never shows as yours, and the mark follows its option. Each answer of the API says which counts it shows, and the
  page shows one only if it's at least as new as what it shows: a slow refresh never overwrites a newer vote's
  answer, and a vote's answer still shows after a refresh that overtook it. Each `onvote` payload goes to the API
  as it is. If the poll can't load, the page says so.
- **One set of files, two builders**
  ([decision 7](../../docs/decisions/007-plain-svelte-and-its-own-vite-server.md)). Bun's bundler builds the app's
  page with its Svelte plugin, and Melzin's own Vite server builds the canvas, from the same component files and
  the same `app.css`. Neither needs the other. The server calls `Bun.build` itself, since Bun reads `bunfig.toml`
  from the current directory only, and builds development with whitespace minified too, so both builds render the
  poll as the canvas does. `tests/page.test.ts` checks both builds in headless Chrome.
- **Stories as hostile states** ([decision 5](../../docs/decisions/005-states-are-stories.md)). Poll's stories are
  the states a design has to survive, so they show on the canvas before they show up in production: `Empty`,
  `OneOption`, `NoVotesYet`, `CloseRace`, `Landslide`, `ManyVotes` with millions of votes, `LongQuestion`,
  `LongLabels` with six options whose labels wrap (why a phone stacks each row's share above its button),
  `UnbrokenLabel`, a label with no place to break, and `AfterVoting`, your vote marked, with the counts after it.
  `tests/contract.test.ts` checks that each is a state the server and the host can make, and `tests/page.test.ts`
  that Melzin lists each one and renders it in its frame with no error.
- **Type checking with svelte-check.** Plain `tsc` types every `.svelte` import as taking any props, so it passes
  any story and any host. The example's `typecheck` runs svelte-check instead, with TypeScript 6 in its own
  devDependencies, since its svelte-check, 4.7, doesn't run on 7. `allowJs` and `checkJs` give a view without
  `<script lang="ts">`, like Header, a type, and check its markup as they check the others'. Warnings fail it as
  errors do, since svelte-check's accessibility warnings are design checks. `tests/contract-types.ts` has errors it
  expects, which plain `tsc` would report as unused.

[stage-1]: https://github.com/luizcarlos1405/melzin/commit/94c5361
[stage-2]: https://github.com/luizcarlos1405/melzin/commit/ce21445
[stage-3]: https://github.com/luizcarlos1405/melzin/commit/4352563

## API

| Route | Answer |
|---|---|
| `GET /api/poll` | what the view shows (`PollData` in `src/contract.ts`), never cached |
| `POST /api/poll/votes` with `{"optionId": "pizza"}`, the view's vote payload | counts the vote and answers what the view shows next; 415 if the `Content-Type` isn't `application/json`, and 400 for a body that isn't JSON or an id the poll doesn't have, each with an `{"error"}` that says why |
| `GET /` | the page, built by Bun, fetched again on each load, and in development built again |
| `GET /chunk-<hash>.js`, `GET /chunk-<hash>.css` | the page's script and stylesheet, kept for good in production; in development, the script's source map too |

Where a route takes GET, it takes HEAD too, which answers the same without the body. Another method on one of these
paths is a 405, with an `Allow` header that names the methods it takes, and any other path is a 404.

The answers that carry the poll, from `GET /api/poll` and from a vote that counted, have a `Poll-Revision` header,
like `1796391925874-3`: when the server started, in milliseconds, then the votes it has counted since. The body stays
what the view shows. The page shows an answer only if its revision is at least as new as the one it shows: the same
start with as many votes counted or more, or a later start, since a restarted server has forgotten the votes.

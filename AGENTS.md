# Notes for agents working on Melzin

Melzin is a design tool for AI authors, where the design is what ships: a Svelte 5 component, or a plain HTML page
when a page needs no framework. It's being rebuilt on Svelte 5. Before changing how it works, read:

- [docs/README.md](docs/README.md): how Melzin works, its terms and its principles.
- [docs/decisions/](docs/decisions/): one decision per file, numbered. Read the ones your task touches.
- Issue [#2](https://github.com/luizcarlos1405/melzin/issues/2): the plan. Its sub-issues are the steps, in the order
  its Order section gives, and its Follow-ups list what came up along the way.
- [packages/melzin/README.md](packages/melzin/README.md): the command, the config and the stories, as a project uses
  them.

## The repository

A Bun workspace with one package and two example apps:

```
packages/melzin/
  src/server.ts            Melzin's own Vite server: the frames, the canvas and the commands' routes
  src/client/              the frame runtime, which renders a story in its frame (the Svelte renderer)
  src/canvas/              the canvas, which knows designs and never stories
    core/                  pure: the canvas's state, update(state, event), and what to show
    client/                the browser side: the DOM, the pictures, and the inspector the commands inject
    server/                its routes, the picture store, and the browser out of sight
    ui/                    its page and controls, as Svelte views with stories: Melzin designs its own canvas
  melzin.config.ts         the config that shows those views on Melzin's own canvas
  src/sources/             turn stories and htmlboard's HTML folders into the canvas's designs
  src/directions.ts        what shows of the directions in explore/, and beside what; explore.ts has their paths,
                           direction-imports.ts what their files import, and served.ts what's at an address in one
  src/analyzer/            reads a view's file: its props, its callbacks, its types and the isolation rules
  src/hostile/             what a view can't hold: the states to try from its story, and the search for what breaks it
  src/commands/, routes/   melzin check, shot, inspect, state, catalog and skills, and what they ask the server
  skills/melzin/           the skill for AI agents, which `melzin skills install` copies into a project
  tests/                   Bun tests; tests/fixtures/ holds the small projects they run Melzin on
  scripts/                 the canvas benchmark against htmlboard
examples/poll/, chores/    apps that use Melzin as a project would; CI checks their stories and views
docs/                      how Melzin works, and the decision records
scripts/                   the packed-install check: npm, pnpm and Bun install the packed package
assets/                    the logo, the icon and Zin, the mascot
```

## Commands

From the repository's root:

| Command | What it does |
|---|---|
| `bun install` | installs the workspace and links the `melzin` command |
| `bun run build` | builds packages/melzin into `dist/`; the tests, the examples and the command all use the build |
| `bun run canvas` | builds, then opens Melzin's own canvas, with the canvas's views (packages/melzin's `bun run canvas`) |
| `bun run test` | builds, then runs every test, the examples' too (`bun test` runs them on the last build) |
| `bun run typecheck` | `tsc` in packages/melzin, `svelte-check` in the examples and on the canvas's views |
| `bun run check` | `melzin check` in packages/melzin and each example: renders every story, and checks the isolation rules in its views |
| `bun run lint` | ESLint in the examples, with Melzin's rules on their views |
| `bun scripts/check-packed-install.ts` | packs melzin and installs it with npm, pnpm and Bun |

In packages/melzin, `bun run benchmark` opens the same designs in htmlboard's canvas and in Melzin's and compares
them. Run it after a change that could slow the canvas down. To see the canvas, build, then run `bun run canvas` in
an example; `bun run canvas` at the root builds and shows the canvas's own views.

The workspace's svelte-check, 4.7, doesn't run on TypeScript 7, which packages/melzin uses, so its root has
TypeScript 6: `bun run typecheck` runs it from there on the canvas's views (packages/melzin/tsconfig.svelte.json).

The browser tests drive Chrome or Chromium: `MELZIN_TEST_BROWSER`, else the first one on the `PATH`. Without one they
are skipped, except in CI, where they fail. `melzin check`, `shot` and `inspect` find theirs through
`MELZIN_BROWSER`.

CI runs everything in the table on every push and pull request, on Bun 1.4.2 and Node 22.

## How the code is written

- **A functional core with an imperative shell** ([12](docs/decisions/012-functional-core-imperative-shell.md)).
  The core's functions take data and return data, with no DOM, network, files, timers or clock: time and
  randomness come in as arguments. The shell reads files, serves requests, drives the browser and changes the DOM,
  and asks the core what to do. The core gets unit tests, and the shell a few tests against a real browser or
  server. A shell function that starts making decisions is the sign to split it.
- **The canvas imports nothing outside `src/canvas/`.** Its core imports only the core, its client runs in a
  browser with no Node, and its client and server don't reach into each other. Its page and controls are Svelte
  views in `ui/`, with stories, so Melzin designs its own canvas
  ([17](docs/decisions/017-melzin-designs-its-own-canvas.md)), and its stage is plain DOM code, in the places the page
  leaves for it. Only the views and `client/chrome.svelte.ts`, which mounts the page, import Svelte.
  `tests/canvas-boundary.test.ts` checks this. The page shows a change to its props a microtask later, so the shell
  calls `writeNow()` before it measures what the change moves.
- **Only the renderer, the analyzer and the canvas's views know Svelte** ([11](docs/decisions/011-svelte-only-for-now.md),
  [17](docs/decisions/017-melzin-designs-its-own-canvas.md)). `src/analyzer/svelte.ts` is the one module in `src/`
  that loads `svelte/compiler`, and `tests/analyzer-boundary.test.ts` checks it. The canvas's views are compiled by
  Melzin's build (`build.ts`), with Melzin's own Svelte, never the project's. Everything else stays framework-free:
  plain HTML pages are views too, and test the line
  ([19](docs/decisions/019-plain-html-pages-test-the-line-around-svelte.md), #20).
- **The isolation rules are Melzin's own** ([15](docs/decisions/015-melzin-checks-the-isolation-rules-itself.md)),
  in `src/analyzer/rules/`. `melzin check` and `melzin/eslint` run the same rules, with the same names, messages
  and silencing comments. An AI agent mostly reads the messages, so a false alarm is worse than a miss, and a
  suggested fix that breaks the view is the worst outcome.
- **Types are read as they're written** ([20](docs/decisions/020-what-a-views-data-can-be.md)), by
  `src/analyzer/shape.ts`, with no TypeScript compiler. What it can't read is `unknown`, never a guess, and the story's
  args then say what the data is like.
- **The canvas's speed-ups stay.** Each of htmlboard's has a rule in the core with a unit test, or a number in the
  benchmark ([#6](https://github.com/luizcarlos1405/melzin/issues/6) lists them).
- **TypeScript is strict,** with `noUncheckedIndexedAccess`. Imports name their `.ts` extension, type imports use
  `import type`, and only erasable syntax is allowed: no enums, namespaces or parameter properties. `tsc` builds
  `src/` (tsconfig.build.json), and `build.ts` bundles the parts that run in a browser, `src/client/` and
  `src/canvas/client/`, which `tsc` leaves out.
- **Comments say why,** in full sentences, the way the code around them does, and each file opens with a comment
  that says what it's for.

## Testing

- Unit-test the core. Test the shell against a real server or browser, as `tests/helpers.ts` sets them up.
- A test that runs a command which can write to the home folder passes it a temporary `HOME`. A test once
  installed the skill into the real `~/.claude/skills`.
- Vite's watcher drops a second change to the same file within 50 ms, and the server hears of it a moment later
  (`src/writes.ts`), so a test that needs it to hear of each save waits between them.
- When a change silences a check's false alarms, test what the check stops seeing too.
- Before calling a change done, break each part of it on purpose and run the tests again. This has found parts no
  test covered, and bugs that reviews missed.

## Docs and decisions

- A decision gets a record in `docs/decisions/` when it's hard to reverse, or when someone would otherwise argue it
  again. Smaller choices live in the code, the commits and the issues.
- Record numbers never change, and an accepted record isn't rewritten. A change gets a new record that supersedes
  the old one, whose status line then says so, and the table in docs/README.md follows.
- Don't write a record for something the maintainer hasn't settled: propose one instead.
- When a step lands, bring the root README, docs/README.md, packages/melzin/README.md and the skill up to date. The
  skill ships in the package, so a change to what an agent writes or runs goes in it too.
- Write plain, short English, and use the terms docs/README.md defines: view, story, host, canvas, stage, direction,
  alternative, baseline. Say what something does.

## Issues

- #2's Order section and its sub-issue panel list the steps in the same order. What comes up during a step goes in
  #2's Follow-ups, under "From #N:", as a checklist: `- [x]` dealt with, `- [x] ~~…~~` dropped (with the reason),
  `- [ ]` still open.
- Text an AI writes in an issue is marked as such. An issue body opens with a 🤖 line (`🤖 Written by AI from …`),
  and a comment starts with `🤖 AI (<role>):`. Titles stay unmarked.
- The maintainer closes a step's issue after trying it: don't close one unless asked.

## Commits and releases

- One commit per significant piece of work. The subject is a plain sentence in the imperative about what changes
  ("Show the poll's header with no stories file"). The body says what and why, and ends with `Part of #N.` when the
  commit belongs to an issue.
- No AI attribution anywhere: no `Co-Authored-By` trailer and no "Generated with" line in commits, code or docs.
- Never force-push, and never rewrite history that's on the remote. examples/chores/README.md links its stage
  commits by hash.
- On `main`, CI publishes melzin to npm once the tests pass, whenever `packages/melzin/package.json` has a version
  npm doesn't have. A version bump pushed to `main` is a release, so never bump the version unless asked. A release
  is one commit, `Release melzin x.y.z`, with the new version in package.json, bun.lock and the package's README,
  and a body that lists what's new since the last version.

## htmlboard

Melzin's canvas started as a copy of [htmlboard](https://github.com/luizcarlos1405/htmlboard)'s, and Melzin owns its
copy ([6](docs/decisions/006-melzin-has-its-own-canvas.md)). Don't change htmlboard for Melzin's sake. Its 0.11.0
release is a dev dependency, for the benchmark and the tests of htmlboard's HTML folders as a source of designs.

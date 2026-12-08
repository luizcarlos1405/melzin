# Examples

Apps that use Melzin the way a real project would: as a package, with their own views, stories, host and tests. Each
folder is a workspace of the repository's. On a fresh clone, run `bun install` and `bun run build` at its root, as the
poll's [Run it](poll/README.md#run-it) says: the install links melzin's command, and the build makes what it runs.

| Example | What it shows |
|---|---|
| [poll](poll/) | a meetup poll taken through the three stages, from a static design to a view with props, stories and an `onvote` callback; a Bun server whose page, built by Bun, mounts it with a `$state` props object; and contract, API and page tests |
| [chores](chores/) | a list of chores whose view keeps its own state: a filter, and a form that reads its named controls into the callback's payload; callbacks that return promises, so the view can say what's being sent and what failed; stories whose `play` types and clicks to get there; and the same kind of server, page and tests |

## Adding an example

1. Create `examples/<name>/` with a `package.json` named `melzin-example-<name>` (`"private": true`) that depends
   on `"melzin": "workspace:*"` and `svelte`. Copy `poll/package.json` and `poll/tsconfig.json` as a starting point.
2. Put each view in a `.svelte` file with a `.stories.ts` file next to it, and a `melzin.preview.ts` at the
   example's root that loads the app's global styles.
3. Give it a `typecheck` script that runs svelte-check, as poll's does, and tests. The root's `bun run typecheck`
   and `bun test` pick them up, and CI runs them.
4. Give it a `check` script that runs `melzin check`, and a `lint` script and an `eslint.config.js` with Melzin's
   rules, as poll has: the root's `bun run check` and `bun run lint` run them, and CI does.
5. Add a README that says how to run it, and a row to the table above.

# 4. Isolation instead of purity

- **Status:** accepted. How the rules are checked is superseded by
  [15](015-melzin-checks-the-isolation-rules-itself.md).
- **Date:** 2026-11-29
- **Replaces:** P1 and P7 in the directive version's [SPEC.md][spec]. Keeps the ideas of P3, P4 and P6, and of D14,
  D15, D23 and D35.

## Context

The directive version kept bindings pure (P1), so a view was a function of its data. Its schema was exact, every
state rendered from a snapshot, and the checker could explain every mistake. Svelte lets a view run any JavaScript
([2](002-views-are-svelte-components.md)), so purity can't hold anymore.

Two things still have to hold: a view renders on the canvas from a story alone, and the same file works in the app
unchanged. Storybook needs the same from components, but leaves it to each team.

## Decision

A view can do anything inside itself, but it can't reach outside. Everything it reads comes through a seam the
canvas can fill, and everything it does to the outside goes through a seam the canvas can record.

1. **Data comes in as typed props,** shaped for the screen. A default is what production shows when a value is
   missing. Samples live in stories, never in the markup.
2. **Effects go out as callback props** that take one object with named fields, such as `onvote({ optionId })`.
   Links come in as props.
3. **Everything a view imports runs in the canvas on its own.** That means no server code, no `meteor/*`, no
   `$app/*` and no network calls. An app module a view imports, such as a store, has to work without the app and be
   settable from a story.
4. **Every state the design cares about is reachable from a story,** through a prop or a `play` step.
5. **Time, randomness and locale come in through props or context.**
6. **Styles come from the project's global styles and the view's own `<style>`.** Nothing depends on where the view
   is mounted ([8](008-styling-is-the-projects-choice.md)).

Hosts hold everything else: subscriptions, fetching, stores, routing and calls to the server.

## Consequences

- A view renders on the canvas without the app, its backend or its framework, and with no setup for each story.
- The props type is the contract. TypeScript checks hosts and stories against it, so a host that forgets a required
  callback fails type checking.
- Rules 1 to 3 are checked statically, mostly with existing tools ([#11][rules]). Rules 4 and 5 can't be. The
  render check and the baselines catch what breaks them ([10](010-baselines-and-a-ci-gate.md)).
- In an existing app, a component that reads stores or calls the server has to move that work up into its host
  before it becomes a view.
- What purity gave for free is gone: exact knowledge of which element shows which field, and stable field IDs for
  contract diffs ([#17][diffs]).

[spec]: https://github.com/luizcarlos1405/melzin/blob/directives-final/SPEC.md
[rules]: https://github.com/luizcarlos1405/melzin/issues/11
[diffs]: https://github.com/luizcarlos1405/melzin/issues/17

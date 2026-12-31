# 20. What a view's data can be comes from its story, its types as written, and `limits`

- **Status:** accepted
- **Date:** 2026-12-31

## Context

`melzin check` tries each view with data that no story shows, and the canvas's panel gives each arg a control
([#16][hostile]). Both have to know what a view's data can be: what can be missing, which values there are, how long a
text gets and how many items a list has.

[#16][hostile] planned to read that from the props' types with the TypeScript compiler, through Svelte's language tools.
The compiler can work out any type, but not in every project. Its API changed with version 7, whose 7.0 has no stable
one, and a project in JavaScript may have no TypeScript at all. One of Melzin's own would add 35 MB to the 60 that
Melzin installs. It would also need each view turned into TypeScript first, and a process beside the server that keeps
up with each save.

Types seldom say how long or how many, either. Most views break at some length, so a check that fails at one it made up
never passes, and one that only ever notes it is soon ignored.

## Decision

Three things say what a view's data can be:

- **The story's args** say what the data is like. What the check tries is made from them: a text three times as long,
  out of its own words, or a list three times as long, whose copies have ids of their own.
- **The view's types, as they're written,** say what can be missing and which values there are. The analyzer
  ([11](011-svelte-only-for-now.md)) reads them in the view's file and in the project's files that it imports them from:
  interfaces, unions, lists, `Partial`, `Pick`, `(typeof KINDS)[number]` and the like, and JSDoc's. A type that takes
  working out, like a package's or a Zod schema's `z.infer`, is unknown. Melzin doesn't guess at it, and goes by the
  story's args.
- **`limits` say how much the app sends:** the most characters or items, the least and the most, or `'fixed'` for what's
  always as the story has it. They go in the stories file, next to `args`, as Melzin's own settings do
  ([13](013-melzin-replaces-storybook.md)): `limits: { question: 200, options: [2, 10], icon: 'fixed' }`.

What a view can't hold is a note, which doesn't fail the check. Where `limits` say that the app sends that much, it's an
error. Their numbers come from what the app does, like the most its form takes, and never from what the check found: a
limit at what the view holds today checks nothing.

## Consequences

- A view gets its controls, and the states to try, with nothing to set up: in TypeScript of any version, and in
  JavaScript with JSDoc.
- In the views of two apps that use Melzin, the types as written say all that 528 of the 686 props can be. About half of
  the rest is data typed by a Zod schema, and much of the other half isn't data, like a snippet or a function. The check
  can't tell what may be missing in a Zod schema's data, and the panel picks its controls by the story's values.
- The compiler could tell. TypeScript 7.1 has a stable API, and works out one of those types in under 0.1 s, in a
  process of about 100 MB. Whether Melzin asks it for what's unknown is open, in [#2][plan]'s follow-ups. It would add
  to the types as written, which work in every project.
- Nothing compares `limits` with what the app does. The check only says which ones no story can be tried with, as when a
  path is wrong.
- [#16][hostile] planned a section of the canvas for what the check tries. The panel's buttons show it instead, in every
  frame of the story. A state that looks different, like an empty list's message, still gets a story
  ([5](005-states-are-stories.md)).

[hostile]: https://github.com/luizcarlos1405/melzin/issues/16
[plan]: https://github.com/luizcarlos1405/melzin/issues/2

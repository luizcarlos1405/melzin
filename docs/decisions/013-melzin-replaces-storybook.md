# 13. Melzin replaces Storybook instead of staying compatible with it

- **Status:** accepted
- **Date:** 2026-12-03
- **Supersedes** the part of [5](005-states-are-stories.md) that keeps story files working in Storybook

## Context

Decision 5 put a view's states in Storybook's Component Story Format, which models and developers already write,
and kept the files working in Storybook. But Melzin renders stories itself, with its own canvas, frames and checks,
so a Melzin project doesn't need Storybook. Staying compatible would keep Melzin's own settings tucked under
`parameters.melzin`, and fit every new idea into Storybook's shape, even where something simpler would be easier to
write.

## Decision

Melzin replaces Storybook. Story files keep the parts of CSF that models and developers already know: a default
export with the `component`, a named export per story, `args`, `parameters`, `decorators` and `play`. They don't
have to work in Storybook.

- **Melzin's own settings go at the top** of a story, or of its file's default export, next to `args`. `sizes` and
  `themes` are the first ([#6][canvas]).
- **What Storybook already has keeps its name and place,** such as `parameters.layout`, so habits still work.

## Consequences

- Where Melzin and Storybook differ, Melzin picks what's easier to write, and its messages tell someone used to
  Storybook what to write instead.
- A project's Storybook stories still show on the canvas when they use only the parts Melzin keeps, which makes
  moving over easier. Melzin doesn't promise more than that.
- `parameters.melzin.now`, the instant of the frame's frozen clock, moves to the top as `now`.

[canvas]: https://github.com/luizcarlos1405/melzin/issues/6

# 5. States are stories in Storybook's format

- **Status:** accepted. Keeping the files working in Storybook is superseded by
  [13](013-melzin-replaces-storybook.md), and giving every view a stories file by
  [16](016-a-view-with-no-props-needs-no-stories-file.md).
- **Date:** 2026-11-29
- **Replaces:** D8, D30 and D36 in the directive version's [SPEC.md][spec], which kept snapshots inside the view file
  and extended them with JSON Merge Patch. Keeps P8.

## Context

The directive version showed every state through snapshots: named states kept inside the view file. For Svelte
components, the known pattern for named states is Storybook's Component Story Format (CSF). Stories in CSF are plain
modules with args, decorators and `play` functions, and models and developers already write them.

## Decision

A view's states are stories in CSF, in a file next to the component: `Poll.stories.ts`, or `Poll.stories.svelte`
when a story passes children. Melzin reads and renders them itself ([6](006-melzin-has-its-own-canvas.md)).
Storybook isn't needed, and the same files still work in it.

- `AsDesigned` is the story whose args reproduce the approved design's sample content
  ([10](010-baselines-and-a-ci-gate.md)).
- Stories extend each other with spreads: `args: { ...Typical.args, viewer: null }`.
- A story reaches a state that takes interaction, such as an open menu, with a `play` step.
- Stories are the AI's test suite. Hostile states go next to the typical ones: long text, no items, many items, and
  every optional prop missing ([#16][hostile]).

## Consequences

- Story files are type-checked against their component's props.
- A project's existing Storybook stories can show on Melzin's canvas, as long as they don't depend on Storybook's
  addons.
- A story is code, not data. The canvas can edit a story's args live, but it can't save them back into the file.
- Stories never reach production, because nothing in the app imports them. Snapshots, by contrast, had to be
  stripped from production builds.

[spec]: https://github.com/luizcarlos1405/melzin/blob/directives-final/SPEC.md
[hostile]: https://github.com/luizcarlos1405/melzin/issues/16

# 6. Melzin has its own canvas, built from htmlboard's code

- **Status:** accepted
- **Date:** 2026-11-29
- **Replaces:** the directive version's preview shell. Keeps D2 and D3 from its [SPEC.md][spec].

## Context

The directive version had a preview shell: a grid of snapshots at device sizes, with a state editor and an event log
in each frame. [htmlboard](https://github.com/luizcarlos1405/htmlboard), a separate project, has a better canvas for
HTML designs. It's infinite, with sections, themes, pictures when zoomed out and live reload. It also has commands
that let an agent check, see and inspect designs, and find out what a person selected.

## Decision

Melzin has its own canvas, built from a copy of htmlboard's code. The htmlboard package doesn't change for Melzin,
and Melzin owns its copy.

- A design on the canvas is a story at a size in a theme, rendered in its own frame in a real browser.
- Each frame has an event log for the callbacks its view calls, and a props editor whose edits are temporary.
- htmlboard's static HTML designs stay as a second source, so a project that designs in htmlboard today can move
  over gradually.
- htmlboard's commands for agents come along: `check`, `shot`, `inspect`, `state` and `catalog`
  ([#10][commands]).

## Consequences

- The two canvases will drift apart, and fixes don't move between them on their own.
- Showing hundreds of stories at once depends on htmlboard's approach to performance: pictures when zoomed out, and
  only the frames near the view kept live.

[spec]: https://github.com/luizcarlos1405/melzin/blob/directives-final/SPEC.md
[commands]: https://github.com/luizcarlos1405/melzin/issues/10

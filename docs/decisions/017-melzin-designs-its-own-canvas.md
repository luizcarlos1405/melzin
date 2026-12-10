# 17. Melzin designs its own canvas

- **Status:** accepted
- **Date:** 2026-12-10
- **Supersedes** the part of [11](011-svelte-only-for-now.md) that counts the canvas among the parts that know no
  framework, and the plain DOM code that [#6][canvas] chose for all of the canvas. Keeps the rest of 11: the canvas
  still knows nothing of what a project's views are written in.

## Context

Melzin's claim is that the design is what ships: the file the canvas shows is the file the app runs. Melzin's own
canvas didn't work that way. Its controls (the list beside the canvas, the toolbar and its menus, the shortcuts, and
what it says when it has nothing to show) were a page written as a string in the server's code, which DOM code filled
in. Nothing showed them as designs. Their states, like an empty board, a long name, a search that finds nothing or
every section hidden, existed only in browser tests that found them by id. Redesigning them would have meant mockups
translated by hand into that code: the gap Melzin exists to close.

[#6][canvas] built the whole canvas in plain DOM code, as htmlboard has it, for two reasons: htmlboard's speed-ups
carry over, and the canvas doesn't depend on the project's Svelte. Decision 11 then counted the canvas among the parts
that know no framework.

Melzin can only design views, and a page that needs data is a Svelte component
([14](014-views-can-be-plain-html-pages.md)). The controls are all data: the board's sections and designs, the
filters, the zoom.

## Decision

The canvas's controls are Svelte views, designed in Melzin as a project designs its own. Each is a `.svelte` file in
`src/canvas/ui/`, with stories for its states, and Melzin's own canvas shows them when it runs in its own package. The
canvas mounts the same files.

- **Melzin's own Svelte, never the project's.** Melzin's build compiles the views into the canvas's script, with the
  Svelte that Melzin is built with. A project's Svelte renders only the project's views, in their frames, which are
  pages of their own, so the two never meet. A project with another framework, or with none, still gets the whole
  canvas.
- **The stage stays plain DOM code.** The frames, their pictures, the camera, and the names and outlines that move
  with the canvas on every frame keep htmlboard's speed-ups as they are.
- **The core shapes the views' props.** A view gets what the core says to show, like the list that `listOf` gives,
  and the shell turns its callbacks into the core's events. The views follow the isolation rules, so storage, the
  network and timers stay in the shell.
- **The canvas still knows nothing of a project's views.** It knows designs, not stories. Only the views' folder, and
  the module of the shell that mounts them, import Svelte, and a test checks it.

## Consequences

- Melzin is its own first user: what's awkward about designing its controls shows up in Melzin before a project runs
  into it.
- New controls, like the event log and the props editor ([#9][editor]), start as designs on the canvas and go through
  the three stages ([3](003-design-in-three-stages.md)).
- The canvas's script carries Svelte's runtime.
- The views need svelte-check to check their types, and svelte-check doesn't run on TypeScript 7, which the package
  uses. The workspace runs it on TypeScript 6, as the examples do.
- Their look stays as it was: the canvas's stylesheet is their global stylesheet, as a project's can be
  ([8](008-styling-is-the-projects-choice.md)). A redesign can come later, on the canvas.

[canvas]: https://github.com/luizcarlos1405/melzin/issues/6
[editor]: https://github.com/luizcarlos1405/melzin/issues/9

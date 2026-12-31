# 9. Alternatives live in `explore/`

- **Status:** accepted, partly superseded by [21](021-a-direction-shows-beside-what-it-changes.md)
- **Date:** 2026-11-29
- **From the directive version:** D31 and D32 in its [SPEC.md][spec], kept with Svelte files and import resolution

## Context

Exploring means comparing directions side by side, for one component or for a whole screen. Variants inside one file
make it grow and conflict, and a branch per alternative can't be seen next to the others.

## Decision

An alternative is a folder, `explore/<direction>/`, whose files stand in for the components at the same path from
the project's root. In a direction's column on the canvas, imports resolve to the alternative when there is one. So a
direction can change one component, or every screen that uses it.

An alternative can bring a stylesheet that loads after the project's global styles. Promoting a direction means
moving its files into place.

## Consequences

- Several agents can explore at once, each in its own folder.
- A promoted alternative replaces the current file whole, and git keeps what it replaced.
- Nothing in `explore/` ships, as long as the app's build leaves it out. Bundlers that start from the app's entry
  points already do.

[spec]: https://github.com/luizcarlos1405/melzin/blob/directives-final/SPEC.md

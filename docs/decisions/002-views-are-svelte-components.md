# 2. Views are Svelte 5 components

- **Status:** accepted. That every view is a Svelte component is superseded by
  [14](014-views-can-be-plain-html-pages.md), for pages that need no framework.
- **Date:** 2026-11-29
- **Replaces:** the directive format, D10 and D13 in the directive version's [SPEC.md][spec]

## Context

The directive version wrote views in HTML with Vue-like `m-` directives, and a binding was data, never code: a
path, `!` or `.length`. A small runtime rendered the views, and a checker could explain every mistake. That worked
for text, conditionals, lists, attributes and events. But each next step meant growing a language of our own:
expressions, internal state, forms, components, transitions. Real apps hit that language's ceiling early, and
models kept writing Vue and Alpine out of habit.

Of the formats models already know, Svelte's fits a design best. A `.svelte` file is HTML and CSS with an optional
script, so a static design is already a component. JSX would rewrite the markup (`className`, `htmlFor`) as soon as
code arrives.

## Decision

A view is a Svelte 5 component. A stage-1 design is a `.svelte` file with only HTML and `<style>`. The later stages
add a `<script>`, props and wiring to the same file ([3](003-design-in-three-stages.md)). Melzin ships no runtime of
its own.

## Consequences

- The design is never translated: the approved file is the component that ships.
- Svelte provides expressions, local state, components, snippets, transitions, forms and server rendering. Melzin's
  own work shrinks to the design tool: the canvas, the stories, the checks and the agent tooling.
- Models write Svelte, but often in Svelte 4's syntax, so the checks name the Svelte 5 fix ([#11][rules]).
- Bindings are code now, so nothing proves that a view renders every state or that its contract is complete.
  Isolation ([4](004-isolation-instead-of-purity.md)) and baselines ([10](010-baselines-and-a-ci-gate.md)) take over
  that job.
- A view no longer renders without Svelte, or from markup loaded at runtime.
- A static design has no `<html>`, `<head>` or `<body>`, so page-wide styles come from the project
  ([8](008-styling-is-the-projects-choice.md)). Literal `{` and `}` in its text need escaping.

[spec]: https://github.com/luizcarlos1405/melzin/blob/directives-final/SPEC.md
[rules]: https://github.com/luizcarlos1405/melzin/issues/11

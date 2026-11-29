# 8. Styling is the project's choice

- **Status:** accepted
- **Date:** 2026-11-29
- **Replaces:** D9, D12 and D37 in the directive version's [SPEC.md][spec], and the theme tokens of D32

## Context

The directive version required Tailwind, with one theme per project, and built the CSS itself. Svelte projects style
in many ways: Svelte's scoped `<style>`, global CSS, Tailwind or UnoCSS, Sass, component libraries. Requiring one of
them would keep Melzin out of most projects.

## Decision

Melzin requires no styling tool and builds no CSS. Each frame loads the project's global styles and fonts through a
preview file, like Storybook's `preview.ts`, and each view brings its own `<style>`. Themes are found in the
project's CSS (`[data-theme]` rules, light and dark), or named in the preview file.

## Consequences

- A view looks the same on the canvas and in the app only if the preview file loads what the app loads. When a frame
  looks bare, missing global styles are the first thing to check.
- The Tailwind-specific checks and the CSS builder go away.
- Styling a state with `[data-*]` and `[aria-*]` selectors is still good advice, since it works in any CSS.

[spec]: https://github.com/luizcarlos1405/melzin/blob/directives-final/SPEC.md

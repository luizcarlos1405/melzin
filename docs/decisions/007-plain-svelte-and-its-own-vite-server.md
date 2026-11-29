# 7. Plain Svelte, on Melzin's own Vite server

- **Status:** accepted
- **Date:** 2026-11-29
- **Replaces:** D11 and D20–D27 in the directive version's [SPEC.md][spec] (its own host, with routes, sources and
  loading policies), and the wording of P5. Keeps D7's embedding.

## Context

The directive version planned its own app host, with a route table, data sources, loading policies and navigation.
With Svelte, that's an app framework's job, and apps already have one: SvelteKit, a plain Svelte app with a router,
or Meteor, which builds Svelte 5 with Rspack from version 3.4 on. Requiring SvelteKit would give the canvas a
standard route tree. But it would rule out embedding views in other apps, and most existing backends.

## Decision

Melzin needs Svelte 5 and nothing else: no SvelteKit, and no particular bundler or router. It builds no app host.

The `melzin` command runs its own Vite server for the canvas, whatever builds the app. That server uses the
project's own `svelte` package, a preview file and the project's import aliases.

Embedding a view in any page takes a `mount` call or a custom element.

## Consequences

- "One renderer" now means the same component files, Svelte version and global styles, even when another bundler
  builds the app. Since the bundlers differ, a later check compares the canvas with the app's own build
  ([#18][app-build]).
- The canvas doesn't need the app running, its backend or its build. So CI can check views without installing, for
  example, Meteor.
- The app's own Vite config isn't loaded by default, because SvelteKit's and Meteor's configs bring plugins that need
  their framework.
- The canvas knows nothing about routes. Showing routes as pages, or following links between screens, would need an
  approach that works without a router.
- Host code needs a recipe for each kind of app instead of one: a `mount` call, a SvelteKit page, a Meteor container.

[spec]: https://github.com/luizcarlos1405/melzin/blob/directives-final/SPEC.md
[app-build]: https://github.com/luizcarlos1405/melzin/issues/18

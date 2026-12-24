# 19. Plain HTML pages test the line around Svelte's code, not a React renderer

- **Status:** accepted
- **Date:** 2026-12-24
- **Supersedes** the part of [11](011-svelte-only-for-now.md) that plans a React renderer, and the part of
  [14](014-views-can-be-plain-html-pages.md) that has the pages wait for it. Keeps the rest of both.

## Context

Melzin supports only Svelte, and decision 11 keeps the code that needs it in two places, the renderer and the analyzer,
so that another framework can be added later without a rewrite. Nothing shows that the line is in the right place until
something else stands on its other side, so a React renderer was planned to test it ([#19][react]). React was the hardest
test, and an app in React could then adopt Melzin without moving to Svelte. That app is moving to Svelte, so nobody is
left to use the renderer.

Meanwhile, plain HTML pages became views ([14](014-views-can-be-plain-html-pages.md)), with a renderer of their own. Its
first part was built without waiting for React's ([16](016-a-view-with-no-props-needs-no-stories-file.md)): it shows the
pages that the config's `views` names, and knows nothing of Svelte.

## Decision

Melzin gets no React renderer. The line stays where decision 11 put it, and plain HTML pages test it: a second kind of
view that projects use, rather than a second framework that none does.

[#20][pages] waits for nothing. It also does what #19 was to do first: it moves the Svelte code behind the renderer,
picks the renderer for each view, and starts Melzin in a project without Svelte.

## Consequences

- Pages have no props, so they leave part of the line untested: args that change while a story shows, callbacks that are
  logged, and a props type to read. A framework added later may still have to move the line there.
- Adding another framework stays a decision of its own, for when a project needs one.

[react]: https://github.com/luizcarlos1405/melzin/issues/19
[pages]: https://github.com/luizcarlos1405/melzin/issues/20

# 16. A view with no props needs no stories file

- **Status:** accepted
- **Date:** 2026-12-09
- **Supersedes** the part of [5](005-states-are-stories.md) that gives every view a stories file, and the part of
  [14](014-views-can-be-plain-html-pages.md) that has a page count only once a stories file names it. Keeps the rest
  of 14: a page's stories files, with their `play` steps, come in [#20][pages].

## Context

A design starts at exploration: a `.svelte` file with HTML and `<style>`, and no props
([3](003-design-in-three-stages.md)). Its one state is the one it's written in, yet the canvas showed it only once a
stories file named it, with an `AsDesigned` story that had nothing to say:

```ts
import Header from './Header.svelte'
export default { component: Header }
export const AsDesigned = {}
```

The poll's header had one of those ([#7][poll]). A plain HTML page has no props either, and decision 14 had it wait
for a stories file, and for a renderer that came after the React one ([#19][react]).

Only files with stories counted, so an app can adopt Melzin one component at a time
([5](005-states-are-stories.md)). Showing every `.svelte` file that takes no props would break that: an app's root,
its layouts and its icons take none, and many of them can't render on their own.

## Decision

The config names the views that need no stories file, in `views`: globs of `.svelte` files and HTML pages, with `!`
globs to leave some out. It names none by default, so a project without it works as before.

```ts
// melzin.config.ts
export default defineConfig({ views: ['src/**/*.svelte', 'pages/**/*.html'] })
```

- **A component that takes no props shows as its own `AsDesigned`,** the design as it's written, until a stories
  file names it. Then that file's stories show instead. A component that takes props doesn't show until a stories
  file gives them: it's often a part of another view, which shows it through its own stories.
- **A plain HTML page shows as its own `AsDesigned`,** a whole page as written. A piece of a page, which doesn't
  start with `<!doctype html>`, can't render alone, so it's a problem. A page in an htmlboard folder that `views`
  names leaves htmlboard's rules for Melzin's.
- **They show as stories do:** at each size and in each theme, with the frozen clock and the seeded randomness, and
  the commands take them as they take stories, by their file. Their `AsDesigned` gets the id that a stories file
  beside them would give it, so a link to it still works once one comes.

A page's frame is the page itself, served as written at its own address, with Melzin's setup at the top:
`/pages/landing.html?melzin-story=AsDesigned`. Its links to its own files work as they do when it's served alone.
Its stylesheets are served as written too, the ones it links and the ones they `@import`, so a change to any of
them loads it again. This is the part of the page renderer that decision 14 planned for [#20][pages], built before
the React renderer.

## Consequences

- A stage-1 design needs no stories file, and having none is how its stage shows: a view that shows as its own
  `AsDesigned` takes no props. The canvas can mark the stage from that ([#13][stages]).
- Props take a view off the canvas until a stories file gives them. `melzin check` on its file says where to write
  them.
- ESLint can't read Melzin's config, so `melzin.views(svelte, files)` takes the same globs, for the rules to cover
  the views with no stories file.
- The preview file's styles, decorators and `layout` are a component's. A page loads its own, and it starts as tall
  as its size, then grows with what it shows.
- The catalog and the isolation rules read the components among them. Pages wait for an analyzer of their own, and
  Melzin still needs Svelte in the project to start ([#20][pages]).
- The page renderer knows nothing of Svelte, so the line around Svelte's code gets its second side before the React
  renderer tests it ([11](011-svelte-only-for-now.md)).

[poll]: https://github.com/luizcarlos1405/melzin/issues/7
[react]: https://github.com/luizcarlos1405/melzin/issues/19
[pages]: https://github.com/luizcarlos1405/melzin/issues/20
[stages]: https://github.com/luizcarlos1405/melzin/issues/13

# 14. Views can also be plain HTML pages

- **Status:** accepted. That a page counts only once a stories file names it is superseded by
  [16](016-a-view-with-no-props-needs-no-stories-file.md), and that pages wait for the React renderer by
  [19](019-plain-html-pages-test-the-line-around-svelte.md).
- **Date:** 2026-12-05
- **Supersedes** the part of [2](002-views-are-svelte-components.md) that makes every view a Svelte component. Keeps
  [11](011-svelte-only-for-now.md): Svelte is still the only framework Melzin supports, and a React renderer still
  tests the line around Svelte's code ([#19][react]).

## Context

Some pages need no framework, such as a landing page: HTML and CSS, maybe a little script, served as written.
Decision 3 lets a page like that stop at exploration and ship ([3](003-design-in-three-stages.md)), but as a
`.svelte` file, which still needs Svelte and a host to show it.

Melzin already shows plain HTML pages. The canvas reads htmlboard's folders ([6](006-melzin-has-its-own-canvas.md)),
and `melzin check`, `shot` and `inspect` load their pages ([#10][commands]). But those pages follow htmlboard's rules
rather than Melzin's: each shows at the size its file names and in no theme, without the frames' frozen clock, and
the catalog leaves them out. And Melzin won't start in a project without Svelte.

The directive version was plain HTML too, with a small language of its own for data, and that language's ceiling is
why it ended ([2](002-views-are-svelte-components.md)).

## Decision

A view can be a plain HTML page, when the page needs no framework. Svelte stays the only framework Melzin supports
([11](011-svelte-only-for-now.md)).

- **A page is a whole HTML file, as written.** It has no props and no template language, so the file approved is
  the page that ships. A page that needs data, or parts it shares with other pages, is a Svelte view instead.
- **Its states are stories,** in a stories file next to it, in the same format as a component's
  ([5](005-states-are-stories.md), [13](013-melzin-replaces-storybook.md)). The file's default export names the page
  where a component's names the component. Its stories have no `args`: they reach a state with `play` steps, such as
  opening the menu or sending a form with a mistake, and take `sizes`, `themes` and `now` as any story does.
- **A page counts once a stories file names it,** as a component does. A page in an htmlboard folder without one
  still shows as htmlboard shows it, and adding a stories file moves it to Melzin's rules.
- **The rest works as it does for a component,** where it applies. The canvas shows each story at each size and in
  each theme, and the commands, the baselines, the alternatives and the isolation rules that aren't about props or
  callbacks cover pages too.

Pages get a renderer and an analyzer of their own ([11](011-svelte-only-for-now.md)). The renderer shows the page in
its frame with the frozen clock, the seeded randomness and the frame's status, and runs the story's `play`. The
analyzer reads the page's file. [#20][pages] builds them, after the React renderer has moved the Svelte code behind a
renderer ([#19][react]).

## Consequences

- A static page needs no framework and no host. Served as written, the canvas shows what ships, so the comparison
  with the app's own build has nothing to compare for it ([#18][app-build]).
- Melzin starts in a project without Svelte, so `svelte` becomes an optional peer dependency.
- Decision 3 reads a page as exploration, since it has no props or callbacks: the stage where a landing page can stop
  and ship. Approving it still saves its baseline ([10](010-baselines-and-a-ci-gate.md)).
- What a page sends out is its links and forms, so the event log can record them instead of following them
  ([#9][editor]).
- Melzin gives pages no way to share parts. Pages that repeat a header copy it, or become Svelte views.
- The docs, the skill and the messages cover pages too, and the skill says when a page should be plain HTML.
- htmlboard's rules stay only for pages without a stories file, so a project that designs in htmlboard can move over
  a page at a time.

[commands]: https://github.com/luizcarlos1405/melzin/issues/10
[react]: https://github.com/luizcarlos1405/melzin/issues/19
[pages]: https://github.com/luizcarlos1405/melzin/issues/20
[app-build]: https://github.com/luizcarlos1405/melzin/issues/18
[editor]: https://github.com/luizcarlos1405/melzin/issues/9

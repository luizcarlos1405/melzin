# 11. Svelte only for now, with other frameworks kept possible

- **Status:** accepted. That the canvas knows no framework is superseded by
  [17](017-melzin-designs-its-own-canvas.md): its own controls are Svelte views, compiled with Melzin's Svelte. The
  React renderer is superseded by [19](019-plain-html-pages-test-the-line-around-svelte.md): plain HTML pages test the
  line.
- **Date:** 2026-12-03
- **New**, keeping [2](002-views-are-svelte-components.md) and [7](007-plain-svelte-and-its-own-vite-server.md) as
  they are

## Context

Storybook works with React, Vue, Svelte and more, and Melzin reads the same story format
([5](005-states-are-stories.md)), so Melzin could support them too. Showing a story depends little on the framework:
Storybook has a core that knows no framework, and a small renderer for each one. In the package built so far
([#5][frames]), only a small part of the code knows Svelte: mounting a story, applying its decorators, the story types
and Svelte's Vite plugin.

But Melzin also reads and judges a view's file, which Storybook doesn't. The stages, the isolation checks, the
catalog, the generated controls, the contract diff, the forgotten bindings and the agent skill all depend on how a
framework writes a component: `$props()` in Svelte, `defineProps` and `defineEmits` in Vue, a function's parameter
type in React. Some rules don't carry over as they are. A static design is plain HTML and CSS only in frameworks with
templates, like Svelte and Vue ([2](002-views-are-svelte-components.md)). Vue sends effects out with `emit` rather
than callback props ([4](004-isolation-instead-of-purity.md)). Each framework would repeat much of the work left in
the plan, and every later change to the rules.

## Decision

Svelte is the only framework Melzin supports for now. The code that needs Svelte lives in two places, so that another
framework can be added later without a rewrite:

- **The renderer** shows a story. It mounts it, updates its args, gives it context, catches its errors, applies its
  decorators and logs its callbacks. The story types and Svelte's Vite plugin belong to it too.
- **The analyzer** reads a view's file: its props and callbacks, its stage and its markup. The lint rules and the
  fixes for old Svelte habits belong to it too.

Everything else knows no framework: the story index, the canvas, the frames' frozen clock and status, the commands,
the baselines and the alternatives.

A React renderer tests the line once [#9][editor] has settled the renderer's job ([#19][react]). React is the hardest
test, and it would let a React app adopt Melzin without moving to Svelte. Supporting another framework fully, with
its analyzer, skill and examples, is a decision of its own.

## Consequences

- Adding a framework means writing a renderer and an analyzer for it. The canvas, the story index and the commands
  don't change.
- The Svelte code that exists today moves behind the renderer as the first step of [#19][react]. The analyzer starts
  with the first issue that reads a view's file, such as the catalog ([#10][commands]) or the isolation checks
  ([#11][rules]).
- Until a second renderer works, nothing shows that the line is in the right place. The React renderer is that check.
- The docs, the skill and the messages stay written for Svelte.

[frames]: https://github.com/luizcarlos1405/melzin/issues/5
[editor]: https://github.com/luizcarlos1405/melzin/issues/9
[react]: https://github.com/luizcarlos1405/melzin/issues/19
[commands]: https://github.com/luizcarlos1405/melzin/issues/10
[rules]: https://github.com/luizcarlos1405/melzin/issues/11

# Melzin's design

Melzin is a design tool for AI authors, where the design is what you ship: a Svelte component, or a plain HTML page
when a page needs no framework. This folder describes how it works and records the decisions behind it, one file each
in [decisions/](decisions/). The work to get there is planned in the issues, starting at
[#2](https://github.com/luizcarlos1405/melzin/issues/2).

> Melzin is being rebuilt on Svelte 5. The directive version's code, SPEC.md, POC.md and authoring guide are kept
> at the [`directives-final`](https://github.com/luizcarlos1405/melzin/tree/directives-final) tag.

## How it works

This is the plan the rebuild follows. So far, Melzin's own Vite server renders every story in a frame of its own, the
canvas shows them at each size and in each theme, and `melzin check` renders every story out of sight, checks the
isolation rules in their views, looks for what each view can't hold and says what's wrong, with `shot`, `inspect`,
`state` and `catalog` for an agent to see its work ([packages/melzin](../packages/melzin/README.md)). ESLint can check
the same rules. An agent learns all of it from [Melzin's skill](../packages/melzin/skills/melzin/SKILL.md), which
`melzin skills install` puts in a project, and which takes the place of the directive version's authoring guide.
[A poll](../examples/poll/README.md) and [a list of chores](../examples/chores/README.md) each go through the three
stages into a small app, and CI checks their stories and their views. Baselines aren't built yet.

1. **Explore.** A design starts as a `.svelte` file with only HTML and `<style>`. It needs no stories file: once the
   config's `views` names it, the canvas shows it as it's written
   ([16](decisions/016-a-view-with-no-props-needs-no-stories-file.md)). Other directions live in `explore/`, and the
   canvas shows each beside the current design, in the same stories
   ([21](decisions/021-a-direction-shows-beside-what-it-changes.md)).
2. **States.** Once a design is approved, the same file gets typed props, and its states become stories in a file
   next to it: typical, empty, long text, many items. The canvas shows every story at each size and theme. Pictures
   of the approved design become a baseline that the component has to keep matching.
3. **Contracts.** The view gets callbacks for what it sends out. The app renders it from a host, such as a `mount`
   call, a page or a Meteor container, which feeds it data and handles its callbacks.

`melzin check` keeps this true in CI. It renders every story, checks the isolation rules, and reports drift from
the approved pictures. In a pre-commit hook, `melzin check --staged` checks only the stories and designs that the
staged changes touch, and stops when they load a file on disk that isn't as staged.

A page that needs no framework, such as a landing page, can be a plain HTML file instead
([14](decisions/014-views-can-be-plain-html-pages.md)). It has no props, so it stays at exploration, and its stories
reach their states with `play` steps. The canvas, the commands and the baselines work for it as for a component. A
page that `views` names already shows as it's written, at each size and in each theme
([16](decisions/016-a-view-with-no-props-needs-no-stories-file.md)). Its stories files come in
[#20](https://github.com/luizcarlos1405/melzin/issues/20).

## Terms

- **View:** a Svelte component that follows the isolation rules ([4](decisions/004-isolation-instead-of-purity.md))
  and has stories, or a plain HTML page that has stories ([14](decisions/014-views-can-be-plain-html-pages.md)). A
  component that takes no props, and a page, need no stories file once the config's `views` names them: each shows
  as its own `AsDesigned` ([16](decisions/016-a-view-with-no-props-needs-no-stories-file.md)). Only these count, so
  an existing app can adopt Melzin one component at a time.
- **Story:** a named state of a view, with the props it gets, if it's a component, and any steps that bring it there
  ([5](decisions/005-states-are-stories.md)).
- **Host:** the app code that renders a view, feeds it data and handles its callbacks.
- **Canvas:** Melzin's infinite canvas, showing every story at each size and theme
  ([6](decisions/006-melzin-has-its-own-canvas.md)).
- **Stage:** exploration, states or contracts, the three passes a design goes through
  ([3](decisions/003-design-in-three-stages.md)).
- **Direction:** a folder, `explore/<direction>/`, whose files each stand in for the project's file at the same path
  ([9](decisions/009-alternatives-live-in-explore.md)). It's what the project would be with them in place.
- **Alternative:** a view in a direction, which the canvas shows beside the current one
  ([21](decisions/021-a-direction-shows-beside-what-it-changes.md)).
- **Limit:** how much of its data a view holds, like the characters of a title or the items of a list. `melzin check`
  finds it with hostile states, and a stories file's `limits` say how much the app sends
  ([20](decisions/020-what-a-views-data-can-be.md)).
- **Baseline:** the pictures of an approved design, which its component has to keep matching
  ([10](decisions/010-baselines-and-a-ci-gate.md)).
- **Renderer and analyzer:** the only parts of Melzin that know what a view is written in. The renderer shows a
  story, and the analyzer reads a view's file for its props, callbacks, stage and markup, and for what breaks the
  isolation rules. Svelte components have theirs, plain HTML pages get their own
  ([14](decisions/014-views-can-be-plain-html-pages.md)), and so would another framework
  ([11](decisions/011-svelte-only-for-now.md)).
- **Sample, default and placeholder:** a sample is what a story shows ("Ana Souza"), and it never reaches
  production. A default is what production shows when a value is missing. A placeholder is what shows while data
  loads.

## Principles

- **Prefer known patterns.** Models and developers already know Svelte, Storybook's story format, ESLint and
  decision records. Melzin invents only what nothing else covers.
- **The AI is the main author** ([1](decisions/001-the-ai-is-the-main-author.md)). Whatever it needs to check its
  own work is a command that answers in text.
- **Every state is visible.** If the canvas can't show a state, it isn't designed.
- **Data in, callbacks out.** A view never reaches into the app ([4](decisions/004-isolation-instead-of-purity.md)).
- **Props are shaped for the screen.** The host turns domain data into what the view shows, so the view doesn't dig
  through domain data.
- **Stories are the AI's test suite.** Hostile states find a design's limits before users do: long text, no items,
  many items and missing values. `melzin check` makes them from each view's story and its types, and the canvas's
  panel shows them.

## Decisions

| | Decision | Status |
|---|---|---|
| [1](decisions/001-the-ai-is-the-main-author.md) | The AI is the main author | accepted |
| [2](decisions/002-views-are-svelte-components.md) | Views are Svelte 5 components | accepted, partly superseded by [14](decisions/014-views-can-be-plain-html-pages.md) |
| [3](decisions/003-design-in-three-stages.md) | Design happens in three stages | accepted |
| [4](decisions/004-isolation-instead-of-purity.md) | Isolation instead of purity | accepted, partly superseded by [15](decisions/015-melzin-checks-the-isolation-rules-itself.md) |
| [5](decisions/005-states-are-stories.md) | States are stories in Storybook's format | accepted, partly superseded by [13](decisions/013-melzin-replaces-storybook.md) and [16](decisions/016-a-view-with-no-props-needs-no-stories-file.md) |
| [6](decisions/006-melzin-has-its-own-canvas.md) | Melzin has its own canvas, built from htmlboard's code | accepted |
| [7](decisions/007-plain-svelte-and-its-own-vite-server.md) | Plain Svelte, on Melzin's own Vite server | accepted |
| [8](decisions/008-styling-is-the-projects-choice.md) | Styling is the project's choice | accepted |
| [9](decisions/009-alternatives-live-in-explore.md) | Alternatives live in `explore/` | accepted, partly superseded by [21](decisions/021-a-direction-shows-beside-what-it-changes.md) |
| [10](decisions/010-baselines-and-a-ci-gate.md) | Approved designs are baselines, and CI renders every story | accepted |
| [11](decisions/011-svelte-only-for-now.md) | Svelte only for now, with other frameworks kept possible | accepted, partly superseded by [17](decisions/017-melzin-designs-its-own-canvas.md) and [19](decisions/019-plain-html-pages-test-the-line-around-svelte.md) |
| [12](decisions/012-functional-core-imperative-shell.md) | A functional core with an imperative shell | accepted |
| [13](decisions/013-melzin-replaces-storybook.md) | Melzin replaces Storybook instead of staying compatible with it | accepted |
| [14](decisions/014-views-can-be-plain-html-pages.md) | Views can also be plain HTML pages | accepted, partly superseded by [16](decisions/016-a-view-with-no-props-needs-no-stories-file.md) and [19](decisions/019-plain-html-pages-test-the-line-around-svelte.md) |
| [15](decisions/015-melzin-checks-the-isolation-rules-itself.md) | Melzin checks the isolation rules itself | accepted |
| [16](decisions/016-a-view-with-no-props-needs-no-stories-file.md) | A view with no props needs no stories file | accepted |
| [17](decisions/017-melzin-designs-its-own-canvas.md) | Melzin designs its own canvas | accepted |
| [18](decisions/018-a-story-builds-at-its-sizes-height.md) | A story builds itself in a window as tall as its size, then its frame fits what it shows | accepted |
| [19](decisions/019-plain-html-pages-test-the-line-around-svelte.md) | Plain HTML pages test the line around Svelte's code, not a React renderer | accepted |
| [20](decisions/020-what-a-views-data-can-be.md) | What a view's data can be comes from its story, its types as written, and `limits` | accepted |
| [21](decisions/021-a-direction-shows-beside-what-it-changes.md) | A direction shows beside what it changes, and the rest of it is the project's | accepted |

A decision gets a record when it's hard to reverse, or when someone would otherwise argue it again. Smaller choices
live in the code and the issues. An accepted record isn't rewritten: a change gets a new record, and the old one
says which record supersedes it. Record numbers never change.

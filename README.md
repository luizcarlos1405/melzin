<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <img src="assets/logo-light.svg" alt="Melzin" height="72">
  </picture>
</h1>

**Design is implementation.**

[![CI](https://github.com/luizcarlos1405/melzin/actions/workflows/ci.yml/badge.svg)](https://github.com/luizcarlos1405/melzin/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Status: rebuilding on Svelte](https://img.shields.io/badge/status-rebuilding%20on%20Svelte-orange.svg)

<img align="right" src="assets/mascot/zin-sticker.svg" width="120" alt="Zin, the Melzin bee, waving">

Melzin is a design tool for AI authors, where the design is the Svelte component you ship. An AI designs a view as a
`.svelte` file, and every state of it shows on a canvas. Once the design is approved, the same file becomes the
component the app renders. Nothing gets handed off or translated.

> **Being rebuilt on Svelte 5.** Melzin started as its own UI framework, with Vue-like `m-` directives and a
> runtime, and it's moving to Svelte. The steps are the sub-issues of
> [#2](https://github.com/luizcarlos1405/melzin/issues/2). The first ones are in: the [`melzin`](packages/melzin/)
> package shows every story on a canvas, and [a poll](examples/poll/) and [a list of chores](examples/chores/) each go
> from a static design to a small app. To try them, start with the poll's [Run it](examples/poll/README.md#run-it). On
> npm, melzin 0.2 is the first version on Svelte. Version 0.1 was the old directive version, whose code and docs are
> kept at the [`directives-final`](https://github.com/luizcarlos1405/melzin/tree/directives-final) tag. Ideas, questions
> and critique are very welcome in [issues](https://github.com/luizcarlos1405/melzin/issues).

## Why

- **The design never goes stale.** With a design tool, the design stops matching the product the first time the
  code changes without it, and a few iterations later nobody trusts it. In Melzin the design is the product: the
  canvas renders the same component files the app ships, CI renders every state, and the approved look is checked
  against pictures of it. Every change after launch is still a design change.
- **Explore first, wire up last.** Compare directions in plain HTML, add props and states once one wins, then wire
  it into the app. Each stage grows the same file, so code never gets in the way of exploring.
- **Every state, visible.** A view's states are stories, such as empty, typical, very long text and huge numbers.
  The canvas shows them all side by side, at each size and theme, and lets you edit any of them live, with a control
  for each prop. `melzin check` tries the ones nobody wrote, and says what a view can't hold: "title over 25
  characters".
- **Made for AI authors.** Views are plain Svelte files in your repository, so any agent can edit them, many at a
  time, and git diffs them. Commands tell an agent what broke and show it a story as a picture or as text. They
  also say what you've selected when you say "this".
- **Fits your app.** Melzin needs Svelte 5 and nothing else. It works with any bundler, router or backend, such as
  Vite, SvelteKit or Meteor with Rspack, and with whatever styling you use.

## A quick look

A design starts as plain HTML in a `.svelte` file:

```svelte
<article class="member">
  <h3>Ana Souza</h3>
  <button class="follow">Follow</button>
</article>
```

Once the design is approved, the same file gets its props and callbacks:

```svelte
<script lang="ts">
  interface Props {
    member: { handle: string; name: string }
    following?: boolean
    onfollow: (e: { handle: string }) => void
  }
  let { member, following = false, onfollow }: Props = $props()
</script>

<article class="member">
  <h3>{member.name}</h3>
  <button class={['follow', { following }]} onclick={() => onfollow({ handle: member.handle })}>
    {following ? 'Following' : 'Follow'}
  </button>
</article>
```

Its states go in a story file next to it, in Storybook's story format:

```ts
// MemberCard.stories.ts
import MemberCard from './MemberCard.svelte'

export default { component: MemberCard, args: { member: { handle: 'ana', name: 'Ana Souza' } } }
export const AsDesigned = {}
export const Following = { args: { following: true } }
export const LongName = { args: { member: { handle: 'maria', name: 'Maria Aparecida dos Santos Albuquerque' } } }
```

The view never fetches anything or calls the server. The app renders it from a host, which passes the data in and
handles `onfollow`.

## How it works

This is the plan the rebuild follows. So far, the `melzin` command renders each story in a frame of its own, from
the project's own files, and shows them on a canvas at each size and in each theme, updated as files are saved,
with htmlboard's list, search, links and keys, and a panel to use a design, edit its story's args, try it with long
texts, no items or many, and see the callbacks its view calls, on the canvas or on a page of the design's own
([packages/melzin](packages/melzin/README.md)). Its commands let an agent check its own work from the terminal:
`melzin check` renders every story out of sight, checks the rules its view has to follow and says what's wrong, and
`shot`, `inspect`, `state` and `catalog` take a picture of a story, measure its elements, say what's selected on the
canvas and sum up the project. ESLint can check the same rules. And `melzin skills install` gives a project's agents a
skill that teaches them the stages, the stories, the rules and the commands. A pre-commit hook can run
`melzin check --staged`, which checks only the designs that the staged changes touch. The pictures of approved designs
aren't built yet.

1. **Explore.** Write designs as static `.svelte` files, which need no story file once the config's `views` names them
   ([decision 16](docs/decisions/016-a-view-with-no-props-needs-no-stories-file.md)). Other directions go in
   `explore/`, and the canvas shows each beside the current design
   ([decision 21](docs/decisions/021-a-direction-shows-beside-what-it-changes.md)).
2. **States.** Add typed props and a story for each state. Approving the design saves pictures of it, and the
   component has to keep matching them.
3. **Contracts.** Add the callbacks, and render the view from the app.
4. **Check.** `melzin check` does three things in CI:
   - renders every story
   - checks the rules that keep a view working both on the canvas and in the app
   - reports drift from the approved pictures

A page that needs no framework, such as a landing page, can be a plain HTML file instead. It gets stories like a
component's, which reach its states with `play` steps, and the same canvas, checks and baselines
([decision 14](docs/decisions/014-views-can-be-plain-html-pages.md)). A page that `views` names already shows as
it's written, at each size and in each theme, and its stories come later.

[docs/](docs/README.md) describes it in more detail, and [docs/decisions/](docs/decisions/) records the decisions
behind it.

## What's in the repository

```
docs/             how Melzin works, and the decisions behind it, one file each
packages/melzin/  the melzin command, which renders every story in a frame and checks it, the types for stories,
                  the rules for views, for ESLint too, and the skill that teaches an AI agent to use it all
examples/         apps that use Melzin as a project would: a meetup poll and a list of chores
assets/           the logo, the icon and Zin, the mascot
```

## Contributing

Melzin is at the stage where design discussion is worth more than code. The most useful contributions right now are
issues about the direction, the [decisions](docs/decisions/) or the steps in
[#2](https://github.com/luizcarlos1405/melzin/issues/2).

## The name, and Zin

*Mel* is Portuguese for honey, and *melzin* is a cute, informal way to say it. The name also nods to
*melzinho na chupeta*, "a little honey on the pacifier", a Brazilian saying for something that's a
piece of cake. That's how building a UI should feel.

<img src="assets/mascot/zin-building.svg" width="96" alt="Zin carrying a honeycomb cell with the Melzin logo">

Zin is the mascot: a bee that builds the comb one cell at a time, the way AI agents build views. The
logo, Zin's poses and the colors are in [assets/](assets/README.md).

## License

[MIT](LICENSE)

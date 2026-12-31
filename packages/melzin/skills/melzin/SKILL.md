---
name: melzin
description: Design and build Svelte 5 views with Melzin, where the design is the component that ships. A view starts as a static .svelte design, gets typed props and a story for each state, then callbacks and a host in the app, and the melzin commands check it and show it. Use in a project with melzin in its package.json, *.stories.ts files or a melzin.preview.ts, when asked to design a screen or a component, add its states or stories, wire a view into the app, make a component a view, or fix what melzin check reports.
---

# Melzin

In Melzin, a design is a Svelte 5 component, and the file the user approves is the component the app ships: nothing
is handed off or translated. Its states are stories, in a file next to it. Melzin's canvas shows every story at each
size and in each theme, in a real browser, and follows each save. You write the files, the user watches the canvas
and steers you, and the commands tell you what's wrong and show you the result, as a picture or as text.

A **view** is a component that a stories file names as its `component`, or one that takes no props and that the
config's `views` names. Only views follow Melzin's rules, so an app can adopt it one component at a time.

Read these when the task needs them:

- [references/rules.md](references/rules.md): the isolation rules, each with what to write instead, and how to
  silence one. Before giving a view props or callbacks, and when `melzin check` reports a rule.
- [references/hosts.md](references/hosts.md): the app code that renders a view, with a `mount` call or a SvelteKit
  page, and types that follow the view's props. For stage 3.
- [references/setup.md](references/setup.md): adding Melzin to a project, the preview file, the config (SvelteKit,
  Tailwind, themes), type checks, ESLint, CI and a pre-commit hook. When the project has no Melzin yet, or a story
  looks bare or doesn't load.

## The canvas

Start it once, in the background, from the project's root, and give the user its URL:

```sh
npx melzin        # or pnpm exec melzin, bunx --bun melzin, or the project's script for it
```

- It prints the URL, `http://localhost:4321/`, or the next free port. Another `npx melzin` starts a second canvas,
  so don't start one when the user has one open.
- Story files show up by themselves, and a save shows without a reload.
- A link with a story's id after `#` opens on it: `http://localhost:4321/#src-lib-membercard--as-designed` for the
  `AsDesigned` story in `src/lib/MemberCard.stories.ts`.
- The commands don't need it: each one uses the Melzin running for the project, or starts one out of sight. Run them
  from the project's root too: in a folder with a `package.json` of its own, they work on that folder alone.
- In a git worktree, the commands work on the worktree's files. The canvas the user has open on the project doesn't
  show those: to show them, start one in the worktree, and give the user its URL. When the worktree is inside the
  project's folder, `melzin state` reads the canvas used last, whichever of the two it is, and says when it's the
  project's.
- The user can try a design there: `U` uses the design selected, so its page takes clicks and keys, and the panel
  at the right logs the callbacks its view calls and the links and forms it would follow. Enter opens the design on
  a page of its own, `/__melzin/design#<id>`, at its size, beside the same panel. The panel also edits the story's
  args, each with a control for its type, and tries the view with long texts, no items or many, in every frame of the
  story, until the tab reloads: an edit the user wants kept goes in the stories file.

The commands below are written `npx melzin`; run them as the project runs its packages.

## The three stages

A view grows through three stages, in the same file. Each is a place to stop. Show the user each stage and wait
for their approval before the next, unless they asked for the view done. `melzin catalog` says each view's stage.

### 1. Exploration: a static design

The view is markup and a `<style>`, with no `<script>`, and its sample content written in:

```svelte
<!-- src/lib/MemberCard.svelte -->
<article class="member">
  <span class="avatar" aria-hidden="true">AS</span>
  <div class="text">
    <h3 class="name">Ana Souza</h3>
    <p class="role">Product designer · São Paulo</p>
  </div>
  <button class="follow" type="button">Follow</button>
</article>

<style>
  .member { display: flex; align-items: center; gap: 0.75rem; }
  /* … */
</style>
```

It needs no stories file when `melzin.config.ts` names the views, as in `views: 'src/**/*.svelte'`
([references/setup.md](references/setup.md#the-config)): the canvas shows a view that takes no props as its own
`AsDesigned`, as it's written, and `melzin check src/lib/MemberCard.svelte` checks it. Without `views`, the canvas
shows only views with stories, so a static design gets a stories file with one story:

```ts
// src/lib/MemberCard.stories.ts
import type { Meta, StoryObj } from 'melzin'
import MemberCard from './MemberCard.svelte'

const meta = { component: MemberCard } satisfies Meta<typeof MemberCard>
export default meta
type Story = StoryObj<typeof meta>

export const AsDesigned: Story = {}
```

- Run `npx melzin catalog` before writing a view. It lists the global styles (variables, classes, fonts), the views
  with their props and stories, and the icons, in a few lines. Use what fits, and open a file only for what it
  doesn't say.
- Write real content in the user's language, not lorem ipsum.
- Style with the project's global styles and the view's own `<style>`, in whatever the project uses. Style each
  state with a class or an attribute, like `.following` or `[aria-expanded='true']`, so the same CSS works once a
  prop sets it.
- Stories show at mobile (390 × 844), tablet (768 × 1024) and desktop (1280 × 800), and in each theme of the CSS the
  preview file loads. A story is as tall as it renders, with what its `play` opens. A whole screen fills each size's
  height with `parameters: { layout: 'fullscreen' }` in the default export, and its view is laid out as if mounted in
  `<body>`: `height: 100%` fills the frame under the project's `html, body { height: 100% }`. A part that's never
  wide, like a form, can show at fewer sizes: `sizes: ['mobile']`.
- A view that needs no data, like a static header, can stop here and ship.
- A page that needs no framework, like a landing page, can be a plain HTML file instead: a whole page, from
  `<!doctype html>`, with its own stylesheets and scripts. Once `views` names it (`'pages/**/*.html'`), the canvas
  shows it as written, at each size and in each theme, and the commands take it by its file.
- To compare directions, don't overwrite a design to try another. Give each direction a folder, `explore/<direction>/`,
  where a file stands in for the one at the same path from the project's root:
  `explore/compact/src/lib/MemberCard.svelte` is another `src/lib/MemberCard.svelte`, and
  `explore/compact/pages/landing.html` another landing page. The canvas shows each beside the current design, in the
  same stories, as `As Designed · compact`.
  - Write each file as it will be in its place, with no import that climbs out of the direction. What it imports, like
    `./Avatar.svelte` or `$lib/dates.ts`, what its styles name and what the preview file loads are the direction's own
    when it has them, else the project's. A page's `css/site.css` goes the same way. An address from the root, like
    `/logo.svg`, is always the project's.
  - A direction shows only the views it has files for. One with other colors or fonts has a `src/app.css` of its own,
    and a copy of each view to show in them.
  - The project's files still import the project's. To change a button in a screen, a direction has the button, the
    screen, and any file between them, like an `index.ts`.
  - A static design shows beside `AsDesigned`, and one that takes the current design's props in all of its stories. When
    its props differ, write a stories file for it in the direction, at the path that the current design's has.
  - The commands take a direction by its folder, `npx melzin check explore/compact`, and a design by its file:
    `npx melzin shot src/lib/MemberCard.svelte explore/compact/src/lib/MemberCard.svelte` saves both, to compare. Name a
    file that shows nowhere, as one at a path that no view has, and they say where it goes.
  - Once the user picks one, give it the props, the callbacks and the states that the current design has and it left
    out. Then move its files into place, and delete the directions it won over.

### 2. States: typed props, and a story for each state

Once the user approves the design, the same file gets typed props, and its sample content moves out of the markup
into `AsDesigned`'s args. The markup keeps no sample text. A view that showed with no stories file leaves the canvas
once it takes props, so write its stories file in the same change.

```svelte
<script lang="ts">
  interface Member {
    handle: string
    name: string
    /** Like "AS", for the avatar. */
    initials: string
    /** Like "Product designer · São Paulo". */
    role?: string
  }

  interface Props {
    member: Member
    following?: boolean
  }

  let { member, following = false }: Props = $props()
</script>

<article class="member">
  <span class="avatar" aria-hidden="true">{member.initials}</span>
  <div class="text">
    <h3 class="name">{member.name}</h3>
    {#if member.role}<p class="role">{member.role}</p>{/if}
  </div>
  <button class={['follow', { following }]} type="button">{following ? 'Following' : 'Follow'}</button>
</article>
```

```ts
/** The approved design's sample content. */
export const AsDesigned: Story = {
  args: { member: { handle: 'ana', name: 'Ana Souza', initials: 'AS', role: 'Product designer · São Paulo' } },
}
export const Following: Story = { args: { ...AsDesigned.args, following: true } }
export const NoRole: Story = { args: { member: { ...AsDesigned.args.member, role: undefined } } }
export const LongName: Story = {
  args: { member: { ...AsDesigned.args.member, name: 'Maria Aparecida dos Santos Albuquerque de Oliveira' } },
}
```

- **Props are shaped for the screen.** A prop holds what the view shows, ready to show: `votes: '1,284,031'`,
  `share: '36%'`, `when: '3 days ago'`. The host makes it from the app's data, so the view doesn't dig through
  domain objects, or format numbers and dates for itself.
- **Types say what a prop can be.** Name its values, `priority: 'low' | 'high'` rather than `string`, and put a `?` only
  on what can be missing. `melzin check` tries what the types allow, and the canvas's panel gives each prop a control
  for it. Write them in the project: a package's types, or a Zod schema's `z.infer`, say neither.
- **A default is what production shows** when a value is missing, like `following = false`. Sample content lives
  only in stories.
- **AsDesigned** has the approved design's sample content. The other stories spread it and change what they're
  about, and each is named after what it shows.
- **Hostile states go next to the typical ones,** since they find a design's limits before users do: no items, one
  item, more items than fit; long text, text with no place to break (a pasted link, a long name), huge numbers;
  every optional prop missing. `melzin check` tries most of these by itself, from `AsDesigned` and the props' types, and
  notes what breaks. So write the ones that look different, like an empty list's message, and huge numbers, which it
  doesn't try.
- **`limits`** says what the app sends, next to `args`: `limits: { 'member.name': 60, tags: [0, 5], icon: 'fixed' }`.
  A number is the most characters or items, a pair the least and the most, and `'fixed'` what's always as the story has
  it. `melzin check` then fails when the view doesn't hold that much, and tries no more. Take the numbers from what the
  app does, like its form's `maxlength` or the server's validation. Never copy the one a note says: that's what the view
  holds today, and a limit of it checks nothing. If you can't find what the app sends, ask, or make the view hold more.
- **State the view keeps itself,** like a filter or whether a form is open, is a prop with a default that the
  view's own buttons change: `let { show = 'all' }: Props = $props()`, and `onclick={() => (show = 'done')}`. A story
  can then start anywhere: `args: { ...AsDesigned.args, show: 'done' }`.
- **A state that takes interaction** gets there with `play`, as a person would, and ends by finding what the story
  is named after, so that `melzin check` fails the story when that stops showing:

  ```ts
  export const Adding: Story = {
    args: { ...AsDesigned.args },
    play: async ({ canvas, userEvent }) => {
      await userEvent.click(canvas.getByRole('button', { name: 'Add a chore' }))
      await canvas.findByLabelText('What needs doing?')
    },
  }
  ```

  `canvas` has Testing Library's queries: find elements by their role, label or text. A `play` can't change the
  args, so a state the host brings, like the counts after a vote, is a story with those props. A story renders and
  plays in a window as tall as its size, and what it opens shows whole and where the app puts it, with no wrapper and
  no `fullscreen`: a popover or a modal dialog, a box CSS anchors, an overlay fixed to the window with a role
  (`dialog`, `alertdialog`, `menu`, `listbox`, `tooltip`, `alert`, `status`), a list a script places like Floating
  UI's. In a shadow root, or fixed to the window and as tall as it with no such role, it needs a wrapper as tall as
  it, or `layout: 'fullscreen'`. Only what's shown counts: not a drawer or a snackbar closed out of the window,
  `aria-hidden` or `inert`, nor an empty live region. What a shorter window would move, like a centered dialog, and
  app chrome fixed to the window, like a bottom bar or a toast, make the story as tall as its size, as a phone shows
  it. A closed overlay left inside the window does too, with blank space below the content: unmount or hide it while
  it's closed. A script that reads the window's height as the story renders gets the size's, and a list that loads
  more once its end shows is fitted again, taller.
- `sizes`, `themes`, `now` and `timeZone` go at the top of a story or of the default export, next to `args`, written
  out as lists and strings: `sizes: ['mobile', 'desktop']`, `themes: ['dark']`, `now: '2030-05-01T08:00:00Z'`,
  `timeZone: 'America/Sao_Paulo'`.

### 3. Contracts: callbacks, and a host

The view gets a callback prop for each thing it sends out, and the app renders it from a host.

- A callback is named `on` and what happened, in lower case, and takes one object with named fields:
  `onfollow: (event: { handle: string }) => void`, called as `onfollow({ handle: member.handle })`. Name other props
  differently, so that none reads as a callback.
- When the view needs to know how it went, its callback returns a promise, like
  `onadd: (chore: { title: string }) => Promise<void>`. The view then shows what's on its way and what failed, and
  stories reach those states with a promise that never settles, `onadd: () => new Promise(() => {})`, and one that
  fails, `onadd: () => Promise.reject(new Error('HTTP 500'))`. Write `await onadd(…)`, not `.then`: on the canvas, a
  callback the story doesn't set returns nothing.
- A callback is logged in the frame's console, as `[melzin] follow { handle: 'ana' }`: one the story doesn't set, and
  one it sets, which then runs. A story whose view needs `.then` sets the callback, as
  `onadd: () => Promise.resolve()`.
- An optional callback the view asks about, as in `{#if ondelete}`, `disabled={!onsave}` or `oncancel ?? close`, makes
  two states, with a story for each. A story has it only when it sets it, `args: { ondelete: () => {} }`: `AsDesigned`
  does when the design shows the Delete button. A story that leaves it out shows what a host that leaves it out gets.
  With a props type imported from another file, Melzin can't tell that it's optional: there, leave it out with
  `args: { ondelete: undefined }`. A callback the view only calls, `onsave?.({ title })`, needs no story of its own,
  since every story logs it.
- Links to the app's pages come in as props, `href: string`, one for each item of a list: only the host knows the
  app's routes. In a frame, a link clicked or a form sent is logged, not followed, so the frame stays on its story.
- The **host** is app code with no stories, like a `mount` call, a SvelteKit page or a container component. It
  fetches, subscribes, routes and calls the server, turns the app's data into the view's props and handles its
  callbacks. [references/hosts.md](references/hosts.md) has the recipes.

To make a component the app already has into a view, give it a stories file, or a glob in `views` when it takes no
props: from then on, `melzin check` holds it to the rules. Move what reaches outside it, like fetching, stores and routing, up into its host, and pass the data
in as props.

## Check your work

Before you report back:

1. **Check it.** `npx melzin check src/lib/MemberCard.svelte`, or a stories file, a story, a folder, or nothing for all
   of them. It renders each story at each size and in each theme out of sight, and lists what's wrong: a story that
   doesn't load or throws, a `play` that fails, script errors, missing files, fonts that didn't load, text cut off or
   spilling out of its box (in a menu or a dialog it opens too), and broken isolation rules. Each finding says what to
   write instead. Fix them, and check again until it passes. Notes don't fail the check: raise the contrast of text it
   calls too faint, unless it's meant to be, like a placeholder. It can't measure text over an image, which it says. It
   gives no note for text in a form field or a shadow root, for text that's covered, scrolled out of its box or behind
   an open modal dialog, or for text on a gradient that reads well on one of its colors: look at those yourself. Notes
   also say what a view can't hold, like `title over 25 characters` or `no items in options`. Make the view hold it: let
   the text wrap or end in an ellipsis, let the list wrap or scroll, show something when it's empty. When the app never
   sends that, say so instead, in the props' types when a value is always there, or in the stories file's `limits`. When
   you changed a module or styles that other views use too, `npx melzin check --changed HEAD` checks every story your
   changes touch while they aren't committed. Once you commit them, name the commit or branch your work started from:
   `npx melzin check --changed main`. It can't see what a script fetches or imports by a name only known as it runs, or
   the classes Tailwind finds by scanning files no story loads: check everything when you changed those.
2. **Look at it,** the hostile stories too, and text you moved past its box with a negative margin, a relative offset or
   a translation, which check takes as meant where it crosses no edge and covers nothing:
   `npx melzin shot src/lib/MemberCard.stories.ts:LongName` saves a PNG and prints where. An image costs you by its
   area: `-s .member` shoots one element, and `--max 1000` makes a smaller image. `--size mobile,desktop` and
   `--theme light,dark` pick the frames. Name every story you want to see in one call, which is faster than one at a
   time, or the view's file, `src/lib/MemberCard.svelte`, for all of its stories.
3. **Measure it** rather than look: `npx melzin inspect src/lib/MemberCard.stories.ts:AsDesigned .member --styles
   gap,font-size` prints a row per element, with the selector that finds it (for `shot -s`), its box, its text and
   those styles.
4. **Type-check it** with the project's check, like `npx svelte-check`, when it has one: `melzin check` doesn't
   check types, and the types are what tie the stories and the host to the view's props.
5. **Run Svelte's autofixer** on each `.svelte` file you wrote ([Svelte 5](#svelte-5)).

Once a design is approved, the later stages keep it as it was: shoot `AsDesigned` before and after you bind it, and
compare.

When the user says "this" or "the selected one", run `npx melzin state`: it prints the story selected on the
canvas, at its size and theme, and the element they clicked in it, as a selector that `shot -s` takes, followed by
the file, line and column it's written at, like `(src/Poll.svelte:47:7)`.

The user may paste a reference they copied on the canvas with Ctrl + C instead, a line that names an element or a
design as the commands do:

```
h1.question "What should we eat at the next team mee…" in src/Poll.stories.ts:LongQuestion at mobile · light (src/Poll.svelte:47:7)
```

That's the element's selector, its text, the story at its size and theme, and where the element is written. To look
at it, give the parts to the commands, quoting the selector, which can hold spaces:

```bash
npx melzin shot src/Poll.stories.ts:LongQuestion --size mobile --theme light -s 'h1.question'
```

A design alone is `src/Poll.stories.ts:LongQuestion at mobile · light`, and an HTML design is its file.

A command exits with 0 when all is well, 1 when `check` found problems or there's nothing by that name to shoot or
inspect, and 2 when it couldn't run, and says why: a name that `check` doesn't know, say, or no Chrome, Chromium or Edge
to drive (`MELZIN_BROWSER` names one).

## The isolation rules

A view works the same on the canvas and in the app because it's isolated: its data comes in as typed props, what
happens in it goes out through callbacks, and the same props always show the same. `melzin check` checks it, and
ESLint too when the project lints with `melzin/eslint`. In short, a view:

- types each prop: `interface Props` and `let { … }: Props = $props()` (`melzin/typed-props`);
- has callbacks that take one object (`callback-object`), and takes its links to the app's pages as props
  (`link-props`);
- imports no `$app/*`, `$env/*`, `meteor/*`, Node module or server code (`no-app-imports`), and makes no network
  call, not even through a function of the project's (`no-network`);
- doesn't use `localStorage`, `sessionStorage`, cookies or IndexedDB (`no-storage`), nor `location` or `history`
  (`no-location`);
- doesn't read the clock (`no-clock`) or use randomness (`no-random`): the time is a prop or comes from context, and
  an element's id comes from `$props.id()`;
- formats dates and numbers in a locale it's given (`no-machine-locale`);
- looks the same wherever it's put, so no `:global(.sidebar.open) .menu` (`no-outer-styles`);
- keys an `{#each}` whose list can change, when its rows have a button, a field or a link, by something that stays
  with each item, like its id (`each-key`);
- is written in Svelte 5's syntax (`no-svelte-4`).

What a view imports only has to load on the canvas and leave the network to the host.
[references/rules.md](references/rules.md) has an example of each rule, and the comments that silence one, with a
reason.

## Svelte 5

Write Svelte 5, with runes, and never Svelte 4's syntax, which models write out of habit: `$props()`, not
`export let`; `$state` and `$derived`, not plain variables and `$:`; `onclick`, not `on:click`; callback props, not
`createEventDispatcher`; snippets with `{@render children?.()}`, not `<slot>`. `melzin check` reports Svelte 4's
syntax, and Svelte's own tools check the rest:

- **Svelte's autofixer:** run it on each `.svelte` file you write, and again after each fix, until it reports no
  issues: `npx @sveltejs/mcp svelte-autofixer src/lib/MemberCard.svelte --svelte-version <the project's Svelte>`, or
  its `svelte-autofixer` tool when Svelte's MCP server is connected. Its suggestions are worth weighing, not
  required. It asks for a key on every `{#each}`, while `melzin/each-key` asks only for a list that can change and
  whose rows keep a state. A list that never changes, like a view's own filter buttons, can do without one, and a
  key that isn't unique makes Svelte throw.
- **Svelte's docs:** when you're unsure of an API, `npx @sveltejs/mcp list-sections`, then
  `npx @sveltejs/mcp get-documentation "$state,$derived"`.
- **Svelte's skills,** `svelte-code-writer` and `svelte-core-bestpractices`, go well with this one. The user can add
  them, with the MCP server, with `npx sv add ai-tools`.

## What the frames do

- **The clock is frozen** at 2026-01-15T12:00:00Z in every story (`now` sets another instant), and randomness is
  seeded, so a story looks the same on every load. The locale is the machine's, so a view formats dates and numbers in
  the one it's given.
- **Local times are the machine's** until the story, its file or the preview file sets a `timeZone`. When the project's
  views show local times, set it in the preview file, written in place, `timeZone: 'America/Sao_Paulo'`, so they show
  the same on every machine. A date a story file makes from a local time, `new Date(2030, 4, 1, 8)`, is a time there too.
- **The preview file,** `melzin.preview.ts` at the root, loads the app's global styles and fonts into every frame.
  When a story looks bare, it's the first thing to check. Its `context` gives every story's components Svelte
  contexts, like a locale.
- **Errors show in the frame,** and `melzin check` reports them, with the first of the project's files in the stack.
- **Story args are live,** as a host's `$state` bound to each prop: a view that changes a `$bindable()` prop, or part
  of one, shows it. A `play` that needs to show the view taking new props calls `await updateArgs({ … })`.
- **In a form that `form.reset()` clears,** set a radio's or a checkbox's first value with `defaultChecked={…}`: with
  `checked={…}`, a reset leaves none picked.
- **A `{` or `}` in a `.svelte` file's text** has to be escaped, since `{` starts an expression: write `{'{'}` and
  `{'}'}`.

## Working with the user

- Say which files you created or changed and which stories to look at, with links to the canvas. The user is
  watching it, not the code.
- Keep each stage to what it decides: exploring needs no props, and states need no callbacks.
- A view's props and callbacks are its contract with its host. When you change them, run the type check, and fix the
  host and the stories it reports.

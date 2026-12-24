# The isolation rules

A view works the same on the canvas and in the app because it's isolated: everything it reads comes in through its
props, and everything it does to the outside goes out through its callbacks. `melzin check` checks these rules in
every view, and in what the views import, and `melzin/eslint` checks the same rules in the editor and the lint step.
Each finding names its rule, says why it's wrong and what to write instead, so follow the message. This page has an
example of each, for writing it right the first time.

Only views follow them, the components a stories file names. What a view imports, at any depth, only has to load on
the canvas and leave the network to the host.

## melzin/typed-props

Every prop has a type, so a host or a story can't pass the wrong thing unnoticed:

```svelte
<script lang="ts">
  interface Props {
    title: string
    done?: boolean
  }

  let { title, done = false }: Props = $props()
</script>
```

A default that says the type counts too (`let { count = 0 } = $props()`). In a view without TypeScript, give the type
in JSDoc: `/** @type {{ title: string, done?: boolean }} */` above `let { title, done = false } = $props()`.

## melzin/callback-object

A callback takes one object with named fields, so every value it sends has a name:

```ts
onmove: (event: { id: string; to: number }) => void   // not (id: string, to: number) => void
```

The view calls it with `onmove({ id, to })`, and the host's handler takes `({ id, to })`. A callback whose type comes
from another file isn't checked.

## melzin/link-props

Once a view takes props, its links to the app's own pages are props too, since only the host knows the app's routes:

```svelte
<a href={pollHref}>…</a>            <!-- not href="/polls", nor href={`/polls/${poll.id}`} -->

{#each polls as poll (poll.id)}
  <a href={poll.href}>{poll.title}</a>
{/each}
```

In a list, each item has its own link. Other sites' addresses (`https://…`) and a prop's default are fine.

## melzin/no-app-imports

A view imports nothing that needs the app, since it also runs outside it, on the canvas: no `$app/*` or `$env/*`, no
`meteor/*`, no module of Node's, and no server code, like `$lib/server/*`.

- Instead of `goto()` from `$app/navigation`, take links as props, or call a callback and let the host navigate.
- Instead of `page` from `$app/state`, take what the view shows of the page as props, like `path: string`.
- Instead of data loaded with server code, take it as props. `import type` is fine.

## melzin/no-network

A view makes no network call, nor calls a function of the project's that does: no `fetch()`, `XMLHttpRequest`,
`WebSocket` or `EventSource`. It takes the data as props, and sends changes out through a callback, like
`onsave({ name })`, for the host to send.

## melzin/no-storage

A view doesn't use `localStorage`, `sessionStorage`, `document.cookie` or IndexedDB, which the whole site shares, so
stories would change each other through them. It takes the value as a prop, and sends changes out through a callback
for the host to keep.

## melzin/no-location

A view doesn't read or change `location` or `history`: on the canvas, the page is the story's frame. It takes what it
needs of the address as a prop, and links or calls a callback rather than navigate.

## melzin/no-clock

A view doesn't read the clock, with `Date.now()`, `new Date()`, `new SvelteDate()` or `Temporal.Now`, so what it shows
doesn't depend on when it runs:

- Take the time as a prop, like `now: Date`, or from context. A date it's given is fine: `new Date(chore.due)`.
- When a callback sends a time out, let the host add it.
- To time a gesture or an animation, use `performance.now()`.
- For the id of an item the view adds, use a counter that can't give one the host has: `` `new-${++added}` ``.

## melzin/no-random

A view doesn't use `Math.random()`, `crypto.randomUUID()` or `crypto.getRandomValues()`, so it's the same on every
render. It takes the value as a prop. An element's id, for `for=` and `aria-describedby`, comes from `$props.id()`:

```svelte
<script lang="ts">
  const id = $props.id()
</script>

<label for="{id}-title">Title</label>
<input id="{id}-title" name="title" />
```

## melzin/no-machine-locale

A view formats dates and numbers in a locale it's given, never the machine's, which differs on another machine:
`toLocaleDateString(locale)`, `new Intl.NumberFormat(locale)`, not `toLocaleString()` or `Intl.DateTimeFormat()`.
Take the locale as a prop or from context. Better still, the host formats them, and the view shows the strings.

A date's time zone is the machine's too, unless it's formatted with a `timeZone`. When the view shows the reader's own
local time, leave it out, and set `timeZone` in the preview file: the stories then show the same on every machine.

## melzin/no-outer-styles

A view's elements look the same wherever it's put, so its styles don't depend on what's around it:

```css
/* not :global(.sidebar.open) .menu, which needs .sidebar.open around the view */
.menu.open { … }
```

Take a prop for it, like `open: boolean`, and style a class of the view's own. A rule about the whole document is
fine, like a theme (`:global([data-theme='dark']) .menu`) or the reading direction, and so is one for what the view
renders from elsewhere, like a child component.

## melzin/each-key

An `{#each}` over a list that can change has a key, when its rows have a state that would stay behind: a button, a
field, a link, `<details>`, or a component that's given something. Without one, the focus or what's typed in a row can
end up on another:

```svelte
{#each options as option (option.id)}
```

The key stays with its item, like its id: not the index, nor a text that's edited in the row. No two keys can be the
same, or Svelte throws. A list that never changes, like a view's own buttons, needs no key.

## melzin/no-svelte-4

A view is written in Svelte 5's syntax. Change all of a file's Svelte 4 syntax in one edit, since some of it doesn't
work beside Svelte 5's.

| Svelte 4 | Svelte 5 |
|---|---|
| `export let label` | `let { label }: Props = $props()` |
| `let open = false` that the markup follows | `let open = $state(false)` |
| `$: total = a + b` | `let total = $derived(a + b)`, or `$effect` for what isn't a value |
| `polls = polls` after `polls.push(poll)` | `polls.push(poll)` on a `$state` array, or `polls = [...polls, poll]` |
| `on:click={vote}` | `onclick={vote}` |
| `createEventDispatcher` and `dispatch('vote', { … })` | an `onvote` callback prop, called as `onvote?.({ … })` |
| `<slot />`, `<slot name="footer" />` | `children` and `footer` snippet props, `{@render children?.()}` |
| `$$props`, `$$restProps`, `$$slots` | named props, `...rest` from `$props()`, snippet props |
| `<svelte:component this={icon} />` | `<Icon />`, with `const Icon = $derived(icon)` |
| `<svelte:self />` | `import Self from './Tree.svelte'` and `<Self />` |
| `<script context="module">` | `<script module>` |
| `beforeUpdate`, `afterUpdate` | `$effect.pre`, `$effect` |

What a `$derived` keeps for itself stays a plain variable, like the last value worth showing while a new one loads:

```svelte
let last = 1
const sign = $derived.by(() => {
  if (value) last = Math.sign(value)
  return last
})
```

Svelte throws when a `$derived` or the markup changes `$state`. So when the page shows something else that's found on the
way, like how many a search found, work both out together rather than set one from inside the other:

```svelte
const { found, count } = $derived(search(items, query))
```

For the same reason, sort a copy of a list there, `items.slice().sort()`, as `items.sort()` changes `items` itself.

An `$effect` that both reads and sets a `$state` runs again at its own change, for ever with `count++`: read what it
should follow first, and do the rest in `untrack(() => { … })`.

## Silencing a finding

When a finding is wrong for a view, silence it with ESLint's comments and say why after `--`. `melzin check` reads
them too, with ESLint or without:

| Where | What to write |
|---|---|
| in a script, an expression or a tag | `// eslint-disable-next-line melzin/no-clock -- why` |
| in the markup | `<!-- eslint-disable-next-line melzin/link-props -- why -->` |
| for the whole file | `/* eslint-disable melzin/no-svelte-4 -- why */`, at the top of the script |
| for a `<style>` | `<!-- eslint-disable melzin/no-outer-styles -- why -->`, on a line before it |

Turning a rule off in `eslint.config.js` only quiets ESLint: `melzin check` reads the comments, and no config. Fix the
view rather than silence it, unless the message is plainly wrong for it.

## What no rule sees

Some of the isolation can't be read from a file, so the stories check it: every state the design cares about has a
story that reaches it, through its props or a `play`, and what a view imports has to load on the canvas. A package
that reads the clock inside, like `dayjs()`, isn't seen either: give it the time.

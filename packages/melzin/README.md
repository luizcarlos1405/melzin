# melzin

[Melzin](https://github.com/luizcarlos1405/melzin) is a design tool for AI authors, where the design is the Svelte
component you ship. This package is its command, `melzin`, and the types for its stories. The command starts
Melzin's own Vite server, whose canvas shows every story of the project in a frame of its own. It uses the project's
own component files, its own Svelte and its global styles, whatever builds the app: Vite, Rspack in Meteor 3.4 and
later, Bun or SvelteKit.

> Melzin is being rebuilt on Svelte 5. The canvas is being built now
> ([#6](https://github.com/luizcarlos1405/melzin/issues/6)): for now it shows each story once, as tall as it renders,
> and sizes, themes and live updates come next. The plan is in
> [#2](https://github.com/luizcarlos1405/melzin/issues/2).

## Install and run

```bash
npm install --save-dev melzin     # or: pnpm add -D melzin, bun add -d melzin
npx melzin                        # or: pnpm exec melzin, bunx --bun melzin
```

It needs Svelte 5 in the project (`svelte` is a peer dependency, so frames compile with the project's own), and
Node 22.12 or later, or Bun 1.4 or later. Run it from the project's root:

```
Melzin 0.2.0, with Svelte 5.59.2
  4 stories in 1 file
  preview file: melzin.preview.ts

  http://localhost:4321/
```

`http://localhost:4321/` opens the canvas: every story in its frame, side by side, with a section per story file.
Drag or scroll to move it, Ctrl + scroll or pinch to zoom, and double-click a design to fit it. `--port`, `--host`
and `--config` change where it listens and which config it reads.

Zoomed in, only the pages on or near the screen load. Below 25%, each design shows a picture of its page instead, so
a canvas of hundreds of designs moves smoothly and rests. Melzin makes the pictures out of sight, nearest the middle
of the screen first, in a headless browser: Chrome, Chromium or Edge if it finds one, else Firefox. Nothing is
downloaded, and the browser quits a minute after the last picture. The pictures are kept in
`node_modules/.cache/melzin/pictures`, so they show at once on the next visit, and a picture is made again only once
a file its page used has changed. `MELZIN_BROWSER` names another browser (a path or a command), or
`MELZIN_BROWSER=none` turns this off: the canvas then makes the pictures itself.

## Stories

A view's states are stories in Storybook's Component Story Format, in a file next to the component. Melzin finds
`**/*.stories.ts` and `**/*.stories.js` files, outside `node_modules` and build folders such as `.meteor/local`:

```ts
// src/Poll.stories.ts
import type { Meta, StoryObj } from 'melzin'
import Poll from './Poll.svelte'

const meta = {
  component: Poll,
  args: { question: 'What should we eat?', options: [{ id: 'pizza', label: 'Pizza', votes: 3 }] },
} satisfies Meta<typeof Poll>
export default meta
type Story = StoryObj<typeof meta>

export const AsDesigned: Story = {}
export const Empty: Story = { args: { options: [] } }
export const AfterVoting: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Vote for Pizza' }))
  },
}
```

- From the default export, Melzin reads `component`, `args`, `parameters`, `decorators` and `title`. From each
  story, it reads `args`, `parameters`, `decorators`, `play` and `name`. `includeStories` and `excludeStories` say
  which named exports are stories.
- `Meta` and `StoryObj` are shaped like Storybook's, so the type checker checks a story's args against its
  component's props. A story has to give every required prop the default export doesn't, except callbacks.
- Melzin doesn't run `render`, `loaders` or `beforeEach` yet: a story that uses them says so in its frame.
  `.stories.svelte` files come later. Melzin replaces Storybook, so story files don't have to work in it
  ([decision 13](../../docs/decisions/013-melzin-replaces-storybook.md)).

## Frames

Each story has one URL: `/__melzin/frame?file=src/Poll.stories.ts&story=AsDesigned`. The frame mounts the
component with the merged args, inside its decorators: the story's own innermost, then the file's, then the preview
file's.

- **Callbacks log.** Every `on*` prop a story doesn't set gets a logger, so `onvote({ optionId })` shows up in the
  frame's console as `[melzin] vote { optionId: 'pizza' }` instead of failing. A prop that starts with `on` and a
  letter is a callback, so name other props differently.
- **`play` runs after mount,** with the `canvas` (Testing Library's queries) and `userEvent` that Storybook passes,
  and `step`.
- **The clock is frozen and randomness seeded,** so a story renders the same on every load and every machine.
  `Date.now()`, `new Date()` and `Temporal.Now` show 2026-01-15T12:00:00Z, or the instant the story says with
  `now: '2030-05-01T08:00:00Z'`, next to its `args` (or its file's default export, or the preview file, for all of
  their stories). Timers keep running. `Math.random()`,
  `crypto.getRandomValues()` and `crypto.randomUUID()` give the same values for the same story each time.
- **Errors are reported, not hidden.** A story that throws, a failing `play`, or a story file Melzin can't read
  shows what went wrong in the frame.

A frame says where it is for whatever drives it: `<html data-melzin-status>` is `loading`, `rendering`,
`playing`, `ready` or `error`, and `window.__melzin` has the status, the error, the story and the callbacks the
view called. `/__melzin/index.json` lists every story with its frame's URL, and what's wrong in the story files.

## The preview file

`melzin.preview.ts` (or `.js`) at the root is like Storybook's `preview.ts`. It imports the app's global styles and
fonts, and its default export sets what every story gets:

```ts
// melzin.preview.ts
import type { Preview } from 'melzin'
import Page from './src/lib/Page.svelte'
import './src/app.css'

export default {
  decorators: [() => Page],
  context: ({ parameters }) => new Map([['locale', parameters.locale ?? 'en']]),
} satisfies Preview
```

`context` sets Svelte contexts for every story's components: a `Map`, an object, or a function of the story that
returns one. It's Melzin's own, so Storybook ignores it; a decorator component that calls `setContext` works in
both. When a frame looks bare, a preview file that doesn't load what the app loads is the first thing to check.

## Config

Most projects need none. `melzin.config.ts` (or `.mts`, `.js`, `.mjs`) at the root says what Melzin can't infer:

```ts
// melzin.config.ts
import { defineConfig } from 'melzin/config'

export default defineConfig({
  stories: ['src/**/*.stories.ts', '!src/legacy/**'],
  preview: 'src/melzin.preview.ts',
  alias: { $lib: 'src/lib' },
  publicDir: 'static',
})
```

| Option | What it is | Default |
|---|---|---|
| `stories` | globs for story files, and `!` globs to leave some out | `**/*.stories.{ts,js}` |
| `preview` | the preview file | `melzin.preview.ts` or `.js` |
| `html` | folders of HTML designs, shown as htmlboard shows them | none |
| `alias` | import aliases, with paths from the root | none |
| `publicDir` | the folder served at `/`, or `false` | `public` |
| `viteConfig` | load the app's own Vite config: `true`, or its path | `false` |
| `vite` | Vite config merged over Melzin's, or a function that returns the config to use | none |

**A Meteor app** (one with a `.meteor/` folder) needs no config: its `/imports/…` imports and its `public/` folder
work as in the app. Melzin doesn't need Meteor running or installed, so a view can't import `meteor/*`.

**HTML designs** from [htmlboard](https://github.com/luizcarlos1405/htmlboard) show on the canvas beside the
stories, so a project can move over a design at a time. `html: 'design'` names a folder inside the project, or a list
of them, and every HTML file in it is a design, read as htmlboard reads it: its `<title>`, the size in its
`<meta name="htmlboard">`, its folder as its section, and the folder's `designs.json`. Melzin serves their pages,
scripts and stylesheets as they are, as htmlboard does.

**The app's own Vite config** isn't loaded by default, since a SvelteKit or Meteor config brings plugins that need
their framework. `viteConfig: true` loads it under Melzin's, with its Svelte plugin instead of Melzin's. `vite`
adds what the stories need, such as Tailwind's plugin: `vite: { plugins: [tailwindcss()] }`.

## License

MIT

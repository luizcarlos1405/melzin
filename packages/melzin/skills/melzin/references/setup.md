# Setting up Melzin in a project

Melzin needs Svelte 5 and nothing else: no SvelteKit, and no particular bundler, router or styling. It runs its own
Vite server for the canvas, whatever builds the app.

## Install it

```sh
npm install --save-dev melzin     # or pnpm add -D melzin, bun add -d melzin
```

It needs Svelte 5 in the project, since the frames compile with the project's own, and Node 22.12 or later, or Bun
1.4 or later. `melzin check`, `shot` and `inspect` drive Chrome, Chromium or Edge out of sight, and
`MELZIN_BROWSER` names one that isn't found.

Then add the preview file, and a story for a first view, or name the views in the config. `npx melzin` prints what it
found: the stories, the views with no stories file, the preview file, the sizes and the themes, and any problem with
them.

## The preview file

`melzin.preview.ts` (or `.js`), at the project's root, loads into every frame what the app's page loads: its global
styles and fonts.

```ts
// melzin.preview.ts
import type { Preview } from 'melzin'
import './src/app.css'

export default {
  context: ({ parameters }) => new Map([['locale', parameters.locale ?? 'en']]),
} satisfies Preview
```

- Its default export is optional, and sets what every story gets: `args`, `parameters` (like
  `layout: 'fullscreen'` for an app of whole screens), `decorators`, `now`, `timeZone`, and Melzin's own `context`.
- When the app's views show local times, set `timeZone` to an IANA name, like `timeZone: 'America/Sao_Paulo'`, or to
  `'UTC'`. Without it, they're in the machine's, and look different on another one.
- `context` gives every story's components Svelte contexts: a `Map`, an object, or a function of the story that
  returns one.
- A decorator wraps every story in a component, like a page's layout: `decorators: [() => Page]`.
- TypeScript needs to know that importing a stylesheet is fine: `"types": ["melzin/client"]` in tsconfig.json, or
  `/// <reference types="melzin/client" />` in a `.d.ts` file.

When a story looks bare, the preview file is missing something the app loads.

## The config

Most projects need none. `melzin.config.ts` (or `.mts`, `.js`, `.mjs`) at the root says what Melzin can't infer:

```ts
// melzin.config.ts
import { defineConfig } from 'melzin/config'

export default defineConfig({
  publicDir: 'static',
  alias: { $lib: 'src/lib' },
})
```

- **SvelteKit:** its public files are in `static/`, so `publicDir: 'static'`. SvelteKit 2 also needs
  `alias: { $lib: 'src/lib' }`. When a story says "Failed to load tsconfig", run `npx svelte-kit sync`.
- **Meteor** needs no config: `/imports/…` and `public/` work as in the app, without Meteor running.
- **Tailwind**, or another Vite plugin the styles need: `vite: { plugins: [tailwindcss()] }`, with the stylesheet
  imported in the preview file. It finds the classes of a direction in `explore/` only where it looks: when git ignores
  that folder, or the stylesheet has a `source()` or an `@source`, add `@source '../explore';` to the stylesheet, as
  from `src/app.css`, while there are directions. A Tailwind config's `content` needs `'./explore/**/*.svelte'` too.
- **Themes** are found in the CSS the preview file loads: each `[data-theme="…"]`, and light and dark when the CSS
  follows the system's mode. Themes in a class on `<html>`: `themes: { attribute: 'class' }`. Named:
  `themes: ['dark', 'high-contrast']`. None: `themes: false`.
- **Sizes** are mobile, tablet and desktop. `sizes: { phone: { width: 360, height: 740 }, tablet: false }` adds a
  phone and drops the tablet.
- **Story files** are every `*.stories.ts` and `*.stories.js` outside `node_modules` and build folders. Others:
  `stories: ['src/**/*.stories.ts', '!src/legacy/**']`.
- **Views with no stories file:** `views: ['src/**/*.svelte', 'pages/**/*.html']` names the components that need
  none, and the plain HTML pages. Each component among them that takes no props shows as its own `AsDesigned` until a
  stories file names it, and each whole page shows as written, at each size and in each theme. `!` globs leave some
  out. None by default, so only files with stories count.
- **The app's own Vite config** isn't loaded, since SvelteKit's and Meteor's bring plugins that need their framework.
  `viteConfig: true` loads it.
- **HTML designs** from htmlboard show beside the stories with `html: 'design'`, read as htmlboard reads them. A page
  there that `views` names shows by Melzin's rules instead.

## Scripts and CI

```json
{
  "scripts": {
    "canvas": "melzin",
    "check": "melzin check"
  }
}
```

In CI, `melzin check` renders every story in headless Chrome or Chromium and checks the isolation rules: it starts
its own Melzin and stops it after. Run the type check beside it, since `melzin check` doesn't check types.

## A pre-commit hook

When the user wants commits checked, a git pre-commit hook runs `melzin check --staged`. It checks only the stories
and HTML designs that the staged changes touch, so it takes seconds, and it passes when they touch none. A change to
what every design loads or builds with checks everything: the preview file, the config, package.json, a build config or
a `.env` file, an image or stylesheet that no design imports, a deleted file, or a git submodule. It can't see what a
script fetches or imports by a name only known as it runs, what a Vite plugin reads by itself, the classes Tailwind
finds by scanning files, or files git ignores, so CI still runs the whole `melzin check`.

It renders the files on disk, so it stops when what it would check loads a file whose changes aren't all staged, or one
the commit doesn't have, and names them. Tell the user what it says then: stage them, or set them aside while they
commit with `git stash push --keep-index --include-untracked`, and `git stash pop` after. Don't stash for them. It
leaves out the directions in `explore/` that the commit doesn't have.

```sh
#!/bin/sh
exec npx melzin check --staged
```

Write it to the file that `git rev-parse --git-path hooks/pre-commit` names, which is `.git/hooks/pre-commit` in most
repositories, and make it executable with `chmod +x`. Use the project's package manager in place of npx. When the
project is a folder of a bigger repository, start the hook with `cd` to it, like `cd web && exec npx melzin check
--staged`. When the project already runs its hooks with a tool, like husky or lefthook, add the command there. A hook in
`.git/hooks` isn't committed, so tell the user it's on this machine only. A hook that runs `melzin check --changed
HEAD`, as the docs of Melzin 0.5.0 said to, checks the files on disk rather than what's staged: offer to change it.

## Type checks

svelte-check checks the types of the views, their stories and their hosts:

- Run it on TypeScript 6. From 4.8, svelte-check runs on TypeScript 7.1 too, as an experiment, and says what to add to
  tsconfig.json for it. typescript-eslint still needs 6.
- Set `allowJs` and `checkJs`, since svelte-check reads a `.svelte` file without `<script lang="ts">`, like a static
  design, as JavaScript.
- Pass `--fail-on-warnings`, so its accessibility warnings fail it too: `svelte-check --fail-on-warnings`.
- While there are directions, add `explore` to `include`, beside the app's folders: `["src", "explore"]`. Then it checks
  them, and Vite compiles them with the same options. An `include` takes the place of the one in the tsconfig.json it
  extends, like SvelteKit's. Add each direction to `rootDirs` too, after the root:
  `"rootDirs": [".", "explore/compact"]`. SvelteKit's sets that already: keep what it has,
  `[".", ".svelte-kit/types", "explore/compact"]`. A relative import that the direction has no file for then finds the
  project's. One through an alias, like `$lib/Badge.svelte`, always does, so svelte-check can be wrong about a file that
  the direction has too.

## ESLint

`melzin/eslint` shows the isolation rules in the editor and the lint step, with the same messages. It needs ESLint
9.22 or later, eslint-plugin-svelte, and typescript-eslint for views in TypeScript:

```js
// eslint.config.js
import { defineConfig } from 'eslint/config'
import svelte from 'eslint-plugin-svelte'
import melzin from 'melzin/eslint'
import ts from 'typescript-eslint'

export default defineConfig(
  svelte.configs.recommended,
  { files: ['**/*.svelte', '**/*.svelte.ts'], languageOptions: { parserOptions: { parser: ts.parser } } },
  melzin.views(svelte),
)
```

The views are the components with a stories file of the same name beside them, and those in `explore/<direction>/` that
stand in for one. When the stories live elsewhere, name the views: `melzin.views(svelte, ['src/ui/**'])`. ESLint can't
read Melzin's config, so with `views` there, give it the same globs: `melzin.views(svelte, ['src/**/*.svelte'])`. ESLint
reads one file at a time, so only `melzin check` follows what a view imports: run both in CI.

## The skill

`npx melzin skills install` puts this skill in `.claude/skills/melzin` and `.agents/skills/melzin`, each with a
`.melzin-lock.json` of what it wrote. Commit both. After upgrading Melzin, run it again: it updates a copy nobody
changed, and keeps one that was edited.

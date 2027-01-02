# melzin

[Melzin](https://github.com/luizcarlos1405/melzin) is a design tool for AI authors, where the design is the Svelte
component you ship. This package is its command, `melzin`, the types for its stories, and [a skill](#the-agent-skill)
that teaches an AI agent to design with it. The command starts Melzin's own Vite server, whose canvas shows every
story of the project in a frame of its own. It uses the project's own component files, its own Svelte and its global
styles, whatever builds the app: Vite, Rspack in Meteor 3.4 and later, Bun or SvelteKit.

> Melzin is being rebuilt on Svelte 5. Its canvas ([#6](https://github.com/luizcarlos1405/melzin/issues/6)) shows
> every story at each size and in each theme, follows saves, lists the designs beside it, with a search, links to
> them, has htmlboard's keys, copies and saves a design as an image, and copies a reference to a design or an element
> in it for an AI agent. The plan is in
> [#2](https://github.com/luizcarlos1405/melzin/issues/2).

## Install and run

```bash
npm install --save-dev melzin     # or: pnpm add -D melzin, bun add -d melzin
npx melzin                        # or: pnpm exec melzin, bunx --bun melzin
```

Version 0.1 was the old directive version, which has no `melzin` command.

It needs Svelte 5 in the project (`svelte` is a peer dependency, so frames compile with the project's own), and
Node 22.12 or later, or Bun 1.4 or later. Run it from the project's root:

```
Melzin 0.8.1, with Svelte 5.59.2
  4 stories in 1 file
  preview file: melzin.preview.ts
  sizes: mobile, tablet, desktop
  themes: light, dark, found in src/app.css

  http://localhost:4321/
```

`http://localhost:4321/` opens the canvas: a section per story file or view, with a row for each size and theme, and the
file's stories side by side in each row. Drag or scroll to move it, Ctrl + scroll or pinch to zoom, and double-click a
design to fit it. A click on the zoom in the toolbar lets you type one, like `150`, and Enter zooms there. A click
selects a design, and a click inside the design selected picks the element under the pointer, outlined with its
selector, for `melzin state` to tell an AI agent what you mean; Escape lets go of it. `--port`, `--host` and
`--config` change where it listens and which config it reads.

The list beside the canvas has each story file with its designs, and a click on a design goes to it. The search finds
designs by name, story file, size or theme, whatever the case and the accents: the list shows only those, the canvas
fades the rest, and Enter goes to the first. The Sizes and Themes menus under the search hide rows: a reload keeps
them hidden, and a new tab shows them all. A file's eye hides it from the canvas, Alt + click shows it alone, and a
new tab keeps what's hidden and what's folded. The toolbar's first button shows and hides the list.

The address links to what the canvas shows: the design selected, as `#` and its id, and the sizes and themes shown
when the menus hide some, as `?sizes=mobile,desktop&themes=dark`. Opened, it shows that design, fitted, with those
sizes and themes. A story's id after `#` opens on its first design, and an HTML design's file, with or without
`.html`, on that design.

`?` lists the keys. The arrows go from design to design: ← and → in the order the canvas reads them, ↑ and ↓ to the
row above or below, to the same story's design there. Enter opens the design selected on its own, `/` searches, and
`R` loads every design again.

The panel at the right shows the design selected: its story's args, to edit, and what happened in its frame: the
callbacks its view called, and the links, forms and pages it would have gone to, which the frame logs rather than
follows. `P` shows and hides the panel, which shows at first on a wide screen.

Each arg has a control for what its type in the view says it can be: a text, a number, a switch, one of a few values, a
date in the story's time zone, a list whose items open, move and go, an object with its members. The props that the
story leaves out are there too, to be set. A cross leaves out what can be missing, or makes it null, and an arrow after
the name of an arg you edited puts it back. What the types don't say, as with a package's, goes by the value the story
has, and the JSON button shows every arg as JSON, with a date as `{ "$date": "2026-02-01T18:30:00.000Z" }`. An edit
shows in every frame of the story, at each size and theme, and lasts until the tab reloads. The story's `play` runs on
the args that the story sets, and the edits show once it's done.

A list's new item is like its last one, with an id and a name of its own, and its own of whatever the view keys the list
by. One that points to an item of another list, as a cart's line does to its product, points to another that's there.

The buttons over the args try the view with data it may not hold, made from the story's own as `melzin check` makes it
([Limits](#limits)): long texts, long words, no items, one, many, and nothing optional. What goes by a list's items,
like the votes under each option's id, goes by the new ones too. Each shows in every frame of the story, in place of
your edits, and pressed again it puts the story's args back.

`U`, or the panel's Use button, uses the design selected, and the Use button over a design uses that one: its page
takes the clicks and the keys, so you can fill its fields and press its buttons, while the wheel still moves the
canvas, unless it scrolls something in the page. Escape, or a click outside the design, stops.

The buttons over the design under the pointer use it, copy it as an image, or save it: a PNG of its whole page, at the
screen's density. `C` and `S` do the same for the design selected. Chrome and Edge save in a folder chosen the first
time (`Shift + S` chooses another), never over an image there; other browsers download it. The last button opens the
design on its own, as Enter does for the design selected.

A design opened on its own shows on a page of Melzin's, `/__melzin/design#` and its id, in the same tab: its page
at its size, scaled down only as far as the window needs, beside the panel. Its page takes the clicks and the keys,
with no use to start. A design that grows to fit its page on the canvas shows in a window of its size, where its page
scrolls. The edits are the same there as on the canvas, for the tab. `R` loads the page again and `P` shows and hides
the panel, while the design's page doesn't have the focus. A button opens the page by itself, with nothing of
Melzin's around it, and the Canvas button, or Back, goes back to the canvas, on the view it had.

Your browser draws the image from the page as its frame shows it: with what's open over it (popovers and modal
dialogs), its animations where they are, its boxes scrolled where they are, in columns too, and what has the page's
focus, with what that opens. Where an image differs from its frame:

- It can't show pages inside the page (iframes), shadow DOM, `backdrop-filter`, or files from another site that doesn't
  let pages read them: an image from such a site leaves its place empty. An SVG's own animations (SMIL) show at their
  start, and a video shows the frame it's at, or its poster, without its controls.
- A page scrolled in its frame shows from its top. A box scrolled right to left, from its end (`column-reverse`,
  `row-reverse`), or with only text in it, shows from its start.
- The page's background is painted all over, as its frame paints it. But when one of its images is fixed to the window,
  spaced to fit (`space`, `round`), in `image-set()`, or a file with no size of its own (an SVG with only a `viewBox`),
  its images cover only the page's own box: on a page shorter than its frame, they stop where the page does.
- Popovers and dialogs open at once show in the page's order, which is the order they opened in unless a script opened
  a later one first.
- A character XML can't hold, such as a control character, shows as �.
- A rule that a script added or changed, or with the selector of one a script added or deleted, and a rule nested in
  another or with rules nested in it, lose a shorthand that uses `var()` when they set one of the shorthand's longhands
  after it, as in `border: 1px solid var(--line); border-left-width: 4px`.

Ctrl + C (⌘ + C on a Mac) copies a reference to the element picked, else to the design selected, to paste to an AI
agent. It's one line that names them as the commands do, with the file, line and column the element is written at:

```
h1.question "What should we eat at the next team mee…" in src/Poll.stories.ts:LongQuestion at mobile · light (src/Poll.svelte:47:7)
src/Poll.stories.ts:LongQuestion at mobile · dark
design/landing.html
```

With nothing selected, it copies nothing, and text you selected copies as anywhere.

Zoomed in, only the pages on or near the screen load. Below 25%, each design shows a picture of its page instead, so a
canvas of hundreds of designs moves smoothly and rests; a story you've edited still shows its pages. Melzin makes the
pictures out of sight, nearest the middle of the screen first, in a headless browser: Chrome, Chromium or Edge if it
finds one, else Firefox. Chrome, Chromium and Edge lay each page out with your browser's scrollbars, so its text wraps
in the picture as on the page; Firefox uses its own. Nothing is downloaded, and the browser quits a minute after the
last picture. The pictures are kept in `node_modules/.cache/melzin/pictures`, so they show at once on the next visit,
and a picture is made again only once a file its page used has changed, come or gone: the stylesheets and small images
that its styles name too, what it loads from the workspace's other packages, and what the pages in its iframes use. The
stories open as tall as they were last time too, before their pictures and pages load, even in a system mode or on a
screen with no pictures yet. A design whose script is stuck in a loop keeps the picture it had. `MELZIN_BROWSER` names
another browser (a path or a command), or `MELZIN_BROWSER=none` turns this off: the canvas then makes the pictures
itself. Firefox, and the canvas itself, draw each picture as the canvas draws an image, with the same limits.

A save shows on the canvas without reloading it. A story renders again in place, `play` and all, in the frames whose
story uses a module that changed: a component, the story file or the preview file. A stylesheet changes in place,
without rendering the stories again, and so does one that builds the classes it finds in the project's files, as
Tailwind's does, when a file it would scan is added: in the project, or in a folder outside it that its last compile
read files in, as with `@source '../../packages/ui'` in a monorepo. Files added less than 300 ms apart build it once,
after the last. A view that stops using a stylesheet has its frames load again, so they keep none of its styles. An HTML
design's page loads again when a file is saved that it used, or that a page in an iframe of its own did, or when one
that its script imports, and that was missing, comes. Story files and HTML designs added, renamed or removed show as
they are, and the pictures of what changed are made again. Vite optimizes a package the first time a frame imports it,
and when that changes the packages it optimized before, the stories' frames open load again.

## The agent skill

Melzin ships a skill, in the [Agent Skills](https://agentskills.io) format, that teaches an AI agent to design with
it: how a view grows through the three stages, the stories its states need, the isolation rules, the commands, and
the hosts that render a view in the app, with a `mount` call or a SvelteKit page. It points the agent to Svelte's own
tools too: its autofixer and its docs. An agent keeps only the skill's description in mind, and reads the rest when a
task calls for it. Install it in the project:

```bash
npx melzin skills install
```

It writes the skill in `.claude/skills/melzin`, for Claude Code, and in `.agents/skills/melzin`, for Codex and the
other agents that read `.agents/skills`. Commit both, so everyone working on the project gets it, and start a new
agent session to load it.

```bash
npx melzin skills install --agent claude   # for one agent only: claude, agents or all, the default
npx melzin skills install --global         # in ~/.claude/skills and ~/.agents/skills, for every project
npx melzin skills install --force          # replace a copy that was changed
npx melzin skills uninstall                # remove it; takes --agent and --global too
```

Running `install` again after upgrading Melzin updates the skill. Beside each copy, a `.melzin-lock.json` records
the version that wrote it and the sha256 of each file it wrote: commit it with the skill. A copy whose files differ
from those was changed, so it's kept unless `--force` says otherwise, and so is a copy with no lock, and one that a
newer Melzin installed.

## Commands

`melzin <command>` lets an AI agent, or CI, see and check the stories without a browser window. check, shot, inspect
and catalog use the Melzin running for the project, or start one out of sight and stop it after; state reads the
canvas open in a browser. Each prints short plain text, or JSON with `--json`, and exits as ESLint does: 0 when all is
well, 1 for problems found, 2 when it couldn't run. Its result is all that goes on stdout: what the project's code
prints there in a Melzin started for the command, like a Vite plugin's banner, goes to stderr. `melzin <command>
--help` says what it takes. The last command, `melzin skills`, installs [the agent skill](#the-agent-skill).

The project is the nearest folder, from where the command runs up, with a `melzin.config.*` or a `package.json`. With
one config at the root of a monorepo, run the commands there: in a package's folder, they work on the package alone.
And in a git worktree inside the project's folder, like Claude Code's in `.claude/worktrees/`, check, shot, inspect and
catalog work on the worktree's files. The canvas open on the project doesn't show those: `npx melzin` in the worktree
opens one that does. When a command starts a Melzin though one runs for a folder above, a line on stderr says so. state
reads the canvas used last, whichever of the two it is. The worktree can link to the project's `node_modules`: what
Melzin keeps for it there, like its pictures and shots, goes in a folder of its own, in
`node_modules/.cache/melzin/roots/`.

### melzin check

Renders every story out of sight and says what's wrong: script errors, missing files, broken layout, and views that
break [the isolation rules](#the-isolation-rules). It also says [what each view can't hold](#limits). Each story loads
at each size and in each theme, in a tab of headless Chrome, Chromium or Edge, and each HTML design loads too. It lists
the files with problems, and then the stories, by their file and export:

```
$ melzin check
Checked 8 stories (32 frames: mobile, desktop · light, dark) and 1 HTML design, in headless
Chrome 142, on a Melzin started for the check: 1 file and 3 stories with problems.

src/Dates.svelte
  error  3:15: toLocaleDateString() without a locale uses the machine's, so the view reads differently on another. Take the locale as a prop or from context, and pass it: toLocaleDateString(locale). (melzin/no-machine-locale)

src/Broken.stories.ts:MissingProps
  error  threw while rendering: TypeError: Cannot read properties of undefined (reading 'length') (in src/List.svelte)

src/Typo.stories.ts:Default
  error  didn't load: src/Typo.svelte:6:1: Unexpected block closing tag
         https://svelte.dev/e/block_unexpected_close

src/Noisy.stories.ts:Default
  error  [dark] console.error: No icon for Pizza in the dark theme
```

- **Errors:** a story that doesn't load (with Vite's reason: the file, line and error), throws while rendering (with
  the first of the project's files in its stack), fails its `play` or isn't done in time, like a `play` that never
  finishes; errors after that, and `console.error`; files that aren't there, and requests that failed; fonts that
  didn't load, icons that aren't in their sprite, custom elements nothing defines, a page that shows nothing, and one
  that stops answering, like one whose script is stuck in a loop.
- **Isolation rules** broken in the stories' views, or in what those import, with the line, the column and what to
  write instead. A file that several views import is listed once. A story that a rule keeps from loading points to it.
- **Layout:** content cut at the frame's right edge, and text cut off or spilling out of its box, in the page and in a
  popover or a modal dialog open over it. What's past its box on purpose is left alone, such as a dropdown, a tooltip,
  a carousel's other slides or a ticker. So is text a box moves past a box that draws no edge, onto nothing, like a
  status line tucked under a title: by a relative offset, a translation, or a negative margin on a side the layout
  puts the box against, its top, the start of its line or both sides of a full bleed. Text moved across a border, a
  background, a shadow or an outline, or onto other text, a control or a picture, spills, but for a badge with a
  background of its own on a card's corner. A negative margin at the bottom, or on a side the box isn't against, moves
  nothing: text a box has no room for spills all the same. A list that goes on past its edge needs `overflow: auto`:
  with `hidden`, the rows it hides count as cut off.
- **Notes,** which don't fail the check: content below a fullscreen story's frame, and text too close in color to its
  background (WCAG AA). `--quiet` leaves them out. A text is measured where its first line shows, against what the page
  paints there, with `::before`, `::after` and the layers that take no pointer. Over an image it can't be, and the note
  says so. Where nobody can tell what's behind a text, it gets the benefit of the doubt: on a gradient, it's too faint
  only when it is on each of the gradient's colors. Text gets no note, however faint, when it's disabled,
  `aria-hidden`, covered, cut away, scrolled out of its box, `inert` or behind an open modal dialog, nor in a form
  field or a shadow root. Neither do emoji, which are drawn in colors of their own. On a page of thousands of texts,
  the check may not get to them all.
- **What a view can't hold,** as notes too, from rendering its story again with longer texts, other numbers of items and
  missing values: `question over 60 characters: text spills out of h1.question: "What should we eat? Wha…"`. A stories
  file can say how much the app sends, and the check then fails when the view doesn't hold that ([Limits](#limits)).

A bracket says which frames had the problem, when not all of them: `[dark]`, `[mobile]`, `[mobile · dark]`.

Name what to check, or it checks everything: a story (`src/Poll.stories.ts:AsDesigned`), a story file, a view
(`src/Poll.svelte`), a folder, or an HTML design's file. `--size mobile,desktop` and `--theme dark` narrow it to those
frames, and `--json` prints the report as JSON. It exits with 1 when it finds problems, and with 2 when it can't check:
a name it doesn't know, no browser to drive (`MELZIN_BROWSER` names one), nothing to check, or the isolation rules not
checked, in which case it says why.

It uses the Melzin running for the project, or starts one out of sight, so CI needs only a `check` script that runs
`melzin check`, as the [poll](../../examples/poll/package.json)'s does. It doesn't type-check: svelte-check does
that ([Type-checking views](#type-checking-views)).

When Vite loads the frames open again while one is checked, as it can when a story opened meanwhile imports a package
no frame imported before, and does when the preview file changes, that frame is checked again once Vite is done,
rather than said to be broken. It loads three times at most. `melzin shot` and `melzin inspect` do the same with their
page.

`--changed <ref>` checks only what the files changed since a git ref touch: committed or not, deleted, and new files
git doesn't ignore. A file a story loads at any depth touches that story: its story file, its view, and the modules,
stylesheets, fonts and images they import, `@import`, `composes` or name in `url()`, along with what an
`import.meta.glob` pattern or a `new URL(…, import.meta.url)` names. A file an HTML design loads, or one in its folder,
touches that design. A `package.json` or a `tsconfig.json` touches the designs that load a file in its folder.

A file every design loads or builds with touches every design: the preview file and what it loads, the config, a build
config such as `vite.config.ts` and what it imports, the Vite config `viteConfig` names, `tsconfig.json` and the
tsconfig it extends, `package.json` and the lockfiles, `.env` files, and the files in Vite's public folder. A build
config, a `.env` file, `package.json` and the lockfiles count in the root and in the folders above it, and build
configs and `.env` files also in Vite's `envDir` and where `css.postcss` says to look. When the Vite config gives a
preprocessor options, like Sass's `additionalData` or `loadPaths`, which can make any stylesheet of its kind load a
file, every stylesheet of that kind touches every design. So does what Melzin can't place: a stylesheet, image, font or
other asset that no design imports or links, since a page can load it by its address, a file deleted, since a design
may have loaded it by a name that leads nowhere now, or to another file, and a git submodule whose commit or files
changed, since git doesn't say which files did. The report names the file and says why. A file no design can load,
like a module no story imports, docs or tests, touches nothing, unless it's deleted. When nothing changed touches a
design, there's nothing to check, and it passes. Names, `--size` and `--theme` narrow it further.

`--changed HEAD` checks the work that isn't committed yet. Once it's committed, name the commit or branch the work
started from, like `--changed main`. It can't see what a script fetches, or imports by a name only known as it runs,
such as `import(name)`, what a Vite plugin reads by itself, such as an i18n plugin's translations, the classes Tailwind
finds by scanning files, where a file no story loads can add or take away a class a view uses, a picture a view's
markup names by its address, like `<img src="/logo.png">`, once Melzin finds it loaded elsewhere, or files git
ignores, such as `.env.local`. A full `melzin check`, as in CI, sees those.

`--staged` checks what the files staged touch, in the same way, for a git pre-commit hook that checks the work about
to be committed:

```sh
#!/bin/sh
# .git/hooks/pre-commit, made executable with chmod +x
exec npx melzin check --staged
```

It checks what the commit has: what's staged for `git commit`, every change to a file git tracks for `git commit -a`,
and the files named for `git commit <file>`. Since it renders the files on disk, it stops before checking when the
stories and HTML designs it would check load a file whose changes aren't all staged, or one the commit doesn't have,
like a new file not added yet. It names each, with what loads it, and says how to set them aside while you commit:
`git stash push --keep-index --include-untracked`, then `git stash pop`. A change on disk that nothing it checks loads
is no problem, and neither is a [direction](#directions) that the commit doesn't have, which it leaves out. It only
reads git, and never changes your files.

In a project that's a folder of a bigger repository, the hook goes to it first: `cd web && exec npx melzin check
--staged`. A project with a hook manager, such as husky or lefthook, adds the command there instead. With Melzin
running, the check takes a few seconds; without, it starts one, which takes a few more.

A check loads as many frames at once as the machine has cores, up to 8, since each holds a page in memory. The canvas's
pictures take fewer, at most 4, since the canvas shares the machine with the browser it's open in.

### melzin shot

Saves a PNG of a story, or of one element in it, for an AI agent to look at, and prints where it went and its size.
The story renders afresh out of sight, from the files as they are now:

```sh
$ melzin shot src/Poll.stories.ts:AsDesigned
src/Poll.stories.ts:AsDesigned at mobile: node_modules/.cache/melzin/shots/src-poll--as-designed.mobile.png (390 × 628)
$ melzin shot src/Poll.stories.ts:AsDesigned -s .option --scale 2 -o option.png
src/Poll.stories.ts:AsDesigned at mobile, .option (the first of 3 matches): option.png (716 × 204)
$ melzin shot src/Poll.stories.ts:AsDesigned src/Poll.stories.ts:CloseRace --size mobile,desktop -o shots/
src/Poll.stories.ts:AsDesigned at mobile: shots/src-poll--as-designed.mobile.png (390 × 628)
src/Poll.stories.ts:AsDesigned at desktop: shots/src-poll--as-designed.desktop.png (1280 × 605)
src/Poll.stories.ts:CloseRace at mobile: shots/src-poll--close-race.mobile.png (390 × 628)
src/Poll.stories.ts:CloseRace at desktop: shots/src-poll--close-race.desktop.png (1280 × 605)
```

A story is its file and its export, or a design's id from the canvas's address, and an HTML design is its file. The
shot is at the story's first size and in its first theme, or at the ones `--size` and `--theme` name. It's as wide as
the size and as tall as the story, with what its `play` opens, or as tall as the size for a fullscreen story. `-s`
shoots the first element a CSS selector matches. `--scale 2` makes the image sharper, and `--max 1000` keeps its
longest side within 1000 px: an agent pays for an image by its area. Without `-o`, the PNG goes in the project's
`node_modules/.cache/melzin/shots`, and the next shot of the same replaces it. `-o` names a `.png` file, or a folder
for it to go in by that name: one that's there, or a new one that ends with `/`. A story that stopped with an error
gets its shot too, which shows the error, and a note says why: for a story that didn't load, Vite's reason, as check
gives it. A story that isn't done in time, like one whose `play` never finishes, is shot as it was then, and a note
says so. The shot exits with 1 when it can't shoot what was asked, like a selector that matches nothing.

Several shots go in one call, which is faster than one at a time: each story named, at each size and in each theme that
`--size` and `--theme` name. A stories file is each story in it, a view's file (`src/Poll.svelte`) each story of it, and
a folder each one under it, but for those that show at none of the sizes and themes asked for. `-o` is then a folder,
and `--json` prints a list. Two whose PNGs would have one name are saved apart, the second with `-2`, and each line says
where its PNG is. One without the element asked for, or whose PNG can't be written, is a line on stderr, and the others
are saved. A name, a size or a theme that isn't there stops them all before any is taken, and so does a name that shows
at none of the sizes and themes asked for. The exit code is the worst of theirs.

### melzin inspect

Prints a story's elements as text, one row each, for an AI agent to read sizes, positions and gaps as numbers. A row
has the selector that finds the element (`melzin shot -s` takes it), its box as `x,y width×height` in CSS px, the
start of its text, the computed styles `--styles` asks for, and after a `!`, what `melzin check` finds wrong with it:

```sh
$ melzin inspect src/Poll.stories.ts:AsDesigned .option --styles gap,font-size --depth 1
src/Poll.stories.ts:AsDesigned at mobile (390 × 628): .option (the first of 3 matches)
li.option:nth-child(1)  16,235 358×102  "🍕 Pizza Votes: 12 48% Vote for Pizza"  gap: 12px; font-size: 16px
  li.option:nth-child(1) .emoji  40,266 40×40  "🍕"  gap: normal; font-size: 20px
  li.option:nth-child(1) .text  92,263 183×46  "Pizza Votes: 12"  gap: normal; font-size: 16px
  li.option:nth-child(1) .side  287,251 63×70  "48% Vote for Pizza"  gap: 6px; font-size: 16px
```

With a selector, after the story or with `-s`, it prints the first element the selector matches and what's in it, 3
levels deep or as deep as `--depth` says. Without one, it prints the story's outline: its landmarks, headings, lists,
tables, forms and buttons, a dialog it adds to the page's body too. It prints at most 60 rows, then says how many more.
`--json` gives the rows as JSON. As shot does, it notes a story that stopped with an error or isn't done in time. It
takes one story, at one `--size` and in one `--theme`, and a view with just one story goes by its own file too:
`src/Poll.svelte`.

### melzin state

Says what the canvas open in the browser shows, for an AI agent to know what you mean by "this": the story selected,
at its size and theme, the element picked in it and where it's written, the search, and the sizes, themes and files
hidden.

```
selected: src/Poll.stories.ts:LongQuestion at mobile (390 × 712)
element: h1.question "What should we eat at the next team mee…" (src/Poll.svelte:47:7)
search: "long" · hidden: tablet
```

A click inside the design selected picks the element under the pointer. Its selector finds it alone in its page, so
it goes straight into `melzin shot -s`. After it comes the file, line and column the element is written at. An
element of a component from a package gives the place in the project's files that uses that component, and an
element of a plain HTML page has none. With several tabs open, the one used last answers, even when two Melzins run
for the project, or one runs for a folder above it, which a line on stderr then says. It never starts a Melzin: it
exits with 2 when none runs, or no canvas is open in a browser.

### melzin catalog

Prints what the views share, so an agent learns the project in a few lines instead of reading every file:

- the sizes and themes the stories show at;
- the global styles: the stylesheets the preview file loads, with their variables, classes, `@keyframes` and fonts.
  A numbered scale, like `--brand-50` to `--brand-950`, takes one line;
- each view a story file names as its `component`, and each that shows with no stories file, with its stage
  ([decision 3](../../docs/decisions/003-design-in-three-stages.md)), its props, snippets and callbacks (their types,
  defaults and the first sentence of their docs), the types they use, and its stories;
- the icons: what the views import from icon packages (Lucide, Tabler, Phosphor, Iconify, unplugin-icons,
  svelte-hero-icons), every file in the `icons` folders they import from, and the views that draw an inline `<svg>`.

```
$ npx melzin catalog
melzin-example-poll: 12 stories of 2 views. Paths are from the project's root.
…
Views (the components the stories show; a component with no stories isn't listed)
  src/Header.svelte · exploration (stage 1) · its own AsDesigned, with no stories file
  src/Poll.svelte · contracts (stage 3) · 11 stories in src/Poll.stories.ts: AsDesigned, Empty,
      OneOption, NoVotesYet, CloseRace, Landslide, ManyVotes, LongQuestion, LongLabels,
      UnbrokenLabel, AfterVoting
    question: string
    options: readonly PollOption[]  The choices, in the poll's order.
    totalLabel: string  Like "12 votes", or "No votes yet".
    votedId?: string  The option the reader's vote went to, by its id,
      once the host has it: after the server counted the vote, never before.
    onvote(vote: { optionId: string })  One vote for an option.
    interface PollOption { id: string; label: string; emoji: string; votes: string;
      percent: string }
```

It reads the files as they're written, with the project's own Svelte, and runs nothing in them. A view is found
through the story file's import, resolved as the frames resolve it: the config's aliases, `$lib`, a folder's
`index.ts`. What it can't read, such as a props' type imported from another file, it says on a `not read:` line
rather than guess. `--json` prints all of it, every doc whole.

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
  story, it reads `args`, `parameters`, `decorators`, `play` and `name`. Both can also say the `sizes` and `themes`
  the stories show at, their `now` and `timeZone`, and the [`limits`](#limits) of what the app sends, which are Melzin's
  own. `includeStories` and `excludeStories` say which named exports are stories.
- `Meta` and `StoryObj` are shaped like Storybook's, so the type checker checks a story's args against its
  component's props. A story has to give every required prop the default export doesn't, except callbacks.
- Melzin doesn't run `render`, `loaders` or `beforeEach` yet: a story that uses them says so in its frame.
  `.stories.svelte` files come later. Melzin replaces Storybook, so story files don't have to work in it
  ([decision 13](../../docs/decisions/013-melzin-replaces-storybook.md)).

**A view with no props needs no stories file**
([decision 16](../../docs/decisions/016-a-view-with-no-props-needs-no-stories-file.md)). The config's `views` names
the components that may go without one, `views: 'src/**/*.svelte'`, and each of them that takes no props shows as its
own `AsDesigned`: the design as it's written, at each size and in each theme. Once a stories file names it, that
file's stories show instead. One that takes props shows only once a stories file gives them, so a view that gets its
first props gets its stories file in the same change.

`views` takes plain HTML pages too, `views: ['src/**/*.svelte', 'pages/**/*.html']`, and each whole page shows as its
own `AsDesigned`, with the frozen clock and the seeded randomness. Its frame is the page itself, served as written at
its own address with Melzin's setup at the top: `/pages/landing.html?melzin-story=AsDesigned`, and
`&melzin-theme=dark` for a theme, which the page's CSS gets as `data-theme` on `<html>`. Its links to its own files
work as they do when it's served alone, and its stylesheets are served as written, the ones they `@import` too, so a
save to any of them loads the page again. The preview file is a component's: a page loads its own styles, starts as
tall as its size, and has no `now` or `timeZone` of its own, so its local times are the machine's. A piece of a page,
which doesn't start with `<!doctype html>`, is a problem, as it can't render alone. Pages get stories files of their
own later ([#20](https://github.com/luizcarlos1405/melzin/issues/20)).

### Limits

A story shows its view with the data someone thought of, and an app sends others. `melzin check` looks for what each
view can't hold: it renders a story of each stories file again, `AsDesigned` or else the first, at each size, with its
args changed as real data may change them.

- **Texts** get three times as long, out of their own words, and 12 characters at least, and then one word of up to 24
  letters. Only the texts that the page shows do, and not ids, codes, dates, links or amounts, whose form says how long
  they are. An email gets 36 characters.
- **Lists** get no items, one, and three times as many, 12 at least. A copy of an item gets an id of its own, as long as
  the item's. With fewer items, what points to one that's gone points to one that's left, like `active: 'members'` to
  one of `tabs`.
- **What can be missing,** by the view's types, is left out, or null.
- **Values a type names** and no story of the file shows are tried one at a time: `'refund'` for a `kind`, or `true` for
  an `open`.

When the view breaks, its content cut off, its text out of its box or an error thrown, the check finds which arg does it
and how far that one can go. It says only what's still broken once the page has come to rest:

```
src/Poll.stories.ts:AsDesigned
  note   [mobile] question over 60 characters (140 at tablet): text spills out of h1: "What should we eat? Wha…"
  note   no items in options: threw while rendering: TypeError: Cannot read properties of undefined (reading 'label')
```

These are notes, which don't fail the check, since the app may never send as much. Make the view hold it, or say that
the app doesn't send it: in the view's types, when a value is always there, or in `limits`, next to `args`, for how
long and how many. They take the args' names, and the paths of what's in them:

```ts
const meta = {
  component: Poll,
  limits: { question: 200, options: [2, 10], 'options[].label': 80, icon: 'fixed' },
} satisfies Meta<typeof Poll>
```

A number is the most characters or items, and a pair the least and the most. `'fixed'` is for what's always as the story
has it, with all that's in it, like the name of an icon, and `limits: 'fixed'` for every arg. The check goes as far as
they say and no further, and fails when the view can't hold that much. So take the numbers from what the app does, like
the most its form takes, and never from what the check found: a limit at what the view holds today checks nothing.

A story can have `limits` of its own, which go over its file's when it's `AsDesigned`. Any other story is held to its
own, and to the file's for what `AsDesigned` has nothing of, like an error's message. The check fails for a limit that
no story can be tried with, as when its path is wrong. It notes one it couldn't try, because the view threw with the
made-up data, or because the story's `play` no longer found what it looks for. So a `play` that finds a button by a text
with a limit takes that text from the `args` it gets: `canvas.getByRole('button', { name: args.action })`.

Types are read as they're written, in the project's own files
([decision 20](../../docs/decisions/020-what-a-views-data-can-be.md)): interfaces, unions, lists, `Partial`, `Pick`,
`(typeof KINDS)[number]` and the like. One that takes working out, like a package's or a Zod schema's `z.infer`, says
nothing, so the check knows only what the stories give. A story that fails as it is isn't looked into, nor is a change
that keeps its `play` from finding what it looks for. `--quiet` looks only at the `limits`.

## Directions

To try another design without touching the current one, write it in `explore/<direction>/`, at the path it would have
from the project's root: `explore/bold/src/Poll.svelte` is another `src/Poll.svelte`, and
`explore/bold/pages/landing.html` another landing page. The canvas shows each direction beside the current version, in
the same section and after the same story, by its name: `As Designed · bold`. To ship one, move its files into place,
and delete the others.

A direction is what the project will be with its files in place
([decision 21](../../docs/decisions/021-a-direction-shows-beside-what-it-changes.md)):

- **Its views need no stories.** One with props shows in the stories of the view it stands in for: all those of the
  stories file beside that view, or else of the first that shows it. One without props, a static design, shows beside
  `AsDesigned`, or the first story when there's none. When its props differ, a stories file in the direction, like
  `explore/bold/src/Poll.stories.ts`, gives it stories of its own, which show beside the current ones of the same names.
  It goes at a path where the config's `stories` would find one in the project, and can keep the `title` and `id` of the
  one it stands in for, as the ids of a direction's stories come from its files' paths.
- **A file in it imports the direction's file when there is one, else the project's,** by whatever name:
  `./Option.svelte`, `$lib/dates.ts`. It's the same for what its styles name, as with `@import` or `url()`, and for what
  the preview file loads in its frames. So a direction with other colors has another `src/app.css`, and a copy of each
  view to show in them, as it shows only the views it has a file for.
- **A file of the project's imports the project's.** A direction that changes a button in a screen has the button, the
  screen, and any file between them, like an `index.ts`.
- **A page's relative addresses,** like `css/landing.css`, lead to the direction's file when there is one, else to the
  project's, and so do the addresses in its stylesheets, even in one of the project's. A script of the project's
  imports the project's files. An address from the root, like `/logo.svg`, leads to the project's, in a page or a view:
  a direction has no public folder of its own.
- **A design of something new** shows as it would in its place: when `views` names that place, or with a stories file.
  Two directions of it show side by side. A page in a folder that `html` names has directions once `views` names it.

The preview file, the config and the themes are the project's, for every direction: to see a theme that only a direction
has, name it in the config's `themes`, with the others. `melzin check explore/bold` checks a direction, and
`melzin check` every one. The other commands take a design in one by its file:
`melzin shot src/Poll.svelte explore/bold/src/Poll.svelte` saves both versions of each story. Name a file there that
shows nowhere, as one at a path that no view has, and they say where it goes. The catalog leaves directions out, since
what's in them isn't the project's to share yet, and `melzin check --staged` those that the commit doesn't have.

Some names find only the direction's own files, so it needs a copy of what they lead to:

- a `url()` in a stylesheet that another one imports, or one made with a Sass variable,
- the patterns of an `import.meta.glob()`, and an `import()` or a `new URL()` with a variable in its path,
- what a stylesheet of the direction's names, when Tailwind is a PostCSS plugin and a view has a `@reference` to it.

Others find only the project's: a pattern from the root, like `/src/icons/*.svg`, and a name that Sass finds by its
`loadPaths`. And one that goes by a tsconfig.json's `paths` or a package.json's `imports` can't find a file that the
project hasn't.

Tailwind finds the classes of a direction only where it looks. When git ignores `explore/`, or the project's stylesheet
says where to look, with `source()` or `@source`, add `@source '../explore';` to it while there are directions, by the
path from its folder. In a direction's own stylesheet, both name the same places in the project too, but not in one that
it imports. A Tailwind config with a `content`, as Tailwind 3's has, needs `'./explore/**/*.svelte'` in it too.

Vite compiles a direction's TypeScript by the tsconfig.json's options only when its `include` has `explore`: one that
names the app's folders, like SvelteKit's, [needs it added](#type-checking-views). So does a Vite plugin that takes the
files of some folders only: one with `include: 'src/**'` needs `'explore/*/src/**'` too.

Every folder in `explore/`, at the project's root, is a direction, but not a link to one elsewhere. Its name can have no
`%`, `#` or `?`, which mean something in an address, nor start with a dot or be `dist`, `build`, `coverage` or another
that Melzin never looks in. When the app has an `explore/` of its own there, `'!explore/**'` in both `stories` and
`views` leaves it out.

## Sizes and themes

Every story shows at three sizes, mobile (390 × 844), tablet (768 × 1024) and desktop (1280 × 800), and in every theme
of the app. Melzin finds the themes in the CSS the preview file loads, as htmlboard finds them in a page: each value
its rules give `data-theme`, as in `[data-theme="sepia"]`, and light and dark when the CSS follows the system's mode,
with `prefers-color-scheme`, `light-dark()` or `color-scheme: light dark`. Light and dark come together, so CSS with a
`[data-theme="dark"]` gets a light theme too, its default look.

A frame puts its theme on `<html>` before the story renders, as `data-theme="dark"`. A frame in light or dark also
shows in that system mode, so CSS that follows the system's mode shows the theme too.

A story file, or a story, can show at fewer sizes or in fewer themes. A story's own list replaces its file's:

```ts
const meta = { component: Poll, sizes: ['mobile', 'desktop'] } satisfies Meta<typeof Poll>
export const AtNight: Story = { themes: ['dark'] }
```

A design is as tall as its story renders, unless its `parameters.layout` is `'fullscreen'`, as for a page: then it
fills each size's height. The file's default export or the preview file can say it for all their stories. A fullscreen
story's view is laid out as if it were mounted in `<body>`, so `height: 100%` fills the frame when the project's styles
say `html, body { height: 100% }`, as the app's do, and a body laid out as a column or a grid lays the view out. In any
other story, the view is as tall as it renders: a card with `height: 100%` isn't as tall as the window.

A story renders and runs its `play` in a window exactly as tall as its size, so what `play` opens goes where it would
on a screen that size: a menu below its button, not above it. Its design is then as tall as what it shows, with
what's open over it ([decision 18](../../docs/decisions/018-a-story-builds-at-its-sizes-height.md)), so a story needs
no wrapper or `fullscreen` to show these whole:

- popovers and modal dialogs, which open in the top layer;
- boxes CSS places against an anchor (`position-anchor`, `position-area`, `position-try-fallbacks`);
- overlays fixed to the window that say what they are with a role (`dialog`, `alertdialog`, `menu`, `listbox`,
  `tooltip`, `alert` or `status`), as a component library's menus, dialogs and toasts do;
- boxes a script places against the window or the page, like a list Floating UI places below its field: fixed to the
  window, or positioned absolutely with no positioned box around them.

Only what's shown counts. Not what waits closed out of the window, like a drawer or a snackbar moved below it, nor
what the page leaves out with `aria-hidden` or `inert`, nor a box that shows nothing, like an empty live region. A box
fixed to the window ends where the window does, as on a phone: a dialog taller than the window is cut there.

When a window of the design's height would move what's open, or a box a script places against the window, the design
keeps the size's height, or its own if its content is taller: a dialog in the window's middle, a sheet at its bottom,
a list that would flip above its field. App chrome fixed to the window does the same, like a bottom navigation bar, a
cookie banner, a toast or a floating action button: the design is as tall as the size, as a phone shows it. So does a
closed overlay that waits inside the window where no one sees it, behind the page or clipped away, and leaves blank
space below the content. Unmount it while it's closed, or hide it (`display: none`, `hidden`, `aria-hidden` or
`inert`), or give the story `layout: 'fullscreen'` when it's a whole screen.

A script that reads the window's height as the story renders gets the size's, so a box made half as tall as the window
is half as tall as the size; one that reads it again as the window changes sees the design's height. A page that
changes itself once its window changes, like a list that loads more once its end shows, is fitted again, so it can
end up taller than it renders in a short window. Heights are the same on the canvas and in `check`, `shot` and
`inspect` once the page has settled; on the canvas, a design also grows with what its page adds later, which the
commands don't wait for.

Melzin doesn't look into shadow roots, and takes a box fixed to the window and as tall as it for a background, unless
its role says it's open, like a drawer's `dialog`. For those, wrap what the story opens in a box as tall as it needs,
or give the story `layout: 'fullscreen'`.

Melzin reads `sizes`, `themes` and `layout` from the file without running it, so they have to be written there as
lists and strings. One computed from other values or imported is reported when Melzin starts, as is a name that isn't
a size or a theme, and the canvas ignores it.

## Frames

A story's frame is at `/__melzin/frame?file=src/Poll.stories.ts&story=AsDesigned`, with `&theme=dark` for a theme.
The frame mounts the component with the merged args, inside its decorators: the story's own innermost, then the
file's, then the preview file's.

- **Callbacks log.** A callback the story doesn't set, an `on…` prop, gets a logger, so `onvote({ optionId })` shows up
  in the frame's console as `[melzin] vote { optionId: 'pizza' }` instead of failing. One the story sets is logged as
  it runs, so a story that answers a callback, with `onadd: () => Promise.resolve()`, still shows it called.
- **An optional callback the view asks about is there only when the story sets it,** so one story shows the view
  without it and another with it, as hosts would. This view only calls `onopen`, and asks about `ondelete`:

  ```svelte
  <script lang="ts">
    let { onopen, ondelete }: { onopen?: () => void; ondelete?: () => void } = $props()
  </script>

  <button onclick={() => onopen?.()}>Open</button>
  {#if ondelete}<button onclick={ondelete}>Delete</button>{/if}
  ```

  ```ts
  export const AsDesigned: Story = {} // Open, which logs, and no Delete
  export const WithDelete: Story = { args: { ondelete: () => {} } } // both, and both log
  ```

  `disabled={!onsave}` and `oncancel ?? close` ask too, and a default that does something runs in the callback's
  place. A guard around the call doesn't ask, like `if (onsave) onsave(draft)`, nor does handing the callback to a
  component. For this, Melzin reads the view's file alone: with a props type imported from another of your files, it
  can't tell what's optional, so every callback logs. To leave one out yourself, set it to `undefined`:
  `args: { ondelete: undefined }`. An `on…` prop that isn't a function, like `onlyStep?: boolean`, gets no logger,
  wherever in your files its type is.
- **Links and forms are logged, not followed,** so a frame stays on its story: a link clicked, a form sent, and,
  in a browser with the Navigation API, such as Chromium, a script's `location.href = …`.
  `window.open(…)` opens nothing. What moves within the page still works: a link to a place on it,
  `history.pushState`, a dialog's form, and a click or a submit that the view handles with `preventDefault()`.
- **The browser's own dialogs ask you on the canvas,** as `confirm()` does. In the designs' pictures and in the commands
  nobody is there to answer, so they're told no.
- **The args are live.** The view gets them as deep state, as a host's `$state` bound to each prop is: a view that
  changes a `$bindable()` prop, or part of one, shows it. `play` gets `updateArgs` and `resetArgs`, Melzin's own,
  to give the view new args as a parent passing new props would: `await updateArgs({ count: 2 })` shows the change
  and keeps the view's own state.
- **`play` runs after mount,** with the `canvas` (Testing Library's queries) and `userEvent` that Storybook passes,
  and `step`. On Melzin's canvas each page has a focus of its own, so stories that type side by side don't take it
  from each other, nor the keyboard from you. It goes where the browser moves it too: to a field with `autofocus`, into
  a dialog that opens. The page shows it as in a tab of its own: its rules for `:focus`, `:focus-visible` and
  `:focus-within` apply, like one that opens a menu while it has the focus, and its scripts find it with
  `matches(':focus')` or `querySelector(':focus-within')`. `:focus-visible` shows as Chromium shows it: always on a
  field that takes text, elsewhere unless a click brought the focus, until a key is pressed. The exception is a
  stylesheet from another site that doesn't let the page read it: its rules for the focus don't apply.
- **The clock is frozen and randomness seeded,** so a story renders the same on every load. `Date.now()`, `new Date()`
  and `Temporal.Now` show 2026-01-15T12:00:00Z, or the instant the story says with `now: '2030-05-01T08:00:00Z'`, next
  to its `args` (or its file's default export, or the preview file, for all of their stories). Timers keep running.
  `Math.random()`, `crypto.getRandomValues()` and `crypto.randomUUID()` give the same values for the same story each
  time. The locale is the machine's, so a view formats dates and numbers in one it's given.
- **Local times are the machine's, or those of the time zone the story sets** with `timeZone: 'America/Sao_Paulo'`, or
  `'UTC'`, in the same places as `now`. They then show the same on every machine, on the canvas and in the commands:
  `Date`, `Temporal` and each `Intl.DateTimeFormat` with no time zone of its own follow it, and a `now` with a time and
  no offset, like `'2030-05-01T08:00'`, is a time there. (A date alone, `'2030-05-01'`, is midnight in UTC, as in any
  script.) When the project's views show local times, set it in the preview file. Write it in place, as text: the frame
  then starts in it, and a sample date that a story file makes from a local time, like `new Date(2030, 4, 1, 8)`, is a
  time there too. One worked out in code is known only once the files have run, so such a date is still the machine's.
- **Errors are reported, not hidden.** A story that throws, a failing `play`, or a story file Melzin can't read
  shows what went wrong in the frame.

A frame says where it is for whatever drives it: `<html data-melzin-status>` is `loading`, `rendering`, `playing`,
`ready` or `error`, and `window.__melzin` has the status, the error and the story. Its `events` are what happened in the
frame, in order: the callbacks the view called, the links, forms and pages it would have gone to, its errors, and a mark
where the story rendered again, by a save, or by an edit after one that the view couldn't show. Each one also comes to
the window as a `melzin:event`. `args()` gives the story's args as they are now, as JSON where they can be, and
`setEdits({ question: 'Lunch?' })` edits them while the view is shown, as a `data-args` attribute with the same JSON
does on the frame's `<iframe>`. A date is `{ "$date": "2026-02-01T18:30:00.000Z" }` in both, and where the story has a
date, an edit can say it as text too. An arg edited to `undefined` is left out, as one named in a `data-without` list
is. `takes()` says what the view takes: `props`, what each can be by its types, and `keys`, what its lists are keyed by,
like `{ list: 'options', by: ['id'] }`. `tries()` says what there is to try the view with, each as edits. Both answer
with a promise. `/__melzin/index.json` lists every story with its frame's URL, the sizes and themes, and what's wrong in
the story files and the preview file.

## The preview file

`melzin.preview.ts` (or `.js`) at the root is like Storybook's `preview.ts`. It imports the app's global styles and
fonts. Each frame has them before the view's own, so load them before the views in the app too: of two rules alike, the
one loaded last wins. Its default export sets what every story gets:

```ts
// melzin.preview.ts
import type { Preview } from 'melzin'
import Page from './src/lib/Page.svelte'
import './src/app.css'

export default {
  decorators: [() => Page],
  context: ({ parameters }) => new Map([['locale', parameters.locale ?? 'en']]),
  timeZone: 'America/Sao_Paulo',
} satisfies Preview
```

`context` sets Svelte contexts for every story's components: a `Map`, an object, or a function of the story that
returns one. It's Melzin's own, so Storybook ignores it; a decorator component that calls `setContext` works in
both. `timeZone` has every story show its local times in that time zone, on every machine ([Frames](#frames)). When a
frame looks bare, a preview file that doesn't load what the app loads is the first thing to check.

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
| `views` | globs for the views that need no stories file, `.svelte` files and HTML pages, and `!` globs ([Stories](#stories)) | none |
| `preview` | the preview file | `melzin.preview.ts` or `.js` |
| `html` | folders of HTML designs, shown as htmlboard shows them | none |
| `sizes` | sizes by name, added to the three or changing one, or `false` to drop one | mobile, tablet, desktop |
| `themes` | a list of themes, `{ attribute: 'class' }` for themes in a class on `<html>`, or `false` | found in the CSS |
| `alias` | import aliases, with paths from the root | none |
| `publicDir` | the folder served at `/`, or `false` | `public` |
| `viteConfig` | load the app's own Vite config: `true`, or its path | `false` |
| `vite` | Vite config merged over Melzin's, or a function that returns the config to use | none |

**A Meteor app** (one with a `.meteor/` folder) needs no config: its `/imports/…` imports and its `public/` folder
work as in the app. Melzin doesn't need Meteor running or installed, so a view can't import `meteor/*`.

**A SvelteKit app** has its public files in `static/`: `publicDir: 'static'`. SvelteKit 2 also needs
`alias: { $lib: 'src/lib' }`, while SvelteKit 3's `#lib` works as it is. Its tsconfig.json extends one that SvelteKit
writes, and installing a package can remove that one. When a story says "Failed to load tsconfig", run
`npx svelte-kit sync`.

**HTML designs** from [htmlboard](https://github.com/luizcarlos1405/htmlboard) show on the canvas beside the
stories, so a project can move over a design at a time. `html: 'design'` names a folder inside the project, or a list
of them, and every HTML file in it is a design, read as htmlboard reads it: its `<title>`, the size in its
`<meta name="htmlboard">`, its folder as its section, and the folder's `designs.json`. Melzin serves their pages,
scripts and stylesheets as they are, as htmlboard does. A page there that `views` names moves to Melzin's rules: it
shows as its own `AsDesigned`, at each size and in each theme.

**Sizes** are in whole CSS px: `sizes: { phone: { width: 360, height: 740 }, tablet: false }` adds a phone after the
three and drops the tablet.

**Themes** in another attribute of `<html>` are found the same way: `themes: { attribute: 'class' }` finds `html.dark`
and `:root.dark`. A list names the themes instead, used as given: `themes: ['dark', 'high-contrast']`, or
`{ attribute: 'class', values: ['dark'] }`. `themes: false` shows each story once, in no theme.

**The app's own Vite config** isn't loaded by default, since a SvelteKit or Meteor config brings plugins that need
their framework. `viteConfig: true` loads it under Melzin's, with its Svelte plugin instead of Melzin's. That one
usually swaps a saved component in place, which a story can't render again with, so a frame that uses one loads
again instead. `vite` adds what the stories need, such as Tailwind's plugin: `vite: { plugins: [tailwindcss()] }`.

## Type-checking views

svelte-check type-checks the views, their stories and the app around them, as the poll example's
[package.json](../../examples/poll/package.json) and [tsconfig.json](../../examples/poll/tsconfig.json) set it up:

- Run it on TypeScript 6. From 4.8, svelte-check runs on TypeScript 7.1 too, as an experiment, and says what to add to
  tsconfig.json for it. typescript-eslint still needs 6.
- Set `allowJs` and `checkJs`, since svelte-check reads a `.svelte` file without `<script lang="ts">` as JavaScript.
- Pass `--fail-on-warnings`, so a warning fails CI too.
- Add `melzin/client` for the stylesheets the views import: `"types": ["melzin/client"]` in tsconfig.json, or
  `/// <reference types="melzin/client" />` in a `.d.ts` file.
- To check [directions](#directions) too, add `explore` to `include`, beside the app's folders, as in
  `["src", "explore"]`: an `include` takes the place of the one in the tsconfig.json it extends, like the one that
  SvelteKit writes. Then add each direction to `rootDirs`, after the root: `"rootDirs": [".", "explore/bold"]`.
  SvelteKit's sets that too: keep what it has, as in `[".", ".svelte-kit/types", "explore/bold"]`. A relative import
  that the direction has no file for then finds the project's, but one through an alias, like `$lib/Badge.svelte`,
  always does, so svelte-check can be wrong about a file that the direction has too.

`melzin check` doesn't type-check, so CI runs svelte-check beside it. svelte-check takes a prop with no type for `any`,
so [`melzin/typed-props`](#the-isolation-rules) asks for one.

## The isolation rules

A view works on the canvas and in the app because it's isolated
([decision 4](../../docs/decisions/004-isolation-instead-of-purity.md)): its data comes in through typed props, what
happens in it goes out through callbacks, and the same props always show the same. `melzin check` and
[ESLint](#in-eslint) check that with the same rules, and each message says what to write instead.

| Rule | What it asks of a view |
|---|---|
| `melzin/typed-props` | every prop has a type, as in `let { title }: Props = $props()`, or a default that says it; in JavaScript, with JSDoc |
| `melzin/callback-object` | a callback takes one object with named fields: `onvote({ optionId })`; it isn't checked when its type comes from another file |
| `melzin/link-props` | once it takes props, its links to the app's pages are props too |
| `melzin/no-app-imports` | it imports no `meteor/*`, `$app/*` or `$env/*`, no module of Node's and no server code |
| `melzin/no-network` | it doesn't call `fetch()` or the like, nor a function of the project's that does |
| `melzin/no-storage` | it doesn't use `localStorage`, `sessionStorage`, cookies or IndexedDB |
| `melzin/no-location` | it doesn't use `location` or `history` |
| `melzin/no-clock` | it doesn't read the clock, as `Date.now()` and `new Date()` do: the time is a prop, or comes from context |
| `melzin/no-random` | it doesn't use `Math.random()` or `crypto.randomUUID()` |
| `melzin/no-machine-locale` | it formats dates and numbers in a locale it's given, not in the machine's |
| `melzin/no-outer-styles` | its elements look the same wherever it's put, so no `:global(.card:hover) .menu` |
| `melzin/each-key` | an `{#each}` has a key when its list can change and its rows have a state: a button, a field, a link, or a component that's given something |
| `melzin/no-svelte-4` | it's written in Svelte 5's syntax: `$props()`, `$state`, `onclick` and snippets |

Only the views have to follow them all, the components that story files show, so an app can adopt Melzin one component
at a time. What a view imports, at any depth, only has to load on the canvas and leave the network to the host.
Decision 4 also asks that a story can reach every state, and that what a view imports works without the app. No file
says that, so the stories check it: a `play` that can't reach its state fails the check, and so does an import that
doesn't load.

**To silence a finding,** use ESLint's comments, with the reason after `--`. `melzin check` reads them too, in a project
without ESLint as well:

| Where | What to write |
|---|---|
| in a script, an expression or a tag | `// eslint-disable-next-line melzin/no-clock -- why` |
| in the markup | `<!-- eslint-disable-next-line melzin/link-props -- why -->` |
| for the whole file | `/* eslint-disable melzin/no-svelte-4 -- why */`, at the top of the script |
| for a `<style>` | `<!-- eslint-disable melzin/no-outer-styles -- why -->`, on a line before it |

Turning a rule off in eslint.config.js only quiets ESLint: `melzin check` reads the comments, and no config.

### In ESLint

`melzin/eslint` gives a project that lints its components the same rules in its editor and its lint step. It needs
ESLint 9.22 or later, and these packages:

```bash
npm install --save-dev eslint eslint-plugin-svelte typescript-eslint
```

One line turns the rules on, after all of eslint-plugin-svelte's configs:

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

- **The views** are the components with a story file of the same name beside them, and those in a
  [direction](#directions) that stand in for one. When the stories live elsewhere, name the views:
  `melzin.views(svelte, ['src/ui/**'])`. ESLint can't read Melzin's config, so with `views` there, give it the same
  globs, the `!` ones too: `melzin.views(svelte, ['src/**/*.svelte', '!src/drafts/**'])`. That finds the directions in an
  `explore/` beside ESLint's config. When the project is a folder below it, name theirs too:
  `['web/src/**/*.svelte', 'web/explore/*/src/**/*.svelte']`.
- **With `eslint --cache`,** a component that gets its first story is linted as a view from its next change on, since the
  cache only looks at the component's own file.
- **ESLint reads one file at a time,** so only `melzin check` follows a view's imports, to a function that calls the
  network or a module that isn't on the canvas. Run both in CI.
- **Two of eslint-plugin-svelte's rules are left out on views:** `no-navigation-without-resolve`, which asks for the
  app's addresses in the view, and `require-each-key`, since Melzin has its own.
- **TypeScript views** need typescript-eslint, which runs on TypeScript 6 and not yet on 7. Views in JavaScript need
  neither.

## License

MIT

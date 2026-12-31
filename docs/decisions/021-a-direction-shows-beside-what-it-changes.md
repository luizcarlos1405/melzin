# 21. A direction shows beside what it changes, and the rest of it is the project's

- **Status:** accepted
- **Date:** 2026-12-31
- **Supersedes** the parts of [9](009-alternatives-live-in-explore.md) on what a direction's column shows and on its
  stylesheet. Keeps the rest: a direction is a folder of files that each stand in for one of the project's, and moving
  them into place ships it.

## Context

Decision 9 gave each direction a column where every import finds the direction's file when there is one. A direction
with nothing but another button would then show every screen that has the button. To do that, each file of the
project's between the screen and the button has to load once more for each direction, with other imports, and Vite
keeps one module for each file. A trial did it with an environment of Vite's for each direction, a use of them that
Vite's docs don't cover, whose upkeep would be Melzin's.

By now, the apps that use Melzin have gone through six rounds of directions. Each was of whole pages, of the shell
around them or of a new section. None changed a part inside a screen that stayed as it was. What they lacked was
simpler: the canvas showed each direction in a section of its own, away from the design it was an alternative to.

## Decision

A direction shows the views that it has files for, each beside the current version, in the same stories. It's what the
project will be once those files are in their places:

- **A file in a direction imports the direction's file when there is one, else the project's.** It's the same for what
  its styles name, for a page's relative addresses, and for what the preview file loads, so a direction can have
  another `src/app.css`.
- **A file of the project's imports the project's.** A direction that changes a part of a screen has the screen too,
  and what's between the two.
- **A view in a direction takes the current version's stories:** all those of the stories file beside that one, or
  else of the first that shows it, when it has props, and `AsDesigned` when it's a static design. A stories file in
  the direction replaces them there.
- **The config, the preview file, the themes and the public folder are the project's,** for every direction.

A direction's files are written for their places. Nothing in them says that they're in `explore/`, so moving them is
all that promoting takes.

## Consequences

- A direction of a small part has copies of the screens to see it in. The copies differ from the current ones by what
  the direction changes, or not at all, and moving them into place changes nothing that wasn't meant to.
- The ids of a direction's stories come from its files' paths, since its stories file is often a copy of the current
  one, with the same `title` and `id`.
- TypeScript doesn't know of directions. A project that includes `explore/` in its `tsconfig.json` lists each one in
  `rootDirs`, after the root.
- Vite finds what styles name with no plugin to ask, and so do Tailwind and the preprocessors. So Melzin writes the
  names in a direction's styles anew before any of them reads the styles, and takes the place of what finds an
  `@import` in the stylesheets that those import. It can't for a `url()` in one of these, nor for a path that's worked
  out as the code runs: those find the direction's file alone.
- If a project comes to need a part swapped inside screens that stay as they are, the trial is where to start.

# 18. A story builds itself in a window as tall as its size, then its frame fits what it shows

- **Status:** accepted
- **Date:** 2026-12-15

## Context

A story's frame used to start 100 px tall and grow to its content once `play` had run, as tall as the page's
`scrollHeight` ([#25][open]). Two things went wrong. A popover placed against its trigger opened in that short window,
found no room below it, and took a fallback above or over the trigger, where it stayed once the frame grew. And the
top layer adds nothing to `scrollHeight`, so an open popover or modal dialog was cut at the frame's bottom. A story
needed `layout: 'fullscreen'`, or a wrapper with a `min-height`, to show them whole, and every author had to learn it.

A window as tall as the size raised another question: how tall a story should be when its page has app chrome fixed
to the window, like a bottom navigation bar, a cookie banner, a toast or a floating action button ([#27][chrome]). In
a frame as tall as its content, the bar sits under the last row when the page leaves room for it, and over the last
row when the page doesn't, which a phone never shows.

## Decision

A story renders and runs its `play` in a window exactly as tall as its size. Its frame is then fitted to what it
shows: its content, and what's open over it.

- **What's open counts:** popovers and modal dialogs in the top layer, boxes CSS places against an anchor, overlays
  fixed to the window that say what they are with a role, and boxes a script places against the window or the page.
- **A design keeps the size's height,** or its own when its content is taller, when a shorter window would move what's
  open: a dialog in the window's middle, a sheet at its bottom, a list that would flip above its field.
- **App chrome fixed to the window keeps it too.** A story with a bottom bar is as tall as its size, with the bar at
  the bottom, as a phone shows it. Fitting the content plus the bar was turned down: the frame would be shorter than
  the screen it stands for, and finding that height takes more trial windows, which flicker on the live canvas.
- **The canvas and the commands agree.** `check`, `shot` and `inspect` fit a story as the canvas does, once its page
  has settled.

## Consequences

- A story needs no wrapper and no `fullscreen` to show what it opens whole, and what it opens goes where it would on
  a screen that size.
- A story with app chrome fixed to the window takes the size's height on the canvas, with blank space above the chrome
  when its content is short. A story of the content without the app's chrome stays as tall as its content.
- A closed overlay that waits inside the window, where no one sees it, keeps the size's height too. The package's
  README says how to avoid it: unmount the overlay while it's closed, hide it, or give the story `layout: 'fullscreen'`.
- Fitting tries more than one window, so the live canvas can show a trial window for a frame or two
  ([#2][plan] lists it among the follow-ups from #25).

[open]: https://github.com/luizcarlos1405/melzin/issues/25
[chrome]: https://github.com/luizcarlos1405/melzin/issues/27
[plan]: https://github.com/luizcarlos1405/melzin/issues/2

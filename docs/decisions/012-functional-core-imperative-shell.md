# 12. A functional core with an imperative shell

- **Status:** accepted
- **Date:** 2026-12-03
- **New**, from planning the canvas ([#6][canvas])

## Context

The code from [#5][frames] already splits its work in two. Pure functions make the decisions: which exports of a
story file are stories, how a story's args, parameters and decorators combine, and what a frame's page says. A thin
layer around them reads files, runs Vite, mounts the story and drives the browser. Because of that split, most of
its tests run without a browser.

htmlboard's canvas, which Melzin is bringing in ([6](006-melzin-has-its-own-canvas.md)), mixes the two. Its client
is one 2,264-line file whose functions share one mutable state, keep DOM nodes inside their data, and decide which
pages to load and load them in the same loop. Copied as it is, it would be the hardest part of Melzin to change and
to test.

## Decision

Melzin's code is a functional core with an imperative shell.

- **The core decides.** Its functions take data and return data, with no DOM, network, files, timers or clock.
  Time, randomness and anything read from outside come in as arguments.
- **The shell acts.** It reads files, serves requests, drives the browser and changes the DOM, and it asks the core
  what to do. It stays thin: whatever can be decided without the outside world goes in the core.
- **The core gets unit tests,** and the shell a few tests against a real browser or server.

## Consequences

- Most behavior is tested in milliseconds, without starting Vite or a browser.
- A speed-up becomes a rule in the core that unit tests keep in place. What only a browser can measure, such as
  frames per second, gets a benchmark.
- The canvas is rebuilt in this shape instead of copied ([#6][canvas]).
- A shell function that starts making decisions is the sign to split it.

[frames]: https://github.com/luizcarlos1405/melzin/issues/5
[canvas]: https://github.com/luizcarlos1405/melzin/issues/6

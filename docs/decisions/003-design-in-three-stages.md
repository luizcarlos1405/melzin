# 3. Design happens in three stages

- **Status:** accepted
- **Date:** 2026-11-29
- **From the directive version:** D28 and D33 in its [SPEC.md][spec], kept with Svelte files

## Context

A design made in a design tool gets its looks, its states and its wiring in turn, and each gets full attention. When
the contract comes first, exploring has to wait for it. When it never comes, the design stops at a picture that code
has to translate.

## Decision

A view goes through three stages. Each stage is a valid place to stop, grows the file the previous one left, and
asks for nothing a later one decides.

1. **Exploration:** compare directions and pick one. The view is a `.svelte` file with HTML and `<style>`, and its
   sample content is written inline. Alternatives live in `explore/` ([9](009-alternatives-live-in-explore.md)).
2. **States:** which data goes in, how the view changes with it, and its edge cases. The view gets typed props, and
   a story for each state, hostile states included ([5](005-states-are-stories.md)). Approving the design saves its
   baseline ([10](010-baselines-and-a-ci-gate.md)).
3. **Contracts:** the engine behind the view. Callback props carry what it sends out, and a host in the app feeds it
   and handles them ([4](004-isolation-instead-of-purity.md)).

A view's stage is read from its file, with nothing to declare:
- no props: exploration
- props and stories: states
- callbacks: contracts

The canvas shows each view's stage.

## Consequences

- Exploring never waits for a schema or a backend.
- A page that needs no data, such as a landing page, can stop at exploration and ship.
- Going from exploration to states moves the sample content out of the markup and into the `AsDesigned` story,
  which the baseline then checks.

[spec]: https://github.com/luizcarlos1405/melzin/blob/directives-final/SPEC.md

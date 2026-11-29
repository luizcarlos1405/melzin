# 10. Approved designs are baselines, and CI renders every story

- **Status:** accepted
- **Date:** 2026-11-29
- **New** with the Svelte rebuild

## Context

Purity used to prove that a view was its design. Now the AI finishes an approved design with markup and JavaScript,
and nothing proves the result still looks like what was approved.

Storybook shows a second risk: stories rot. A component starts depending on the app, its stories break, nobody
notices, and the catalog goes stale. A design that goes stale is exactly the problem Melzin exists to solve.

## Decision

- **Baselines.** Approving a design saves pictures of it at each size and theme, committed with the view.
  - From then on, its `AsDesigned` story has to render the same, within a small tolerance.
  - A deliberate change of look gets approved again, after a before-and-after view on the canvas.
  - Sample text from the approved design that's still in the markup after binding is flagged as a forgotten
    binding.
- **A CI gate.** CI renders every story at each size and theme. It fails on:
  - script errors and missing files
  - broken layout
  - broken isolation rules ([4](004-isolation-instead-of-purity.md))
  - drift from a baseline

## Consequences

- "The design is the implementation" becomes something CI checks.
- Splitting an approved screen into components is safe, because the screen's story still has to match.
- Every approved change of look updates pictures in the repository. The tolerance has to absorb font rendering that
  differs between machines.
- A view that can no longer render on the canvas fails the build, so it either gets fixed or stops being a view.

# 1. The AI is the main author

- **Status:** accepted
- **Date:** 2026-11-29
- **From the directive version:** D1 and D2 in its [SPEC.md][spec], unchanged

## Context

Melzin started from designing in pen.dev through an AI, where nearly every change is a prompt and hand edits are
rare. A design tool made for people spends most of its effort on direct manipulation. A tool made for an AI needs
something else: plain files it can edit with ordinary tools, and ways to check its own work without a person
looking.

## Decision

The AI is the main author, maybe the only one. It works on plain files in the repository. People review and
explore on the canvas, which renders in a real browser, and steer the AI by prompting. There's no visual editor.

Whatever an author needs is a command that answers in text:
- rendering checks
- a picture of a story, for when the AI needs to look
- a story's elements as text
- what a person has selected on the canvas, for when they say "this"

## Consequences

- Many agents can work on many views at once, and git versions, diffs and merges every change.
- Pointing is the only direct manipulation. Selecting a story, or an element in it, lets a prompt refer to it.
- Command output is written for a model to act on. It names the story, the element, the cause and the fix.

[spec]: https://github.com/luizcarlos1405/melzin/blob/directives-final/SPEC.md

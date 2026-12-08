# 15. Melzin checks the isolation rules itself

- **Status:** accepted
- **Date:** 2026-12-08
- **Supersedes** what [4](004-isolation-instead-of-purity.md) says about how its rules are checked. The rules stay as
  they are.

## Context

Decision 4 expected existing tools to check most of its rules: ESLint's `no-restricted-imports`, eslint-plugin-svelte
and svelte-check, with a small plugin for what they miss ([#11][rules]). Building the checks showed that they don't fit:

- **`melzin check` has to run every rule without ESLint.** It's the gate in CI
  ([10](010-baselines-and-a-ci-gate.md)), in projects that don't lint too. Running ESLint inside it would add about 100
  packages to the 50 that Melzin installs, and the parser ESLint needs for TypeScript views doesn't run on TypeScript 7
  yet.
- **They miss what they were meant to find.** svelte-check takes a prop with no type for `any`. Svelte's compiler has no
  warning for a component written only in Svelte 4's syntax.
- **Their messages don't say what to write.** "Each block should have a key" names the problem, but the AI that reads it
  needs the fix ([1](001-the-ai-is-the-main-author.md)). One rule even asks for the opposite:
  `no-navigation-without-resolve` wants the app's addresses in the view, where decision 4 has links come in as props.
- **ESLint reads one file at a time,** so it can't tell that a function the view imports calls the network.

## Decision

The rules are Melzin's own, and the same code runs in two places:

- **`melzin check`** needs nothing else installed. It also follows what a view imports.
- **`melzin/eslint`** is a plugin for projects that lint, so their editor and their lint step show the findings too.

A rule has the same name, the same message and the same silencing comment in both, and the message says what to write
instead.

The rules belong to the analyzer ([11](011-svelte-only-for-now.md)). They're pure functions, which take a file's syntax
tree and return what breaks the rules in it ([12](012-functional-core-imperative-shell.md)). The rest is what ESLint's
users already know: the plugin, how rules are named, and the comments.

Existing tools keep their own work. svelte-check checks the types of views, stories and hosts, and eslint-plugin-svelte
checks what isn't about isolation.

## Consequences

- A project can keep its views isolated without ESLint.
- Rule 5 is checked in the file too, though decision 4 said it couldn't be: a view that reads the clock, uses randomness
  or formats in the machine's locale. So are styles that depend on what's around the view, from rule 6. Rule 4 still
  can't be, nor can what a package does inside, so the stories and the baselines have to catch those.
- Melzin has to maintain the rules, and follow Svelte's changes. The tests keep a component that breaks each rule and
  one that doesn't.
- The rules about plain JavaScript, such as the clock or the network, know no framework. Another framework's analyzer
  would bring its own for how it writes a component: its props, links, lists and styles.
- On views, the plugin leaves out two of eslint-plugin-svelte's rules: `no-navigation-without-resolve`, and
  `require-each-key`, which Melzin has its own version of.

[rules]: https://github.com/luizcarlos1405/melzin/issues/11

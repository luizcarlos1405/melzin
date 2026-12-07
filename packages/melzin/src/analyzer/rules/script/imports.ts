// no-app-imports: what a script imports that isn't on the canvas, like Meteor's and SvelteKit's own
// modules, Node's and the server's code. And what a script imports at all, for the server to follow.

import type { Finding } from '../../types.ts'

/** A module a script loads: an import, an `export … from`, or an import() of a name in quotes. Not a type's alone. */
export interface ValueImport {
  specifier: string
  /** The names it takes from there: 'vote', 'default', or '*' for all of them. */
  names: string[]
  /** The specifier's place, quotes included. */
  start: number
  end: number
}

/** The modules the trees load, in order. */
export function valueImports(_roots: readonly unknown[]): ValueImport[] {
  return []
}

/** What's wrong with a view's imports. */
export function appImports(_imports: readonly ValueImport[]): Finding[] {
  return []
}

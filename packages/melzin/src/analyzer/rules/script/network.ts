// no-network: a script's own calls, and those in the functions it imports. A module of the app often
// holds both calls and plain helpers, so what counts is the function imported, not the module. Only
// plain functions are followed, by name. An object's methods and a class's are left alone.

import type { Finding } from '../../types.ts'
import type { Node } from './tree.ts'

/** A call to the network: where, and what it's called by: `fetch()`. */
export interface NetworkCall {
  start: number
  end: number
  what: string
}

/** What a module exports under a name that can call the network: a function of its own, or another module's export. */
export type Exported = { calls: NetworkCall } | { uses: ImportedName[] } | ImportedName

/** A name of another module's. */
export interface ImportedName {
  specifier: string
  name: string
}

export interface ModuleExports {
  byName: Map<string, Exported>
  /** The modules it exports everything from: `export * from './vote.ts'`. */
  all: string[]
}

export function networkFindings(_roots: readonly unknown[], _declared: ReadonlySet<string>): Finding[] {
  return []
}

/** The functions a module exports, by name, with the network call each makes or the imported functions it calls. */
export function exportedFunctions(_program: Node): ModuleExports {
  return { byName: new Map(), all: [] }
}

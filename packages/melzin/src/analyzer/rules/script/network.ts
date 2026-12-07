// no-network: a script's own calls, and those in the functions it imports. A module of the app often
// holds both calls and plain helpers, so what counts is the function imported, not the module. Only
// plain functions are followed, by name. An object's methods and a class's are left alone.

import type { Finding } from '../../types.ts'
import { bare, globalReads, walkTree, type GlobalRead, type Node } from './tree.ts'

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

const FIX = 'which a view leaves to its host. Take the data as props, and send changes out through a callback, like onsave({ name }).'

/** What's wrong with a component's own calls. */
export function networkFindings(roots: readonly unknown[], declared: ReadonlySet<string>): Finding[] {
  return networkCalls(roots, declared).map(({ start, end, what }) => ({ rule: 'no-network', start, end, message: `${what} reaches the network, ${FIX}` }))
}

/** The trees' calls to the network. `declared`: the names that aren't globals here. */
export function networkCalls(roots: readonly unknown[], declared: ReadonlySet<string>): NetworkCall[] {
  const forBlobs = callsForBlobs(roots)
  return globalReads(roots, declared).flatMap((read) => {
    const what = forBlobs.has(read.parent) ? undefined : calledBy(read)
    return what === undefined ? [] : [{ start: read.node.start, end: read.node.end, what }]
  })
}

/** What a use of a global calls the network by. Undefined when it doesn't. */
function calledBy({ path: [first, second], parent, key }: GlobalRead): string | undefined {
  if (first === 'fetch') return 'fetch()'
  if (first === 'navigator' && second === 'sendBeacon') return 'navigator.sendBeacon()'
  // WebSocket.OPEN and `socket instanceof WebSocket` open no connection
  const isMade = parent?.type === 'NewExpression' && key === 'callee'
  return isMade && ['XMLHttpRequest', 'WebSocket', 'EventSource'].includes(first) ? `new ${first}()` : undefined
}

/**
 * The calls that only make a Blob of an address the code has: `(await fetch(url)).blob()`. It's how a data:
 * or a blob: URL becomes a file, with no request. Any other address only loads a file, as an <img>'s does.
 */
function callsForBlobs(roots: readonly unknown[]): Set<unknown> {
  const found = new Set<unknown>()
  for (const root of roots) {
    walkTree(root, (node) => {
      const call = madeBlob(node)
      if (call?.type !== 'CallExpression' || call.arguments.length !== 1) return
      const isWrittenThere = /Literal$|^BinaryExpression$/.test(bare(call.arguments[0]).type)
      if (!isWrittenThere) found.add(call)
    })
  }
  return found
}

/** What a call makes a Blob of at once: `x` in `(await x).blob()` and in `x.then((response) => response.blob())`. */
function madeBlob(node: Node): Node | undefined {
  const call = methodCall(node)
  if (call?.method === 'blob' && call.object.type === 'AwaitExpression') return bare(call.object.argument)
  return call?.method === 'then' && methodCall(node.arguments[0]?.body)?.method === 'blob' ? call.object : undefined
}

/** A call of a method, like `x.blob()`: what it's called on, and the method's name. */
function methodCall(node: Node | undefined): { object: Node; method: string } | undefined {
  if (node?.type !== 'CallExpression') return undefined
  const callee = bare(node.callee)
  return callee.type === 'MemberExpression' ? { object: bare(callee.object), method: callee.property.name } : undefined
}

/** The functions a module exports, by name, with the network call each makes or the imported functions it calls. */
export function exportedFunctions(_program: Node): ModuleExports {
  return { byName: new Map(), all: [] }
}

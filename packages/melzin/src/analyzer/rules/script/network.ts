// no-network: a script's own calls, and those in the functions it imports. A module of the app often
// holds both calls and plain helpers, so what counts is the function imported, not the module. Only
// plain functions are followed, by name. An object's methods and a class's are left alone.

import type { Finding } from '../../types.ts'
import { listed } from '../text.ts'
import { importedName, isType, nameOf, valuesIn, type ValueImport } from './imports.ts'
import { addBound, bare, declaredNames, globalReads, isFunction, isValue, walkTree, type GlobalRead, type Node } from './tree.ts'

/** A call to the network: where, and what it's called by: `fetch()`. */
export interface NetworkCall {
  start: number
  end: number
  what: string
}

/** What a module exports under a name: something of its own, with the call it makes or the imported names it uses, or another module's export. */
export type Exported = { calls: NetworkCall } | { uses: ImportedName[] } | ImportedName

/** A name of another module's. */
export interface ImportedName {
  specifier: string
  /** 'vote', 'default', or '*' for the whole module. */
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

/** What's wrong with a component's import of functions that call the network. `names`: theirs. `where`: the first one's call, like `fetch() at src/api.ts:2`. */
export function networkImport({ specifier, start, end }: ValueImport, names: readonly string[], where: string): Finding {
  const message = `${listed(names)}, from ${specifier}, ${names.length === 1 ? 'reaches' : 'reach'} the network (${where}), ${FIX}`
  return { rule: 'no-network', start, end, message }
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

/** What a module exports, with the network call each of its functions makes, or the imported names it uses. */
export function exportedFunctions(program: Node): ModuleExports {
  const { own, again, all } = exportsOf(program)
  const imports = importsOf(program)
  const functions = functionsOf(program)
  const declared = declaredNames([program])
  const byName = new Map<string, Exported>(again)
  for (const [name, local] of own) byName.set(name, imports.get(local) ?? reached(local, functions, imports, declared))
  return { byName, all }
}

/** What a module exports: its own, by the names it has for them, and what it exports again from another. */
function exportsOf(program: Node): { own: Map<string, string>; again: Map<string, ImportedName>; all: string[] } {
  const own = new Map<string, string>()
  const again = new Map<string, ImportedName>()
  const all: string[] = []
  for (const statement of program.body as Node[]) {
    if (isType(statement)) continue
    const specifier = statement.source?.value
    if (statement.type === 'ExportAllDeclaration') {
      if (statement.exported) again.set(nameOf(statement.exported), { specifier, name: '*' })
      else all.push(specifier)
    } else if (statement.type === 'ExportDefaultDeclaration') {
      const value = bare(statement.declaration)
      own.set('default', value.type === 'Identifier' ? value.name : (value.id?.name ?? 'default'))
    } else if (statement.type === 'ExportNamedDeclaration') {
      for (const name of namesOf(statement.declaration)) own.set(name, name)
      for (const each of valuesIn(statement.specifiers)) {
        if (specifier === undefined) own.set(nameOf(each.exported), nameOf(each.local))
        else again.set(nameOf(each.exported), { specifier, name: nameOf(each.local) })
      }
    }
  }
  return { own, again, all }
}

/** The names a declaration gives: `const a = 1, { b } = c`, `function d() {}`. */
function namesOf(declaration: Node | null): Set<string> {
  const names = new Set<string>()
  for (const each of declaration?.declarations ?? [declaration]) addBound(each?.id, names)
  return names
}

/** What a module imports, by the names it has for them. */
function importsOf(program: Node): Map<string, ImportedName> {
  const imports = new Map<string, ImportedName>()
  for (const statement of program.body as Node[]) {
    if (statement.type !== 'ImportDeclaration') continue
    for (const each of statement.specifiers) imports.set(each.local.name, { specifier: statement.source.value, name: importedName(each) })
  }
  return imports
}

/** A module's own functions, by name: 'default' for one it exports without any. */
function functionsOf(program: Node): Map<string, Node> {
  const functions = new Map<string, Node>()
  for (const statement of program.body as Node[]) {
    const declared = bare(statement.declaration ?? statement)
    if (isFunction(declared)) functions.set(declared.id?.name ?? 'default', declared)
    if (declared.type !== 'VariableDeclaration') continue
    for (const { id, init } of declared.declarations) if (init && isFunction(bare(init))) functions.set(id.name, bare(init))
  }
  return functions
}

/** What one of a module's names reaches, when it's a function: through the module's other functions that it uses, the first call they make, or else all the imported names they use. */
function reached(name: string, functions: ReadonlyMap<string, Node>, imports: ReadonlyMap<string, ImportedName>, declared: ReadonlySet<string>): Exported {
  const uses: ImportedName[] = []
  const names = new Set([name])
  for (const each of names) {
    const code = functions.get(each)
    if (code === undefined) continue
    const [call] = networkCalls([code], declared)
    if (call !== undefined) return { calls: call }
    for (const used of namesUsed(code)) {
      const from = imports.get(used)
      if (from === undefined) names.add(used)
      else uses.push(from)
    }
  }
  return { uses }
}

/** The names a function uses that aren't its own: `vote()`, `debounce(vote)`. */
function namesUsed(code: Node): Set<string> {
  const own = declaredNames([code])
  const names = new Set<string>()
  walkTree(code, (node, parent, key) => {
    if (node.type === 'Identifier' && isValue(parent, key) && !own.has(node.name)) names.add(node.name)
  })
  return names
}

// A view's code, for the rules: its trees, their nodes, the names they declare and where each is declared, its
// variables and its props' defaults.

import type { ReadView } from '../../svelte.ts'
import { addBound, bare, declaredNames, FUNCTIONS, isInside, walkTree, type Node } from '../script/tree.ts'

/** The types of the nodes that are components, rather than elements. */
export const COMPONENTS = ['Component', 'SvelteComponent', 'SvelteSelf']

/** The trees with a view's code: its scripts', and its markup's expressions. */
export function codeOf({ ast }: ReadView): unknown[] {
  return [ast.module?.content, ast.instance?.content, ast.fragment]
}

/** A node, with the node it's in, and that node's key it's under. */
export interface Found {
  node: Node
  parent: Node
  key: string
}

/** The nodes of some trees. */
export interface Nodes {
  /** Those of a type, in order. */
  all: (type: string) => Found[]
  /** One of them, with where it is. */
  at: (node: Node) => Found
}

export function nodesOf(roots: readonly unknown[]): Nodes {
  const byType = new Map<string, Found[]>()
  const byNode = new Map<Node, Found>()
  walkTree(roots, (node, parent, key) => {
    const found = { node, parent: parent!, key: key! }
    if (!byType.has(node.type)) byType.set(node.type, [])
    byType.get(node.type)!.push(found)
    byNode.set(node, found)
  })
  return { all: (type) => byType.get(type) ?? [], at: (node) => byNode.get(node)! }
}

/** What has names of its own. */
const SCOPES = [...FUNCTIONS, 'EachBlock', 'AwaitBlock', 'SnippetBlock', 'LetDirective', 'ConstTag']

/** Where a name is declared: the innermost function or block around it that declares it, like the {#each} of an item. Undefined for the view's own. */
export function scopesOf({ all }: Nodes): (name: Node) => Node | undefined {
  const scopes = SCOPES.flatMap(all)
    .map(({ node, parent }) => {
      // A let: gives its name to the element it's on, and an {@const} to what's around it: the {#if}'s branch, not its test or its {:else}
      const scope = node.type === 'LetDirective' || node.type === 'ConstTag' ? parent : node
      const { start, end }: Pick<Node, 'start' | 'end'> = scope.type === 'Fragment' ? { start: scope.nodes[0].start, end: scope.nodes.at(-1).end } : scope
      return { scope, start, end, names: namesIn([node]) }
    })
    .sort((a, b) => a.end - a.start - (b.end - b.start))
  return (name) => scopes.find((each) => each.names.has(name.name) && isInside(name, each))?.scope
}

/** Every name the trees declare, the markup's too: an {#each}'s item and index, an {#await}'s value, a snippet and its parameters, let:item. */
export function namesIn(roots: readonly unknown[]): Set<string> {
  const names = declaredNames(roots)
  walkTree(roots, (node) => {
    if (node.type === 'EachBlock') {
      addBound(node.context, names)
      if (typeof node.index === 'string') names.add(node.index)
    } else if (node.type === 'AwaitBlock') {
      addBound(node.value, names)
      addBound(node.error, names)
    } else if (node.type === 'SnippetBlock') {
      for (const each of [node.expression, ...node.parameters]) addBound(each, names)
    } else if (node.type === 'LetDirective') {
      if (node.expression) addBound(node.expression, names)
      else names.add(node.name)
    }
  })
  return names
}

/** The variables that a script's statements declare, exported or not. Not `export let`, which is a prop. */
export function variablesIn(body: readonly Node[]): Node[] {
  return body.flatMap((statement): Node[] => {
    const exported: Node | null | undefined = statement.declaration
    return exported?.kind === 'let' ? [] : ((exported ?? statement).declarations ?? [])
  })
}

/** `$state([])`, `$state.raw([])`, `$derived(…)`, `$props()`, `new SvelteSet()`. Not Svelte 4's `let`: the page follows it too, and no-svelte-4 asks for $state there. */
export function isState(init: Node | null): boolean {
  const callee: Node | undefined = init ? bare(init).callee : undefined
  return ['$state', '$derived', '$props', 'SvelteMap', 'SvelteSet'].includes(callee?.name ?? callee?.object?.name)
}

/** Whether something is in a prop's default: `let { now = new Date() } = $props()`, or `export let now = new Date()`. */
export function isInDefault({ takes }: ReadView, node: Pick<Node, 'start' | 'end'>): boolean {
  return [takes.call?.declarator.id, ...takes.props.map((each) => each.at)].some((each) => each && isInside(node, each))
}

// A view's code, for the rules: its trees, the names they declare, its variables and its props' defaults.

import type { ReadView } from '../../svelte.ts'
import { addBound, bare, declaredNames, isInside, walkTree, type Node } from '../script/tree.ts'

/** The trees with a view's code: its scripts', and its markup's expressions. */
export function codeOf({ ast }: ReadView): unknown[] {
  return [ast.module?.content, ast.instance?.content, ast.fragment]
}

/** Every name the trees declare, the markup's too: an {#each}'s item and index, an {#await}'s value, a snippet and its parameters, let:item. */
export function namesIn(roots: readonly unknown[]): Set<string> {
  const names = declaredNames(roots)
  for (const root of roots) {
    walkTree(root, (node) => {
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
  }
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
export function isInDefault({ read }: ReadView, node: Pick<Node, 'start' | 'end'>): boolean {
  return [read.call?.declarator.id, ...read.props.map((each) => each.at)].some((each) => each && isInside(node, each))
}

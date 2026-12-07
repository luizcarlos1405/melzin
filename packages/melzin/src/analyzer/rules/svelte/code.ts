// A view's code as the rules about plain JavaScript read it: its trees, and the names they declare.

import type { ReadView } from '../../svelte.ts'
import { addBound, declaredNames, walkTree } from '../script/tree.ts'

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

/** Whether something is in a prop's default: `let { now = new Date() } = $props()`, or `export let now = new Date()`. */
export function isInDefault({ read }: ReadView, { start, end }: { start: number; end: number }): boolean {
  return [read.call?.declarator.id, ...read.props.map((each) => each.at)].some((each) => each && each.start <= start && end <= each.end)
}

// link-props and each-key: the links and the lists in a view's markup.

import type { Finding } from '../../types.ts'
import { oneLine, type ReadView } from '../../svelte.ts'
import { bare, has, walkTree, type Node } from '../script/tree.ts'
import { short } from '../text.ts'
import { codeOf, isInDefault } from './code.ts'
import { changingLists } from './lists.ts'

// ---------------------------------------------------------------- link-props

/** An address that starts with a path of the app's, as it's written: href="/polls", href={`/polls/${id}`}, href: '/polls/' + id. Not //cdn.example, which is another site's. */
const APP_ADDRESS = /^["']?href["']?(=["']?|=\{\s*["'`]|:\s*["'`])\/(?!\/)/

/**
 * The links to the app's own pages written in the view, on <a>, <area> and components, and { href: '/polls' } in a list of them. Not in
 * a prop's default, which a host can change.
 */
export function appLinks(view: ReadView): Finding[] {
  const { source } = view.reading
  const found: Finding[] = []
  walkTree(codeOf(view), (node, parent) => {
    const { type, start, end } = node
    const isAttribute = type === 'Attribute' && (parent?.type === 'Component' || ['a', 'area'].includes(parent?.name))
    if (!isAttribute && type !== 'Property') return
    if (!APP_ADDRESS.test(source.slice(start, end)) || isInDefault(view, node)) return
    const what = isAttribute ? oneLine({ node, source }) : 'The href in this object'
    const fix = isAttribute ? 'Take the whole link as a prop, like href: string. In a list, give each item its own.' : 'Take the list of links as a prop, like links: { href: string; label: string }[].'
    found.push({ rule: 'link-props', start, end, message: `${what} is an address of the app, and only the host knows the app's pages. ${fix}` })
  })
  return found
}

// ---------------------------------------------------------------- each-key

/** The elements with a state of their own: the focus, what's typed or chosen, what's open, what's playing. */
const STATEFUL = ['a', 'button', 'input', 'textarea', 'select', 'details', 'audio', 'video', 'iframe']

/** {#each options as option}, without (option.id), over a list that can change, when its rows have a state that would stay behind. */
export function unkeyedLists(view: ReadView): Finding[] {
  const snippets = snippetsIn(view)
  return changingLists(view)
    .filter((each) => !each.key && usesItems(each) && hasState(each.body, snippets))
    .map((each) => ({ rule: 'each-key', start: each.start, end: each.context.end, message: keyMessage(each, view.reading.source) }))
}

/** Not {#each { length: 5 }, index}, which has none, nor {#each options as _, index}, which says it doesn't use them. */
function usesItems({ context }: Node): boolean {
  return context !== null && context.name !== '_'
}

function snippetsIn({ ast }: ReadView): Map<string, Node> {
  const snippets = new Map<string, Node>()
  walkTree(ast.fragment, (node) => {
    if (node.type === 'SnippetBlock') snippets.set(node.expression.name, node.body)
  })
  return snippets
}

/** Whether a row has a state that would stay behind when its item moves, there or in a snippet of the view that it renders. */
function hasState(row: Node, snippets: ReadonlyMap<string, Node>): boolean {
  let found = false
  const drawn = new Set([row]) // a snippet joins it when it's found, once: it can render itself
  for (const markup of drawn) {
    walkTree(markup, (node) => {
      if (node.type === 'EachBlock' && node.key) return false // its own key keeps each state with its item
      const snippet = node.type === 'RenderTag' ? snippets.get(bare(node.expression).callee.name) : undefined
      if (snippet) drawn.add(snippet)
      found ||= isStateful(node)
    })
  }
  return found
}

/** Whether a node has a state of its own. A component that's given nothing is the same in every row, like an icon. */
function isStateful(node: Node): boolean {
  if (node.type === 'Component') return has([node.attributes, node.fragment], (each) => each.type === 'Identifier')
  return node.type === 'RegularElement' && STATEFUL.includes(node.name)
}

function keyMessage({ expression, context, index }: Node, source: string): string {
  const [list, item] = [expression, context].map((node) => short(oneLine({ node, source })))
  return `This {#each} has no key, so when its list changes, one item's state, like the focus, can end up on another. Write {#each ${list} as ${item}${index ? `, ${index}` : ''} (…)}, with a key that stays with its item, like its id: not the index, and not a text that's edited in the row. No two keys can be the same, or Svelte throws. If there's nothing like that, give each item an id.`
}

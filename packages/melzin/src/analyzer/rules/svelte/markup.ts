// link-props and each-key: the links and the lists in a view's markup.

import type { Finding } from '../../types.ts'
import { keyName, oneLine, type ReadView } from '../../svelte.ts'
import { addBound, bare, has, walkTree, type Node } from '../script/tree.ts'
import { codeOf, isInDefault } from './code.ts'
import { changingLists } from './lists.ts'

// ---------------------------------------------------------------- link-props

/**
 * The links to the app's own pages written in the view: href="/polls" and href={`/polls/${id}`}, on <a>, <area> and components, and
 * { href: '/polls' } in a list of them. Not in a prop's default, which a host can change.
 */
export function appLinks(view: ReadView): Finding[] {
  const found: Finding[] = []
  walkTree(codeOf(view), (node, parent) => {
    const isAttribute = node.type === 'Attribute' && (parent?.type === 'Component' || ['a', 'area'].includes(parent?.name))
    if (!isAttribute && node.type !== 'Property') return
    if ((node.name ?? keyName(node.key)) !== 'href' || !isAppPath(node.value) || isInDefault(view, node)) return
    const what = isAttribute ? oneLine({ node, source: view.reading.source }) : 'The href in this object'
    const fix = isAttribute ? 'Take the whole link as a prop, like href: string. In a list, give each item its own.' : 'Take the list of links as a prop, like links: { href: string; label: string }[].'
    found.push({ rule: 'link-props', start: node.start, end: node.end, message: `${what} is an address of the app, and only the host knows the app's pages. ${fix}` })
  })
  return found
}

/** Whether every address a link can have is a path written in the view. A path beside one from outside is its default: site.href ? site.href : '/'. */
function isAppPath(value: true | Node | readonly Node[]): boolean {
  const [first] = [value].flat() as (true | Node | undefined)[]
  if (first === undefined || first === true) return false
  const addresses = first.type === 'Text' ? [first] : outcomes(first.type === 'ExpressionTag' ? first.expression : first)
  return addresses.length > 0 && addresses.every((each) => isPath(startOf(each)))
}

/** What an expression can come to, but for undefined and null: both sides of `open ? '/a' : '/b'`. */
function outcomes(expression: Node): Node[] {
  const node = bare(expression)
  if (node.type === 'ConditionalExpression') return [...outcomes(node.consequent), ...outcomes(node.alternate)]
  const isNothing = node.name === 'undefined' || (node.type === 'Literal' && node.value === null)
  return isNothing ? [] : [node]
}

/** The text an address starts with, where it's written there: /polls/ in "/polls/{id}", `/polls/${id}` and '/polls/' + id. */
function startOf(address: Node): unknown {
  switch (address.type) {
    case 'Text':
      return address.data
    case 'Literal':
      return address.value
    case 'TemplateLiteral':
      return address.quasis[0].value.cooked
    case 'BinaryExpression':
      return startOf(bare(address.left))
  }
}

/** From the site's root, like /polls. Not //cdn.example, which is another site's. */
function isPath(text: unknown): boolean {
  return typeof text === 'string' && /^\/(?!\/)/.test(text)
}

// ---------------------------------------------------------------- each-key

/** The elements with a state of their own: the focus, what's typed or chosen, what's open, what's playing. */
const STATEFUL = ['a', 'button', 'input', 'textarea', 'select', 'details', 'audio', 'video', 'iframe']

/** The longest list or item a message repeats. */
const LONGEST = 60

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

function keyMessage(each: Node, source: string): string {
  const problem = "This {#each} has no key, so when its list changes, one item's state, like the focus, can end up on another."
  const [list, item] = [each.expression, each.context].map((node: Node) => {
    const text = oneLine({ node, source })
    return text.length > LONGEST ? '…' : text
  })
  const keyedBy = (key: string) => `{#each ${list} as ${item}${each.index ? `, ${each.index}` : ''} (${key})}`
  const [name, id] = [nameInObject(each), idOf(each)]
  if (name !== undefined) return `${problem} Write ${keyedBy(name)}. If the row has a field that renames it, give each item an id instead: a row is made anew when its key changes, and loses the focus.`
  if (id !== undefined) return `${problem} Write ${keyedBy(id)}, if every item has an id of its own: Svelte throws when two keys are the same.`
  return `${problem} Write ${keyedBy('…')}, with a key that stays with its item: not the index, and not a text that's edited in the row. No two keys can be the same, or Svelte throws. If there's nothing like that, give each item an id.`
}

/** The item's name in the object that the list is made from, which no other has: `Object.keys(tags) as name`, `Object.entries(tags) as [name, count]`. */
function nameInObject({ expression, context }: Node): string | undefined {
  const callee: Node | undefined = bare(expression).callee
  if (callee?.object?.name !== 'Object') return undefined
  if (callee.property.name === 'keys') return context.name
  return callee.property.name === 'entries' ? context.elements?.[0]?.name : undefined
}

/** The item's id, where the view reads it. Not where a field changes it: the row would be made anew at each letter. */
function idOf({ context, body }: Node): string | undefined {
  const names = new Set<string>()
  addBound(context, names)
  if (names.has('id')) return 'id'
  if (context.type !== 'Identifier') return undefined
  const isId = (node: Node) => node.type === 'MemberExpression' && bare(node.object).name === context.name && node.property.name === 'id'
  const isEdited = has(body, (node) => node.type === 'BindDirective' && isId(bare(node.expression)))
  return has(body, isId) && !isEdited ? `${context.name}.id` : undefined
}

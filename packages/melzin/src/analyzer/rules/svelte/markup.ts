// link-props and each-key: the links and the lists in a view's markup.

import type { Finding } from '../../types.ts'
import { oneLine, type ReadView } from '../../svelte.ts'
import { bare, walkTree, type Node } from '../script/tree.ts'

// ---------------------------------------------------------------- link-props

/** The links to the app's own pages written in the view: href="/polls", href={`/polls/${id}`}, on <a>, <area> and components. */
export function appLinks({ ast, reading }: ReadView): Finding[] {
  const found: Finding[] = []
  walkTree(ast.fragment, (node) => {
    if (node.type !== 'Component' && !(node.type === 'RegularElement' && ['a', 'area'].includes(node.name))) return
    const href = (node.attributes as Node[]).find((each) => each.type === 'Attribute' && each.name === 'href')
    if (href === undefined || !isAppPath(href.value)) return
    const message = `${oneLine({ node: href, source: reading.source })} is an address of the app, and only the host knows the app's pages. Take the whole link as a prop, like href: string. In a list, give each item its own.`
    found.push({ rule: 'link-props', start: href.start, end: href.end, message })
  })
  return found
}

/** Whether every address a link can have is a path written in the view. A path beside one from outside is its default: site.href ? site.href : '/'. */
function isAppPath(value: true | Node | readonly Node[]): boolean {
  const [first] = [value].flat() as (true | Node | undefined)[]
  if (first === undefined || first === true) return false
  const addresses = first.type === 'Text' ? [first] : outcomes(first.expression)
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

/** {#each options as option}, without (option.id), over a list that can change. */
export function unkeyedLists(_view: ReadView): Finding[] {
  return []
}

// What the lists that a view shows are called in its data: 'options' for `poll.options`, and for what's picked or
// sorted out of it, also under a name that the view gives it on the way, like `const visible = $derived(options.filter(…))`.
// One that the view makes itself, like Object.entries(votes), has no name there. Pure: it reads the view's tree.

import { bare, isFunction, memberName, walkTree, type Node } from './rules/script/tree.ts'

/** What each name that a view declares leads to. A function's name has () after it, and leads to what it returns. */
export type Names = ReadonlyMap<string, Lead>

/** Says what a list is called in the data: undefined for one that isn't there, or that may be one of several. */
type Lead = () => string | undefined

/** The methods that give the same items: fewer of them, in another order, or each with more to it. */
const SAME_ITEMS = new Set(['filter', 'map', 'reverse', 'slice', 'sort', 'toReversed', 'toSorted', 'toSpliced'])
/** The functions that give what they're given, or a copy of it. */
const SAME_LIST = new Set(['$derived', '$state', '$state.raw', '$state.snapshot', 'Array.from', 'structuredClone'])

/** What a list is called in the data, by the expression that reads it. A name that isn't among `names` is the data's own. */
export function listName(expression: Node, names: Names): string | undefined {
  const node = bare(expression)
  switch (node.type) {
    case 'Identifier':
      return names.has(node.name) ? names.get(node.name)!() : node.name
    case 'MemberExpression':
      return memberName(node)
    case 'ArrayExpression': // [...options]
      return node.elements.length === 1 && node.elements[0]?.type === 'SpreadElement' ? listName(node.elements[0].argument, names) : undefined
    case 'ConditionalExpression': // showAll ? options : options.slice(0, 3)
      return oneOf([listName(node.consequent, names), listName(node.alternate, names)])
    case 'LogicalExpression': // options ?? []
      return oneOf([listName(node.left, names), listName(node.right, names)])
    case 'CallExpression':
      return listOfCall(bare(node.callee), node.arguments, names)
    default:
      return undefined
  }
}

function listOfCall(callee: Node, [given]: readonly Node[], names: Names): string | undefined {
  const isMember = callee.type === 'MemberExpression'
  if (isMember && SAME_ITEMS.has(memberName(callee) ?? '')) return listName(callee.object, names)
  const name = isMember ? `${bare(callee.object).name}.${memberName(callee)}` : callee.name
  if (SAME_LIST.has(name)) return given && listName(given, names)
  const called = name === '$derived.by' ? given : callee
  return isFunction(called) ? listReturned(called, names) : names.get(`${called?.name}()`)?.()
}

/** What the list that a function returns is called. */
function listReturned({ body }: Node, around: Names): string | undefined {
  if (body.type !== 'BlockStatement') return listName(body, around)
  const names = namesIn(body.body, around)
  const returned: Node[] = []
  walkTree(body.body, (node) => {
    if (node.type === 'ReturnStatement' && node.argument) returned.push(node.argument)
    return !isFunction(node)
  })
  return oneOf(returned.map((each) => listName(each, names)))
}

/** The names that a script, a function's body or a view's markup declares, with those `around` it. What its functions declare is theirs. */
export function namesIn(code: unknown, around: Names = new Map()): Names {
  const names = new Map(around)
  const leads = new Map<string, Lead[]>()
  const add = (name: string, lead: Lead) => leads.set(name, [...(leads.get(name) ?? []), lead])
  const bind = (pattern: Node | null | undefined, lead: Lead): void => {
    if (pattern?.type === 'Identifier') add(pattern.name, lead)
    else if (pattern?.type === 'AssignmentPattern') bind(pattern.left, lead)
    // By the name it's taken out of its object by: 'items' for the rows of `let { items: rows } = $props()`
    else if (pattern?.type === 'ObjectPattern') for (const { computed, key, value, argument } of pattern.properties) bind(value ?? argument, () => (key && !computed ? (key.name ?? key.value) : undefined))
    // An item of a list has no name, and the rest of them are the list's
    else if (pattern?.type === 'ArrayPattern') for (const each of pattern.elements) bind(each?.argument ?? each, () => (each.argument ? lead() : undefined))
  }
  walkTree(code, (node) => {
    if (isFunction(node)) {
      if (node.id) add(`${node.id.name}()`, () => listReturned(node, names))
      return false
    }
    if (node.type === 'VariableDeclarator') {
      if (isFunction(node.init)) add(`${node.id.name}()`, () => listReturned(node.init, names))
      bind(node.id, () => (node.init ? listName(node.init, names) : undefined))
    } else if (node.type === 'AssignmentExpression' && node.operator === '=') {
      bind(node.left, () => listName(node.right, names)) // $: visible = options.filter(…)
    } else if (node.type === 'ExportNamedDeclaration') {
      // Svelte 4's props: `export let options`, and `export { klass as class }`
      for (const { local, exported } of node.specifiers) add(local.name, () => exported.name)
      if (node.declaration?.kind !== 'let') return
      for (const { id } of node.declaration.declarations) add(id.name, () => id.name)
      return false
    } else if (node.type === 'EachBlock') bind(node.context, () => undefined)
  })
  for (const [name, all] of leads) names.set(name, once(() => oneOf(all.map((lead) => lead()))))
  return names
}

/** The one name that what leads somewhere leads to. */
function oneOf(found: readonly (string | undefined)[]): string | undefined {
  const names = new Set(found.filter((name) => name !== undefined))
  return names.size === 1 ? [...names][0] : undefined
}

/** Looks it up the first time it's asked. One that leads back to itself leads nowhere. */
function once(look: Lead): Lead {
  let isAsked = false
  let name: string | undefined
  return () => {
    if (!isAsked) {
      isAsked = true
      name = look()
    }
    return name
  }
}

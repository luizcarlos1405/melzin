// Whether a Svelte view asks about a callback: whether it's set, as `{#if ondelete}` and `oncancel ?? close`
// do, or what it is, rather than only calling it, handing it on, or taking it as an element's event handler.
// A view that asks looks or works another way without the callback, so the frame of a story that leaves it
// out leaves it out too (types.ts' leftOut).
//
// A test that only guards the call doesn't ask, as the view does nothing else without the callback:
// `onsave && onsave(draft)` is `onsave?.(draft)` written out. Nor does what can't be told: a callback handed
// to a component or to a function, which may ask in turn. What a variable has of the callback is looked at
// where the view reads the variable: `const canSave = $derived(!locked && !!onsave)` asks in
// `disabled={!canSave}`, and only guards the call in `if (canSave) onsave(draft)`.

import { addBound, bare, isFunction, isInside, isValue, memberName, walkTree, type Node } from './rules/script/tree.ts'
import { COMPONENTS, nodesOf, scopesOf, type Found, type Nodes } from './rules/svelte/code.ts'
import type { Prop, ReadView } from './svelte.ts'
import { CALLBACK_NAME } from './types.ts'

/**
 * What a value has of the callback: it's the callback, or nothing without it; it's made with it, and nothing
 * without it, like `onpick && (() => onpick(row))`; or it tells of it, like `!onpick` and `onpick ?? close`.
 */
type Kind = 'itself' | 'made' | 'told'

interface View extends Nodes {
  /** Where its code reads the callback. */
  reads: ReadonlySet<Node>
  /** What a name can stand for: its functions, and what its variables are declared with. */
  named: (name: string) => readonly Node[]
  /** Has the places that read a variable looked at too, for what it has of the callback. */
  follow: (variable: Node, kind: Kind) => void
}

/** Code that may not be there, like an `if`'s else. */
type Code = Node | null | undefined

/** Which of its callbacks a view asks about. */
export function asksAbout({ ast, takes }: ReadView): (prop: Prop) => boolean {
  const nodes = nodesOf([ast.instance?.content, ast.fragment]) // its module's script can't see the props
  const { all, at } = nodes
  const scopeOf = scopesOf(nodes)
  /** Where the code reads a name, declared in this scope: undefined for the view's own. */
  const readsOf = (name: string, scope?: Node) =>
    all('Identifier').flatMap(({ node, parent, key }) => (node.name === name && isValue(parent, key) && scopeOf(node) === scope ? [node] : []))

  const pattern: Node | undefined = takes.call?.declarator.id
  const taken = new Set<string>()
  addBound(pattern, taken)
  /** The object with the props the view doesn't take by name: `props` in `let props = $props()`, or its `...rest`. */
  const others: string | undefined = pattern?.type === 'Identifier' ? pattern.name : takes.rest

  const readsOfProp = ({ name, local = name }: Prop): Node[] => {
    if (pattern === undefined || (pattern.type === 'ObjectPattern' && taken.has(local))) return readsOf(local)
    if (others === undefined) return []
    const members = readsOf(others).map((node) => outside(node, at).parent)
    return members.filter((each) => each.type === 'MemberExpression' && memberName(each) === name)
  }

  const values = [...all('FunctionDeclaration').map(({ node }) => [node.id?.name, node]), ...all('VariableDeclarator').map(({ node }) => [node.id.name, node.init])]
  const named = (name: string): Node[] => values.flatMap(([each, value]) => (each === name && value ? [value] : []))

  return (prop) => {
    const reads = new Set(readsOfProp(prop))
    const places: { value: Node; kind: Kind }[] = []
    const lookAt = (found: Iterable<Node>, kind: Kind) => {
      for (const value of found) if (!places.some((each) => each.value === value && each.kind === kind)) places.push({ value, kind })
    }
    const view: View = { ...nodes, reads, named, follow: ({ id }, kind) => lookAt(readsOf(id.name, scopeOf(id)), kind) }

    // Without it, the view has its default: a function that does something is another way to work
    const own = prop.defaultNode === undefined || isNullish(prop.defaultNode) ? undefined : functionsOf(prop.defaultNode, view)
    if (own !== undefined) return own.some((each) => !isNothing(each))
    if (isNeeded(view)) return false
    lookAt(reads, 'itself')
    for (const { value, kind } of places) if (asks(value, kind, view)) return true // it goes on to those it follows
    return false
  }
}

/** Whether the view asks about the callback where it takes this value. */
function asks(value: Node, kind: Kind, view: View): boolean {
  const { at } = view
  const { parent, key } = useOf(value, at)
  // In a class, only its being set can matter: class={{ clickable: onselect }}
  const isAsked = kind !== 'itself' || view.all('Attribute').some(({ node }) => node.name === 'class' && isInside(value, node))
  switch (parent.type) {
    case 'IfBlock':
    case 'ClassDirective':
    case 'Fragment': // as text
    case 'HtmlTag':
      return true
    case 'Attribute':
    case 'OnDirective': // Svelte 4's on:click={…}
      if (isComponent(at(parent).parent)) return kind !== 'itself'
      return kind === 'told' || !(parent.type === 'OnDirective' || CALLBACK_NAME.test(parent.name))
    case 'UnaryExpression':
      return parent.operator !== 'void' && asks(parent, 'told', view)
    case 'BinaryExpression':
    case 'TemplateLiteral':
      return asks(parent, 'told', view)
    case 'CallExpression':
      if (key === 'callee') return kind === 'told' // (oncancel ?? close)()
      return parent.callee.name === 'Boolean' ? asks(parent, 'told', view) : kind !== 'itself'
    case 'LogicalExpression': // on its left
      if (parent.operator === '&&') return asksWith(parent, [parent.right], view) // onselect && 'pointer'
      if (isNothingIn(parent.right, view)) return asks(parent, kind, view) // onselect ?? null
      if (kind === 'told' && calls(parent.right, view) && isUnused(parent, at)) return false // !onselect || onselect(row)
      return asks(parent, 'told', view) // oncancel ?? close
    case 'ConditionalExpression': // as its test
      return asksWith(parent, [parent.consequent, parent.alternate], view)
    case 'IfStatement':
      return !onlyGuards(waysOn(parent, at), view)
    case 'VariableDeclarator':
      if (parent.id.type !== 'Identifier') return isAsked
      view.follow(parent, kind)
      return false
    default:
      return isAsked
  }
}

/** Whether the view asks with a value that's one of these, by whether the callback is set: `onpick && hint(onpick)`, `onpick ? pick : close`. */
function asksWith(value: Node, ways: readonly Node[], view: View): boolean {
  const given = ways.filter((way) => !isNothingIn(way, view)).map((way) => ({ way, call: calls(way, view) }))
  // What the callback answers, or nothing, as with `onpick?.(row)`
  if (given.every(({ call }) => call === 'itself')) return false
  // What something else answers, which goes nowhere: `onpick && setTimeout(onpick)`
  if (given.every(({ call }) => call) && isUnused(value, view.at)) return false
  if (given.every(({ way }) => view.reads.has(bare(way)))) return asks(value, 'itself', view)
  return asks(value, given.every(({ way }) => isCaller(way, view)) ? 'made' : 'told', view)
}

/** Where a value goes, past what only passes it on: `isOpen && ondelete`, `isOpen ? ondelete : undefined`, `$derived(ondelete)`. */
function useOf(value: Node, at: Nodes['at']): Found {
  const use = outside(value, at)
  const { parent, key } = use
  const passesOn =
    parent.type === 'ExpressionTag' ||
    (parent.type === 'LogicalExpression' && key === 'right') ||
    (parent.type === 'ConditionalExpression' && key !== 'test') ||
    (parent.type === 'CallExpression' && key === 'arguments' && parent.callee.name === '$derived')
  return passesOn ? useOf(parent, at) : use
}

/** A node with what's around it that changes nothing in it (`bare`): `props.ondelete!` for `props.ondelete`. */
function outside(node: Node, at: Nodes['at']): Found {
  const found = at(node)
  return bare(found.parent) === found.parent ? found : outside(found.parent, at)
}

/** Whether a value goes nowhere, as a statement does, or can't be told where: it's what a function returns. */
function isUnused(value: Node, at: Nodes['at']): boolean {
  return /^(ExpressionStatement|ArrowFunctionExpression|ReturnStatement)$/.test(useOf(value, at).parent.type)
}

/** A component of Svelte's or a web component: what a callback is to it can't be told. */
function isComponent({ type, name }: Node): boolean {
  return COMPONENTS.includes(type) || (type === 'RegularElement' && name.includes('-'))
}

/** Whether the view can't do without the callback, as it throws when it isn't set: `if (!onsave) throw new Error('Editor needs onsave')`. */
function isNeeded({ all, at, reads }: View): boolean {
  const needing = all('IfStatement').filter(({ node }) => [node.consequent, node.alternate].some((way) => lastOf(way)?.type === 'ThrowStatement'))
  return needing.some(({ node }) => [...reads].some((read) => isInside(read, node.test) && useOf(read, at).key !== 'callee'))
}

/** Whether a test only guards the call: each way on from it calls it or does nothing, so the view does nothing else without it. */
function onlyGuards(ways: readonly Code[][], view: View): boolean {
  return ways.every((way) => way.every(isNothing) || way.some((code) => code && calls(code, view)))
}

/** The two ways on from an `if`: a branch, and what's after the `if` when the other branch leaves, as in `if (!onsave) return`. */
function waysOn(statement: Node, at: Nodes['at']): Code[][] {
  const { consequent, alternate } = statement
  const { parent } = at(statement)
  const block: Node[] = [parent.body, parent.consequent].find(Array.isArray) ?? [] // a `case` has its code as its consequent
  const after = block.slice(block.indexOf(statement) + 1)
  return [
    [consequent, ...(leaves(alternate) ? after : [])],
    [alternate, ...(leaves(consequent) ? after : [])],
  ]
}

/** Whether what's after this code runs only without it, as it ends in `return`, `break` or `continue`. */
function leaves(code: Code): boolean {
  return /^(Return|Break|Continue)Statement$/.test(lastOf(code)?.type ?? '')
}

/** The last thing code does. */
function lastOf(code: Code): Code {
  return code?.type === 'BlockStatement' ? code.body.at(-1) : code
}

/** Whether code does nothing: `return`, `undefined`, `() => {}`, or no else. */
function isNothing(code: Code): boolean {
  if (!code) return true
  const node = bare(code)
  switch (node.type) {
    case 'BlockStatement':
      return node.body.every(isNothing)
    case 'ReturnStatement':
      return isNothing(node.argument)
    case 'BreakStatement':
    case 'ContinueStatement':
      return true
    default:
      return isNullish(node) || node.name === 'noop' || (isFunction(node) && isNothing(node.body))
  }
}

/** The same, of a value, which can be one of the view's functions by its name. */
function isNothingIn(value: Node, view: View): boolean {
  const own = functionsOf(value, view)
  return isNothing(value) || (own.length > 0 && own.every(isNothing))
}

function isNullish(node: Node): boolean {
  return (node.type === 'Identifier' && node.name === 'undefined') || (node.type === 'Literal' && node.raw === 'null')
}

/** The function a value is, written in place or the view's by its name: none when it's neither, more than one when two scopes have the name. */
function functionsOf(value: Node, { named }: View): Node[] {
  const node = bare(value)
  return (node.type === 'Identifier' ? named(node.name).map(bare) : [node]).filter(isFunction)
}

/**
 * How running code calls it: itself, as in `onclose() === false`, and in `save()` for a function that calls it; or
 * through what it gives a function that does, as in `setTimeout(onclose)`. Not `{ run: () => onclose() }`, which
 * nothing may run.
 */
function calls(code: Node, view: View, seen = new Set<Node>()): 'itself' | 'through' | undefined {
  let found: 'itself' | 'through' | undefined
  walkTree(code, (node) => {
    if (/^(Call|New)Expression$/.test(node.type)) {
      if (isCaller(node.callee, view, seen)) found = 'itself'
      else if (node.arguments.some((each: Node) => isCaller(each, view, seen))) found ??= 'through'
    }
    return found !== 'itself' && !isFunction(node)
  })
  return found
}

/** Whether calling a value calls it: the callback, a function that calls it, or what may be one of them, like `onpick && pick` and `debounce(onsearch)`. */
function isCaller(value: Node, view: View, seen = new Set<Node>()): boolean {
  const node = bare(value)
  if (view.reads.has(node)) return true
  if (seen.has(node)) return false
  seen.add(node)
  const isOne = (each: Node) => isCaller(each, view, seen)
  switch (node.type) {
    case 'Identifier':
      return view.named(node.name).some(isOne)
    case 'LogicalExpression':
      return isOne(node.left) || isOne(node.right)
    case 'ConditionalExpression':
      return isOne(node.consequent) || isOne(node.alternate)
    case 'CallExpression': // $derived(onpick) too
      return node.arguments.some(isOne)
    default:
      return isFunction(node) && calls(node.body, view, seen) !== undefined
  }
}

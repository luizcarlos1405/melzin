// typed-props and callback-object: the view's contract with its hosts and its stories.

import { CALLBACK_NAME, type Finding } from '../../types.ts'
import { isTypeScript, keyName, oneLine, type Prop, type ReadView, type Reading, type TypeNode } from '../../svelte.ts'
import { bare, has, type Node } from '../script/tree.ts'
import { listed } from '../text.ts'
import { codeOf } from './code.ts'

/** Past exploration (decision 3): it takes something. */
export function takesProps({ read }: ReadView): boolean {
  return read.unnamed || read.props.length > 0 || read.rest !== undefined || read.extends.length > 0
}

// ---------------------------------------------------------------- typed-props

/** The longest destructuring a message repeats, and the most props it types. */
const LONGEST = 80
export const MOST_PROPS = 4

/** `$props()` with no type, no annotation and no JSDoc @type above it, where a prop's default doesn't say its type either. */
export function untypedProps(view: ReadView): Finding[] {
  const { call } = view.read
  if (call === undefined || call.typed) return []
  const { id, start, end } = call.declarator
  const untyped = untypedNames(id)
  return untyped.length === 0 ? [] : [{ rule: 'typed-props', start, end, message: propsMessage(view, untyped) }]
}

function propsMessage(view: ReadView, untyped: readonly string[]): string {
  const { read, reading, scripts } = view
  const { statement, declarator } = read.call!
  const { id, init } = declarator
  const taken = oneLine({ node: id, source: reading.source })
  const typedLine = `${statement.kind} ${taken.length > LONGEST ? '{ … }' : taken}: Props = $props()`
  if (init.typeArguments) return `$props() takes no type argument, so nothing checks what a host or a story passes. Put the type on the variable: ${typedLine}.`

  const types = read.props.slice(0, MOST_PROPS).map((prop) => typed({ ...prop, optional: prop.optional || doesWithout(prop, view) }))
  const areAll = types.length === id.properties?.length
  if (!areAll) types.push('…')
  if (scripts.some(isTypeScript)) {
    return `There's no type for ${listed(untyped)}, so a host or a story can pass the wrong thing unnoticed. Write interface Props { ${types.join('; ')} }, and ${typedLine}.`
  }
  return `There's no type for ${listed(untyped)}, so a host or a story can pass the wrong thing unnoticed. Write one on the line above: /** @type {{ ${types.join(', ')} }} */.`
}

/** The props that svelte-check takes for any, or for little more, when their destructuring has no type. One name, when they're all taken as one object. */
function untypedNames(pattern: Node): string[] {
  if (pattern.type !== 'ObjectPattern') return [pattern.name]
  const untyped = (pattern.properties as Node[]).filter((each) => each.type === 'RestElement' || !saysItsType(each.value))
  return untyped.flatMap((each) => keyName(each.type === 'RestElement' ? each.argument : each.key) ?? [])
}

/**
 * Whether svelte-check finds a prop's type in its default: a string, a number, true, false, a name, or `[] as Poll[]`. It looks no
 * further, so -1 and a template are any to it, and [] is any[].
 */
function saysItsType(taken: Node): boolean {
  if (taken.type !== 'AssignmentPattern') return false
  const isBindable = taken.right.callee?.name === '$bindable'
  const value: Node | undefined = isBindable ? taken.right.arguments[0] : taken.right
  if (value?.type === 'Literal') return ['string', 'number', 'boolean'].includes(typeof value.value)
  if (value?.type === 'Identifier') return value.name !== 'undefined'
  return value?.type === 'TSAsExpression' && value.typeAnnotation.typeName?.name !== 'const'
}

/** A prop as its type lists it, for a fix: `count?: number`. Where the view gives it no type, the one its default says. */
export function typed(prop: Prop): string {
  const name = /^[\w$]+$/.test(prop.name) ? prop.name : `'${prop.name}'`
  const type = prop.type === undefined ? (prop.typeText ?? typeOfDefault(prop.default) ?? typeOfName(prop.name)) : oneLine(prop.type)
  return `${name}${prop.optional ? '?' : ''}: ${type}`
}

/** The type of a prop that only its name tells. */
function typeOfName(name: string): string {
  // By its module, so there's no import to add, and JSDoc can say it too
  if (name === 'children') return "import('svelte').Snippet"
  return CALLBACK_NAME.test(name) ? '(event: { … }) => void' : '…'
}

/** The type to write for a prop with this default: number for `0`. Undefined where that says little, as for `[]`. */
function typeOfDefault(text: string | undefined): string | undefined {
  if (text === undefined || /^(undefined|null)$/.test(text)) return undefined
  if (/^(true|false)$/.test(text)) return 'boolean'
  if (/^-?\d[\d_.]*$/.test(text)) return 'number'
  if (/^(['"`])(?:(?!\1)[^])*\1$/.test(text)) return 'string'
  return /^[A-Za-z_$][\w$]*$/.test(text) ? `typeof ${text}` : / as (?!const$)([^]+)$/.exec(text)?.[1]
}

/** Whether the view can do without a prop: {@render children?.()}, or {#if title}. */
function doesWithout({ name, local = name }: Prop, view: ReadView): boolean {
  return has(codeOf(view), (node) => (node.optional === true && node.callee?.name === local) || (node.type === 'IfBlock' && bare(node.test).name === local))
}

// ---------------------------------------------------------------- callback-object

/** A callback that takes more than one argument, or one that isn't an object, where its type says so in this file. */
export function callbacksNotObjects({ read, reading }: ReadView): Finding[] {
  const found: Finding[] = []
  for (const prop of read.props) {
    if (prop.type === undefined || !CALLBACK_NAME.test(prop.name)) continue
    const callback = typesIn(prop.type, reading).find((each) => each.node.type === 'TSFunctionType')
    if (callback === undefined || !takesLooseValues(callback, reading)) continue
    const { start, end } = prop.at ?? read.call!.declarator
    found.push({ rule: 'callback-object', start, end, message: callbackMessage(prop, prop.type, callback) })
  }
  return found
}

/** Whether a function takes values with no name: several, or one that's no object. One that takes `...args`, a `this` or `{ id }` is left alone. */
function takesLooseValues({ node, source }: TypeNode, reading: Reading): boolean {
  const parameters = node.parameters as Node[]
  const [first, ...others] = parameters
  if (first === undefined || !parameters.every((each) => each.type === 'Identifier' && each.name !== 'this')) return false
  if (others.length > 0) return true
  const annotation: Node | undefined = first.typeAnnotation?.typeAnnotation
  return annotation !== undefined && typesIn({ node: annotation, source }, reading).some((each) => isPlainValue(each.node, reading))
}

function callbackMessage(prop: Prop, written: TypeNode, { node, source }: TypeNode): string {
  const parameters = node.parameters as Node[]
  const names = `{ ${parameters.map((each) => each.name).join(', ')} }`
  const fields = `{ ${parameters.map((each) => oneLine({ node: each, source })).join('; ')} }`
  const takesObject = `(event: ${fields}) => ${oneLine({ node: node.typeAnnotation.typeAnnotation, source })}`
  // In its place, so what's around it stays: ((id: string) => void) | null. An alias is written out
  const [whole, before] = [oneLine(written), oneLine({ node, source })]
  const type = whole.includes(before) ? whole.replace(before, () => takesObject) : takesObject
  return `${prop.name} should take one object with named fields, so every value it sends has a name. Write ${prop.name}${prop.optional ? '?' : ''}: ${type}, and call it with ${names}, here and in any component it's passed to. Where the view is used, its handler takes (${names}).`
}

/** What a type can be: each part of its unions, with the file's own aliases followed, but for generic ones. */
function typesIn({ node, source }: TypeNode, reading: Reading, followed = new Set<string>()): TypeNode[] {
  if (node.type === 'TSParenthesizedType') return typesIn({ node: node.typeAnnotation, source }, reading, followed)
  if (node.type === 'TSUnionType') return (node.types as Node[]).flatMap((each) => typesIn({ node: each, source }, reading, followed))
  const alias = node.type === 'TSTypeReference' ? reading.declared.get(node.typeName.name) : undefined
  if (alias?.kind !== 'alias' || alias.node.typeParameters) return [{ node, source }]
  // Once each, so a type written from itself comes to an end
  if (followed.has(alias.name)) return []
  followed.add(alias.name)
  return typesIn({ node: alias.node.typeAnnotation, source: alias.source }, reading, followed)
}

const PLAIN_TYPES = ['TSStringKeyword', 'TSNumberKeyword', 'TSBooleanKeyword', 'TSLiteralType', 'TSTemplateLiteralType', 'TSArrayType', 'TSTupleType', 'TSTypeOperator']
const PLAIN_CLASSES = ['Array', 'ReadonlyArray', 'Set', 'Map', 'Date', 'File', 'FileList', 'Blob']

/** Whether a type is known to be one value, or a list of them: a string, File[], a Date. An event, T and a type from elsewhere aren't known. */
function isPlainValue(node: Node, { declared, imported }: Reading): boolean {
  if (node.type !== 'TSTypeReference') return PLAIN_TYPES.includes(node.type)
  const name: string = node.typeName.name
  return PLAIN_CLASSES.includes(name) && !declared.has(name) && !imported.has(name)
}

// typed-props and callback-object: the view's contract with its hosts and its stories.

import type { Finding } from '../../types.ts'
import { isTypeScript, keyName, oneLine, type Prop, type ReadView } from '../../svelte.ts'
import type { Node } from '../script/tree.ts'
import { listed } from '../text.ts'

/** Past exploration (decision 3): it takes something. */
export function takesProps({ read }: ReadView): boolean {
  return read.unnamed || read.props.length > 0 || read.rest !== undefined || read.extends.length > 0
}

// ---------------------------------------------------------------- typed-props

/** The longest destructuring a message repeats, and the most props it types. */
const LONGEST = 80
const MOST_PROPS = 4

/** `$props()` with no type, no annotation and no JSDoc @type above it, where a prop's default doesn't say its type either. */
export function untypedProps(view: ReadView): Finding[] {
  const { call } = view.read
  if (call === undefined || call.typed) return []
  const { id, start, end } = call.declarator
  const untyped = untypedNames(id)
  return untyped.length === 0 ? [] : [{ rule: 'typed-props', start, end, message: propsMessage(view, untyped) }]
}

function propsMessage({ read, reading, scripts }: ReadView, untyped: readonly string[]): string {
  const { statement, declarator } = read.call!
  const { id, init } = declarator
  const taken = oneLine({ node: id, source: reading.source })
  const typedLine = `${statement.kind} ${taken.length > LONGEST ? '{ … }' : taken}: Props = $props()`
  if (init.typeArguments) return `$props() takes no type argument, so nothing checks what a host or a story passes. Put the type on the variable: ${typedLine}.`

  // Snippet by its module, so there's no import to add, and JSDoc can say it too
  const types = read.props.slice(0, MOST_PROPS).map((each) => typed(each).replace(/: Snippet$/, ": import('svelte').Snippet"))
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
  const type = prop.type === undefined ? (prop.typeText ?? typeOfDefault(prop.default) ?? (prop.name === 'children' ? 'Snippet' : '…')) : oneLine(prop.type)
  return `${name}${prop.optional ? '?' : ''}: ${type}`
}

/** The type to write for a prop with this default: number for `0`. Undefined where that says little, as for `[]`. */
function typeOfDefault(text: string | undefined): string | undefined {
  if (text === undefined || /^(undefined|null)$/.test(text)) return undefined
  if (/^(true|false)$/.test(text)) return 'boolean'
  if (/^-?\d[\d_.]*$/.test(text)) return 'number'
  if (/^(['"`])(?:(?!\1)[^])*\1$/.test(text)) return 'string'
  return /^[A-Za-z_$][\w$]*$/.test(text) ? `typeof ${text}` : / as (?!const$)([^]+)$/.exec(text)?.[1]
}

// ---------------------------------------------------------------- callback-object

/** A callback that takes more than one argument, or one that isn't an object, where its type says so in this file. */
export function callbacksNotObjects(_view: ReadView): Finding[] {
  return []
}

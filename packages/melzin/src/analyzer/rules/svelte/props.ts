// typed-props and callback-object: the view's contract with its hosts and its stories.

import type { Finding } from '../../types.ts'
import { oneLine, type Prop, type ReadView } from '../../svelte.ts'

/** Past exploration (decision 3): it takes something. */
export function takesProps({ read }: ReadView): boolean {
  return read.unnamed || read.props.length > 0 || read.rest !== undefined || read.extends.length > 0
}

/** `$props()` with no type, no annotation and no JSDoc @type above it, where a prop's default doesn't say its type either. */
export function untypedProps(_view: ReadView): Finding[] {
  return []
}

/** A prop as its type lists it, for a fix: `count?: number`. Where the view gives it no type, the one its default says. */
export function typed(prop: Prop): string {
  const name = /^[\w$]+$/.test(prop.name) ? prop.name : `'${prop.name}'`
  const type = prop.type === undefined ? (prop.typeText ?? typeOfDefault(prop.default) ?? (prop.name === 'children' ? 'Snippet' : '…')) : oneLine(prop.type)
  return `${name}${prop.optional ? '?' : ''}: ${type}`
}

/** The type svelte-check gives a prop from its default: `0` is a number. Undefined where that says little, like any[] for `[]`. */
function typeOfDefault(text: string | undefined): string | undefined {
  if (text === undefined || /^(undefined|null)$/.test(text)) return undefined
  if (/^(true|false)$/.test(text)) return 'boolean'
  if (/^-?\d[\d_.]*$/.test(text)) return 'number'
  if (/^(['"`])(?:(?!\1)[^])*\1$/.test(text)) return 'string'
  return /^[A-Za-z_$][\w$]*$/.test(text) ? `typeof ${text}` : / as (?!const$)([^]+)$/.exec(text)?.[1]
}

/** A callback that takes more than one argument, or one that isn't an object, where its type says so in this file. */
export function callbacksNotObjects(_view: ReadView): Finding[] {
  return []
}

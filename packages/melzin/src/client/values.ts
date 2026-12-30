// The story's values as a panel shows and edits them: a callback's arguments in one line, as
// JavaScript would write them, and an arg as JSON, or why JSON can't hold it. An edit comes back as
// JSON. A Date goes there and back as an object that says it's one (canvas/core/json.ts).
//
// It runs in the frame, on the view's own values, which can come from another window: it tells kinds
// apart by their tag (`[object Date]`), not by `instanceof`.

import { isDate, type DateJson } from '../canvas/core/json.ts'
import type { FrameArg } from '../frame-state.ts'
import { isPlainObject, isValidDate, tagOf } from '../plain.ts'

/** The arguments a callback got, in one line, cut short past `room` characters: `{ optionId: "pizza" }, 3`. */
export function showArgs(args: readonly unknown[], room = 160): string {
  return cut(args.map((arg) => show(arg, 0, new Set())).join(', '), room)
}

/** A value in one line, as JavaScript would write it, cut short past `room` characters. */
export function showValue(value: unknown, room = 160): string {
  return cut(show(value, 0, new Set()), room)
}

/** How deep objects show before they're `{…}`, how many of their entries, and how much of a string. */
const DEPTH = 3
const ENTRIES = 8
const TEXT = 80
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/

function show(value: unknown, depth: number, seen: Set<object>): string {
  switch (typeof value) {
    case 'string':
      return JSON.stringify(value.length > TEXT ? `${value.slice(0, TEXT - 1)}…` : value)
    case 'number':
      return Object.is(value, -0) ? '-0' : String(value)
    case 'bigint':
      return `${value}n`
    case 'symbol':
      return value.toString()
    case 'function':
      return value.name === '' ? 'ƒ ()' : `ƒ ${value.name}()`
    case 'undefined':
      return 'undefined'
    case 'boolean':
      return String(value)
  }
  if (value === null) return 'null'
  const object = value as object
  if (seen.has(object)) return '[Circular]'
  const kind = tagOf(object)
  if (kind === 'Date') {
    const time = (object as Date).getTime()
    return Number.isNaN(time) ? 'Invalid Date' : `Date(${(object as Date).toISOString()})`
  }
  if (kind === 'Error') return `${(object as Error).name}: ${(object as Error).message}`
  if (kind === 'RegExp') return String(object)
  if (kind === 'Map' || kind === 'Set') return `${kind}(${(object as Map<unknown, unknown>).size})`
  if (isNode(object)) return object.nodeType === 1 ? `<${(object as Element).localName}>` : `#${object.nodeName.replace(/^#/, '')}`
  if (kind.endsWith('Event') && 'type' in object) return `${kind}(${JSON.stringify((object as Event).type)})`
  const plain = Array.isArray(object) || isPlainObject(object)
  if (!plain) return `${constructorName(object) ?? kind} {…}`
  if (depth >= DEPTH) return Array.isArray(object) ? '[…]' : '{…}'
  seen.add(object)
  try {
    if (Array.isArray(object)) {
      const items = object.slice(0, ENTRIES).map((item) => show(item, depth + 1, seen))
      if (object.length > ENTRIES) items.push(`… ${object.length - ENTRIES} more`)
      return `[${items.join(', ')}]`
    }
    const keys = Object.keys(object)
    if (keys.length === 0) return '{}'
    const entries = keys.slice(0, ENTRIES).map((key) => `${IDENTIFIER.test(key) ? key : JSON.stringify(key)}: ${show((object as Record<string, unknown>)[key], depth + 1, seen)}`)
    if (keys.length > ENTRIES) entries.push(`… ${keys.length - ENTRIES} more`)
    return `{ ${entries.join(', ')} }`
  } finally {
    seen.delete(object)
  }
}

function cut(text: string, room: number): string {
  return text.length > room ? `${text.slice(0, room - 1)}…` : text
}

/** An arg as a panel edits it: JSON, or why JSON can't hold it. `added`: an edit sets it, and the story doesn't. */
export function describeArg(name: string, value: unknown, edited: boolean, added = false): FrameArg {
  const problem = notJson(value, '', new Set())
  const said = problem === undefined ? { json: jsonOf(value) } : { fixed: problem }
  return { name, ...said, edited, ...(added ? { added } : {}) }
}

/** A value as JSON, with each Date in it as an object with its instant. */
function jsonOf(value: unknown): string {
  // What this is given for a Date is its text already: what holds it has the Date
  function written(this: Readonly<Record<string, unknown>>, name: string, given: unknown): unknown {
    const own = this[name]
    return isValidDate(own) ? ({ $date: own.toISOString() } satisfies DateJson) : given
  }
  return JSON.stringify(value, written, 2)
}

/**
 * Why JSON can't hold a value, said for a panel, or undefined when it can. `undefined` in an object
 * counts as no key, as JSON has it, and a Date can be written (jsonOf).
 */
function notJson(value: unknown, path: string, seen: Set<object>): string | undefined {
  const at = (what: string) => (path === '' ? what : `holds ${what} at ${path.replace(/^\./, '')}`)
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return undefined
    case 'number':
      return Number.isFinite(value) ? undefined : at(String(value))
    case 'undefined':
      return at('undefined')
    case 'function':
      return at('a function')
    case 'symbol':
      return at('a symbol')
    case 'bigint':
      return at('a bigint')
  }
  if (value === null) return undefined
  const object = value as object
  if (seen.has(object)) return at('itself')
  const kind = tagOf(object)
  if (kind === 'Date') return Number.isNaN((object as Date).getTime()) ? at('an invalid Date') : undefined
  if (!Array.isArray(object) && !isPlainObject(object)) {
    const name = isNode(object) ? 'an element' : (constructorName(object) ?? kind)
    return at(name.startsWith('an ') ? name : `${/^[AEIOU]/.test(name) ? 'an' : 'a'} ${name}`)
  }
  seen.add(object)
  try {
    if (Array.isArray(object)) {
      for (let index = 0; index < object.length; index++) {
        const problem = notJson(object[index], `${path}[${index}]`, seen)
        if (problem !== undefined) return problem
      }
      return undefined
    }
    for (const [key, item] of Object.entries(object)) {
      if (item === undefined) continue
      const problem = notJson(item, IDENTIFIER.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`, seen)
      if (problem !== undefined) return problem
    }
    return undefined
  } finally {
    seen.delete(object)
  }
}

/**
 * An edit made from JSON, for the view: what says it's a Date is one, and so is a day or an instant as text where the
 * story has a Date, `like`, as whoever writes an edit by hand has it. A new item in a list takes after the list's last
 * one. The story's own data can have a `$date`, which stays as it is.
 */
export function revive(edit: unknown, like: unknown): unknown {
  if (isDate(edit)) return isPlainObject(like) && Object.hasOwn(like, '$date') ? edit : new Date(edit.$date)
  if (typeof edit === 'string') return isValidDate(like) && isInstant(edit) ? new Date(edit) : edit
  if (Array.isArray(edit)) {
    const items = Array.isArray(like) ? like : []
    return edit.map((item, index) => revive(item, items[Math.min(index, items.length - 1)]))
  }
  if (!isPlainObject(edit)) return edit
  const own = isPlainObject(like) ? like : {}
  return Object.fromEntries(Object.entries(edit).map(([key, item]) => [key, revive(item, own[key])]))
}

/** Whether a text is a day or an instant as ISO has it: '2026-02-01', '2026-02-01T18:30:00.000Z'. */
function isInstant(text: string): boolean {
  return /^\d{4}-\d\d-\d\d(?:T[\d:.]+(?:Z|[+-][\d:]+)?)?$/.test(text) && !Number.isNaN(Date.parse(text))
}

function constructorName(value: object): string | undefined {
  try {
    const name = (Object.getPrototypeOf(value) as { constructor?: { name?: unknown } } | null)?.constructor?.name
    return typeof name === 'string' && name !== '' && name !== 'Object' ? name : undefined
  } catch {
    return undefined
  }
}

function isNode(value: object): value is Node {
  return typeof (value as Node).nodeType === 'number' && typeof (value as Node).nodeName === 'string'
}

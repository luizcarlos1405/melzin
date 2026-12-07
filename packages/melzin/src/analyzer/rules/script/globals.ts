// The rules about the browser's globals a view gets from outside itself: what the site keeps
// (no-storage), the page's address (no-location), the clock, randomness and the machine's locale.

import type { Finding } from '../../types.ts'
import { bare, globalReads, walkTree, type GlobalRead, type Node } from './tree.ts'

const STORAGE = ['localStorage', 'sessionStorage', 'indexedDB', 'cookieStore']
const FORMATS = /^toLocale(Date|Time)?String$/
const FORMATTERS = ['DateTimeFormat', 'NumberFormat', 'RelativeTimeFormat', 'ListFormat', 'PluralRules', 'DisplayNames', 'DurationFormat']

/** What the trees take from the browser's globals. `declared`: the names that aren't globals here. */
export function globalFindings(roots: readonly unknown[], declared: ReadonlySet<string>): Finding[] {
  return [...globalReads(roots, declared).flatMap((read) => globalFinding(read) ?? []), ...formatsWithoutLocale(roots)]
}

function globalFinding(read: GlobalRead): Finding | undefined {
  const { path, node, parent, key } = read
  const [first, second] = path
  const called = parent?.type === 'CallExpression' && key === 'callee'
  const made = parent?.type === 'NewExpression' && key === 'callee'
  const found = (rule: Finding['rule'], message: string, at: Node = node): Finding => ({ rule, start: at.start, end: at.end, message })

  if (STORAGE.includes(first)) return found('no-storage', storage(first))
  if (first === 'document' && second === 'cookie') return found('no-storage', storage('document.cookie'))
  if (first === 'location' || first === 'history' || (first === 'document' && second === 'location')) return found('no-location', address(read))

  if (first === 'Date' && second === 'now') return found('no-clock', clock('Date.now()', 'now: number') + NEW_ID)
  if (first === 'Date' && path.length === 1 && made && parent.arguments.length === 0) return found('no-clock', clock('new Date()', 'now: Date'), parent)
  if (first === 'Date' && path.length === 1 && called) return found('no-clock', clock('Date()', 'now: Date'), parent)
  if (first === 'Temporal' && second === 'Now') return found('no-clock', clock(`Temporal.Now.${path[2] ?? '…'}()`, 'now: Temporal.Instant'))

  if (first === 'Math' && second === 'random') return found('no-random', random('Math.random()'))
  if (first === 'crypto' && (second === 'randomUUID' || second === 'getRandomValues')) return found('no-random', random(`crypto.${second}()`))

  if (first === 'navigator' && (second === 'language' || second === 'languages')) {
    return found('no-machine-locale', `navigator.${second} is the machine's, so the view reads differently on another. Take the locale as a prop or from context, like locale: string.`)
  }
  if (first === 'Intl' && path.length === 2 && FORMATTERS.includes(second!) && (called || made) && lacksLocale(parent.arguments[0])) {
    return found('no-machine-locale', machineLocale(`Intl.${second}`, `new Intl.${second}(locale${parent.arguments.length > 1 ? ', …' : ''})`))
  }
  return undefined
}

/** `date.toLocaleString()`, on whatever: there's no telling a date from a number here, and the fix is the same. */
function formatsWithoutLocale(roots: readonly unknown[]): Finding[] {
  const found: Finding[] = []
  for (const root of roots) {
    walkTree(root, (node) => {
      if (node.type !== 'CallExpression') return
      const { property, computed } = bare(node.callee)
      if (property === undefined || computed || !FORMATS.test(property.name) || !lacksLocale(node.arguments[0])) return
      const message = machineLocale(`${property.name}()`, `${property.name}(locale${node.arguments.length > 1 ? ', …' : ''})`)
      found.push({ rule: 'no-machine-locale', start: property.start, end: property.end, message })
    })
  }
  return found
}

/** None given, undefined, [] or 'default', which is no language's name. */
function lacksLocale(node: Node | undefined): boolean {
  if (node === undefined) return true
  if (node.type === 'Identifier') return node.name === 'undefined'
  if (node.type === 'ArrayExpression') return node.elements.length === 0
  return node.type === 'Literal' && node.value === 'default'
}

/** clock(), for the dates a framework makes, which read it too. */
export function clock(what: string, prop: string): string {
  return `${what} reads the clock, so what the view does depends on when it runs. Take the time as a prop or from context, like ${prop}. When a callback sends it out, let the host add it instead. To time a gesture or an animation, use performance.now().`
}

function random(what: string): string {
  return `${what} gives another value every time, so the view is never the same twice. Take the value as a prop.${NEW_ID}`
}

/** An id that another item has makes Svelte drop the new one, or throw, when it's the list's key. */
const NEW_ID = " For the id of an item the view adds, use a counter that can't give one the host has: `new-${++added}`, or --added for a number."

function machineLocale(what: string, fix: string): string {
  return `${what} without a locale uses the machine's, so the view reads differently on another. Take the locale as a prop or from context, and pass it: ${fix}.`
}

function storage(what: string): string {
  return `${what} is shared by the whole site, so stories can change each other through it. Take the value as a prop, and send changes out through a callback, for the host to keep.`
}

function address({ path, parent, key }: GlobalRead): string {
  const isDocuments = path[0] === 'document'
  const shown = path.slice(0, isDocuments ? 3 : 2).join('.')
  const part = path[isDocuments ? 2 : 1] ?? ''
  const assigned = parent?.type === 'AssignmentExpression' && key === 'left' && path[0] !== 'history'
  return assigned || /^(assign|replace|reload|pushState|replaceState|back|forward|go)$/.test(part)
    ? `${shown} takes the page elsewhere, which is the host's to do. Take links as props and write <a href={href}>, or call a callback and let the host navigate.`
    : `${shown} is the page's, and on the canvas that page is the story's frame. Take what the view needs of it as a prop.`
}

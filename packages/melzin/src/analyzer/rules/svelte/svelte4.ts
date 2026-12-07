// no-svelte-4: the syntax Svelte 5 replaced, which still runs in its legacy mode. Each finding says what to
// write instead, as Svelte's own tools don't: the compiler warns about some of it, only in a component that
// already uses runes, and its migration leaves createEventDispatcher.

import { basename } from 'node:path'
import type { Finding } from '../../types.ts'
import { isTypeScript, keyName, oneLine, type Prop, type Reading, type ReadView, type Warning } from '../../svelte.ts'
import { has, walkTree, type Node } from '../script/tree.ts'
import { listed, withoutStyles } from '../text.ts'
import { codeOf } from './code.ts'
import { MOST_PROPS, typed } from './props.ts'

/** Each old syntax, by the function that finds it in a view and says what to write instead. */
const SYNTAX: readonly ((view: View) => Old[])[] = [
  moduleContext, //     <script context="module">
  exportedProps, //     export let count = 0
  reactive, //          $: doubled = count * 2
  selfAssignments, //   polls = polls
  oldImports, //        createEventDispatcher, beforeUpdate, afterUpdate
  legacyNames, //       $$props, $$restProps, $$slots
  events, //            on:click={vote}
  slots, //             <slot name="footer" />
  slotContents, //      <Card let:poll><p slot="footer">…</p></Card>
  dynamicComponents, // <svelte:component this={icon} />
  selfReferences, //    <svelte:self />
]

interface View extends ReadView {
  /** The nodes of a type in its code, with the node each is in. */
  all: (type: string) => Found[]
  /** A node's code on one line, or … when it's long. */
  code: (node: Node) => string
  /** The names it declares. */
  declared: ReadonlySet<string>
  /** Its path. */
  file: string
}

interface Found {
  node: Node
  parent: Node
}

interface Old {
  node: Pick<Node, 'start' | 'end'>
  what: string
  fix: string
}

/**
 * Goes with the first finding. Beside a rune, Svelte refuses every export let and $:, and beside onclick and {@render}, every
 * on:click and <slot>. It doesn't refuse a plain variable there, but the page stops following it.
 */
const TOGETHER = " Change all of this file's Svelte 4 syntax in one edit, since some of it doesn't work beside Svelte 5's. A variable that changes needs $state then: let open = $state(false)."

export function svelte4(read: ReadView, declared: ReadonlySet<string>, file: string): Finding[] {
  const view: View = { ...read, all: nodesOf(read), code: (node) => short(oneLine({ node, source: read.reading.source })), declared, file }
  const [first, ...others] = SYNTAX.flatMap((find) => find(view)).sort((a, b) => a.node.start - b.node.start)
  const old = first === undefined ? [] : [{ ...first, fix: first.fix + TOGETHER }, ...others]
  return [...old, ...plainState(view)].map(({ node: { start, end }, what, fix }) => ({ rule: 'no-svelte-4', start, end, message: `${what} is Svelte 4's. ${fix}` }))
}

function nodesOf(view: ReadView): View['all'] {
  const found = new Map<string, Found[]>()
  walkTree(codeOf(view), (node, parent) => {
    if (!found.has(node.type)) found.set(node.type, [])
    found.get(node.type)!.push({ node, parent: parent! })
  })
  return (type) => found.get(type) ?? []
}

/** The longest value that a fix repeats. */
const LONGEST = 60

function short(code: string): string {
  return code.length > LONGEST ? '…' : code
}

/** What changes in the view's hosts. Svelte drops what an old one passes, on:vote or slot="footer", without a word. */
function whereUsed(before: string, after: string): string {
  return ` Where the view is used, ${before} becomes ${after}.`
}

// ---------------------------------------------------------------- props and state

function moduleContext({ ast }: View): Old[] {
  const attributes: Node[] = ast.module?.attributes ?? []
  return attributes.filter((each) => each.name === 'context').map((node) => ({ node, what: 'context="module"', fix: 'Write <script module>.' }))
}

/** `export let count = 0`, or `let klass = ''` with `export { klass as class }`. One line takes them all, so it's found once. */
function exportedProps(view: View): Old[] {
  const [first] = view.read.call === undefined ? view.read.props : []
  if (first === undefined) return []
  return [{ node: first.at!, what: 'export let', fix: `Take the props from $props(): ${propsLine(view)}. One that the view sets needs $bindable(): value = $bindable('').` }]
}

/** The line that takes the view's props, with their types, as typed-props asks. */
function propsLine({ read: { props }, scripts }: View): string {
  const first = props.slice(0, MOST_PROPS)
  const more = props.length > MOST_PROPS ? ['…'] : []
  const names = [...first.map(taken), ...more].join(', ')
  const type = `{ ${[...first.map(typed), ...more].join('; ')} }`
  return scripts.some(isTypeScript) ? `let { ${names} }: ${type} = $props()` : `/** @type {${type}} */ let { ${names} } = $props()`
}

/** `count = 0`, or `class: klass = ''`. */
function taken({ name, local, default: value }: Prop): string {
  return (local === undefined ? name : `${name}: ${local}`) + (value === undefined ? '' : ` = ${short(value.replace(/\s+/g, ' '))}`)
}

/**
 * `let open = false`, which the view changes and shows. Svelte's compiler knows which variables those are, once nothing in the
 * file keeps it from being read as Svelte 5's.
 */
function plainState({ reading, all, code }: View): Old[] {
  const starts = warningsOf(reading).filter((each) => each.code === 'non_reactive_update').map((each) => each.position?.[0])
  return all('VariableDeclarator').filter(({ node }) => starts.includes(node.id.start)).map(({ node: { id, init } }) => {
    const name = oneLine({ node: id, source: reading.source }) // with its type
    return { node: id, what: 'A plain variable for state', fix: `Write let ${name} = $state(${init ? code(init) : '…'}), since with runes the page doesn't follow a plain one.` }
  })
}

function warningsOf({ compiler, source }: Reading): Warning[] {
  try {
    return compiler.compile(withoutStyles(source), { runes: true, generate: false }).warnings
  } catch {
    return []
  }
}

/** `$: doubled = count * 2`, and `$: if (open) load()`. */
function reactive(view: View): Old[] {
  return view.all('LabeledStatement').filter(({ node }) => node.label.name === '$').map(({ node }) => ({ node, what: '$:', fix: reactiveFix(node.body, view) }))
}

function reactiveFix({ expression }: Node, { read, code }: View): string {
  if (expression?.type === 'AssignmentExpression' && expression.operator === '=') {
    const { left: { name }, right } = expression
    const isProp = read.props.some((each) => (each.local ?? each.name) === name)
    const isFromLast = has(right, (node) => node.name === name) // $: at = Math.min(at, last)
    if (name !== undefined && !isProp && !isFromLast) return `Write let ${name} = $derived(${code(right)}).`
  }
  return "Write $derived.by(() => { … }) for a value it works out, or $effect(() => { … }) for something it does. An effect runs again when anything it reads changes, even what it sets itself or what a callback it calls reads. If it does either, read what it should follow first, and do the rest in untrack(() => { … })."
}

/** `polls = polls`, after a change that Svelte 4 doesn't see by itself, like polls.push(poll). */
function selfAssignments({ all }: View): Old[] {
  return all('AssignmentExpression').flatMap(({ node }) => {
    const { operator, left: { name }, right } = node
    if (operator !== '=' || name === undefined || name !== right.name) return []
    return [{ node, what: `${name} = ${name}`, fix: `Set it to a copy, like [...${name}] or new Set(${name}), since with runes the page only follows a new value.` }]
  })
}

/** What svelte only has for the old syntax. */
function oldImports(view: View): Old[] {
  const effect = (rune: string) => `Write ${rune}(() => { … }). It runs again only when a value it reads changes, so read in it what it should follow.`
  return view.all('ImportSpecifier').filter(({ parent }) => parent.source.value === 'svelte').flatMap(({ node }) => {
    const what = keyName(node.imported)
    if (what === 'createEventDispatcher') return [{ node, what, fix: dispatcherFix(node.local.name, view) }]
    if (what === 'beforeUpdate') return [{ node, what, fix: effect('$effect.pre') }]
    return what === 'afterUpdate' ? [{ node, what, fix: effect('$effect') }] : []
  })
}

/** The names every component has in Svelte 4. */
const NAMES = [
  { what: '$$props', fix: 'Take what it reads from $props() by name, like class: klass for $$props.class.' },
  { what: '$$restProps', fix: 'Take ...rest from $props() too, after the others, and spread {...rest}.' },
  { what: '$$slots', fix: "Take each slot's content as a snippet prop, and ask for that: {#if footer} for $$slots.footer." },
]

/** Each is found once, where the view first reads it. */
function legacyNames({ all }: View): Old[] {
  return NAMES.flatMap((each) => {
    const first = all('Identifier').find(({ node }) => node.name === each.what)
    return first === undefined ? [] : [{ ...each, node: first.node }]
  })
}

// ---------------------------------------------------------------- events

/** `create`: createEventDispatcher, as the view calls it. */
function dispatcherFix(create: string, { all }: View): string {
  const calls = all('CallExpression')
  const made = calls.filter(({ node }) => node.callee.name === create)
  const dispatchers = made.flatMap(({ parent }) => parent.id?.name ?? []) // one that's passed on has no name
  const uses = all('Identifier').filter(({ node }) => dispatchers.includes(node.name))
  if (made.length === dispatchers.length && uses.length === dispatchers.length) return 'The view sends nothing with it, so remove it.'

  const sent = calls.filter(({ node }) => dispatchers.includes(node.callee.name)).map(({ node }) => node.arguments[0]?.value)
  const events = [...new Set(sent.filter((each) => typeof each === 'string'))]
  const callbacks = events.map(callbackName)
  const props = callbacks.length === 0 ? 'a callback prop for each event' : `${listed(callbacks, callbacks.length)} as ${callbacks.length === 1 ? 'a callback prop' : 'callback props'}`
  const [event = 'vote'] = events
  const name = callbackName(event)
  return `Take ${props}: dispatch('${event}', { … }) becomes ${name}?.({ … }).${whereUsed(`on:${event}`, name)} Its handler takes that object, not an event with a detail.`
}

/** `onvote`, for an event called vote. */
function callbackName(event: string): string {
  return `on${identifier(event)}`
}

/** A name that a variable can have: successIcon, for success-icon. */
function identifier(name: string): string {
  return name.replace(/[^\w$]+(\w)/g, (_, letter: string) => letter.toUpperCase())
}

const COMPONENTS = ['Component', 'SvelteComponent', 'SvelteSelf']

/** `on:click={vote}`, `on:click` alone, which passes the event on, and `on:vote={…}` on a component. */
function events({ all }: View): Old[] {
  return all('OnDirective').map(({ node, parent }) => ({ node, what: `on:${node.name}`, fix: COMPONENTS.includes(parent.type) ? componentEventFix(node) : eventFix(node) }))
}

function eventFix({ name, modifiers, expression }: Node): string {
  const attribute = `on${name}${modifiers.includes('capture') ? 'capture' : ''}`
  // The attribute's name says |capture, and the browser listens passively where that matters
  const others = (modifiers as string[]).filter((each) => !['capture', 'passive', 'nonpassive'].includes(each))
  if (others.length === 0) return expression === null ? passOnFix(name, attribute) : `Write ${attribute}={…}.`
  const passes = `It passes the event on too: if a host listens to it, take a callback prop, ${attribute}, and call it there.${whereUsed(`on:${name}`, attribute)}`
  return `Write ${attribute}={…}, and do in the handler what |${others.join('|')} did.${expression === null ? ` ${passes}` : ''}`
}

function componentEventFix({ name, expression }: Node): string {
  const callback = callbackName(name)
  return (expression === null ? passOnFix(name, callback) : `Pass a callback prop: ${callback}={…}. Its handler takes what was in event.detail.`) + mustTake(callback)
}

/** What the component itself needs. Svelte drops a prop that it doesn't take without a word too. */
function mustTake(prop: string): string {
  return ` The component must take ${prop} from $props(): one from a package does in its version for Svelte 5.`
}

function passOnFix(event: string, prop: string): string {
  return `It passes the event on to the host: take a callback prop, ${prop}, and write {${prop}} here.${whereUsed(`on:${event}`, prop)}`
}

// ---------------------------------------------------------------- slots

/** `<slot name="footer" />`. Its snippet is optional, as a slot is, and takes what the slot gave. */
function slots(view: View): Old[] {
  return view.all('SlotElement').map(({ node }) => ({ node, what: '<slot>', fix: slotFix(node, view) }))
}

function slotFix({ attributes, fragment }: Node, { declared, code }: View): string {
  const slot = textOf(attributes.find((each: Node) => each.name === 'name'))
  // A prop or an {#each}'s item is often called like a slot: <slot name="title">{title}</slot>
  const name = snippetName(slot) + (slot !== undefined && declared.has(snippetName(slot)) ? 'Snippet' : '')
  const given = (attributes as Node[]).filter((each) => each.type === 'Attribute' && !['name', 'slot'].includes(each.name))
  const names = given.map((each) => each.name)
  const values = fields(given.map((each) => field(each.name, each.value.expression ? code(each.value.expression) : '…')))
  const type = `import('svelte').Snippet${given.length === 0 ? '' : '<[{ … }]>'}`
  const render = fragment.nodes.length === 0 ? `{@render ${name}?.(${values})}` : `{#if ${name}}{@render ${name}(${values})}{:else} … {/if}`
  // What a host writes inside the view is its children as it is, unless it takes something
  const before = slot === undefined ? names.map((each) => `let:${each}`).join(' ') : `slot="${slot}"`
  return `Take its content as a snippet prop, ${name}?: ${type}, and write ${render}.${before && whereUsed(before, snippet(name, names))}`
}

/** What a Svelte component's slots get: `let:poll` on it, and its children with a `slot="footer"`. A web component has slots of its own. */
function slotContents({ all, code }: View): Old[] {
  const components = COMPONENTS.flatMap(all).map(({ node }) => node)
  const children = components.flatMap((each) => each.fragment.nodes as Node[])
  const [fragments, elements] = [children.filter((each) => each.type === 'SvelteFragment'), children.filter((each) => each.type !== 'SvelteFragment' && slotOf(each))]
  const snippetOf = (content: Node) => {
    const slot = textOf(slotOf(content))
    const name = snippetName(slot)
    const taken = letsOf(content).map((each) => field(each.name, each.expression ? code(each.expression) : each.name))
    // An old component's slot takes a snippet too, when it has the slot's name
    return `${snippet(name, taken)}.${slot === undefined || slot === identifier(slot) ? '' : mustTake(name)}`
  }
  return [
    ...components.filter((each) => letsOf(each).length > 0 && !slotOf(each)).map((each) => ({ node: letsOf(each)[0]!, what: 'let:', fix: `Take what the component gives as the snippet's parameter: ${snippetOf(each)}` })),
    ...fragments.map((each) => ({ node: each, what: '<svelte:fragment>', fix: `Pass its content as a snippet: ${snippetOf(each)}` })),
    ...elements.map((each) => ({ node: slotOf(each)!, what: 'slot="…"', fix: `Pass it to the component as a snippet: ${snippetOf(each)}` })),
  ]
}

/** An element's `slot="footer"`. */
function slotOf({ attributes = [] }: Node): Node | undefined {
  return (attributes as Node[]).find((each) => each.type === 'Attribute' && each.name === 'slot')
}

function letsOf({ attributes }: Node): Node[] {
  return (attributes as Node[]).filter((each) => each.type === 'LetDirective')
}

/** An attribute's value, when it's only text. */
function textOf(attribute: Node | undefined): string | undefined {
  return attribute?.value?.[0]?.data
}

/** The prop for a slot's content. What's written inside a component is its children. */
function snippetName(slot = 'default'): string {
  return slot === 'default' ? 'children' : identifier(slot)
}

/** What a slot's content becomes: {#snippet footer({ poll })} … {/snippet}. */
function snippet(name: string, taken: readonly string[]): string {
  return `{#snippet ${name}(${fields(taken)})} … {/snippet}`
}

/** `poll`, or `tab: current`. */
function field(name: string, value: string): string {
  return value === name ? name : `${name}: ${value}`
}

function fields(all: readonly string[]): string {
  return all.length === 0 ? '' : `{ ${all.join(', ')} }`
}

// ---------------------------------------------------------------- components

function dynamicComponents({ all }: View): Old[] {
  const fix = 'Write its component as the tag: <Icon />, or <item.icon />. Give any other a name with a capital first: {@const Icon = …} in a block, or const Icon = $derived(…) in the script.'
  return all('SvelteComponent').map(({ node }) => ({ node, what: '<svelte:component>', fix }))
}

function selfReferences({ all, file }: View): Old[] {
  return all('SvelteSelf').map(({ node }) => ({ node, what: '<svelte:self>', fix: `Import the view in itself: import Self from './${basename(file)}', and write <Self />.` }))
}

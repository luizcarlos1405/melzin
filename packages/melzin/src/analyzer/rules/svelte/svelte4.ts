// no-svelte-4: the syntax Svelte 5 replaced, which still runs in its legacy mode. Each finding says what to
// write instead, as Svelte's own tools don't: the compiler warns about some of it, only in a component that
// already uses runes, and its migration leaves createEventDispatcher.

import { basename } from 'node:path'
import type { Finding } from '../../types.ts'
import { isTypeScript, keyName, oneLine, type Prop, type ReadView } from '../../svelte.ts'
import { addBound, bare, FUNCTIONS, has, isFunction, isInside, isValue, walkTree, type Node } from '../script/tree.ts'
import { listed } from '../text.ts'
import { codeOf, isState, namesIn, variablesIn } from './code.ts'
import { MOST_PROPS, typed } from './props.ts'

/** Each old syntax, by the function that finds it in a view and says what to write instead. */
const SYNTAX: readonly ((view: View) => Old[])[] = [
  moduleContext, //     <script context="module">
  exportedProps, //     export let count = 0
  plainState, //        let open = false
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
  /** Whether a name there is a function's own or a block's, like an {#each}'s item, rather than the view's. */
  isLocal: (name: Node) => boolean
  /** Its variables, without its module's, which Svelte 4 doesn't follow. */
  variables: readonly Node[]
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

/** Goes with the first of several. Beside a rune, Svelte refuses every export let and $:, and beside onclick and {@render}, every on:click and <slot>. */
const TOGETHER = " Change all of this file's Svelte 4 syntax in one edit, since some of it doesn't work beside Svelte 5's."

export function svelte4(read: ReadView, declared: ReadonlySet<string>, file: string): Finding[] {
  const all = nodesOf(read)
  const code: View['code'] = (node) => short(oneLine({ node, source: read.reading.source }))
  const view: View = { ...read, all, code, isLocal: localsOf(all), variables: variablesIn(read.ast.instance?.content.body ?? []), declared, file }
  const found = SYNTAX.flatMap((find) => find(view)).sort((a, b) => a.node.start - b.node.start)
  return found.map(({ node: { start, end }, what, fix }, at) => ({ rule: 'no-svelte-4', start, end, message: `${what} is Svelte 4's. ${fix}${at === 0 && found.length > 1 ? TOGETHER : ''}` }))
}

function nodesOf(view: ReadView): View['all'] {
  const found = new Map<string, Found[]>()
  walkTree(codeOf(view), (node, parent) => {
    if (!found.has(node.type)) found.set(node.type, [])
    found.get(node.type)!.push({ node, parent: parent! })
  })
  return (type) => found.get(type) ?? []
}

/** What has names of its own. A let: gives its name to the element it's on. */
const SCOPES = [...FUNCTIONS, 'EachBlock', 'AwaitBlock', 'SnippetBlock', 'LetDirective']

function localsOf(all: View['all']): View['isLocal'] {
  const scopes = SCOPES.flatMap(all).map(({ node, parent }) => ({ scope: node.type === 'LetDirective' ? parent : node, names: namesIn([node]) }))
  return (name) => scopes.some(({ scope, names }) => names.has(name.name) && isInside(name, scope))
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
  const { call, props } = view.read
  if (call !== undefined || props.length === 0) return []
  const set = namesOf(setIn(view), view)
  const isSet = ({ name, local = name }: Prop) => set.has(local)
  const left = props.slice(MOST_PROPS).find(isSet)
  const inside = setInside(view)
  const fix = [
    `Take the props from $props(): ${propsLine(view, isSet)}.`,
    ...(left ? [`The others that the view sets need $bindable() too, like ${taken(left, true)}.`] : []),
    ...(inside ? [`A change inside a prop, as to ${view.code(inside)}, only shows when the host has it in $state: set the prop to a changed copy instead.`] : []),
  ]
  return [{ node: props[0]!.at!, what: 'export let', fix: fix.join(' ') }]
}

/** What the view calls its props. */
function propsOf({ read }: View): string[] {
  return read.props.map((each) => each.local ?? each.name)
}

/** What the view sets inside a prop, like todo.done in {#each todos as todo}. */
function setInside(view: View): Node | undefined {
  const names = new Set(propsOf(view))
  for (const { node } of view.all('EachBlock')) if (names.has(rootOf(node.expression).name)) addBound(node.context, names)
  return setIn(view).find((each) => each.type === 'MemberExpression' && names.has(rootOf(each).name))
}

/** What an expression starts from: todos, for todos[0].done and todos.filter(isOpen). */
function rootOf(expression: Node): Node {
  const node = bare(expression)
  return node.object || node.callee ? rootOf(node.object ?? node.callee) : node
}

/** What the view sets: open = true, count += 1, count++, bind:value={poll.title}. */
function setIn({ all }: View): Node[] {
  const targets = [...all('AssignmentExpression').map(({ node }) => node.left), ...all('UpdateExpression').map(({ node }) => node.argument), ...all('BindDirective').map(({ node }) => node.expression)]
  return targets.map(bare)
}

/** The line that takes the view's props, with their types, as typed-props asks. */
function propsLine({ read: { props }, scripts }: View, isSet: (prop: Prop) => boolean): string {
  const first = props.slice(0, MOST_PROPS)
  const more = props.length > MOST_PROPS ? ['…'] : []
  const names = [...first.map((each) => taken(each, isSet(each))), ...more].join(', ')
  const type = `{ ${[...first.map(typed), ...more].join('; ')} }`
  return scripts.some(isTypeScript) ? `let { ${names} }: ${type} = $props()` : `/** @type {${type}} */ let { ${names} } = $props()`
}

/** `count = 0`, `class: klass = ''`, or `open = $bindable(false)` for one that the view sets, as a host can bind it. */
function taken({ name, local = name, default: value = '' }: Prop, isSet: boolean): string {
  const start = short(value.replace(/\s+/g, ' '))
  const given = isSet ? `$bindable(${start})` : start
  return field(name, local) + (given && ` = ${given}`)
}

/**
 * `let open = false`, which the view sets, and `let form = { name: '' }`, which it changes inside, when its markup, a $derived or
 * a $: reads it.
 */
function plainState(view: View): Old[] {
  const { ast, scripts, all, variables } = view
  const statements = reactiveIn(view)
  const derived = all('CallExpression').filter(({ node }) => rootOf(node).name === '$derived').map(({ node }) => node.arguments)
  const read = namesRead([ast.fragment, ...statements, ...derived], view)

  // Not what its script sets as it runs, which is only once, or in a $:, which becomes a $derived
  const functions = FUNCTIONS.flatMap(all).map(({ node }) => node)
  const targets = setIn(view).filter((each) => !isInsideOne(each, scripts) || (isInsideOne(each, functions) && !isInsideOne(each, statements)))
  const [set, changed] = [namesOf(targets, view), namesOf(targets.map(rootOf), view)]
  const others = [...propsOf(view), ...statements.map((each) => workedOutBy(each, view))]
  return variables
    .filter(({ id: { name }, init }) => (isLiteral(init) ? changed : set).has(name) && read.has(name) && !isState(init) && !others.includes(name))
    .map((each) => ({ node: each.id, what: 'A plain variable for state', fix: `Write let ${stateLine(each, view)}, since with runes the page doesn't follow a plain one.` }))
}

function isInsideOne(node: Node, outer: readonly Node[]): boolean {
  return outer.some((each) => isInside(node, each))
}

/** `{ … }` or `[ … ]`. Any other object can have state of its own: new Tween(0), getContext('tabs'). */
function isLiteral(init: Node | null): boolean {
  return init !== null && ['ObjectExpression', 'ArrayExpression'].includes(bare(init).type)
}

/** `open: boolean = $state(false)`, or `menu = $state<HTMLElement>()` for one with no value yet. */
function stateLine({ id, init }: Node, { reading, code }: View): string {
  const text = (node: Node) => oneLine({ node, source: reading.source })
  const type = id.typeAnnotation ? `<${text(id.typeAnnotation.typeAnnotation)}>` : ''
  return init ? `${text(id)} = $state(${code(init)})` : `${id.name} = $state${type}()`
}

/**
 * The view's own names that code reads as it runs. A function in it runs later, unless it's passed to another, as the one in
 * polls.filter(…) is. What timer = … and bind:this={menu} set isn't read there.
 */
function namesRead(code: unknown, view: View): Set<string> {
  const read: Node[] = []
  walkTree(code, (node, parent, key) => {
    if (isFunction(node) && parent && parent.type !== 'CallExpression') return false
    const isOnlySet = (parent?.type === 'AssignmentExpression' && key === 'left') || (parent?.type === 'BindDirective' && parent.name === 'this')
    if (node.type === 'Identifier' && isValue(parent, key) && !isOnlySet) read.push(node)
  })
  return namesOf(read, view)
}

/** The names among these that are the view's own. */
function namesOf(nodes: readonly Node[], { isLocal }: View): Set<string> {
  return new Set(nodes.filter((each) => !isLocal(each)).map((each) => each.name))
}

function reactiveIn({ all }: View): Node[] {
  return all('LabeledStatement').map(({ node }) => node).filter((each) => each.label.name === '$')
}

/** `$: doubled = count * 2`, and `$: if (open) load()`. */
function reactive(view: View): Old[] {
  return reactiveIn(view).map((node) => ({ node, what: '$:', fix: reactiveFix(node, view) }))
}

function reactiveFix(node: Node, view: View): string {
  const name = workedOutBy(node, view)
  if (name === undefined) {
    return "Write $derived.by(() => { … }) for a value it works out, or $effect(() => { … }) for something it does. An effect runs again when anything it reads changes, even what it sets itself or what a callback it calls reads. If it does either, read what it should follow first, and do the rest in untrack(() => { … })."
  }
  const hasLet = view.variables.some(({ id }) => id.name === name)
  return `Write let ${name} = $derived(${view.code(node.body.expression.right)})${hasLet ? ', in place of its own let' : ''}.`
}

/** The variable that a `$: doubled = count * 2` works out. Not a prop, a store, or one that starts from its last value: `$: at = Math.min(at, last)`. */
function workedOutBy({ body: { expression } }: Node, view: View): string | undefined {
  if (expression?.type !== 'AssignmentExpression' || expression.operator !== '=') return undefined
  const { left: { name }, right } = expression
  return name === undefined || isStore(name) || propsOf(view).includes(name) || namesRead(right, view).has(name) ? undefined : name
}

/** `polls = polls`, after a change that Svelte 4 doesn't see by itself, like polls.push(poll). */
function selfAssignments({ all }: View): Old[] {
  return all('AssignmentExpression').flatMap(({ node }) => {
    const { operator, left: { name }, right } = node
    if (operator !== '=' || name === undefined || name !== right.name || isStore(name)) return []
    return [{ node, what: `${name} = ${name}`, fix: `Set it to a copy, like [...${name}] or new Set(${name}), since with runes the page only follows a new value.` }]
  })
}

/** `$errors`, what's in the store errors, which Svelte 5 reads and sets the same way. */
function isStore(name: string): boolean {
  return name.startsWith('$')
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
  const others = (modifiers as string[]).filter((each) => !['capture', 'passive', 'nonpassive'].includes(each))
  if (others.length === 0 && expression === null) return passOnFix(name, attribute)
  const does = others.length === 0 ? '' : `, and do in the handler what |${others.join('|')} did`
  const passes = expression === null ? ` It passes the event on too: if a host listens to it, take a callback prop, ${attribute}, and call it there.${whereUsed(`on:${name}`, attribute)}` : ''
  // Svelte listens to these two passively, so preventDefault() does nothing in their handlers
  const stops = ['touchstart', 'touchmove'].includes(name) ? ` A handler that stops the scroll needs {@attach (node) => on(node, '${name}', …, { passive: false })} instead, with on from svelte/events.` : ''
  return `Write ${attribute}={…}${does}.${passes}${stops}`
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

/** `<slot name="footer" />`. Its snippet is optional, as a slot is, and takes what the slot gave. A web component's slots are the browser's. */
function slots(view: View): Old[] {
  if (view.ast.options?.customElement) return []
  return view.all('SlotElement').map(({ node }) => ({ node, what: '<slot>', fix: slotFix(node, view) }))
}

function slotFix(node: Node, view: View): string {
  const slot = textOf(node.attributes.find((each: Node) => each.name === 'name'))
  const name = snippetName(slot)
  // Where it's rendered, its name can be something else's: an {#each}'s item, or the snippet that passes it on, which would render itself
  const isPassedOn = contentsIn(view).some((each) => snippetName(textOf(slotOf(each))) === name && has(each, (inner) => inner === node))
  const here = isPassedOn || view.declared.has(name) ? `${name}Snippet` : name
  const prop = view.read.props.some((each) => each.name === name) ? here : name

  const given = (node.attributes as Node[]).filter((each) => each.type === 'Attribute' && !['name', 'slot'].includes(each.name))
  const names = given.map((each) => each.name)
  const values = fields(given.map((each) => field(each.name, each.value.expression ? view.code(each.value.expression) : '…')))
  const type = `import('svelte').Snippet${given.length === 0 ? '' : '<[{ … }]>'}`
  const render = node.fragment.nodes.length === 0 ? `{@render ${here}?.(${values})}` : `{#if ${here}}{@render ${here}(${values})}{:else} … {/if}`
  // What a host writes inside the view is its children as it is, unless it takes something
  const before = slot === undefined ? names.map((each) => `let:${each}`).join(' ') : `slot="${slot}"`
  return `Take its content as a snippet prop, ${prop}?: ${type},${prop === here ? '' : ` by another name, ${prop}: ${here},`} and write ${render}.${before && whereUsed(before, snippet(prop, names))}`
}

/** What a Svelte component's slots get: `let:poll` on it, and its children with a `slot="footer"`. */
function slotContents(view: View): Old[] {
  return contentsIn(view).map((content) => {
    const slot = textOf(slotOf(content))
    const name = snippetName(slot)
    const taken = letsOf(content).map((each) => field(each.name, each.expression ? view.code(each.expression) : each.name))
    // An old component's slot takes a snippet too, when it has the slot's name
    const passed = `${snippet(name, taken)}.${slot === undefined || slot === identifier(slot) ? '' : mustTake(name)}`
    if (content.type === 'SvelteFragment') return { node: content, what: '<svelte:fragment>', fix: `Pass its content as a snippet: ${passed}` }
    if (slotOf(content)) return { node: slotOf(content)!, what: 'slot="…"', fix: `Pass it to the component as a snippet: ${passed}` }
    return { node: letsOf(content)[0]!, what: 'let:', fix: `Take what the component gives as the snippet's parameter: ${passed}` }
  })
}

/** The components with a `let:`, and the children of components that go to a slot. A web component has slots of its own. */
function contentsIn({ all }: View): Node[] {
  const components = COMPONENTS.flatMap(all).map(({ node }) => node)
  const children = components.flatMap((each) => each.fragment.nodes as Node[])
  return [...components.filter((each) => letsOf(each).length > 0 && !slotOf(each)), ...children.filter((each) => each.type === 'SvelteFragment' || slotOf(each))]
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

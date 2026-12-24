// no-svelte-4: the syntax Svelte 5 replaced, which still runs in its legacy mode. Each finding says what to
// write instead, as Svelte's own tools don't: the compiler warns about some of it, only in a component that
// already uses runes, and its migration leaves createEventDispatcher.

import { basename } from 'node:path'
import { CALLBACK_NAME, type Finding } from '../../types.ts'
import { isTypeScript, keyName, oneLine, type Prop, type ReadView } from '../../svelte.ts'
import { addBound, bare, FUNCTIONS, has, isFunction, isInside, isValue, targetsOf, walkTree, type Node } from '../script/tree.ts'
import { listed, short } from '../text.ts'
import { codeOf, COMPONENTS, isState, nodesOf, scopesOf, variablesIn, type Nodes } from './code.ts'
import { MOST_PROPS, typed } from './props.ts'
import { runningWith } from './running.ts'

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
  all: Nodes['all']
  /** A node's code on one line, or … when it's long. */
  code: (node: Node) => string
  /** What a name holds from where it's declared, in const label = … or function label() { … }, wherever that is. */
  held: (name: string) => readonly Node[]
  /** Whether a name there is a function's own or a block's, like an {#each}'s item, rather than the view's. */
  isLocal: (name: Node) => boolean
  /** Its variables, without its module's, which Svelte 4 doesn't follow. */
  variables: readonly Node[]
  /** The names it declares. */
  declared: ReadonlySet<string>
  /** Its path. */
  file: string
}

interface Old {
  node: Pick<Node, 'start' | 'end'>
  what: string
  fix: string
}

/** Goes with the first of several. Beside a rune, Svelte refuses every export let and $:, and beside onclick and {@render}, every on:click and <slot>. */
const TOGETHER = " Change all of this file's Svelte 4 syntax in one edit, since some of it doesn't work beside Svelte 5's."

export function svelte4(read: ReadView, declared: ReadonlySet<string>, file: string): Finding[] {
  const nodes = nodesOf(codeOf(read))
  const code: View['code'] = (node) => short(oneLine({ node, source: read.reading.source }))
  const scopeOf = scopesOf(nodes)
  const isLocal: View['isLocal'] = (name) => scopeOf(name) !== undefined
  const view: View = { ...read, all: nodes.all, code, held: heldIn(nodes), isLocal, variables: variablesIn(read.ast.instance?.content.body ?? []), declared, file }
  const found = SYNTAX.flatMap((find) => find(view)).sort((a, b) => a.node.start - b.node.start)
  return found.map(({ node: { start, end }, what, fix }, at) => ({ rule: 'no-svelte-4', start, end, message: `${what} is Svelte 4's. ${fix}${at === 0 && found.length > 1 ? TOGETHER : ''}` }))
}

/** What the names that these nodes declare hold (View's held). */
function heldIn({ all }: Nodes): View['held'] {
  const held = new Map<string, Node[]>()
  for (const { node } of ['VariableDeclarator', 'FunctionDeclaration'].flatMap(all)) {
    const name: string | undefined = node.id?.name
    if (name !== undefined) held.set(name, [...(held.get(name) ?? []), node.init ?? node])
  }
  return (name) => held.get(name) ?? []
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
  const { call, props } = view.takes
  if (call !== undefined || props.length === 0) return []
  const set = namesOf(setIn(view), view)
  const isSet = ({ name, local = name }: Prop) => set.has(local)
  const left = props.slice(MOST_PROPS).find(isSet)
  const inside = setInside(view)
  const fix = [
    `Take the props from $props(): ${propsLine(view, isSet)}.`,
    ...(left ? [`The others that the view sets need $bindable() too, like ${taken(left, true)}.`] : []),
    ...(inside ? [`A change inside a prop, as to ${view.code(inside)}, only shows when the host has it in $state: set the prop to a changed copy instead.`] : []),
    ...onACopy(renderingIn(view), propsOf(view), view),
  ]
  return [{ node: props[0]!.at!, what: 'export let', fix: fix.join(' ') }]
}

/** What the view calls its props. */
function propsOf({ takes }: View): string[] {
  return takes.props.map((each) => each.local ?? each.name)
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

const SETS = ['AssignmentExpression', 'UpdateExpression', 'BindDirective']

/** What the view sets. */
function setIn({ all }: View): Node[] {
  return SETS.flatMap(all).flatMap(({ node }) => setBy(node))
}

/** What a node sets: open = true, count += 1, count++, [first, last] = names, bind:value={poll.title}. */
function setBy(node: Node): Node[] {
  return SETS.includes(node.type) ? targetsOf(node.left ?? node.argument ?? node.expression) : []
}

/** The methods that change a list where it is. */
const IN_PLACE = ['copyWithin', 'fill', 'pop', 'push', 'reverse', 'shift', 'sort', 'splice', 'unshift']

/** What a node changes a part of: seen.push(poll), delete seen[poll.id]. Not polls.filter(isOpen).sort(), which sorts a list of its own. */
function changedBy(node: Node): Node[] {
  if (node.type === 'UnaryExpression' && node.operator === 'delete') return [node.argument]
  const method: Node | undefined = node.callee && bare(node.callee)
  return IN_PLACE.includes(method?.property?.name) && bare(method!.object).type !== 'CallExpression' ? [method!.object] : []
}

/** items.sort() and items.reverse(), which put a list in order where it is. */
function isSort({ callee }: Node): boolean {
  return ['reverse', 'sort'].includes(callee && bare(callee).property?.name)
}

/** What to write when this code, which runs as the page renders, sorts some of the view's lists, by these names, where they are. */
function onACopy(rendering: unknown, names: readonly string[], view: View): string[] {
  const { all, code, isLocal } = view
  const isOne = (node: Node) => isSort(node) && changedBy(node).map(rootOf).some((root) => names.includes(root.name) && !isLocal(root))
  if (!all('CallExpression').some(({ node }) => isOne(node))) return [] // as in most views, which needn't be followed then
  const lines = maybeRunning(rendering, view).filter(isOne).map((sort) => {
    const { object, optional, property } = bare(sort.callee)
    const [list, dot, call] = [code(object), optional ? '?.' : '.', `${property.name}(${sort.arguments.length === 0 ? '' : '…'})`]
    return { list, now: `${list}${dot}${call}`, copy: `${list}${dot}slice().${call}` }
  })
  const sorts = [...new Map(lines.map((each) => [each.now, each])).values()]
  if (sorts.length === 0) return []
  const changes = sorts.length === 1 ? `changes ${sorts[0]!.list} itself, which throws in a $derived or the markup when it's state` : "change the lists themselves, which throws in a $derived or the markup when they're state"
  return [`${listed(sorts.map((each) => each.now), sorts.length)} ${changes}: write ${listed(sorts.map((each) => each.copy), sorts.length)}.`]
}

/** The line that takes the view's props, with their types, as typed-props asks. */
function propsLine({ takes: { props }, scripts }: View, isSet: (prop: Prop) => boolean): string {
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

/** What to write for a variable that can't be $state, as it's set while the page renders. */
function workOut(name: string, when: 'instead' | 'then'): string {
  return `Work it out in a $derived ${when}, alone or with the value that it's set beside: const { …, ${name} } = $derived(…).`
}

/**
 * `let open = false`, which the view sets, and `let form = { name: '' }`, which it changes inside, when its markup, a $derived or
 * a $: reads it. Not one that's only read by what sets it as the page renders: it's what a $derived remembers.
 */
function plainState(view: View): Old[] {
  const { ast, scripts, all, variables } = view
  const statements = reactiveIn(view)
  const read = namesRead([ast.fragment, ...statements, ...worksOutIn(view)], view)

  // Not what its script sets as it runs, which is only once, or in a $:, which becomes a $derived
  const functions = [...FUNCTIONS.flatMap(all).map(({ node }) => node), ...derivedIn(view)]
  const targets = setIn(view).filter((each) => !isInsideOne(each, scripts) || (isInsideOne(each, functions) && !isInsideOne(each, statements)))
  const [set, changed] = [namesOf(targets, view), namesOf(targets.map(rootOf), view)]
  const others = [...propsOf(view), ...statements.map((each) => workedOutBy(each, view))]
  const { surely, maybe, readBeside } = setAsItRenders(view)
  const again = readAndSet(view)
  return variables
    .filter(({ id: { name }, init }) => (isLiteral(init) ? changed : set).has(name) && read.has(name) && !isState(init) && !others.includes(name))
    .filter(({ id: { name } }) => !maybe.has(name) || readBeside.has(name))
    .map((each) => {
      const { name } = each.id
      const asState = [
        `Write let ${stateLine(each, view)}, since with runes the page doesn't follow a plain one.`,
        ...(maybe.has(name) ? [`If that throws state_unsafe_mutation, it's set while the page renders. ${workOut(name, 'then')}`] : []),
        ...(again.has(name) ? [AGAIN] : []),
        ...onACopy(renderingIn(view), [name], view),
      ]
      const fix = surely.has(name) ? ["With runes the page doesn't follow a plain one, and in $state this one throws, as it's set while the page renders.", workOut(name, 'instead')] : asState
      return { node: each.id, what: 'A plain variable for state', fix: fix.join(' ') }
    })
}

/**
 * What the view sets as its page renders: `surely`, or `maybe`, as when it gives the function that sets it to another one. And what
 * of that is `readBeside` it too, in a part of the page that doesn't set it, so that shows what it was. A list that the view only
 * sorts isn't here, as it can sort a copy.
 */
function setAsItRenders(view: View): Record<'surely' | 'maybe' | 'readBeside', Set<string>> {
  const statements = reactiveIn(view)
  const values = statements.filter((each) => workedOutBy(each, view) !== undefined) // each becomes a $derived
  const parts = [...renderingIn(view), ...values.map((each) => each.body.expression.right)]
  const setWith = (code: unknown, calls: (call: Node) => boolean) => changedIn(runningWith(code, view.held, calls).filter((each) => !isSort(each)), view)

  const maybe = setWith(parts, () => true)
  const readBeside = [...parts, ...statements.filter((each) => !values.includes(each))].flatMap((part) => {
    const read = [...namesRead(part, view)].filter((name) => maybe.has(name))
    if (read.length === 0) return []
    const set = setWith(part, () => true)
    return read.filter((name) => !set.has(name))
  })
  return { surely: setWith(parts, callsNow), maybe, readBeside: new Set(readBeside) }
}

/**
 * The code that runs as the page renders, in the parts that it works out one by one, each again when what it reads changes: the
 * expressions of the markup and the values of its $deriveds. Svelte throws there at a change to $state.
 */
function renderingIn(view: View): unknown[] {
  return [...expressionsIn(view.ast.fragment), ...worksOutIn(view)]
}

/** An expression, by its type. */
const EXPRESSION = /(Expression|Literal|^Identifier)$/

/** The expressions of the markup, each whole. Not its handlers, attachments and actions, which run once it's on the page. */
function expressionsIn(fragment: Node): Node[] {
  const found: Node[] = []
  walkTree(fragment, (node) => {
    if (['OnDirective', 'AttachTag', 'UseDirective'].includes(node.type) || (node.type === 'Attribute' && CALLBACK_NAME.test(node.name))) return false
    // A {@render} gives its snippet what a component gets as props: it calls none of it
    const whole = node.type === 'RenderTag' ? bare(node.expression).arguments : EXPRESSION.test(node.type) ? [node] : undefined
    if (whole === undefined) return
    found.push(...whole)
    return false
  })
  return found
}

/** The code that works out each $derived's value. $derived.by(work) calls work, and $derived(work) is work itself. */
function worksOutIn(view: View): unknown[] {
  return derivedIn(view).map((each) => (each.callee.property ? each : each.arguments))
}

/** What may run with this code. Nothing says when a function that's given to another runs, so it may be then too. */
function maybeRunning(code: unknown, { held }: View): Node[] {
  return runningWith(code, held, () => true)
}

/** What to write in an $effect that would run again at its own change. */
const UNTRACK = 'read what it should follow first, and do the rest in untrack(() => { … }).'
const AGAIN = `An $effect here both reads and sets it, and would then run again at its own change: ${UNTRACK}`

/** The methods of a list that call the function they're given now. Any other is taken to call it later, as setInterval does. */
const EACH = /^(every|filter|find|flatMap|forEach|map|reduce|some)/

/** Whether a call surely runs the function it's given now. Another may keep it, as setInterval does and a menu's item('Close', close). */
function callsNow({ callee }: Node): boolean {
  return EACH.test(bare(callee).property?.name) || ['$derived', 'untrack'].includes(rootOf(callee).name)
}

/** What an $effect both reads and sets as it runs, like runs in runs++. */
function readAndSet(view: View): Set<string> {
  const effects = view.all('CallExpression').map(({ node }) => node).filter((each) => ['$effect', '$effect.pre'].includes(view.code(each.callee)))
  const names = effects.flatMap((effect) => {
    const running = runningWith(effect, view.held, (call) => call === effect || EACH.test(bare(call.callee).property?.name))
    const onlySet = running.filter((each) => each.operator === '=').flatMap(setBy).map(rootOf)
    const read = namesOf(running.filter((each) => each.type === 'Identifier' && !onlySet.includes(each)), view)
    return [...changedIn(running, view)].filter((name) => read.has(name))
  })
  return new Set(names)
}

/** The view's variables that these nodes set, or change inside. */
function changedIn(nodes: readonly Node[], view: View): Set<string> {
  return namesOf(nodes.flatMap((each) => [...setBy(each), ...changedBy(each)]).map(rootOf), view)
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
 * The view's own names that code reads as it runs. A function in it, or that it is, runs later, unless it's passed to another, as
 * the one in polls.filter(…) is. What timer = … sets isn't read there, nor what bind:this={menu} and bind:this={rows[id]} put an
 * element in.
 */
function namesRead(code: unknown, view: View): Set<string> {
  const bound = new Set(view.all('BindDirective').flatMap(({ node }) => (node.name === 'this' ? [rootOf(node.expression)] : [])))
  const read: Node[] = []
  walkTree(code, (node, parent, key) => {
    if (isFunction(node) && parent?.type !== 'CallExpression') return false
    const isOnlySet = (parent?.type === 'AssignmentExpression' && key === 'left') || bound.has(node)
    if (node.type === 'Identifier' && isValue(parent, key) && !isOnlySet) read.push(node)
  })
  return namesOf(read, view)
}

/** The names among these that are the view's own. */
function namesOf(nodes: readonly Node[], { isLocal }: View): Set<string> {
  return new Set(nodes.filter((each) => !isLocal(each)).map((each) => each.name))
}

/** Each `$derived(…)` and `$derived.by(…)`. */
function derivedIn({ all }: View): Node[] {
  return all('CallExpression').map(({ node }) => node).filter((each) => rootOf(each).name === '$derived')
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
    return `Write $derived.by(() => { … }) for a value it works out, or $effect(() => { … }) for something it does. An effect runs again when anything it reads changes, even what it sets itself or what a callback it calls reads. If it does either, ${UNTRACK}`
  }
  const variables = view.variables.flatMap(({ id }) => id.name ?? []) // const { a, b } = … has none
  const { right } = node.body.expression
  const fix = `Write let ${name} = $derived(${view.code(right)})${variables.includes(name) ? ', in place of its own let' : ''}.`
  return [fix, ...onACopy(right, [...propsOf(view), ...variables], view)].join(' ')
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
  const prop = view.takes.props.some((each) => each.name === name) ? here : name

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

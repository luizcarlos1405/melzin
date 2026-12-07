// Which of a view's lists can change while it's on the page: get other items, or have them in another order. The items of the
// others stay where they are, so each-key has nothing to ask of them.

import type { ReadView } from '../../svelte.ts'
import { addBound, bare, declaredNames, isValue, walkTree, type Node } from '../script/tree.ts'

/** JavaScript's own names that lists are made with. */
const GLOBALS = ['Array', 'Boolean', 'Intl', 'Map', 'Math', 'Number', 'Object', 'Set', 'String', 'undefined']

/** The {#each} blocks with a list that can change, in the file's order. */
export function changingLists(view: ReadView): Node[] {
  const found: Node[] = []
  const { plain, fixed, derived } = namesOf(view)
  walkTree(view.ast.fragment, (node) => {
    if (node.type !== 'EachBlock') return
    const { name } = bare(node.expression)
    const list = derived.get(name) ?? node.expression
    const isPlain = plain.has(name)
    if (!isPlain && !readsOnly(list, fixed)) found.push(node)
    // Its items can hold the lists further in, which can change when it's written in place: [{ label: 'Open', polls: open }]
    if (isPlain || readsOnly(list, fixed, true)) addBound(node.context, fixed)
  })
  return found
}

/**
 * `plain` and `fixed` are the names the page doesn't follow. `plain`: the variables that aren't Svelte's state. `fixed`: the names
 * whose parts stay the same too, which are JavaScript's own, what's imported, and the variables written in place. What a function
 * or a class makes can change inside, like `const chat = new Chat()`, and so can what a .svelte.ts file exports. `derived` are
 * those of `$derived(…)`, with what's in it.
 */
function namesOf(view: ReadView): { plain: Set<string>; fixed: Set<string>; derived: Map<string, Node> } {
  const [plain, fixed, derived] = [new Set<string>(), new Set(GLOBALS), new Map<string, Node>()]
  for (const [name, from] of view.reading.imported) if (!/\.svelte(\.[jt]s)?$/.test(from)) fixed.add(name)
  for (const { id, init } of variablesIn(view)) {
    if (id.name && init && bare(init).callee?.name === '$derived') derived.set(id.name, bare(init).arguments[0])
    if (isState(init)) continue
    addBound(id, plain)
    if (init && ['ArrayExpression', 'ObjectExpression', 'Literal'].includes(bare(init).type)) addBound(id, fixed)
  }
  return { plain, fixed, derived }
}

/** The variables of the view's scripts, exported or not. Not `export let`, which is a prop. */
function variablesIn({ body }: ReadView): Node[] {
  return body.flatMap((statement): Node[] => {
    const exported: Node | null | undefined = statement.declaration
    return exported?.kind === 'let' ? [] : ((exported ?? statement).declarations ?? [])
  })
}

/** `$state([])`, `$state.raw([])`, `$derived(…)`, `$props()`, `new SvelteSet()`. Not Svelte 4's `let`: the page follows it too, and no-svelte-4 asks for $state there. */
function isState(init: Node | null): boolean {
  const callee: Node | undefined = init ? bare(init).callee : undefined
  return ['$state', '$derived', '$props', 'SvelteMap', 'SvelteSet'].includes(callee?.name ?? callee?.object?.name)
}

/**
 * Whether these names are all that decides a list's items and their order. What's written in place stays in its place, whatever
 * it holds: `[{ label: 'Votes', value: votes }]`. And a count moves nothing: `Array(stars)`, `{ length: stars }`. `inside`:
 * whether they're all that's in the items too.
 */
function readsOnly(list: Node, names: ReadonlySet<string>, inside = false): boolean {
  const own = declaredNames([list]) // its functions' parameters
  let only = true
  walkTree(list, (node, parent, key) => {
    const isInPlace = !inside && (node.type === 'Property' || (parent?.type === 'ArrayExpression' && node.type !== 'SpreadElement'))
    if (isInPlace || node.callee?.name === 'Array') return false
    if (node.type === 'Identifier' && isValue(parent, key) && !names.has(node.name) && !own.has(node.name)) only = false
  })
  return only
}

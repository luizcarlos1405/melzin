// Which of a view's code runs with some of it: what a rule needs that asks when a variable is set, as no-svelte-4 does.

import { bare, isFunction, isInside, isValue, walkTree, type Node } from '../script/tree.ts'

/**
 * The nodes that run when this code does, which has no markup in it: its own, and those of the functions that it calls, and that these call. A function it
 * only makes, like the one in { onvote: () => … }, runs later, and so does what an async one does after an await. An identifier is
 * among them when it stands for a value. `held`: what a name of the view's holds. `callsNow`: whether a call runs the function it's
 * given now, as polls.map(…) does, or later, as setTimeout(…) does.
 */
export function runningWith(code: unknown, held: (name: string) => readonly Node[], callsNow: (call: Node) => boolean): Node[] {
  const running: Node[] = []
  const called = new Set<Node>()

  const run = (part: unknown, isLater: (node: Node) => boolean = () => false): void =>
    walkTree(part, (node, parent, key) => {
      if (isFunction(node)) return false
      if (isLater(node)) return // but what it waits for runs now: load(), in polls = await load()
      if (node.type !== 'Identifier' || isValue(parent, key)) running.push(node)
      if (node.callee) for (const each of [node.callee, ...given(node)]) call(each)
    })

  const given = (node: Node): Node[] => (callsNow(node) ? node.arguments : [])

  /** Runs a function that's written there, that has a name, or that another made, as in const label = $derived(() => …). */
  const call = (value: Node): void => {
    const node = bare(value)
    if (called.has(node)) return
    called.add(node)
    if (isFunction(node)) run(node.body, node.async ? afterAwait(node.body) : undefined)
    else if (node.callee) for (const each of given(node)) call(each)
    else for (const each of valuesOf(node)) call(each)
  }

  /** What a name holds, and what one of an object's does: memory.label. */
  const valuesOf = (value: Node): readonly Node[] => {
    const node = bare(value)
    if (node.type === 'Identifier') return held(node.name)
    if (node.type !== 'MemberExpression') return []
    const properties: Node[] = valuesOf(node.object).flatMap((each) => bare(each).properties ?? [])
    // memory[way] may be any of them, and what's in { ...others } isn't known
    return properties.filter(({ key }) => key && (node.computed || key.name === node.property.name)).map((each) => each.value)
  }

  run(code)
  return running
}

/** What may not run when the code around it does: a branch of an if or a switch, what's after a && or a ?, a loop's body. */
const BRANCH = /^((If|Conditional)\w+\.(consequent|alternate)|LogicalExpression\.right|SwitchStatement\.cases|(For|While)\w*\.body)$/

/** Whether a node in an async function's body runs only once an await before it has ended, in the same branch or around it. */
function afterAwait(body: Node): (node: Node) => boolean {
  const branches = [body]
  const awaits: { on: Node; until: number }[] = []
  walkTree(body, (node, parent, key) => {
    if (isFunction(node)) return false
    if (BRANCH.test(`${parent?.type}.${key}`)) branches.push(node)
    if (node.type === 'AwaitExpression') awaits.push({ on: node, until: branches.findLast((each) => isInside(node, each))!.end })
  })
  return (node) => awaits.some(({ on, until }) => on.end <= node.end && node.end <= until && !isInside(node, on))
}

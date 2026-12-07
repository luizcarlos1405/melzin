// Reading a script's syntax tree, for the rules about plain JavaScript: whatever parsed it (Svelte's
// parser, or Vite's for a module) and whatever file it's in. Pure, and it knows no framework.

/** ESTree with TypeScript's nodes, loosely typed. */
export interface Node {
  type: string
  start: number
  end: number
  [key: string]: any
}

/** Where a node is: the node it's in, and that node's key it's under. */
export type Visit = (node: Node, parent: Node | undefined, key: string | undefined) => boolean | void

/** The keys of a node that hold no code: Svelte's parser adds them. */
const NOT_CODE = new Set(['loc', 'name_loc', 'metadata', 'parent'])

/** Visits every node under `root`, depth first. `visit` returns false to leave out a node's children. */
export function walkTree(root: unknown, visit: Visit): void {
  const go = (value: unknown, parent: Node | undefined, key: string | undefined): void => {
    if (value === null || typeof value !== 'object') return
    if (Array.isArray(value)) {
      for (const item of value) go(item, parent, key)
      return
    }
    const node = value as Node
    const isNode = typeof node.type === 'string'
    if (isNode && visit(node, parent, key) === false) return
    for (const each of Object.keys(node)) if (!NOT_CODE.has(each)) go(node[each], isNode ? node : parent, isNode ? each : key)
  }
  go(root, undefined, undefined)
}

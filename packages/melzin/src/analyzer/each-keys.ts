// What a view tells the items of its lists apart by: the keys of its {#each} blocks, each with its list's name
// (list-names.ts) and the paths from an item to what the key reads. `{#each poll.rows as { item } (item._id)}`
// keys 'rows' by 'item._id', and `{#each tags as tag (tag)}` keys 'tags' by the item itself, ''. Two items with one
// key are an error, so what makes up an item gives it a key of its own. Pure: it reads the view's tree.

import { listName, namesIn } from './list-names.ts'
import { bare, memberName, walkTree, type Node } from './rules/script/tree.ts'

/** What one of a view's {#each} blocks tells its items apart by. */
export interface ListKey {
  /** What the list is called in the data, whatever the view calls it; left out when the view makes it itself, like Object.entries(votes). */
  list?: string
  /** The paths from an item to what the key reads: none when the block has no key, or one like the item's place. */
  by: readonly string[]
}

/** What the {#each} blocks of a view key their lists by, once each: its markup, and the statements of its scripts. */
export function eachKeys(markup: Node, scripts: readonly Node[]): ListKey[] {
  const names = namesIn(markup, namesIn(scripts))
  const keys = new Map<string, ListKey>()
  walkTree(markup, (node) => {
    if (node.type !== 'EachBlock') return
    const list = listName(node.expression, names)
    const by = node.key ? [...new Set(readIn(node.key, new Map(boundIn(node.context, ''))))] : []
    // Of a list with no name, only its key says something
    if (list === undefined && by.length === 0) return
    const key: ListKey = { ...(list === undefined ? {} : { list }), by }
    keys.set(JSON.stringify(key), key)
  })
  return [...keys.values()]
}

const joined = (path: string, name: string) => (path === '' ? name : `${path}.${name}`)

/** The names that a block gives its item, or what's in it, with the path to each: `{ item, id: key }` has item at 'item' and key at 'id'. */
function boundIn(pattern: Node | null | undefined, path: string): [name: string, path: string][] {
  switch (pattern?.type) {
    case 'Identifier':
      return [[pattern.name, path]]
    case 'AssignmentPattern':
      return boundIn(pattern.left, path)
    case 'ObjectPattern':
      return pattern.properties.flatMap((each: Node) => {
        if (each.type === 'RestElement') return boundIn(each.argument, path)
        const name = each.computed ? undefined : (each.key.name ?? each.key.value)
        return typeof name === 'string' ? boundIn(each.value, joined(path, name)) : []
      })
    default:
      return [] // [name, value] of an object's entries, which has no path in the data
  }
}

/** The paths that an expression reads from those names. A function says nothing of what it makes, so what it's given counts. */
function readIn(expression: Node, names: ReadonlyMap<string, string>): string[] {
  const node = bare(expression)
  if (node.type === 'Identifier') return names.has(node.name) ? [names.get(node.name)!] : []
  if (node.type === 'MemberExpression') {
    const name = memberName(node)
    const from = readIn(node.object, names)
    return name === undefined ? [...from, ...readIn(node.property, names)] : from.map((path) => joined(path, name))
  }
  if (node.type === 'CallExpression') {
    const callee = bare(node.callee)
    // `day.getTime()` reads the day
    return [...(callee.type === 'MemberExpression' ? [callee.object] : []), ...node.arguments].flatMap((each: Node) => readIn(each, names))
  }
  return Object.values(node)
    .flat()
    .flatMap((each) => (each !== null && typeof each === 'object' && typeof (each as Node).type === 'string' ? readIn(each as Node, names) : []))
}

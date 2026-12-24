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

/** Whether `root` is, or has in it, a node like that. */
export function has(root: unknown, isIt: (node: Node) => boolean): boolean {
  let found = false
  walkTree(root, (node) => {
    found ||= isIt(node)
    return !found
  })
  return found
}

/** Whether a node is in another, or is it. */
export function isInside({ start, end }: Pick<Node, 'start' | 'end'>, outer: Pick<Node, 'start' | 'end'>): boolean {
  return outer.start <= start && end <= outer.end
}

/** What a pattern gives a value to: `a`, `poll.title`, and each of those in `{ a, b: [c] }` and `[a = 1, ...rest]`. */
export function targetsOf(pattern: Node | null | undefined): Node[] {
  switch (pattern?.type) {
    case 'ObjectPattern':
      return pattern.properties.flatMap((each: Node) => targetsOf(each.type === 'RestElement' ? each : each.value))
    case 'ArrayPattern':
      return pattern.elements.flatMap((each: Node | null) => targetsOf(each))
    case 'AssignmentPattern':
      return targetsOf(pattern.left)
    case 'RestElement':
      return targetsOf(pattern.argument)
    case 'TSParameterProperty':
      return targetsOf(pattern.parameter)
    default:
      return pattern ? [bare(pattern)] : []
  }
}

/** Adds the names a declaration's pattern binds: `a`, `{ a, b: [c] }`, `...rest`. */
export function addBound(pattern: Node | null | undefined, names: Set<string>): void {
  for (const each of targetsOf(pattern)) names.add(each.name)
}

/**
 * Every name the trees declare or import, in any scope. A global whose name is among them is taken for
 * the file's own: a `location` prop hides the browser's. It can miss a global, and never makes one up.
 */
export function declaredNames(roots: readonly unknown[]): Set<string> {
  const names = new Set<string>()
  walkTree(roots, (node) => {
    if (node.type === 'VariableDeclarator') addBound(node.id, names)
    else if (/^(Arrow)?Function|^TSDeclareFunction/.test(node.type)) {
      addBound(node.id, names)
      for (const each of node.params ?? []) addBound(each, names)
    } else if (/^(Class|TSEnum|TSModule)/.test(node.type)) addBound(node.id, names)
    else if (node.type === 'CatchClause') addBound(node.param, names)
    else if (/^Import\w*Specifier$/.test(node.type)) addBound(node.local, names)
  })
  return names
}

/** A use of one of the browser's globals: `location.hash` is ['location', 'hash'], and so is `window.location.hash`. */
export interface GlobalRead {
  path: readonly [string, ...string[]]
  node: Node
  parent: Node | undefined
  key: string | undefined
}

/** Every use of a global, each with its whole path. `declared`: the names that aren't globals here. `typeof x` uses nothing. */
export function globalReads(roots: readonly unknown[], declared: ReadonlySet<string>): GlobalRead[] {
  const found: GlobalRead[] = []
  walkTree(roots, (node, parent, key) => {
    if (node.type !== 'Identifier' && node.type !== 'MemberExpression') return
    if (node.type === 'Identifier' && !isValue(parent, key)) return
    // From the outermost part: location.hash.slice, not location
    if (parent?.type === 'MemberExpression' && key === 'object') return
    if (parent?.type === 'UnaryExpression' && parent.operator === 'typeof') return
    const path = pathOf(node, declared)
    if (path !== undefined) found.push({ path, node, parent, key })
  })
  return found
}

/** The path from a global, or undefined when it starts with anything else. */
function pathOf(node: Node, declared: ReadonlySet<string>): GlobalRead['path'] | undefined {
  let path: string[] = []
  for (let at = bare(node); ; at = bare(at.object)) {
    if (at.type === 'Identifier') {
      if (declared.has(at.name)) return undefined
      path.unshift(at.name)
      while (path.length > 1 && ['window', 'globalThis', 'self'].includes(path[0]!)) path.shift()
      return path as [string, ...string[]]
    }
    if (at.type !== 'MemberExpression') return undefined
    const name = memberName(at)
    // What it's indexed by isn't known, so what's read is what it's in: localStorage[key]
    path = name === undefined ? [] : [name, ...path]
  }
}

/** The name a member is read by: hash, for `location.hash` and `location['hash']`. Undefined when it's worked out. */
export function memberName({ computed, property }: Node): string | undefined {
  if (!computed) return property.name
  return typeof property.value === 'string' ? property.value : undefined
}

/** The types of the nodes that are functions. */
export const FUNCTIONS = ['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration']

export function isFunction(node: Node | null | undefined): node is Node & { params: Node[] } {
  return FUNCTIONS.includes(node?.type ?? '')
}

/** An expression without what changes nothing in it: parentheses, the chain of `a?.b`, `as` and `!`. */
export function bare(node: Node): Node {
  let at = node
  while (/^(ChainExpression|ParenthesizedExpression|TSNonNullExpression|TSAsExpression|TSSatisfiesExpression|TSTypeAssertion)$/.test(at.type)) at = at.expression
  return at
}

/** Whether an identifier there stands for a value, rather than being a key, a member's name, a label or a type's. */
export function isValue(parent: Node | undefined, key: string | undefined): boolean {
  if (parent === undefined) return true
  switch (parent.type) {
    case 'MemberExpression':
      return key === 'object' || parent.computed
    case 'Property':
    case 'PropertyDefinition':
    case 'MethodDefinition':
      return key === 'value' || parent.computed
    case 'LabeledStatement':
    case 'BreakStatement':
    case 'ContinueStatement':
    case 'ImportSpecifier':
    case 'ImportDefaultSpecifier':
    case 'ImportNamespaceSpecifier':
    case 'ExportSpecifier':
    case 'MetaProperty':
      return false
    default:
      return !parent.type.startsWith('TS') || (/^TS(As|NonNull|Satisfies|Instantiation)Expression$|^TS(TypeAssertion|EnumMember|ExportAssignment)$/.test(parent.type) && key !== 'id')
  }
}

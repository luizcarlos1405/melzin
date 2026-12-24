// The Svelte analyzer: reads a view's .svelte file, with the project's own Svelte compiler, for what
// the catalog lists: its props, callbacks and snippets, with their types, defaults and docs; the
// types they use; its imports; its <svg> elements; and its stage. The isolation rules (rules/) start
// from the same reading, readView. Svelte's parser keeps TypeScript's nodes, so types are read as
// they're written, with no TypeScript compiler, and nothing in the view runs. It's the only module in
// src/ that loads svelte/compiler (decision 11).
//
// Props are read from `let { … }: Props = $props()` or `$props() as Props` (or `satisfies Props`),
// where Props is an interface, a type alias or a type written in place; in JavaScript, from a JSDoc
// @type on that line, or a @typedef with @property lines; and from the legacy `export let` and
// `export { klass as class }`, with $$restProps as a rest prop. Defaults and $bindable() come from
// the destructuring, and docs from the JSDoc comment just before each member. What it can't read,
// such as a props type imported from another file, it says in `unread` rather than guess.

import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type * as Svelte from 'svelte/compiler'
import { asksAbout } from './asks.ts'
import { has, walkTree, type Node } from './rules/script/tree.ts'
import { withoutStyles } from './rules/text.ts'
import { CALLBACK_NAME, stageOf, type ImportInfo, type PropInfo, type TypeInfo, type ViewInfo } from './types.ts'

/** What the analyzer uses of Svelte's compiler. */
export type Compiler = Pick<typeof Svelte, 'parse'>

const compilers = new Map<string, Promise<typeof Svelte>>()

/**
 * The project's own Svelte compiler, found as the server finds its Svelte: in the node_modules folders
 * from the root up. Loaded once for each root.
 */
export function loadCompiler(root: string): Promise<typeof Svelte> {
  let compiler = compilers.get(root)
  if (compiler === undefined) {
    compiler = Promise.resolve().then(() => requireCompiler(root))
    compilers.set(root, compiler)
    compiler.catch(() => compilers.delete(root))
  }
  return compiler
}

export function requireCompiler(root: string): typeof Svelte {
  for (let folder = root; ; folder = dirname(folder)) {
    // Its CommonJS build: one file, which Node and Bun load quickly
    if (existsSync(join(folder, 'node_modules', 'svelte', 'package.json'))) return createRequire(join(folder, 'package.json'))('svelte/compiler') as typeof Svelte
    if (dirname(folder) === folder) throw new Error(`there's no Svelte in ${root} or a folder above it`)
  }
}

/** A view's file, parsed, with its props read: what the catalog and the rules start from. */
export interface ReadView {
  ast: Root
  scripts: Node[]
  body: Node[]
  reading: Reading
  imports: ImportInfo[]
  takes: PropsRead
}

/** Parses a view and reads its props. Throws when it doesn't parse, with where and why. */
export function readView(compiler: Compiler, text: string, file: string): ReadView {
  const source = text.replace(/^\uFEFF/, '') // a byte order mark, which the parser's places don't count
  const ast = parseView(compiler, source, file)
  const scripts = [ast.module, ast.instance].filter((script): script is Node => script !== null && script !== undefined)
  const body: Node[] = scripts.flatMap((script) => script.content.body)
  const reading = readingOf(compiler, source, ast.comments ?? [])
  const imports = importsOf(body, reading)
  declareTypes(body, reading)
  declareTypedefs(reading)
  const takes: PropsRead = ast.instance ? propsOf(ast.instance.content.body, reading) : { props: [], extends: [], unnamed: false }
  // Svelte 4's $$restProps: the props it doesn't name, passed on
  if (takes.rest === undefined && has([ast.instance, ast.fragment], (node) => node.name === '$$restProps')) takes.rest = '$$restProps'
  return { ast, scripts, body, reading, imports, takes }
}

function readingOf(compiler: Compiler, source: string, comments: readonly Node[]): Reading {
  return {
    compiler,
    source,
    comments: comments.filter((comment) => comment.type === 'Block').sort((a, b) => a.start - b.start),
    declared: new Map(),
    imported: new Map(),
    merged: new Set(),
    unread: [],
  }
}

/** The types that a module's JSDoc declares, by name: its types are TypeScript's, which Svelte's compiler parses. */
export function typedefsOf(compiler: Compiler, source: string, comments: readonly Node[]): ReadonlyMap<string, Declared> {
  const reading = readingOf(compiler, source, comments)
  declareTypedefs(reading)
  return reading.declared
}

/** What a view's file says. Throws when it doesn't parse, with where and why. */
export function analyzeSvelte(compiler: Compiler, source: string, file: string): ViewInfo {
  const view = readView(compiler, source, file)
  const { ast, scripts, reading, imports, takes } = view
  const rendered = renderedNames(ast.fragment)
  const asks = asksAbout(view)
  /** Whether a type says if a prop can be left out. Where none does, the view does by asking about it. */
  const isTyped = (prop: Prop) => takes.call?.typed === true || prop.type !== undefined || prop.typeText !== undefined
  const props: PropInfo[] = []
  const callbacks: PropInfo[] = []
  const snippets: PropInfo[] = []
  const used = new Set<string>()
  for (const prop of takes.props) {
    const info = propInfo(prop)
    if (prop.type !== undefined) referencesIn(prop.type.node, used)
    const typedSnippet = prop.type === undefined ? prop.typeText === undefined && prop.name === 'children' : isSnippet(prop.type, reading)
    if (typedSnippet || rendered.has(prop.local ?? prop.name)) snippets.push(info)
    else if (isCallback(prop, reading)) callbacks.push(asks(prop) ? { ...info, optional: info.optional || !isTyped(prop), askedAbout: true } : info)
    else props.push(info)
  }
  if (imports.some((entry) => entry.specifier === 'svelte' && entry.names.includes('createEventDispatcher'))) {
    reading.unread.push("it sends events with createEventDispatcher, which the analyzer doesn't list: a Svelte 5 view sends them through callback props")
  }

  const generics = attribute(ast.instance, 'generics')
  const taken = { props, callbacks, snippets, ...(takes.rest === undefined ? {} : { rest: takes.rest }), extends: takes.extends }
  return {
    file,
    language: scripts.length === 0 ? 'none' : scripts.some(isTypeScript) ? 'ts' : 'js',
    ...(generics === undefined ? {} : { generics }),
    ...taken,
    types: typesUsed(used, reading),
    imports,
    svgs: countSvgs(ast.fragment),
    unread: reading.unread,
    stage: stageOf(taken, takes.unnamed),
  }
}

/** A type's node, with the text its offsets are in: the view's, or a JSDoc type's parsed on its own. */
export interface TypeNode {
  node: Node
  source: string
}

/** An interface, a type alias or a JSDoc @typedef declared in the view. */
export type Declared =
  | { kind: 'interface'; name: string; node: Node; source: string }
  | { kind: 'alias'; name: string; node: Node; source: string }
  | { kind: 'typedef'; name: string; type?: TypeNode; text?: string; members?: Member[] }

/** A member of the props' type, as read. */
export interface Member {
  name: string
  type?: TypeNode
  /** The type as written, when it isn't TypeScript's syntax (a JSDoc type, like `?string`). */
  typeText?: string
  optional: boolean
  doc?: string
  /** Where the view declares it. */
  at?: { start: number; end: number }
}

/** A prop, from its type and its destructuring. */
export interface Prop extends Member {
  /** The name the view's code calls it by, when the destructuring renames it. */
  local?: string
  default?: string
  /** Its default, as the view's code has it. */
  defaultNode?: Node
  bindable?: boolean
}

export interface Reading {
  compiler: Compiler
  source: string
  /** The scripts' block comments, in order: the JSDoc ones hold docs and JavaScript's types. */
  comments: Node[]
  declared: Map<string, Declared>
  /** Where each imported name comes from: its specifier. */
  imported: Map<string, string>
  /** The declared types read as the props themselves: they aren't listed among the types. */
  merged: Set<string>
  unread: string[]
}

/** What a type says the props are. `ok`: it could be read; the parts of it that couldn't are in `extends`. */
interface Read {
  members: Member[]
  extends: string[]
  ok: boolean
}

export interface PropsRead {
  props: Prop[]
  extends: string[]
  rest?: string
  /** It takes props the analyzer couldn't name. */
  unnamed: boolean
  /** Where it calls $props(), and whether that has a type. */
  call?: { statement: Node; declarator: Node; typed: boolean }
  /** The type of what $props() gives, as written. */
  type?: TypeNode
}

/**
 * A view's syntax tree, without its style when Svelte can't parse that: it only takes CSS, and the
 * project can write its styles in SCSS, which a preprocessor compiles first.
 */
function parseView(compiler: Compiler, source: string, file: string): Root {
  try {
    return parse(compiler, source, file)
  } catch {
    return parse(compiler, withoutStyles(source), file)
  }
}

function parse(compiler: Compiler, source: string, file: string): Root {
  try {
    return compiler.parse(source, { modern: true, filename: file }) as unknown as Root
  } catch (error) {
    const start = (error as { start?: { line?: number; column?: number } }).start
    const where = typeof start?.line === 'number' && typeof start.column === 'number' ? ` at ${start.line}:${start.column + 1}` : ''
    const message = error instanceof Error ? error.message.split('\n')[0]!.trim() : String(error)
    throw new Error(`it doesn't parse${where}: ${message}`)
  }
}

export interface Root {
  css?: Node | null
  instance?: Node | null
  module?: Node | null
  /** What <svelte:options> says. */
  options?: { customElement?: unknown } | null
  fragment: Node
  comments?: Node[]
}

export function isTypeScript(script: Node): boolean {
  const lang = attribute(script, 'lang') ?? attribute(script, 'type')
  return lang !== undefined && /^(ts|typescript|text\/typescript)$/i.test(lang)
}

/** A script's attribute written as plain text, like lang="ts". */
function attribute(script: Node | null | undefined, name: string): string | undefined {
  const found = (script?.attributes as Node[] | undefined)?.find((each) => each.type === 'Attribute' && each.name === name)
  if (!Array.isArray(found?.value)) return undefined
  return (found.value as Node[]).map((part) => (part.type === 'Text' ? part.data : '')).join('')
}

// ---------------------------------------------------------------- imports and declared types

function importsOf(body: Node[], reading: Reading): ImportInfo[] {
  const imports: ImportInfo[] = []
  for (const statement of body) {
    if (statement.type !== 'ImportDeclaration' || typeof statement.source?.value !== 'string') continue
    const specifier: string = statement.source.value
    const names: string[] = []
    for (const each of (statement.specifiers ?? []) as Node[]) {
      const local: string = each.local?.name
      reading.imported.set(local, specifier)
      const type = statement.importKind === 'type' || each.importKind === 'type' ? 'type ' : ''
      if (each.type === 'ImportDefaultSpecifier') names.push(`${type}${local}`)
      else if (each.type === 'ImportNamespaceSpecifier') names.push(`${type}* as ${local}`)
      else {
        const imported = keyName(each.imported) ?? local
        names.push(`${type}${imported === local ? local : `${imported} as ${local}`}`)
      }
    }
    imports.push({ specifier, names })
  }
  return imports
}

function declareTypes(body: Node[], reading: Reading): void {
  for (const statement of body) {
    const node = statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration' ? statement.declaration : statement
    const name = node?.id?.name
    if (typeof name !== 'string') continue
    if (node.type === 'TSInterfaceDeclaration') reading.declared.set(name, { kind: 'interface', name, node, source: reading.source })
    else if (node.type === 'TSTypeAliasDeclaration') reading.declared.set(name, { kind: 'alias', name, node, source: reading.source })
  }
}

/** JavaScript's types: `@typedef {{ … }} Name`, or `@typedef {Object} Name` with @property lines. */
function declareTypedefs(reading: Reading): void {
  for (const comment of reading.comments) {
    if (!comment.value.startsWith('*')) continue
    let current: Extract<Declared, { kind: 'typedef' }> | undefined
    for (const tag of jsdocTags(comment.value)) {
      if (tag.name === 'typedef') {
        const [type, rest] = braced(tag.text)
        const name = rest.trim().split(/\s+/)[0]
        if (!name) continue
        current = { kind: 'typedef', name }
        if (type !== undefined && !/^object$/i.test(type.trim())) {
          const parsed = parseType(reading, type)
          if (parsed) current.type = parsed
          else current.text = type.trim()
        }
        reading.declared.set(name, current)
      } else if ((tag.name === 'property' || tag.name === 'prop') && current !== undefined && current.type === undefined && current.text === undefined) {
        const member = propertyTag(tag.text, reading)
        if (member !== undefined) (current.members ??= []).push(member)
      }
    }
  }
}

/** A @property line: `{string} name A doc.`, `{string} [name] …` (optional), `{string} [name=default] …`. */
function propertyTag(text: string, reading: Reading): Member | undefined {
  const [type, rest] = braced(text)
  const match = /^\s*(?:\[\s*([^\]=\s]+)\s*(?:=[^\]]*)?\]|([^\s[\]]+))\s*(?:-\s+)?([\s\S]*)$/.exec(rest)
  const name = match?.[1] ?? match?.[2]
  if (name === undefined || name.includes('.')) return undefined // a member of a member
  const member: Member = { name, optional: match?.[1] !== undefined || (type?.trim().endsWith('=') ?? false) }
  if (type !== undefined) {
    const written = type.trim().replace(/=$/, '')
    const parsed = parseType(reading, written)
    if (parsed) member.type = parsed
    else member.typeText = written
  }
  const doc = flatten(match?.[3] ?? '')
  if (doc !== '') member.doc = doc
  return member
}

/** A type's text, parsed as TypeScript on its own; undefined when it isn't TypeScript's syntax. */
function parseType(reading: Reading, text: string): TypeNode | undefined {
  const source = `<script lang="ts">type T = ${text}\n</script>`
  try {
    const ast = reading.compiler.parse(source, { modern: true }) as unknown as Root
    const statements: Node[] = ast.instance?.content.body ?? []
    const node: Node | undefined = statements[0]?.typeAnnotation
    return statements.length === 1 && node !== undefined ? { node, source } : undefined
  } catch {
    return undefined
  }
}

// ---------------------------------------------------------------- props

/** The props, from `$props()` and from the legacy `export let` and `export { klass as class }`. */
function propsOf(body: Node[], reading: Reading): PropsRead {
  const read: PropsRead = { props: [], extends: [], unnamed: false }
  for (const statement of body) {
    if (statement.type === 'VariableDeclaration') {
      const declarator = (statement.declarations as Node[]).find((each) => isPropsCall(each.init))
      if (declarator !== undefined) runesProps(statement, declarator, reading, read)
    } else if (statement.type === 'ExportNamedDeclaration' && statement.declaration?.type === 'VariableDeclaration' && statement.declaration.kind !== 'const') {
      legacyProps(statement, reading, read)
    } else if (statement.type === 'ExportNamedDeclaration' && !statement.declaration && !statement.source) {
      exportedProps(statement, body, reading, read)
    }
  }
  return read
}

/** What can wrap `$props()`: `as`, `satisfies`, `<Props>` and `!`, and parentheses. */
const CASTS = ['TSAsExpression', 'TSSatisfiesExpression', 'TSTypeAssertion', 'TSNonNullExpression', 'ParenthesizedExpression']

/** `$props()`, or `$props()` cast: `$props() as Props`, `$props() satisfies Props`. */
function isPropsCall(node: Node | null | undefined): boolean {
  let call = node
  while (call !== null && call !== undefined && CASTS.includes(call.type)) call = call.expression
  return call?.type === 'CallExpression' && call.callee?.type === 'Identifier' && call.callee.name === '$props'
}

/** The type a cast gives `$props()`, the outermost: Props in `$props() as unknown as Props`. */
function castType(node: Node): Node | undefined {
  for (let cast: Node | undefined = node; cast !== undefined && CASTS.includes(cast.type); cast = cast.expression) {
    if (cast.typeAnnotation) return cast.typeAnnotation
  }
  return undefined
}

/** `let { a, b = 1, ...rest }: Props = $props()`, or `let props: Props = $props()`, or the type in a cast. */
function runesProps(statement: Node, declarator: Node, reading: Reading, read: PropsRead): void {
  const pattern: Node = declarator.id
  let type: TypeNode | undefined
  read.call = { statement, declarator, typed: true }
  const annotation: Node | undefined = pattern.typeAnnotation?.typeAnnotation ?? castType(declarator.init)
  if (annotation !== undefined) type = { node: annotation, source: reading.source }
  else {
    const typeTag = jsdocTags(jsdocBefore(statement.start, reading, /^\*[^]*@type\b/)?.value ?? '').find((tag) => tag.name === 'type')
    const [written] = braced(typeTag?.text ?? '')
    read.call.typed = written !== undefined
    if (written !== undefined) {
      type = parseType(reading, written)
      if (type === undefined) reading.unread.push(`its JSDoc type {${flatten(written)}} isn't TypeScript's syntax, so the props' types aren't read`)
    }
  }

  if (type !== undefined) read.type = type
  const fromType: Read = type === undefined ? { members: [], extends: [], ok: true } : membersOf(type, reading)
  if (type !== undefined && !fromType.ok) reading.unread.push(unreadType(type, reading))
  read.extends.push(...fromType.extends)

  const taken = pattern.type === 'ObjectPattern' ? destructured(pattern, reading) : { props: [] as Prop[] }
  if (taken.rest !== undefined) read.rest = taken.rest
  if (pattern.type !== 'ObjectPattern' && (type === undefined || !fromType.ok)) {
    read.unnamed = true
    const name = pattern.type === 'Identifier' ? `, ${pattern.name}` : ''
    if (type === undefined) reading.unread.push(`it takes its props as one object${name}, with no type, so the analyzer can't name them`)
  }
  // The type's members in its order, then the names only the destructuring has
  const byName = new Map(taken.props.map((prop) => [prop.name, prop]))
  for (const member of fromType.members) {
    const prop: Prop = { ...member, ...byName.get(member.name), optional: member.optional }
    if (member.doc !== undefined) prop.doc = member.doc
    read.props.push(prop)
    byName.delete(member.name)
  }
  const isAttribute = type !== undefined && isAttributes(fromType.ok ? fromType.extends : [oneLine(type)])
  for (const prop of byName.values()) read.props.push({ ...prop, optional: prop.default !== undefined || isAttribute })
}

/** Whether these types, which the view doesn't declare, are an element's attributes, which can all be left out: `HTMLButtonAttributes`, `Omit<HTMLAttributes<HTMLDivElement>, 'class'>`. */
function isAttributes(types: string[]): boolean {
  return types.length > 0 && types.every((type) => /^(\w+<)*((HTML|SVG|MathML|DOM)\w*Attributes|SvelteHTMLElements)\b[^&{]*$/.test(type))
}

/** What the analyzer says of a props type it can't read. */
function unreadType(type: TypeNode, reading: Reading): string {
  const text = oneLine(type)
  const name = type.node.type === 'TSTypeReference' && type.node.typeName?.type === 'Identifier' ? (type.node.typeName.name as string) : undefined
  const from = name === undefined ? undefined : reading.imported.get(name)
  if (from !== undefined) return `the props' type, ${text}, is imported from ${from}: their types and docs are there`
  if (type.node.type === 'TSImportType') return `the props' type, ${text}, is in another file: their types and docs are there`
  const declared = name === undefined ? undefined : reading.declared.get(name)
  const is = declared?.kind === 'alias' ? `, is ${oneLine({ node: declared.node.typeAnnotation, source: declared.source })}, which` : ''
  return `the props' type, ${text}${is} isn't an interface or an object's type of the view's own, so the analyzer doesn't list it prop by prop`
}

/** The props a destructuring names, with their defaults, and its ...rest. */
function destructured(pattern: Node, reading: Reading): { props: Prop[]; rest?: string } {
  const props: Prop[] = []
  let rest: string | undefined
  for (const property of pattern.properties as Node[]) {
    if (property.type === 'RestElement') {
      if (property.argument?.type === 'Identifier') rest = property.argument.name
      continue
    }
    const name = property.computed ? undefined : keyName(property.key)
    if (name === undefined) continue
    const prop: Prop = { name, optional: false }
    let value: Node = property.value
    if (value?.type === 'AssignmentPattern') {
      const right: Node = value.right
      if (right.type === 'CallExpression' && right.callee?.type === 'Identifier' && right.callee.name === '$bindable') {
        prop.bindable = true
        const first: Node | undefined = right.arguments[0]
        if (first !== undefined) {
          prop.default = reading.source.slice(first.start, first.end)
          prop.defaultNode = first
        }
      } else {
        prop.default = reading.source.slice(right.start, right.end)
        prop.defaultNode = right
      }
      value = value.left
    }
    if (value?.type === 'Identifier' && value.name !== name) prop.local = value.name
    const doc = docBefore(property.start, reading)
    if (doc !== undefined) prop.doc = doc
    props.push(prop)
  }
  return rest === undefined ? { props } : { props, rest }
}

/** Svelte 4's `export let name: Type = value`, each with its JSDoc: a doc, and a @type in JavaScript. */
function legacyProps(statement: Node, reading: Reading, read: PropsRead): void {
  for (const declarator of statement.declaration.declarations as Node[]) {
    if (declarator.id?.type === 'Identifier') read.props.push(legacyProp(statement, declarator, declarator.id.name, reading))
  }
}

/**
 * Svelte 4's `let klass = ''` with `export { klass as class }`: a prop by the name it's exported as. A
 * const or a function it exports isn't one, as with `export const`.
 */
function exportedProps(statement: Node, body: Node[], reading: Reading, read: PropsRead): void {
  for (const specifier of (statement.specifiers ?? []) as Node[]) {
    const local: unknown = specifier.local?.name
    const name = keyName(specifier.exported)
    const declaration = body.find((each) => each.type === 'VariableDeclaration' && each.kind !== 'const' && (each.declarations as Node[]).some((declarator) => declarator.id?.name === local))
    const declarator = (declaration?.declarations as Node[] | undefined)?.find((each) => each.id?.type === 'Identifier' && each.id.name === local)
    if (declaration === undefined || declarator === undefined || name === undefined) continue
    const prop = legacyProp(declaration, declarator, name, reading)
    if (name !== local) prop.local = declarator.id.name
    read.props.push(prop)
  }
}

/** A legacy prop, from its `let`: its type, or its JSDoc's @type; its value, as its default; its JSDoc's doc. */
function legacyProp(statement: Node, declarator: Node, name: string, reading: Reading): Prop {
  const comment = jsdocBefore(statement.start, reading)
  const typeTag = jsdocTags(comment?.value ?? '').find((tag) => tag.name === 'type')
  const [written] = braced(typeTag?.text ?? '')
  const prop: Prop = { name, optional: declarator.init !== null && declarator.init !== undefined, at: { start: declarator.start, end: declarator.end } }
  const annotation: Node | undefined = declarator.id.typeAnnotation?.typeAnnotation
  if (annotation !== undefined) prop.type = { node: annotation, source: reading.source }
  else if (written !== undefined) {
    const parsed = parseType(reading, written)
    if (parsed) prop.type = parsed
    else prop.typeText = flatten(written)
  }
  if (prop.optional) {
    prop.default = reading.source.slice(declarator.init.start, declarator.init.end)
    prop.defaultNode = declarator.init
  }
  const doc = comment === undefined ? undefined : jsdocText(comment.value)
  if (doc !== undefined) prop.doc = doc
  return prop
}

/** Whether a default is plainly no function. `null` can be: none yet, as with `undefined`. */
function isPlainValue(node: Node | undefined): boolean {
  if (node?.raw === 'null') return false
  return ['Literal', 'ArrayExpression', 'ObjectExpression', 'TemplateLiteral', 'UnaryExpression', 'BinaryExpression'].includes(node?.type ?? '')
}

// ---------------------------------------------------------------- reading types

/** The members a type gives the props: an object's type, or an interface or alias declared in the view, through `&` and `extends`. */
function membersOf(type: TypeNode, reading: Reading, depth = 0): Read {
  const { node, source } = type
  if (depth > 8) return { members: [], extends: [], ok: false }
  switch (node.type) {
    case 'TSTypeLiteral':
      return membersIn(node.members, source, reading)
    case 'TSParenthesizedType':
      return membersOf({ node: node.typeAnnotation, source }, reading, depth + 1)
    case 'TSIntersectionType': {
      const read: Read = { members: [], extends: [], ok: true }
      for (const part of node.types as Node[]) {
        const each = membersOf({ node: part, source }, reading, depth + 1)
        if (each.ok) {
          read.members.push(...each.members)
          read.extends.push(...each.extends)
        } else {
          read.extends.push(oneLine({ node: part, source }))
        }
      }
      return read
    }
    case 'TSTypeReference': {
      // A generic one, like Props<T>, too: its members' types are read as written, T and all
      const name = node.typeName?.type === 'Identifier' ? (node.typeName.name as string) : undefined
      const declared = name === undefined ? undefined : reading.declared.get(name)
      if (declared === undefined) return { members: [], extends: [], ok: false }
      reading.merged.add(declared.name)
      return membersOfDeclared(declared, reading, depth + 1)
    }
    default:
      return { members: [], extends: [], ok: false }
  }
}

function membersOfDeclared(declared: Declared, reading: Reading, depth: number): Read {
  if (declared.kind === 'alias') return membersOf({ node: declared.node.typeAnnotation, source: declared.source }, reading, depth)
  if (declared.kind === 'typedef') {
    if (declared.type !== undefined) return membersOf(declared.type, reading, depth)
    return { members: declared.members ?? [], extends: [], ok: declared.text === undefined }
  }
  const read = membersIn(declared.node.body.body, declared.source, reading)
  // What it extends: an interface or alias of the view's own, read, generic or not; anything else, named
  for (const heritage of (declared.node.extends ?? []) as Node[]) {
    const name = heritage.expression?.type === 'Identifier' ? (heritage.expression.name as string) : undefined
    const base = name === undefined ? undefined : reading.declared.get(name)
    const each = base === undefined ? undefined : membersOfDeclared(base, reading, depth + 1)
    if (base !== undefined && each?.ok) {
      reading.merged.add(base.name)
      read.members.unshift(...each.members.filter((member) => !read.members.some((own) => own.name === member.name)))
      read.extends.push(...each.extends)
    } else {
      read.extends.push(oneLine({ node: heritage, source: declared.source }))
    }
  }
  return read
}

/** An object type's members: its properties and methods; its index signatures go in `extends`. */
function membersIn(nodes: Node[], source: string, reading: Reading): Read {
  const read: Read = { members: [], extends: [], ok: true }
  for (const node of nodes) {
    if (node.type === 'TSIndexSignature') {
      read.extends.push(oneLine({ node, source }))
      continue
    }
    if (node.type !== 'TSPropertySignature' && node.type !== 'TSMethodSignature') continue
    const name = node.computed ? undefined : keyName(node.key)
    if (name === undefined) continue
    const member: Member = { name, optional: node.optional === true }
    if (source === reading.source) member.at = { start: node.start, end: node.end }
    if (node.type === 'TSMethodSignature') {
      // onvote(vote: Vote): void is the function type (vote: Vote) => void
      const parameters = (node.parameters as Node[]).map((parameter) => squash(source.slice(parameter.start, parameter.end))).join(', ')
      const returns = node.typeAnnotation?.typeAnnotation ? oneLine({ node: node.typeAnnotation.typeAnnotation, source }) : 'void'
      const written = `(${parameters}) => ${returns}`
      const parsed = parseType(reading, written)
      if (parsed) member.type = parsed
      else member.typeText = written
    } else if (node.typeAnnotation?.typeAnnotation) {
      member.type = { node: node.typeAnnotation.typeAnnotation, source }
    }
    const doc = source === reading.source ? docBefore(node.start, reading) : undefined
    if (doc !== undefined) member.doc = doc
    read.members.push(member)
  }
  return read
}

/** A prop that sends something out: `on…`, with a function's type, or a type that isn't known to be anything else. */
function isCallback(prop: Prop, reading: Reading): boolean {
  if (!CALLBACK_NAME.test(prop.name)) return false
  if (prop.type !== undefined) return isFunction(prop.type, reading) !== false
  if (prop.typeText !== undefined) return true
  return !isPlainValue(prop.defaultNode)
}

/** Whether a type is a function's: true, false, or undefined when it can't be told (a type from elsewhere). */
function isFunction(type: TypeNode, reading: Reading, depth = 0): boolean | undefined {
  const { node, source } = type
  if (depth > 8) return undefined
  switch (node.type) {
    case 'TSFunctionType':
    case 'TSConstructorType':
      return true
    case 'TSParenthesizedType':
      return isFunction({ node: node.typeAnnotation, source }, reading, depth + 1)
    case 'TSUnionType':
      return isOne((node.types as Node[]).filter((part) => !isNullish(part)).map((part) => isFunction({ node: part, source }, reading, depth + 1)))
    case 'TSTypeLiteral':
      return hasCall(node.members)
    case 'TSTypeReference':
      return isFunctionNamed(node.typeName, reading, depth)
    case 'TSAnyKeyword':
    case 'TSUnknownKeyword':
      return undefined
    default:
      // Keywords, literals, arrays, tuples, readonly, keyof, templates, mapped types: not functions
      return /^TS(\w+Keyword|LiteralType|ArrayType|TupleType|TypeOperator|TemplateLiteralType|MappedType)$/.test(node.type) ? false : undefined
  }
}

/** The same, for a type by its name. */
function isFunctionNamed(type: Node | undefined, reading: Reading, depth: number): boolean | undefined {
  if (type?.type !== 'Identifier') return undefined
  const name: string = type.name
  if (name === 'Function') return true
  if (['Array', 'ReadonlyArray', 'Record', 'Map', 'Set', 'Date', 'Promise', 'Snippet'].includes(name)) return false
  const declared = reading.declared.get(name)
  switch (declared?.kind) {
    case 'alias':
      return isFunction({ node: declared.node.typeAnnotation, source: declared.source }, reading, depth + 1)
    case 'interface': {
      // It's what it extends too: interface SubmitHandler extends EventHandler<SubmitEvent> {}
      const heritage = (declared.node.extends ?? []) as Node[]
      return hasCall(declared.node.body.body) || (depth > 8 ? undefined : isOne(heritage.map((each) => isFunctionNamed(each.expression, reading, depth + 1))))
    }
    case 'typedef':
      return declared.type === undefined ? (declared.members === undefined ? undefined : false) : isFunction(declared.type, reading, depth + 1)
    default:
      return undefined
  }
}

/** Whether a type's members say how it's called: `{ (vote: Vote): void }`. */
function hasCall(members: Node[]): boolean {
  return members.some((member) => member.type === 'TSCallSignatureDeclaration')
}

/** Whether one of these is true, when some can't be told. */
function isOne(each: (boolean | undefined)[]): boolean | undefined {
  return each.includes(true) || (each.includes(undefined) ? undefined : false)
}

/** A Snippet, or a Snippet or nothing. */
function isSnippet(type: TypeNode, reading: Reading, depth = 0): boolean {
  const { node, source } = type
  if (depth > 8) return false
  if (node.type === 'TSParenthesizedType') return isSnippet({ node: node.typeAnnotation, source }, reading, depth + 1)
  if (node.type === 'TSUnionType') {
    const parts = (node.types as Node[]).filter((part) => !isNullish(part))
    return parts.length > 0 && parts.every((part) => isSnippet({ node: part, source }, reading, depth + 1))
  }
  if (node.type === 'TSImportType') return node.qualifier?.type === 'Identifier' && node.qualifier.name === 'Snippet'
  if (node.type !== 'TSTypeReference') return false
  const name = node.typeName?.type === 'Identifier' ? node.typeName.name : node.typeName?.type === 'TSQualifiedName' ? node.typeName.right?.name : undefined
  if (name === 'Snippet') return true
  const declared = typeof name === 'string' ? reading.declared.get(name) : undefined
  return declared?.kind === 'alias' ? isSnippet({ node: declared.node.typeAnnotation, source: declared.source }, reading, depth + 1) : false
}

function isNullish(node: Node): boolean {
  return node.type === 'TSUndefinedKeyword' || node.type === 'TSNullKeyword' || node.type === 'TSVoidKeyword'
}

/** The names a type refers to, leftmost for `A.B`. */
function referencesIn(node: unknown, found: Set<string>): void {
  walkTree(node, (each) => {
    if (each.type === 'TSTypeReference') {
      let name: Node | undefined = each.typeName
      while (name?.type === 'TSQualifiedName') name = name.left
      if (name?.type === 'Identifier') found.add(name.name)
    } else if (each.type === 'TSExpressionWithTypeArguments' && each.expression?.type === 'Identifier') {
      found.add(each.expression.name)
    }
    return true
  })
}

/** The types declared in the view that the props use, and the ones those use, in the order they're met. */
function typesUsed(used: Set<string>, reading: Reading): TypeInfo[] {
  const types: TypeInfo[] = []
  const queue = [...used]
  const seen = new Set<string>()
  while (queue.length > 0) {
    const name = queue.shift()!
    if (seen.has(name)) continue
    seen.add(name)
    const declared = reading.declared.get(name)
    if (declared === undefined) continue
    const more = new Set<string>()
    if (declared.kind === 'typedef') {
      if (declared.type !== undefined) referencesIn(declared.type.node, more)
      for (const member of declared.members ?? []) if (member.type !== undefined) referencesIn(member.type.node, more)
    } else {
      referencesIn(declared.node, more)
    }
    more.delete(name)
    queue.push(...more)
    if (!reading.merged.has(name)) types.push(typeInfo(declared, reading))
  }
  return types
}

function typeInfo(declared: Declared, reading: Reading): TypeInfo {
  const info: TypeInfo = { name: declared.name, text: '' }
  let members: Member[] | undefined
  if (declared.kind === 'typedef') {
    if (declared.type !== undefined) {
      info.text = `type ${declared.name} = ${oneLine(declared.type)}`
      if (declared.type.node.type === 'TSTypeLiteral') members = membersIn(declared.type.node.members, declared.type.source, reading).members
    } else if (declared.text !== undefined) {
      info.text = `type ${declared.name} = ${flatten(declared.text)}`
    } else {
      members = declared.members ?? []
      info.text = `type ${declared.name} = { ${members.map(memberText).join('; ')} }`
    }
  } else {
    const { node, source } = declared
    const parameters = node.typeParameters ? squash(source.slice(node.typeParameters.start, node.typeParameters.end)) : ''
    if (declared.kind === 'interface') {
      const heritage = (node.extends ?? []) as Node[]
      const extended = heritage.length === 0 ? '' : ` extends ${heritage.map((each) => oneLine({ node: each, source })).join(', ')}`
      info.text = `interface ${declared.name}${parameters}${extended} ${oneLine({ node: node.body, source })}`
      members = membersIn(node.body.body, source, reading).members
    } else {
      info.text = `type ${declared.name}${parameters} = ${oneLine({ node: node.typeAnnotation, source })}`
      if (node.typeAnnotation.type === 'TSTypeLiteral') members = membersIn(node.typeAnnotation.members, source, reading).members
    }
  }
  if (members !== undefined) info.members = members.map(propInfo)
  return info
}

/** A prop or a member as the JSON gives it, its keys in the order they read. */
function propInfo(prop: Prop): PropInfo {
  const type = prop.type === undefined ? prop.typeText : oneLine(prop.type)
  return {
    name: prop.name,
    ...(type === undefined ? {} : { type }),
    optional: prop.optional,
    ...(prop.default === undefined ? {} : { default: prop.default }),
    ...(prop.bindable ? { bindable: true } : {}),
    ...(prop.doc === undefined ? {} : { doc: prop.doc }),
  }
}

function memberText(member: Member): string {
  const type = member.type === undefined ? member.typeText : oneLine(member.type)
  return `${member.name}${member.optional ? '?' : ''}${type === undefined ? '' : `: ${type}`}`
}

// ---------------------------------------------------------------- markup

/** The names `{@render name(…)}` calls: those props are snippets. */
function renderedNames(fragment: Node): Set<string> {
  const names = new Set<string>()
  walkTree(fragment, (node) => {
    if (node.type !== 'RenderTag') return true
    let call: Node | undefined = node.expression
    if (call?.type === 'ChainExpression') call = call.expression
    if (call?.type === 'CallExpression' && call.callee?.type === 'Identifier') names.add(call.callee.name)
    return false
  })
  return names
}

/** The <svg> elements in the markup, not counting one inside another. */
function countSvgs(fragment: Node): number {
  let count = 0
  walkTree(fragment, (node) => {
    if (node.type === 'RegularElement' && node.name === 'svg') {
      count++
      return false
    }
    return true
  })
  return count
}

// ---------------------------------------------------------------- text

/** A key's name: `name`, or `'aria-label'`. */
export function keyName(node: Node | undefined): string | undefined {
  if (node?.type === 'Identifier') return node.name
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value
  return undefined
}

/**
 * A type's text on one line, as written but without its comments: each object's type in it is
 * written again with its members on one line, since line breaks may be all that separate them.
 */
export function oneLine(type: TypeNode): string {
  const { node, source } = type
  const objects: Node[] = []
  walkTree(node, (each) => {
    if (each.type !== 'TSTypeLiteral' && each.type !== 'TSInterfaceBody') return true
    objects.push(each)
    return false
  })
  objects.sort((a, b) => a.start - b.start)
  let text = ''
  let at = node.start
  for (const object of objects) {
    text += source.slice(at, object.start)
    const members: Node[] = object.type === 'TSTypeLiteral' ? object.members : object.body
    // A member's text ends with its own ; or , when it's written with one
    text += members.length === 0 ? '{}' : `{ ${members.map((member) => oneLine({ node: member, source }).replace(/\s*[;,]$/, '')).join('; ')} }`
    at = object.end
  }
  return squash(text + source.slice(at, node.end)).replace(/^\|\s*/, '')
}

/** Code on one line: without comments (outside strings), its whitespace collapsed. */
function squash(code: string): string {
  let text = ''
  let quote: string | undefined
  for (let i = 0; i < code.length; i++) {
    const char = code[i]!
    if (quote !== undefined) {
      text += char
      if (char === '\\') text += code[++i] ?? ''
      else if (char === quote) quote = undefined
    } else if (char === '"' || char === "'" || char === '`') {
      quote = char
      text += char
    } else if (char === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2)
      i = end < 0 ? code.length : end + 1
      text += ' '
    } else if (char === '/' && code[i + 1] === '/') {
      const end = code.indexOf('\n', i + 2)
      i = end < 0 ? code.length : end - 1
    } else {
      text += char
    }
  }
  return flatten(text)
}

function flatten(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

// ---------------------------------------------------------------- JSDoc

/** The last JSDoc comment (`/** … *\/`) before `start`, with only whitespace and other comments between. `like`: what it has to look like. */
function jsdocBefore(start: number, reading: Reading, like = /^\*/): Node | undefined {
  const found = reading.comments.findLast((each) => each.end <= start && like.test(each.value))
  if (found === undefined) return undefined
  const between = reading.source.slice(found.end, start).replace(/\/\/.*|\/\*[^]*?\*\//g, '')
  return between.trim() === '' ? found : undefined
}

/** The doc of what starts at `start`: its JSDoc's text before the tags, on one line. */
function docBefore(start: number, reading: Reading): string | undefined {
  const comment = jsdocBefore(start, reading)
  return comment === undefined ? undefined : jsdocText(comment.value)
}

/** A JSDoc comment's lines, without the stars that start them. */
function jsdocLines(value: string): string[] {
  return value
    .replace(/^\*/, '')
    .split('\n')
    .map((line) => line.replace(/^\s*\*?/, ''))
}

/** A JSDoc comment's text before its first tag, on one line; undefined when it has none. */
function jsdocText(value: string): string | undefined {
  const lines: string[] = []
  for (const line of jsdocLines(value)) {
    if (/^\s*@\w/.test(line)) break
    lines.push(line)
  }
  const text = flatten(lines.join(' '))
  return text === '' ? undefined : text
}

/** A JSDoc comment's tags, each with its text, which can go on for lines. */
function jsdocTags(value: string): { name: string; text: string }[] {
  const tags: { name: string; text: string }[] = []
  for (const line of jsdocLines(value)) {
    const match = /^\s*@(\w+)\s?([\s\S]*)$/.exec(line)
    if (match) tags.push({ name: match[1]!, text: match[2]! })
    else if (tags.length > 0) tags.at(-1)!.text += `\n${line}`
  }
  return tags
}

/** A tag's `{type}` and the text after it: '{string} [name] A name.' is ['string', ' [name] A name.']. */
function braced(text: string): [type: string | undefined, rest: string] {
  const start = text.search(/\S/)
  if (start < 0 || text[start] !== '{') return [undefined, text]
  let depth = 0
  let quote: string | undefined
  for (let i = start; i < text.length; i++) {
    const char = text[i]!
    if (quote !== undefined) {
      if (char === '\\') i++
      else if (char === quote) quote = undefined
    } else if (char === '"' || char === "'" || char === '`') quote = char
    else if (char === '{') depth++
    else if (char === '}' && --depth === 0) return [text.slice(start + 1, i), text.slice(i + 1)]
  }
  return [undefined, text]
}

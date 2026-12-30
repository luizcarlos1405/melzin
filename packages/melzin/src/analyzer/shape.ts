// What a view takes, as data: the shape of each of its props, read from the types as they're written,
// through the files they're imported from. The hostile states are made from it (hostile/states.ts): what
// can be left out, and which values a text, a number or a true/false can be.
//
// It reads what a design's props are made of: interfaces and aliases, generic or not, `extends`, `&`
// and `|`, literals, lists, `Pick`, `Omit`, `Partial` and the like, `(typeof KINDS)[number]` and
// `keyof typeof LABELS`. There's no TypeScript compiler, so a type that takes working out, like a
// conditional one, a package's, or a function's, is 'unknown': what a story gives shows more then.
//
// Pure: it says which files it needs (`wanted`), and is asked again once they're read.

import { bare, type Node } from './rules/script/tree.ts'

/** A value a type names: 'draft', 3, true. */
export type Literal = string | number | boolean

/** What a value can be. */
export type Shape =
  | { is: 'text' | 'number' | 'boolean' | 'date' | 'unknown' }
  /** One of these. */
  | { is: 'choice'; of: Literal[] }
  /** A list, with as many items as its type says: two for [number, number], and one or more for [Item, ...Item[]]. */
  | { is: 'list'; of: Shape; least?: number; most?: number }
  | { is: 'object'; has: Fields }
  /** One of these shapes: objects told apart by a member, or a text or a number. */
  | { is: 'either'; of: Shape[] }

/** A prop, or an object's member. */
export interface Field {
  shape: Shape
  /** It can be left out, or be undefined. */
  optional?: true
  /** It can be null. */
  null?: true
  /** What the view takes a prop for when it's left out, where its code has it as it is: `closable = true`. */
  default?: Literal
}

export type Fields = Readonly<Record<string, Field>>

/** A type by its name: an interface, an alias, or a JSDoc @typedef, with its type or its @property lines. */
export type DeclaredType =
  | { kind: 'interface' | 'alias'; node: Node }
  | { kind: 'typedef'; type?: { node: Node }; members?: readonly TypedMember[] }

export interface TypedMember {
  name: string
  type?: { node: Node }
  optional: boolean
}

/** A name of another file's: 'default' for its default export, '*' for the whole file. */
export interface NameElsewhere {
  specifier: string
  name: string
}

/** A file's types, and what they're made of, by name. */
export interface TypeNames {
  declared: ReadonlyMap<string, DeclaredType>
  /** Its constants' values, which a type can name: (typeof KINDS)[number]. */
  constants: ReadonlyMap<string, Node>
  imports: ReadonlyMap<string, NameElsewhere>
  /** What it exports, by the names it exports it by: its own, by the names it has for them, or another file's. */
  exports: ReadonlyMap<string, { own: string } | NameElsewhere>
  /** The files it exports everything from. */
  all: readonly string[]
}

/** A file of types: where it is, for what it imports, and what it has. */
export interface TypeFile extends TypeNames {
  path: string
}

/** What a view says it takes: its props' type, and the props it names, with their own types when they have them, and their defaults. */
export interface TakenTypes {
  type?: { node: Node }
  props: readonly (TypedMember & { defaultNode?: Node })[]
}

/** The file that a file imports as `specifier`: null when it isn't the project's or can't be read, undefined when it wasn't asked for yet. */
export type FileAt = (specifier: string, from: string) => TypeFile | null | undefined

/** A file to read before asking again. */
export interface WantedFile {
  specifier: string
  from: string
}

const UNKNOWN: Shape = { is: 'unknown' }
/** How deep types are followed: past it, and in a type inside itself, what's there is unknown. */
const MOST_DEEP = 24
/** The types read for one view at most, so one whose types hold each other many times over ends. */
const MOST_READ = 20_000
/** The parts that two unions at once are taken apart into, at most: past it, what they make together is unknown. */
const MOST_PARTS = 1000

/** The shape of each prop a view takes, by name, and the files its types are in that `fileAt` hasn't got yet. */
export function fieldsOf(taken: TakenTypes, file: TypeFile, fileAt: FileAt): { fields: Fields; wanted: WantedFile[] } {
  const reader = new Reader(fileAt)
  const scope: Scope = { file, given: new Map(), inside: [], depth: 0 }
  const shape = taken.type === undefined ? undefined : shapeOf(reader.read(taken.type.node, scope))
  const fields: Record<string, Field> = { ...(shape?.is === 'object' ? shape.has : {}) }
  for (const prop of taken.props) {
    // Those its type names, then those only the view does: with a type of their own, as `export let` has, or none
    const field = (fields[prop.name] ??= reader.member(prop, scope))
    const byDefault = prop.defaultNode === undefined ? undefined : literalOf(bare(prop.defaultNode))
    if (byDefault !== undefined) fields[prop.name] = { ...field, default: byDefault }
  }
  return { fields, wanted: reader.wanted }
}

/** A type as read: the shapes it can have, and whether it can be nothing. A type with no shape is only that, or never is. */
interface Read {
  shapes: readonly Shape[]
  optional: boolean
  null: boolean
}

/** Where a type is written: its file, what its type parameters are given, and the types it's inside. */
interface Scope {
  file: TypeFile
  given: ReadonlyMap<string, Read>
  inside: readonly DeclaredType[]
  depth: number
}

class Reader {
  readonly wanted: WantedFile[] = []
  readonly #fileAt: FileAt
  /** What each item of a tuple is, by its shape, which has no word for it: `Sizes[number]` of ['small', 'medium'] is any of them. */
  readonly #tuples = new WeakMap<Shape, readonly Read[]>()
  #left = MOST_READ

  constructor(fileAt: FileAt) {
    this.#fileAt = fileAt
  }

  /** A type written in `scope`. */
  read(node: Node | null | undefined, scope: Scope): Read {
    if (node === null || node === undefined || scope.depth > MOST_DEEP || this.#left-- <= 0) return one(UNKNOWN)
    const inner = { ...scope, depth: scope.depth + 1 }
    switch (node.type) {
      case 'TSStringKeyword':
      case 'TSTemplateLiteralType':
        return one({ is: 'text' })
      case 'TSNumberKeyword':
        return one({ is: 'number' })
      case 'TSBooleanKeyword':
        return one({ is: 'boolean' })
      case 'TSUndefinedKeyword':
      case 'TSVoidKeyword':
        return { shapes: [], optional: true, null: false }
      case 'TSNullKeyword':
        return { shapes: [], optional: false, null: true }
      case 'TSNeverKeyword':
        return any([])
      case 'TSLiteralType':
        return literal(node.literal)
      case 'TSParenthesizedType':
        return this.read(node.typeAnnotation, inner)
      case 'TSArrayType':
        return one({ is: 'list', of: shapeOf(this.read(node.elementType, inner)) })
      case 'TSTupleType':
        return one(this.#tuple(node, inner))
      case 'TSTypeOperator':
        if (node.operator === 'readonly') return this.read(node.typeAnnotation, inner)
        return one(node.operator === 'keyof' ? keysOf(shapeOf(this.read(node.typeAnnotation, inner))) : UNKNOWN)
      case 'TSUnionType':
        return any((node.types as Node[]).map((each) => this.read(each, inner)))
      case 'TSIntersectionType':
        return all((node.types as Node[]).map((each) => this.read(each, inner)))
      case 'TSTypeLiteral':
        return one(hasCall(node.members) ? UNKNOWN : { is: 'object', has: this.#members(node.members, inner) })
      case 'TSMappedType':
        return one(this.#mapped(node, inner))
      case 'TSIndexedAccessType':
        return this.#indexed(node, inner)
      case 'TSTypeQuery':
        return this.#constant(node.exprName, inner)
      case 'TSTypeReference':
        return this.#reference(node, inner)
      case 'TSImportType': {
        const specifier: unknown = (node.source ?? node.argument?.literal ?? node.argument)?.value
        const name: unknown = node.qualifier?.type === 'Identifier' ? node.qualifier.name : undefined
        if (typeof specifier !== 'string' || typeof name !== 'string') return one(UNKNOWN)
        return this.#elsewhere({ specifier, name }, argumentsOf(node), scope, inner)
      }
      default:
        return one(UNKNOWN)
    }
  }

  /** A prop or a @property, with its type, if it has one. */
  member(member: TypedMember, scope: Scope): Field {
    return fieldOf(member.type === undefined ? one(UNKNOWN) : this.read(member.type.node, scope), member.optional)
  }

  /** The members of an object's type. A method's and an index signature's aren't data. */
  #members(nodes: readonly Node[], scope: Scope): Fields {
    const fields: Record<string, Field> = {}
    for (const node of nodes) {
      const name = node.computed ? undefined : (node.key?.name ?? node.key?.value)
      if (name === undefined) continue
      if (node.type === 'TSPropertySignature') fields[name] = fieldOf(this.read(node.typeAnnotation?.typeAnnotation, scope), node.optional === true)
      else if (node.type === 'TSMethodSignature') fields[name] = fieldOf(one(UNKNOWN), node.optional === true)
    }
    return fields
  }

  /**
   * `[number, number]`, `[from: Date, to?: Date]`, `[Item, ...Item[]]`: a list of so many, each any of what they are.
   * What one is of a list like [name: string, votes: number] hangs on its place, which a shape has no word for.
   */
  #tuple(node: Node, scope: Scope): Shape {
    const items: Read[] = []
    let [least, most] = [0, 0]
    for (const each of node.elementTypes as Node[]) {
      // Whichever it's in: a name, `?` or `...`, or two of them
      let [item, optional, rest] = [each, false, false]
      for (; ['TSNamedTupleMember', 'TSOptionalType', 'TSRestType'].includes(item.type); item = item.elementType ?? item.typeAnnotation) {
        optional ||= item.type === 'TSOptionalType' || item.optional === true
        rest ||= item.type === 'TSRestType'
      }
      const read = this.read(item, scope)
      const list = rest ? shapeOf(read) : undefined
      items.push(...(list === undefined ? [read] : list.is === 'list' ? (this.#tuples.get(list) ?? [one(list.of)]) : [one(UNKNOWN)]))
      least += list === undefined ? (optional ? 0 : 1) : list.is === 'list' ? (list.least ?? 0) : 0
      most += list === undefined ? 1 : list.is === 'list' ? (list.most ?? Infinity) : Infinity
    }
    const of = distinct(items.map(shapeOf)).length > 1 ? UNKNOWN : shapeOf(any(items))
    const tuple: Shape = { is: 'list', of, ...(least === 0 ? {} : { least }), ...(most === Infinity ? {} : { most }) }
    this.#tuples.set(tuple, items)
    return tuple
  }

  /** `{ [K in 'light' | 'dark']?: string }`: a member for each of the keys, when they're known. */
  #mapped(node: Node, scope: Scope): Shape {
    const parameter: Node | undefined = node.typeParameter
    const name: unknown = nameOf(node.key) ?? nameOf(parameter)
    const keys = shapeOf(this.read(node.constraint ?? parameter?.constraint, scope))
    if (keys.is !== 'choice' || typeof name !== 'string' || node.nameType) return UNKNOWN
    // `-?` takes the `?` off
    const optional = node.optional === true || node.optional === '+'
    const member = (key: Literal) => this.read(node.typeAnnotation, { ...scope, given: new Map([...scope.given, [name, one({ is: 'choice', of: [key] })]]) })
    return { is: 'object', has: Object.fromEntries(keys.of.map((key) => [String(key), fieldOf(member(key), optional)])) }
  }

  /** `Order['status']`, `Order['lines'][number]`, `(typeof KINDS)[number]`, and `Row[0]` of a tuple. */
  #indexed(node: Node, scope: Scope): Read {
    const object = shapeOf(this.read(node.objectType, scope))
    const key = shapeOf(this.read(node.indexType, scope))
    if (object.is === 'list') {
      const items = this.#tuples.get(object)
      const itemAt = (at: Literal) => (typeof at !== 'number' ? one(UNKNOWN) : items === undefined ? one(object.of) : (items[at] ?? one(UNKNOWN)))
      return any(key.is === 'choice' ? key.of.map(itemAt) : (items ?? [one(object.of)]))
    }
    if (object.is !== 'object' || key.is !== 'choice') return one(UNKNOWN)
    return any(key.of.map((each) => readOf(object.has[String(each)])))
  }

  /** `typeof KINDS`: what a constant written `as const` holds. Any other's texts and numbers can be anything. */
  #constant(name: Node | undefined, scope: Scope): Read {
    if (name?.type !== 'Identifier') return one(UNKNOWN)
    const found = this.#find(name.name, scope.file)
    return one(found?.constant === undefined ? UNKNOWN : this.#value(found.constant, isConst(found.constant), { ...scope, file: found.file }))
  }

  /** What a constant's value holds. `asConst`: its texts and numbers are what they are, else any. */
  #value(node: Node, asConst: boolean, scope: Scope): Shape {
    if (scope.depth > MOST_DEEP) return UNKNOWN
    const inner = { ...scope, depth: scope.depth + 1 }
    const value = bare(node)
    if (value.type === 'ArrayExpression') {
      const items = (value.elements as (Node | null)[]).map((each) => {
        if (each?.type !== 'SpreadElement') return each === null ? UNKNOWN : this.#value(each, asConst, inner)
        const spread = shapeOf(this.#constant(each.argument, inner))
        return spread.is === 'list' ? spread.of : UNKNOWN
      })
      return { is: 'list', of: shapeOf(any(items.map(one))) }
    }
    if (value.type === 'ObjectExpression') {
      const fields: Record<string, Field> = {}
      for (const property of value.properties as Node[]) {
        const name = property.computed ? undefined : (property.key?.name ?? property.key?.value)
        const spread = property.type === 'SpreadElement' ? shapeOf(this.#constant(property.argument, inner)) : undefined
        if (spread?.is === 'object') Object.assign(fields, spread.has)
        else if (property.type !== 'Property' || name === undefined) return UNKNOWN
        else fields[String(name)] = { shape: this.#value(property.value, asConst, inner) }
      }
      return { is: 'object', has: fields }
    }
    const found = literalOf(value)
    if (found === undefined) return UNKNOWN
    if (asConst) return { is: 'choice', of: [found] }
    return { is: kindOf(found) }
  }

  #reference(node: Node, scope: Scope): Read {
    const named: Node | undefined = node.typeName
    const args = argumentsOf(node)
    // All.Order, of import * as All: found by its own name in that file
    if (named?.type === 'TSQualifiedName' && named.left?.type === 'Identifier') {
      const from = scope.file.imports.get(named.left.name)
      return from?.name === '*' ? this.#elsewhere({ specifier: from.specifier, name: named.right.name }, args, scope, scope) : one(UNKNOWN)
    }
    if (named?.type !== 'Identifier') return one(UNKNOWN)
    const name: string = named.name
    const given = scope.given.get(name)
    if (given !== undefined) return given
    const found = this.#find(name, scope.file)
    if (found !== undefined) return found.declared === undefined ? one(UNKNOWN) : this.#declared(found.declared, found.file, args, scope)
    return scope.file.imports.has(name) ? one(UNKNOWN) : this.#builtIn(name, args, scope)
  }

  #elsewhere(name: NameElsewhere, args: readonly Node[], from: Scope, scope: Scope): Read {
    const found = this.#follow(name, from.file, 0)
    return found?.declared === undefined ? one(UNKNOWN) : this.#declared(found.declared, found.file, args, scope)
  }

  /** A declared type, with its type parameters given what's written for them in `scope`, else their defaults. */
  #declared(declared: DeclaredType, file: TypeFile, args: readonly Node[], scope: Scope): Read {
    // In itself, once: a comment's replies are comments
    if (scope.inside.filter((each) => each === declared).length > 1) return one(UNKNOWN)
    const given = new Map<string, Read>()
    const inner: Scope = { file, given, inside: [...scope.inside, declared], depth: scope.depth }
    if (declared.kind === 'typedef') {
      if (declared.type !== undefined) return this.read(declared.type.node, inner)
      return one(declared.members === undefined ? UNKNOWN : { is: 'object', has: Object.fromEntries(declared.members.map((each) => [each.name, this.member(each, inner)])) })
    }
    const { node } = declared
    for (const [index, parameter] of ((node.typeParameters?.params ?? []) as Node[]).entries()) {
      const name = nameOf(parameter)
      const arg = args[index]
      if (name !== undefined) given.set(name, arg !== undefined ? this.read(arg, scope) : parameter.default ? this.read(parameter.default, inner) : one(UNKNOWN))
    }
    if (declared.kind === 'alias') return this.read(node.typeAnnotation, inner)
    if (hasCall(node.body.body)) return one(UNKNOWN)
    const extended = ((node.extends ?? []) as Node[]).map((each) => shapeOf(this.#reference({ ...each, typeName: each.expression }, inner)))
    // One it extends can be a package's, like HTMLButtonAttributes: its own members are known all the same, when it has any
    const inherited = extended.flatMap((each) => (each.is === 'object' ? [each.has] : []))
    const has = Object.assign({}, ...inherited, this.#members(node.body.body, inner)) as Fields
    return one(inherited.length < extended.length && Object.keys(has).length === 0 ? UNKNOWN : { is: 'object', has })
  }

  /** TypeScript's own types, by name: a list, a date, and those that change another's members or choices. */
  #builtIn(name: string, args: readonly Node[], scope: Scope): Read {
    const first = () => this.read(args[0], scope)
    const second = () => shapeOf(this.read(args[1], scope))
    switch (name) {
      case 'Array':
      case 'ReadonlyArray':
        return one({ is: 'list', of: shapeOf(first()) })
      case 'Date':
        return one({ is: 'date' })
      case 'Readonly':
        return first()
      case 'NonNullable':
        return { ...first(), optional: false, null: false }
      case 'Partial':
        return eachObject(first(), (fields) => mapFields(fields, (field) => ({ ...field, optional: true })))
      case 'Required':
        return eachObject(first(), (fields) => mapFields(fields, ({ optional: _, ...field }) => field))
      case 'Pick':
      case 'Omit': {
        const keys = second()
        if (keys.is !== 'choice') return one(UNKNOWN)
        return eachObject(first(), (fields) => Object.fromEntries(Object.entries(fields).filter(([key]) => keys.of.includes(key) === (name === 'Pick'))))
      }
      case 'Extract':
      case 'Exclude': {
        const [from, other] = [first(), second()]
        const kept = shapeOf(from).is === 'unknown' ? [] : from.shapes.flatMap((shape) => partsOf(shape).filter((part) => fits(part, other) === (name === 'Extract')))
        return kept.length === 0 ? one(UNKNOWN) : { ...from, shapes: kept }
      }
      case 'Record': {
        const keys = shapeOf(first())
        if (keys.is !== 'choice') return one(UNKNOWN)
        const value = this.read(args[1], scope)
        return one({ is: 'object', has: Object.fromEntries(keys.of.map((key) => [String(key), fieldOf(value, false)])) })
      }
      default:
        return one(UNKNOWN)
    }
  }

  /** What a name stands for in a file: its own type or constant, or one it imports. */
  #find(name: string, file: TypeFile, hops = 0): Found | undefined {
    const declared = file.declared.get(name)
    const constant = file.constants.get(name)
    if (declared !== undefined || constant !== undefined) return { file, ...(declared === undefined ? {} : { declared }), ...(constant === undefined ? {} : { constant }) }
    const from = file.imports.get(name)
    return from === undefined ? undefined : this.#follow(from, file, hops)
  }

  /** What a file exports by a name, through the files that export it again. A file it hasn't got is wanted. */
  #follow({ specifier, name }: NameElsewhere, from: TypeFile, hops: number): Found | undefined {
    if (hops > MOST_DEEP) return undefined
    const file = this.#fileAt(specifier, from.path)
    if (file === undefined) this.wanted.push({ specifier, from: from.path })
    if (file === undefined || file === null) return undefined
    const exported = file.exports.get(name)
    if (exported !== undefined) return 'own' in exported ? this.#find(exported.own, file, hops + 1) : this.#follow(exported, file, hops + 1)
    for (const each of file.all) {
      const found = this.#follow({ specifier: each, name }, file, hops + 1)
      if (found !== undefined) return found
    }
    return undefined
  }
}

/** A type or a constant, and the file it's in. */
interface Found {
  file: TypeFile
  declared?: DeclaredType
  constant?: Node
}

/** Whether an object's type says how it's called, as a function's: `{ (vote: Vote): void }`. */
export function hasCall(members: readonly Node[]): boolean {
  return members.some((member) => member.type === 'TSCallSignatureDeclaration')
}

/** Whether a shape is what data has, and not what may be a function: one of an object that nothing's known of can be. */
export function isData(shape: Shape): boolean {
  if (shape.is === 'either') return shape.of.every(isData)
  return shape.is === 'object' ? Object.values(shape.has).some((member) => isData(member.shape)) : shape.is !== 'unknown'
}

function one(shape: Shape): Read {
  return { shapes: [shape], optional: false, null: false }
}

/** Any of these: `A | B`. */
function any(reads: readonly Read[]): Read {
  return { shapes: reads.flatMap((each) => each.shapes), optional: reads.some((each) => each.optional), null: reads.some((each) => each.null) }
}

/** All of these at once: `A & B`, whose members are both's, and `string & {}`, a text that's always there. */
function all(reads: readonly Read[]): Read {
  return reads.reduce((first, second) => ({
    shapes: first.shapes.length * second.shapes.length > MOST_PARTS ? [UNKNOWN] : first.shapes.flatMap((shape) => second.shapes.flatMap((other) => both(shape, other))),
    optional: first.optional && second.optional,
    null: first.null && second.null,
  }))
}

/** What's two shapes at once, as narrow as either says: none when nothing is. One that isn't known says nothing. */
function both(first: Shape, second: Shape): Shape[] {
  if (first.is === 'either') return first.of.flatMap((each) => both(each, second))
  if (second.is === 'either') return second.of.flatMap((each) => both(first, each))
  if (first.is === 'unknown') return [second]
  if (second.is === 'unknown') return [first]
  if (first.is === 'object' && second.is === 'object') {
    const has = membersOfBoth(first.has, second.has)
    return has === undefined ? [] : [{ is: 'object', has }]
  }
  // A text's brand, like string & { kind: 'Id' }, is only the types'
  if (first.is === 'object') return [second]
  if (second.is === 'object') return [first]
  if (first.is === 'choice') return some(first, (value) => (second.is === 'choice' ? second.of.includes(value) : second.is === kindOf(value)))
  if (second.is === 'choice') return some(second, (value) => first.is === kindOf(value))
  return first.is === second.is ? [first] : []
}

/** The members of two objects at once: one that either says is always there is. Undefined when a member can't be what both say. */
function membersOfBoth(first: Fields, second: Fields): Fields | undefined {
  const has: Record<string, Field> = { ...second, ...first }
  for (const [name, field] of Object.entries(first)) {
    const other = Object.hasOwn(second, name) ? second[name] : undefined
    if (other === undefined) continue
    const member = all([readOf(field), readOf(other)])
    if (member.shapes.length === 0 && !member.optional && !member.null) return undefined
    has[name] = fieldOf(member, false)
  }
  return has
}

/** Those of a choice's values, as a shape: none when there are none. */
function some(shape: { of: Literal[] }, isOne: (value: Literal) => boolean): Shape[] {
  const of = shape.of.filter(isOne)
  return of.length === 0 ? [] : [choice(of)]
}

/** What a value is, by its shape's name. */
function kindOf(value: Literal): 'text' | 'number' | 'boolean' {
  return typeof value === 'string' ? 'text' : typeof value === 'number' ? 'number' : 'boolean'
}

/** A read type's shape: what a union's parts make together. */
function shapeOf({ shapes }: Read): Shape {
  const flat = shapes.flatMap((shape) => (shape.is === 'either' ? shape.of : [shape]))
  if (flat.length === 0 || flat.some((shape) => shape.is === 'unknown')) return UNKNOWN
  // `'sm' | string` is any text
  const isAny = (value: Literal) => flat.some((shape) => shape.is === kindOf(value))
  const named = flat.flatMap((shape) => (shape.is === 'choice' ? shape.of : [])).filter((value) => typeof value === 'boolean' || !isAny(value))
  const others = distinct(flat.filter((shape) => shape.is !== 'choice' && shape.is !== 'boolean'))
  const both = flat.some((shape) => shape.is === 'boolean') ? [true, false] : []
  const values = choice([...named, ...both])
  if (values.is === 'choice' && values.of.length === 0) return others.length === 1 ? others[0]! : { is: 'either', of: others }
  return others.length === 0 ? values : { is: 'either', of: [values, ...others] }
}

/** One of these values: true or false alone is a boolean. */
function choice(values: readonly Literal[]): Shape {
  const of = [...new Set(values)]
  return of.length === 2 && of.every((each) => typeof each === 'boolean') ? { is: 'boolean' } : { is: 'choice', of }
}

function distinct(shapes: readonly Shape[]): Shape[] {
  return [...new Map(shapes.map((shape) => [JSON.stringify(shape), shape])).values()]
}

function fieldOf(read: Read, optional: boolean): Field {
  return { shape: shapeOf(read), ...(optional || read.optional ? { optional: true } : {}), ...(read.null ? { null: true } : {}) }
}

/** A field's type again, for one that names it: Order['note']. */
function readOf(field: Field | undefined): Read {
  return field === undefined ? one(UNKNOWN) : { shapes: [field.shape], optional: field.optional === true, null: field.null === true }
}

/** The shapes a union names apart: each of a choice's values, and each object. */
function partsOf(shape: Shape): readonly Shape[] {
  if (shape.is === 'either') return shape.of.flatMap(partsOf)
  return shape.is === 'choice' ? shape.of.map((value) => ({ is: 'choice', of: [value] })) : [shape]
}

/** Whether a value, or an object by the members named, is one of another's: `{ type: 'card', last4: string }` of `{ type: 'card' }`. */
function fits(shape: Shape, other: Shape): boolean {
  if (other.is === 'either') return other.of.some((each) => fits(shape, each))
  if (shape.is === 'choice' && other.is === 'choice') return shape.of.every((value) => other.of.includes(value))
  if (shape.is !== 'object' || other.is !== 'object') return shape.is === other.is
  return Object.entries(other.has).every(([name, field]) => shape.has[name] !== undefined && fits(shape.has[name].shape, field.shape))
}

function eachObject(read: Read, change: (fields: Fields) => Fields): Read {
  return { ...read, shapes: read.shapes.map((shape) => (shape.is === 'object' ? { is: 'object', has: change(shape.has) } : UNKNOWN)) }
}

function mapFields(fields: Fields, change: (field: Field) => Field): Fields {
  return Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, change(field)]))
}

function keysOf(shape: Shape): Shape {
  return shape.is === 'object' ? choice(Object.keys(shape.has)) : UNKNOWN
}

/** `'draft'`, `-1`, `true`, and a template with nothing worked out in it. */
function literal(node: Node | undefined): Read {
  const value = literalOf(node)
  if (value !== undefined) return one({ is: 'choice', of: [value] })
  if (node?.type === 'Literal' && node.value === null) return { shapes: [], optional: false, null: true }
  return one(node?.type === 'TemplateLiteral' ? { is: 'text' } : UNKNOWN)
}

function literalOf(node: Node | undefined): Literal | undefined {
  if (node?.type === 'Literal') return ['string', 'number', 'boolean'].includes(typeof node.value) ? (node.value as Literal) : undefined
  if (node?.type === 'TemplateLiteral' && node.quasis.length === 1) return node.quasis[0].value.cooked as string
  if (node?.type === 'UnaryExpression' && node.operator === '-' && typeof node.argument.value === 'number') return -node.argument.value
  return undefined
}

/** Whether a value is written `as const`, or satisfies a type after that: `[…] as const satisfies readonly Kind[]`. */
function isConst(node: Node): boolean {
  for (let at = node; /^(TSAsExpression|TSSatisfiesExpression|ParenthesizedExpression)$/.test(at.type); at = at.expression) {
    if (at.type === 'TSAsExpression' && at.typeAnnotation?.typeName?.name === 'const') return true
  }
  return false
}

/** What's given to a type's parameters, whichever parser read it. */
function argumentsOf(node: Node): readonly Node[] {
  return ((node.typeArguments ?? node.typeParameters)?.params ?? []) as Node[]
}

/** A type parameter's name: a node's, or a text, by the parser. */
function nameOf(parameter: Node | undefined): string | undefined {
  const name: unknown = parameter?.name
  if (typeof name === 'string') return name
  return (name as Node | undefined)?.name as string | undefined
}

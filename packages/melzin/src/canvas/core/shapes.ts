// What an arg of a story can be, as its frame says its view takes it (#16, `__melzin.takes()`), and which of
// that a value is: of a type that's one thing or another, like a text or a number, the one that the value is;
// and of a union's objects, the one that the member telling them apart says, like a `kind`, or that the
// value's members are the closest to.
//
// A page can say anything: what it says of a view's types is read as data (fieldsSaid).

import { isDate, isObject, type Json } from './json.ts'

/** A value that a type names: 'draft', 3, true. */
export type Literal = string | number | boolean

/** What a value can be, as a frame says it (analyzer/shape.ts). */
export type ArgShape =
  | { is: 'text' | 'number' | 'boolean' | 'date' | 'unknown' }
  /** One of these. */
  | { is: 'choice'; of: readonly Literal[] }
  /** A list, with as many items as its type says, when it does. */
  | { is: 'list'; of: ArgShape; least?: number; most?: number }
  | { is: 'object'; has: ArgFields }
  /** One of these shapes. */
  | { is: 'either'; of: readonly ArgShape[] }

/** What an arg, or an object's member, can be. */
export interface ArgField {
  shape: ArgShape
  /** It can be left out. */
  optional?: true
  /** It can be null. */
  null?: true
  /** What the view takes it for when it isn't set, where its code says it. */
  default?: Literal
}

export type ArgFields = Readonly<Record<string, ArgField>>

export const UNKNOWN: ArgShape = { is: 'unknown' }
const NO_FIELDS: ArgFields = {}
/** How deep a shape is read, and how many members or values it has at each step, at most. */
const MOST_DEEP = 12
const MOST_PARTS = 1000

/** What a frame says its view takes, by the props' names, if it says so; null otherwise. */
export function fieldsSaid(value: unknown, depth = 0): ArgFields | null {
  if (!isObject(value)) return null
  const fields = Object.entries(value)
    .slice(0, MOST_PARTS)
    .flatMap(([name, field]): [string, ArgField][] => {
      if (!isObject(field)) return []
      const { shape, optional, null: isNull, default: byDefault } = field
      return [[name, { shape: shapeSaid(shape, depth), ...(optional === true ? { optional } : {}), ...(isNull === true ? { null: true } : {}), ...(isLiteral(byDefault) ? { default: byDefault } : {}) }]]
    })
  return Object.fromEntries(fields)
}

function shapeSaid(value: unknown, depth: number): ArgShape {
  if (!isObject(value) || depth > MOST_DEEP) return UNKNOWN
  const parts = Array.isArray(value.of) ? value.of.slice(0, MOST_PARTS) : []
  switch (value.is) {
    case 'text':
    case 'number':
    case 'boolean':
    case 'date':
      return { is: value.is }
    case 'choice': {
      const of = parts.filter(isLiteral)
      return of.length === 0 ? UNKNOWN : { is: 'choice', of }
    }
    case 'list':
      return { is: 'list', of: shapeSaid(value.of, depth + 1), ...(isCount(value.least) ? { least: value.least } : {}), ...(isCount(value.most) ? { most: value.most } : {}) }
    case 'object':
      return { is: 'object', has: fieldsSaid(value.has, depth + 1) ?? NO_FIELDS }
    case 'either':
      return parts.length === 0 ? UNKNOWN : { is: 'either', of: parts.map((part) => shapeSaid(part, depth + 1)) }
    default:
      return UNKNOWN
  }
}

/** The shape a value has: the one of its type that it is, or its own when it isn't what its type says. */
export function ownShape(value: Json | undefined, shape: ArgShape): ArgShape {
  if (value === undefined || value === null) return shape.is === 'either' ? (shape.of.find(canStart) ?? UNKNOWN) : shape
  const typed = shape.is === 'either' ? partOf(value, shape.of) : isOf(value, shape) ? shape : undefined
  if (typed !== undefined && typed.is !== 'unknown') return typed
  if (typeof value === 'string') return shape.is === 'choice' ? shape : { is: 'text' }
  if (typeof value === 'number') return { is: 'number' }
  if (typeof value === 'boolean') return { is: 'boolean' }
  if (isDate(value)) return { is: 'date' }
  return Array.isArray(value) ? { is: 'list', of: UNKNOWN } : { is: 'object', has: NO_FIELDS }
}

/**
 * Of the shapes that a value can be, the one it is: of an object's, one that the values telling them apart don't
 * say it isn't, and that it differs the least from by its members.
 */
export function partOf(value: Json, shapes: readonly ArgShape[]): ArgShape | undefined {
  const telling = [...tellingOf(shapes).keys()]
  /** Whether a member has a value, and not one that it can have. Null says nothing of what it's in. */
  const isOther = (name: string, { shape }: ArgField) => isObject(value) && value[name] !== undefined && value[name] !== null && !isOf(value[name], shape)
  const canBe = shapes.filter((each) => isOf(value, each) && (each.is !== 'object' || !telling.some((name) => isOther(name, each.has[name]!))))
  const missed = (each: ArgShape) => {
    if (each.is !== 'object' || !isObject(value)) return 0
    const lacks = Object.entries(each.has).filter(([name, field]) => (value[name] === undefined ? field.optional !== true : isOther(name, field)))
    return lacks.length + Object.keys(value).filter((name) => !Object.hasOwn(each.has, name)).length
  }
  return canBe.reduce<ArgShape | undefined>((best, each) => (best === undefined || missed(each) < missed(best) ? each : best), undefined)
}

/** Whether a value is of a shape, by its kind alone: a list whatever is in it, and an object whatever its members are. */
export function isOf(value: Json, shape: ArgShape): boolean {
  switch (shape.is) {
    case 'text':
      return typeof value === 'string'
    case 'number':
      return typeof value === 'number'
    case 'boolean':
      return typeof value === 'boolean'
    case 'date':
      return isDate(value)
    case 'choice':
      return isLiteral(value) && shape.of.includes(value)
    case 'list':
      return Array.isArray(value)
    case 'object':
      return isObject(value)
    case 'either':
      return shape.of.some((each) => isOf(value, each))
    case 'unknown':
      return true
  }
}

/** Whether a value is of a shape with all that's in it: a list's items each of theirs, and an object's members, those that have to be there too. */
export function isWhole(value: Json, shape: ArgShape): boolean {
  if (shape.is === 'either') return shape.of.some((each) => isWhole(value, each))
  // What a list is of doesn't say whether an item can be null
  if (shape.is === 'list') return Array.isArray(value) && value.every((each) => each === null || isWhole(each as Json, shape.of))
  if (shape.is !== 'object' || !isObject(value)) return isOf(value, shape)
  return Object.entries(shape.has).every(([name, { shape, optional, null: isNull }]) => {
    const member = Object.hasOwn(value, name) ? value[name] : undefined
    return member === undefined ? optional === true : member === null ? isNull === true : isWhole(member, shape)
  })
}

/** A member of an object, set or not. */
export interface Member {
  name: string
  field: ArgField
  value: Json | undefined
  /** It tells a union's objects apart, like a `kind`: with another value, the object is another of them. */
  tells?: true
}

/** An object's members: those its type names, in its order, set or not, and then what else it has. */
export function membersOf(value: { readonly [name: string]: Json }, shape: ArgShape): Member[] {
  const own = ownShape(value, shape)
  const has = own.is === 'object' ? own.has : NO_FIELDS
  const kinds = shape.is === 'either' ? tellingOf(shape.of) : new Map<string, readonly Literal[]>()
  const typed = Object.entries(has).map(([name, field]): Member => {
    const of = kinds.get(name)
    const member = { name, field, value: Object.hasOwn(value, name) ? value[name] : undefined }
    return of === undefined ? member : { ...member, field: { ...field, shape: { is: 'choice', of } }, tells: true }
  })
  const others = Object.keys(value).filter((name) => !Object.hasOwn(has, name))
  // One that its type doesn't name can go, unless nothing is known of its type
  const isKnown = typed.length > 0
  return [...typed, ...others.map((name): Member => ({ name, field: { shape: UNKNOWN, ...(isKnown ? { optional: true } : {}) }, value: value[name] }))]
}

/** The members that tell the objects of a union apart, each with every value it has in them: a `kind` of 'card' or 'cash'. */
function tellingOf(shapes: readonly ArgShape[]): Map<string, readonly Literal[]> {
  const objects = shapes.flatMap((each) => (each.is === 'object' ? [each.has] : []))
  const [first = NO_FIELDS] = objects
  const telling = Object.keys(first).flatMap((name): [string, Literal[]][] => {
    const values = objects.flatMap((has) => (Object.hasOwn(has, name) && has[name]!.shape.is === 'choice' ? [has[name]!.shape.of] : []))
    const all = [...new Set(values.flat())]
    // One that can be any of them in each, like a size, tells nothing
    return values.length === objects.length && values.some((of) => new Set(of).size < all.length) ? [[name, all]] : []
  })
  return new Map(telling)
}

/** Whether a shape says enough to start a value of it (startOf, args.ts), for what isn't set to be. */
export function canStart(shape: ArgShape): boolean {
  switch (shape.is) {
    case 'unknown':
      return false
    case 'list':
      return (shape.least ?? 0) === 0 || canStart(shape.of)
    case 'object':
      return Object.values(shape.has).every((field) => field.optional === true || field.null === true || canStart(field.shape))
    case 'either':
      return shape.of.some(canStart)
    default:
      return true
  }
}

export function isLiteral(value: unknown): value is Literal {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

// Every value in a story's args, at any depth, by its path, with what its type says of it. Pure.

import type { Field, Fields, Literal, Shape } from '../analyzer/shape.ts'
import type { Path } from './change.ts'
import { isList, isObject, type ArgsOutline, type Outline } from './outline.ts'

/** A value in the args, and what its type says of it. */
export interface Place {
  at: Path
  value: Outline
  field?: Field
  /** It's in an object that a union names among others, like { kind: 'card', last4 }: its members go together. */
  inUnion: boolean
}

/** Every value in the args: an object's members, and a list's items. `takes`: the props the view takes, by its types. */
export function* placesIn(args: ArgsOutline, takes: Fields | undefined): Generator<Place> {
  for (const [name, value] of Object.entries(args)) yield* within({ at: [name], value, ...fieldAt(takes, name), inUnion: false })
}

function* within(place: Place): Generator<Place> {
  yield place
  const { at, value, field } = place
  if (isList(value)) {
    const shape = field?.shape.is === 'list' ? field.shape.of : undefined
    for (const [index, item] of value.entries()) yield* within({ at: [...at, index], value: item, ...(shape === undefined ? {} : { field: { shape } }), inUnion: place.inUnion })
  } else if (isObject(value)) {
    const { fields, inUnion } = membersOf(value, field?.shape)
    for (const [name, member] of Object.entries(value)) yield* within({ at: [...at, name], value: member, ...fieldAt(fields, name), inUnion: place.inUnion || inUnion })
  }
}

function fieldAt(fields: Fields | undefined, name: string): { field?: Field } {
  const field = fields !== undefined && Object.hasOwn(fields, name) ? fields[name] : undefined
  return field === undefined ? {} : { field }
}

type Members = { readonly [name: string]: Outline }

/**
 * The members an object's type names. For one that's either of several, those of the one it is, by the members it
 * has and by the values that tell them apart: of none, when it can be more than one.
 */
function membersOf(value: Members, shape: Shape | undefined): { fields: Fields | undefined; inUnion: boolean } {
  if (shape?.is === 'object') return { fields: shape.has, inUnion: false }
  if (shape?.is !== 'either') return { fields: undefined, inUnion: false }
  const canBe = shape.of.flatMap((each) => (each.is === 'object' && fits(value, each.has) ? [each.has] : []))
  // One that names all that's there says more of it than one that doesn't
  const named = canBe.filter((has) => Object.keys(value).every((name) => Object.hasOwn(has, name)))
  const [one, ...others] = named.length > 0 ? named : canBe
  return { fields: others.length > 0 ? undefined : one, inUnion: true }
}

/** Whether an object can be of a type with these members: it has those that are always there, with values that they can have. */
function fits(value: Members, has: Fields): boolean {
  return Object.entries(has).every(([name, field]) => {
    const own = value[name]
    if (own === undefined) return field.optional === true
    if (own === null) return field.null === true
    return field.shape.is !== 'choice' || field.shape.of.includes(own as Literal)
  })
}

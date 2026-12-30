// What goes by a list's items, for someone who tries a view with other ones: a record with a member for each
// of them, by its id or by its text, like the votes of a poll by each option's id, or a page's words by its
// tabs. A view looks one up in it, and an app sends one for each. So the record has one for each copy too,
// with what it says of the item it's a copy of, and by a text that's longer now, what it had by the text as
// it was.
//
// Pure. Only a record that changes is copied, and what it's in.

import { isPlainObject } from '../plain.ts'
import { MOST_DEEP } from './copies.ts'

/** What the items of a list that grew have at one path in them, where each copy has another than its item. */
export interface Grown {
  /** What each of its own has there. */
  own: readonly string[]
  /** What each copy has, by what the item it's a copy of does. */
  copies: readonly (readonly [of: string, copy: string])[]
}

/** What records go by that changed. */
export interface Also {
  /** The lists that have copies now, in the order they got them. */
  grown: Grown[]
  /** The texts that are longer now, by what they were. */
  renamed: Map<string, string>
}

/** What a list's copies have that its items don't: `next` is the list with them. */
export function grownIn(list: readonly unknown[], next: readonly unknown[]): Grown[] {
  const items = list.map(textsIn)
  const copies = next.slice(list.length).map(textsIn)
  return [...new Set(items.flatMap((texts) => [...texts.keys()]))].flatMap((path) => {
    const pairs = copies.flatMap((texts, index) => {
      const of = items[index % items.length]!.get(path) ?? []
      return of.map((text, nth) => [text, texts.get(path)?.[nth] ?? text] as const)
    })
    const others = pairs.filter(([of, copy]) => copy !== of)
    return others.length === 0 ? [] : [{ own: items.flatMap((texts) => texts.get(path) ?? []), copies: others }]
  })
}

/** The texts and numbers in a value, as a record's names are, by the path to them: several for one in its lists. */
function textsIn(item: unknown): Map<string, string[]> {
  const texts = new Map<string, string[]>()
  const seen = new Set<object>()
  const walk = (value: unknown, path: string, depth: number): void => {
    if (typeof value === 'string' || typeof value === 'number') texts.set(path, [...(texts.get(path) ?? []), String(value)])
    if (value === null || typeof value !== 'object' || depth > MOST_DEEP || seen.has(value)) return
    seen.add(value)
    if (Array.isArray(value)) for (const each of value) walk(each, `${path}[]`, depth + 1)
    else if (isPlainObject(value)) for (const [name, each] of Object.entries(value)) walk(each, `${path}.${name}`, depth + 1)
  }
  walk(item, '', 0)
  return texts
}

/** The args with their records changed as their lists and texts are. What the args themselves are called isn't data. */
export function withRecords(args: Record<string, unknown>, { grown, renamed }: Also): Record<string, unknown> {
  if (grown.length === 0 && renamed.size === 0) return args
  const seen = new Map<object, unknown>()

  const changedIn = (value: unknown, depth: number): unknown => {
    if (value === null || typeof value !== 'object' || depth > MOST_DEEP) return value
    if (seen.has(value)) return seen.get(value)
    // What leads back to itself stays as it is there
    seen.set(value, value)
    const next = Array.isArray(value) ? itemsIn(value, depth) : isPlainObject(value) ? recordOf(membersIn(value, depth)) : value
    seen.set(value, next)
    return next
  }
  const itemsIn = (items: readonly unknown[], depth: number): readonly unknown[] => {
    const next = items.map((item) => changedIn(item, depth + 1))
    return next.every((item, index) => item === items[index]) ? items : next
  }
  const membersIn = (object: Record<string, unknown>, depth: number): Record<string, unknown> => {
    const next = Object.entries(object).map(([name, value]) => [name, changedIn(value, depth + 1)] as const)
    return next.every(([name, value]) => value === object[name]) ? object : Object.fromEntries(next)
  }
  const recordOf = (object: Record<string, unknown>): Record<string, unknown> => {
    // One with nothing for some of the items is one that the view does without
    const isBy = ({ own }: Grown, isIn: (name: string) => boolean) => own.every(isIn)
    const isRenamed = renamed.size > 0 && Object.keys(object).some((name) => renamed.has(name))
    if (!isRenamed && !grown.some((each) => isBy(each, (name) => Object.hasOwn(object, name)))) return object
    const members = new Map(Object.entries(object).map(([name, value]) => [renamed.get(name) ?? name, value]))
    // A list in another's items grew first, and its copies are the other's own
    for (const each of grown) {
      if (isBy(each, (name) => members.has(name))) for (const [of, copy] of each.copies) if (!members.has(copy)) members.set(copy, members.get(of))
    }
    return Object.fromEntries(members)
  }
  return membersIn(args, 0)
}

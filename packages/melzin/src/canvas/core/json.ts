// A story's args as data (#16): what a frame writes them as for the panel, and takes their edits as. It's
// JSON, but a Date, which JSON has no word for and would write as any text, is an object with its instant:
// { "$date": "2026-02-01T18:30:00.000Z" }. So a text stays a text, whatever it says, and a Date stays a
// Date wherever an edit puts it.

export type Json = string | number | boolean | null | readonly Json[] | { readonly [name: string]: Json }

/** A Date, by its instant as ISO text. */
export type DateJson = { readonly $date: string }

export function isDate(value: unknown): value is DateJson {
  if (value === null || typeof value !== 'object' || !Object.hasOwn(value, '$date')) return false
  const { $date } = value as { $date: unknown }
  return typeof $date === 'string' && Object.keys(value).length === 1 && !Number.isNaN(Date.parse($date))
}

/** Whether a value is an object with members: not a list, nor a Date. */
export function isObject(value: unknown): value is { readonly [name: string]: Json } {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && !isDate(value)
}

export function isSame(one: Json | undefined, other: Json | undefined): boolean {
  return one === other || JSON.stringify(one) === JSON.stringify(other)
}

/**
 * An edit made to what a value was, over what it is now. The view that has it may have changed some of it since,
 * like a clock's time, and what the edit left as it was stays as it is now. In a list, that's told by an item's
 * place, so only an edit to one of its items says where the others are.
 */
export function editOver(edit: Json, was: Json | undefined, now: Json | undefined): Json {
  if (isSame(was, now)) return edit
  if (isObject(edit) && isObject(was) && isObject(now)) {
    const members = [...new Set([...Object.keys(now), ...Object.keys(edit)])].flatMap((name): [string, Json][] => {
      const [next, before, current] = [edit, was, now].map((each) => (Object.hasOwn(each, name) ? each[name] : undefined))
      const kept = next === undefined ? undefined : editOver(next, before, current)
      const value = isSame(next, before) ? current : kept
      return value === undefined ? [] : [[name, value]]
    })
    return Object.fromEntries(members)
  }
  if (Array.isArray(edit) && Array.isArray(was) && Array.isArray(now) && edit.length === was.length && was.length === now.length) {
    const [index, ...others] = [...edit.keys()].filter((each) => !isSame(edit[each] as Json, was[each] as Json))
    if (index !== undefined && others.length === 0) return (now as readonly Json[]).with(index, editOver(edit[index] as Json, was[index] as Json, now[index] as Json))
  }
  return edit
}

// What kind of value one is, whichever window it's from: a story's args can come from another's, where
// `instanceof` doesn't tell. Pure.

/** Whether a value is an object of keys and values: what JSON writes as `{…}`. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || tagOf(value) !== 'Object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === null || Object.getPrototypeOf(prototype) === null
}

/** Whether a value is a Date that says an instant. */
export function isValidDate(value: unknown): value is Date {
  return value !== null && typeof value === 'object' && tagOf(value) === 'Date' && !Number.isNaN((value as Date).getTime())
}

/** The tag a value's kind has: `Date`, `Map`, `MouseEvent`, `Object`. */
export function tagOf(value: object): string {
  return Object.prototype.toString.call(value).slice(8, -1)
}

// Every callback of a story, its `on…` props, is logged as the view calls it. One the story doesn't set
// reads as a logger, so a view's callbacks show up in the frame instead of failing on `undefined is not
// a function`, and one the story sets is logged before it runs, so a story can answer a callback, with
// `onsave: () => Promise.resolve()`, and still see it called. The args are wrapped in a proxy rather
// than given the loggers up front, since the props a view takes aren't all known.
//
// Some `on…` props aren't there unless the story sets them, as in a host that leaves them out: one that
// isn't a callback, like `onlyStep`, and an optional one the view asks about, as `{#if ondelete}` does, or
// has a default for that does something. So a story shows the view with it and another without it. The
// server names them, from the view's file.

/** Prop names Melzin treats as callbacks: `on` and then a letter, like `onvote` or `onSelect`. */
export const CALLBACK_PROP = /^on[A-Za-z]/

export type CallbackLog = (prop: string, args: unknown[]) => void

type Callback = (...args: unknown[]) => unknown

const wrapped = new WeakSet<object>()

/**
 * The args, where reading an `on…` prop they don't have gives a logger for it, the same one each time,
 * and reading one they set to a function gives that function, logged as it's called, the same wrapper
 * each time. A prop the story sets to anything else, even `undefined`, stays as the story set it.
 * `leftOut`: the `on…` props that get no logger.
 */
export function withCallbackLoggers<T extends Record<string, unknown>>(args: T, log: CallbackLog, leftOut: readonly string[] = []): T {
  if (wrapped.has(args)) return args
  const loggers = new Map<string, Callback>()
  const loggerFor = (prop: string) => {
    let logger = loggers.get(prop)
    if (logger === undefined) {
      logger = (...callArgs: unknown[]) => void log(prop, callArgs)
      Object.defineProperty(logger, 'name', { value: prop })
      loggers.set(prop, logger)
    }
    return logger
  }
  // Per function as well as per prop: the story's own callback can change, as an edit sets the args again.
  const owns = new Map<string, WeakMap<Callback, Callback>>()
  const ownFor = (prop: string, own: Callback) => {
    let byFunction = owns.get(prop)
    if (byFunction === undefined) owns.set(prop, (byFunction = new WeakMap()))
    let logged = byFunction.get(own)
    if (logged === undefined) {
      logged = function (this: unknown, ...callArgs: unknown[]) {
        log(prop, callArgs)
        return own.apply(this, callArgs)
      }
      Object.defineProperty(logged, 'name', { value: own.name || prop })
      byFunction.set(own, logged)
    }
    return logged
  }
  const isUnsetCallback = (target: T, key: PropertyKey): key is string =>
    typeof key === 'string' && CALLBACK_PROP.test(key) && !leftOut.includes(key) && !Object.hasOwn(target, key)
  /** A callback the story set, which can be logged: a proxy may only give another value for a property it may change. */
  const ownCallback = (target: T, key: string): Callback | undefined => {
    if (!CALLBACK_PROP.test(key)) return undefined
    const descriptor = Reflect.getOwnPropertyDescriptor(target, key)
    if (descriptor === undefined || typeof descriptor.value !== 'function') return undefined
    return descriptor.configurable === true || descriptor.writable === true ? (descriptor.value as Callback) : undefined
  }
  const proxy = new Proxy(args, {
    get: (target, key, receiver) => {
      if (isUnsetCallback(target, key)) return loggerFor(key)
      const own = typeof key === 'string' ? ownCallback(target, key) : undefined
      if (own !== undefined && typeof key === 'string') return ownFor(key, own)
      return Reflect.get(target, key, receiver)
    },
    has: (target, key) => isUnsetCallback(target, key) || Reflect.has(target, key),
    getOwnPropertyDescriptor: (target, key) => {
      if (isUnsetCallback(target, key)) return { value: loggerFor(key), writable: true, enumerable: false, configurable: true }
      const descriptor = Reflect.getOwnPropertyDescriptor(target, key)
      const own = typeof key === 'string' ? ownCallback(target, key) : undefined
      if (own !== undefined && typeof key === 'string') return { ...descriptor, value: ownFor(key, own) }
      return descriptor
    },
  })
  wrapped.add(proxy)
  return proxy
}

/** The name an event goes by in the log: the prop without `on`, `onvote` → `vote`, `onSelectRow` → `selectRow`. */
export function eventName(prop: string): string {
  const name = prop.slice(2)
  return name.charAt(0).toLowerCase() + name.slice(1)
}

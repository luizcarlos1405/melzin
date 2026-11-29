// Every `on*` prop a story doesn't set reads as a logger, so a view's callbacks show up in the frame
// instead of failing on `undefined is not a function`. The args are wrapped in a proxy rather than
// given the loggers up front, since a component's props aren't known before it renders.

/** Prop names Melzin treats as callbacks: `on` and then a letter, like `onvote` or `onSelect`. */
export const CALLBACK_PROP = /^on[A-Za-z]/

export type CallbackLog = (prop: string, args: unknown[]) => void

const wrapped = new WeakSet<object>()

/**
 * The args, where reading an `on*` prop they don't have gives a logger for it, the same one each
 * time. A prop the story sets, even to `undefined`, stays as the story set it.
 */
export function withCallbackLoggers<T extends Record<string, unknown>>(args: T, log: CallbackLog): T {
  if (wrapped.has(args)) return args
  const loggers = new Map<string, (...callArgs: unknown[]) => void>()
  const loggerFor = (prop: string) => {
    let logger = loggers.get(prop)
    if (logger === undefined) {
      logger = (...callArgs: unknown[]) => log(prop, callArgs)
      Object.defineProperty(logger, 'name', { value: prop })
      loggers.set(prop, logger)
    }
    return logger
  }
  const isUnsetCallback = (target: T, key: PropertyKey): key is string =>
    typeof key === 'string' && CALLBACK_PROP.test(key) && !Object.hasOwn(target, key)
  const proxy = new Proxy(args, {
    get: (target, key, receiver) => (isUnsetCallback(target, key) ? loggerFor(key) : Reflect.get(target, key, receiver)),
    has: (target, key) => isUnsetCallback(target, key) || Reflect.has(target, key),
    getOwnPropertyDescriptor: (target, key) =>
      isUnsetCallback(target, key)
        ? { value: loggerFor(key), writable: true, enumerable: false, configurable: true }
        : Reflect.getOwnPropertyDescriptor(target, key),
  })
  wrapped.add(proxy)
  return proxy
}

/** The name an event goes by in the log: the prop without `on`, `onvote` → `vote`, `onSelectRow` → `selectRow`. */
export function eventName(prop: string): string {
  const name = prop.slice(2)
  return name.charAt(0).toLowerCase() + name.slice(1)
}

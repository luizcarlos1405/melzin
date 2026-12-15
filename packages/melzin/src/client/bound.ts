// The args as a view gets them from a host that binds each prop, as `bind:items={args.items}` does in
// an app: a `$bindable` prop the view sets changes the args, which a panel then shows, and Svelte
// doesn't warn that the view changes part of a prop nobody bound. Svelte takes a prop for bound when
// its descriptor has a setter, so the proxy gives each arg one.

export function asBound<T extends Record<string, unknown>>(args: T): T {
  return new Proxy(args, {
    getOwnPropertyDescriptor(target, key) {
      const descriptor = Reflect.getOwnPropertyDescriptor(target, key)
      if (descriptor === undefined || !('value' in descriptor) || descriptor.configurable !== true || descriptor.writable !== true) return descriptor
      // Svelte stops a view whose bound prop is undefined where it has a fallback, and a callback isn't bound
      if (descriptor.value === undefined || typeof descriptor.value === 'function') return descriptor
      return {
        get: () => Reflect.get(target, key),
        set: (value: unknown) => void Reflect.set(target, key, value),
        enumerable: descriptor.enumerable ?? true,
        configurable: true,
      }
    },
  })
}

// What the canvas's pages keep in the browser, as JSON: for good (localStorage), as the view, or for
// the tab (sessionStorage), as the filters and the edits. And what they read of how they were opened:
// the address's hash, and whether the tab reloaded them. The browser's storage can be off, or full: a
// page then just doesn't remember.

export function readStore(key: string, storage: () => Storage = () => localStorage): unknown {
  try {
    const value = storage().getItem(key)
    return value === null ? null : JSON.parse(value)
  } catch {
    return null
  }
}

export function writeStore(key: string, value: unknown, storage: () => Storage = () => localStorage): void {
  try {
    storage().setItem(key, JSON.stringify(value))
  } catch {
    // not remembered
  }
}

export function forgetStore(key: string, storage: () => Storage = () => localStorage): void {
  try {
    storage().removeItem(key)
  } catch {
    // nothing kept
  }
}

/** Whether the tab loaded the page again, rather than opening it or going back to it. */
export function reloaded(): boolean {
  const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  return navigation?.type === 'reload'
}

/** What the address's hash names, decoded, without `#`. */
export function hashName(): string {
  const name = location.hash.slice(1)
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

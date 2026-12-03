// Which designs have their pages loaded. The pages the canvas needs load a few at once, nearest the
// middle of the screen first; of the others, the KEEP_PAGES seen last stay loaded, so going back to
// them is instant, and the rest unload. All of it once the canvas has stopped, not on the way past.

/** Pages kept loaded while not needed: the ones needed last. */
export const KEEP_PAGES = 20
/** Pages loading at the same time. */
export const LOADING_AT_ONCE = 2

/** A design's page, loaded or loading in its frame. */
export interface Page {
  /** It has loaded; until then, it's loading. */
  loaded: boolean
  /** When it was last needed. */
  seenAt: number
}

/**
 * The pages to have next. `needed`: the designs whose pages are needed, nearest the middle first.
 * `exists`: whether a design is still on the board; the pages of the others go.
 */
export function keepPages(pages: ReadonlyMap<string, Page>, needed: readonly string[], exists: (id: string) => boolean, now: number): ReadonlyMap<string, Page> {
  const next = new Map<string, Page>()
  for (const [id, page] of pages) if (exists(id)) next.set(id, page)
  let loading = [...next.values()].filter((page) => !page.loaded).length
  for (const id of needed) {
    const page = next.get(id)
    if (page !== undefined) {
      if (page.seenAt !== now) next.set(id, { ...page, seenAt: now })
    } else if (loading < LOADING_AT_ONCE) {
      next.set(id, { loaded: false, seenAt: now })
      loading++
    }
  }
  const wanted = new Set(needed)
  const others = [...next].filter(([id]) => !wanted.has(id)).sort(([, a], [, b]) => b.seenAt - a.seenAt)
  for (const [id] of others.slice(KEEP_PAGES)) next.delete(id)
  return same(pages, next) ? pages : next
}

/** A page has loaded. */
export function pageLoaded(pages: ReadonlyMap<string, Page>, id: string): ReadonlyMap<string, Page> {
  const page = pages.get(id)
  if (page === undefined || page.loaded) return pages
  return new Map(pages).set(id, { ...page, loaded: true })
}

function same(a: ReadonlyMap<string, Page>, b: ReadonlyMap<string, Page>): boolean {
  if (a.size !== b.size) return false
  for (const [id, page] of a) {
    const other = b.get(id)
    if (other === undefined || other.loaded !== page.loaded || other.seenAt !== page.seenAt) return false
  }
  return true
}

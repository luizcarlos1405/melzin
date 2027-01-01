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
  /** Which load it is, once loaded: each load has a number of its own, so a picture of one isn't taken for another's. */
  load: number
  /** When it last loaded. */
  loadedAt: number
  /** When its content last changed. */
  changedAt: number
  /** It says it's still building itself (Melzin's frames do, on <html data-melzin-status>). */
  building: boolean
  /** When it started building for good: when it loaded, or when it said it was done. */
  builtFrom: number
  /** Since when it's been drawn on the canvas, null while it isn't. */
  drawnSince: number | null
  /** It has loaded and been drawn DRAWN_MS: it shows, rather than its picture. */
  shown: boolean
  /** When the canvas started its last picture of it, 0 if it has made none. */
  picturedAt: number
}

/** A page that has just started loading. */
export function loadingPage(now: number): Page {
  return { loaded: false, seenAt: now, load: 0, loadedAt: 0, changedAt: 0, building: false, builtFrom: 0, drawnSince: null, shown: false, picturedAt: 0 }
}

/**
 * The pages to have next. `needed`: the designs whose pages are needed, nearest the middle first.
 * `exists`: whether a design is still on the canvas; the pages of the others go.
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
      next.set(id, loadingPage(now))
      loading++
    }
  }
  const wanted = new Set(needed)
  const others = [...next].filter(([id]) => !wanted.has(id)).sort(([, a], [, b]) => b.seenAt - a.seenAt)
  for (const [id] of others.slice(KEEP_PAGES)) next.delete(id)
  return same(pages, next) ? pages : next
}

/** A page has loaded: its `load`th load. `building`: it says it's still building itself. */
export function pageLoaded(pages: ReadonlyMap<string, Page>, id: string, load: number, building: boolean, now: number): ReadonlyMap<string, Page> {
  const page = pages.get(id)
  if (page === undefined) return pages
  return new Map(pages).set(id, { ...page, loaded: true, load, loadedAt: now, changedAt: now, building, builtFrom: now, shown: false })
}

/**
 * Pages loading again, as files they used were saved: each shows its picture, if it has one, until
 * it has loaded again and been drawn.
 */
export function pagesReloading(pages: ReadonlyMap<string, Page>, ids: readonly string[]): ReadonlyMap<string, Page> {
  let next: Map<string, Page> | null = null
  for (const id of ids) {
    const page = pages.get(id)
    if (page?.loaded) (next ??= new Map(pages)).set(id, { ...page, loaded: false, shown: false })
  }
  return next ?? pages
}

/**
 * A loaded page building itself again once it was done, as a story renders again after a save: its
 * `load`th load, so a picture of it as it was is out of date. It goes on showing as it changes.
 */
export function pageRebuilding(pages: ReadonlyMap<string, Page>, id: string, load: number, now: number): ReadonlyMap<string, Page> {
  const page = pages.get(id)
  if (page === undefined || !page.loaded) return pages
  return new Map(pages).set(id, { ...page, load, changedAt: now, building: true, builtFrom: now })
}

/** A page's content changed, and whether it says it's still building. */
export function pageChanged(pages: ReadonlyMap<string, Page>, id: string, building: boolean, now: number): ReadonlyMap<string, Page> {
  const page = pages.get(id)
  if (page === undefined || !page.loaded) return pages
  const builtFrom = page.building && !building ? now : page.builtFrom
  return new Map(pages).set(id, { ...page, changedAt: now, building, builtFrom })
}

function same(a: ReadonlyMap<string, Page>, b: ReadonlyMap<string, Page>): boolean {
  if (a.size !== b.size) return false
  for (const [id, page] of a) if (b.get(id) !== page) return false
  return true
}

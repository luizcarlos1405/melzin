// What each canvas open in a browser shows, for `melzin state`: the design selected, the element
// picked in it, the search and what's hidden. A canvas names its tab when it connects to the events,
// and tells what it shows whenever that changes, when it gets the focus and when it connects. A tab
// is open while one of its event streams is, and is forgotten once the last one closes.
//
// With several tabs open, the one used last answers: the one that told last while it had the focus.
// A tab in the background still tells what changes in it (a save re-renders its story), so its report
// stays true, but that doesn't make it the one in use. The answer says when it was used, so that
// `melzin state` can pick the same way among the Melzins running for a project.

import type { StateReport } from '../core/pick.ts'

/** A tab's name, as a canvas makes it (crypto.randomUUID()): anything longer isn't one. */
const TAB_MAX = 100
/** The most a text in a report keeps: a selector can be long, an element's text is cut short already. */
const TEXT_MAX = 2000
/** The most names a list in a report keeps. */
const NAMES_MAX = 1000

export interface Tabs {
  /** An events stream opened for a tab; returns its end. A tab is open while one of its streams is. */
  connect(tab: string): () => void
  /**
   * What a tab shows, at `now`; `used`: it has the focus, so it's the one in use. False when the tab
   * isn't open: it tells again once it has connected.
   */
  report(tab: string, state: StateReport, now: number, used: boolean): boolean
  /** The open tabs, and the report of the one used last: of those that told, the last with the focus, else the last. */
  current(): Current
}

/** When a tab was used: when it last told with the focus (null: never), and when it last told, as Date.now() says. */
export interface Used {
  usedAt: number | null
  toldAt: number
}

/** What GET /__melzin/state answers: the tabs open, and the report of the one used last, with when it was used. */
export type Current = { open: number } & ({ state: null } | ({ state: StateReport } & Used))

interface Tab extends Used {
  streams: number
  state: StateReport | null
}

export function tabs(): Tabs {
  const open = new Map<string, Tab>()
  return {
    connect(name) {
      let tab = open.get(name)
      if (tab === undefined) open.set(name, (tab = { streams: 0, state: null, usedAt: null, toldAt: 0 }))
      tab.streams++
      let ended = false
      return () => {
        if (ended) return
        ended = true
        if (--tab.streams === 0 && open.get(name) === tab) open.delete(name)
      }
    },
    report(name, state, now, used) {
      const tab = open.get(name)
      if (tab === undefined) return false
      tab.state = state
      tab.toldAt = now
      if (used) tab.usedAt = now
      return true
    },
    current() {
      const told = [...open.values()].flatMap(({ state, usedAt, toldAt }) => (state === null ? [] : [{ state, usedAt, toldAt }]))
      return { open: open.size, ...(usedLast(told) ?? { state: null }) }
    },
  }
}

/** The one used last: the last to tell with the focus, else the last to tell; undefined for none. */
export function usedLast<T extends Used>(told: readonly T[]): T | undefined {
  return told.reduce<T | undefined>((last, each) => (last === undefined || usedLater(each, last) ? each : last), undefined)
}

function usedLater(a: Used, b: Used): boolean {
  if (a.usedAt !== b.usedAt) return b.usedAt === null || (a.usedAt !== null && a.usedAt > b.usedAt)
  return a.toldAt > b.toldAt
}

/** A tab's name from a request's address (`?tab=<id>`), or null when it has none that can be one. */
export function tabOf(url: URL): string | null {
  const tab = url.searchParams.get('tab')
  return tab === null || tab === '' || tab.length > TAB_MAX ? null : tab
}

/**
 * A report as a canvas sent it, as JSON gave it back, kept to the shape and sizes of one; null when
 * it isn't one.
 */
export function reportOf(value: unknown): StateReport | null {
  if (!isRecord(value)) return null
  const text = (value: unknown) => (typeof value === 'string' ? value.slice(0, TEXT_MAX) : '')
  const size = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0)
  const names = (value: unknown) => (Array.isArray(value) ? value.filter((name): name is string => typeof name === 'string').slice(0, NAMES_MAX).map(text) : [])
  const { selected, element, hidden } = value
  return {
    selected:
      isRecord(selected) && typeof selected.id === 'string' && typeof selected.url === 'string'
        ? {
            id: text(selected.id),
            url: text(selected.url),
            name: text(selected.name),
            ...(typeof selected.size === 'string' ? { size: text(selected.size) } : {}),
            ...(typeof selected.theme === 'string' ? { theme: text(selected.theme) } : {}),
            width: size(selected.width),
            height: size(selected.height),
          }
        : null,
    element:
      isRecord(element) && typeof element.selector === 'string' && element.selector !== ''
        ? { selector: text(element.selector), text: text(element.text), ...(typeof element.source === 'string' && element.source !== '' ? { source: text(element.source) } : {}) }
        : null,
    search: text(value.search),
    hidden: isRecord(hidden) ? { sizes: names(hidden.sizes), themes: names(hidden.themes), sections: names(hidden.sections) } : { sizes: [], themes: [], sections: [] },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

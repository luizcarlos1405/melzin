// What the canvas asks Melzin's server, and what it hears from it: the pictures made, the files
// saved and the board changed. And what it tells it: what it shows, for `melzin state`.

import type { StateReport } from '../core/pick.ts'
import type { KeptPicture, PictureAsk, Progress } from '../core/pictures.ts'
import type { Board } from '../core/types.ts'
import { BOARD_PATH, EVENTS_PATH, PICTURES_PATH, STATE_PATH } from '../paths.ts'

/** What the canvas shows. */
export async function fetchBoard(): Promise<Board> {
  const response = await fetch(BOARD_PATH, { cache: 'no-store' })
  if (!response.ok) throw new Error(`${BOARD_PATH} answered ${response.status}`)
  return (await response.json()) as Board
}

export interface PictureList {
  /** The browser that makes them out of sight, or null: the canvas makes them. */
  maker: { name: string; engine: string } | null
  /** The pictures kept, by design key. */
  pictures: Record<string, KeptPicture>
  progress: Progress
}

/** The pictures the server keeps for the designs, in a mode, scale and scrollbars; null when it can't say. */
export async function listPictures(ask: PictureAsk): Promise<PictureList | null> {
  try {
    const query = new URLSearchParams({ scheme: ask.scheme, scale: String(ask.scale), scrollbars: ask.scrollbars })
    const response = await fetch(`${PICTURES_PATH}?${query}`, { cache: 'no-store' })
    if (!response.ok) return null
    return (await response.json()) as PictureList
  } catch {
    return null
  }
}

/**
 * Asks for the pictures of these designs (their keys, the first first): the ones missing or out of
 * date are made out of sight. Whether a browser makes them, or null when the server didn't answer.
 */
export async function wantPictures(ask: PictureAsk, designs: readonly string[]): Promise<boolean | null> {
  try {
    const response = await fetch(`${PICTURES_PATH}/wanted`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...ask, designs }),
    })
    return response.ok ? Boolean(((await response.json()) as { maker?: boolean }).maker) : null
  } catch {
    return null // the server is gone: asked again when it's back
  }
}

/** A picture the canvas made, for the server to keep for the next visit. */
export interface MadePicture extends PictureAsk {
  /** The design's key. */
  design: string
  height: number
  /** The files its page used, as it loaded them. */
  files: string[]
  /** Since when its page may lack a save, in ms since the epoch: a file saved after makes it out of date. */
  since: number
  type: string
  /** The image, as base64. */
  image: string
}

export async function keepPicture(picture: MadePicture): Promise<void> {
  await fetch(PICTURES_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(picture) })
}

/**
 * Tells the server what this tab's canvas shows. `used`: the tab has the focus, so it's the one in
 * use. Whether the server took it: it doesn't before the tab has connected to the events.
 */
export async function reportState(tab: string, report: StateReport, used: boolean): Promise<boolean> {
  const query = new URLSearchParams({ tab })
  if (used) query.set('used', '')
  const response = await fetch(`${STATE_PATH}?${query}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report) })
  return response.ok
}

/** A picture made out of sight, as the server tells it; or none could be. */
export interface PictureEvent {
  design: string
  scheme: unknown
  scale: unknown
  scrollbars: unknown
  url?: string
  height?: number
  fresh?: boolean
  failed?: boolean
}

export interface ServerEvents {
  /** Connected, or connected again after the server was gone. */
  connected(again: boolean): void
  /** The board changed: what the canvas shows is to fetch again. */
  board(): void
  /** Files were saved, added or removed: their addresses, like `/src/app.css`. */
  files(files: string[]): void
  picture(event: PictureEvent): void
  /** How far the pictures have got; `maker` false: no browser could make them after all. */
  pictures(event: Progress & { maker?: boolean }): void
}

/**
 * Hears the server's events, as `tab`: the server keeps what the tab shows while it's connected. With
 * no tab, as for a design opened by itself, it's no canvas to the server. EventSource connects again
 * by itself when the server comes back.
 */
export function listen(events: ServerEvents, tab?: string): EventSource {
  const source = new EventSource(tab === undefined ? EVENTS_PATH : `${EVENTS_PATH}?${new URLSearchParams({ tab })}`)
  let lost = false
  const parsed = <T>(listener: (data: T) => void) => (event: MessageEvent<string>) => {
    let data: T
    try {
      data = JSON.parse(event.data) as T
    } catch {
      return // not ours
    }
    listener(data)
  }
  source.addEventListener('connected', () => {
    events.connected(lost)
    lost = false
  })
  source.addEventListener('board', () => events.board())
  source.addEventListener(
    'files',
    parsed<{ files?: unknown }>(({ files }) => events.files(Array.isArray(files) ? files.filter((file): file is string => typeof file === 'string') : [])),
  )
  source.addEventListener('picture', parsed(events.picture))
  source.addEventListener('pictures', parsed(events.pictures))
  source.addEventListener('error', () => {
    lost = true
  })
  return source
}

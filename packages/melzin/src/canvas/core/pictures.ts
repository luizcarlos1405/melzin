// Pictures of the designs, which the canvas shows zoomed out. Zoomed out, a design shows a picture of
// its page, and no page loads (one loaded already stays, not drawn): a canvas of many designs stays
// light, and their animations stop until it's zoomed in again. The server keeps the pictures between visits and has them
// made out of sight, in a browser it opens, nearest the middle of the screen first; until a design has
// one, its frame is empty, and a design whose files changed keeps its old one until the new one comes.
// Zoomed in, the pages on screen load, each one's picture over it until it has loaded and been drawn.
//
// With no browser to make them out of sight, the canvas makes them itself, a few at a time while it
// rests, of pages that have been drawn (a page loads its fonts and images as it's drawn) and have built
// themselves. Until such a design has a picture, and while its picture is out of date, its page loads
// and is drawn zoomed out too.
//
// Here: the names pictures are kept under, whether a picture still shows its page, and when a page is
// ready to be pictured. The server and the canvas both use them.

import type { Page } from './pages.ts'
import type { Design, Size } from './types.ts'

/** Below this zoom, designs show as pictures of their pages. */
export const PICTURE_ZOOM = 0.25
/** A page drawn this long has asked for its fonts and images: it can show, and be pictured… */
export const DRAWN_MS = 150
/** …once it hasn't changed for this long, as it has built itself… */
export const QUIET_MS = 300
/** …or this long after it loaded (or said it was done), if it keeps changing. */
export const BUILD_MS = 3000
/** A page that says it's still building is pictured anyway this long after it loaded, or started building again. */
export const LOAD_MS = 10_000
/**
 * A page that stays open shows a save by this long after it, and the canvas can't tell since when. A picture made
 * sooner counts as out of date, and the page is pictured again this long after that one.
 */
export const TAKES_MS = 3000
/** Pictures the canvas makes at the same time, when no browser out of sight can. */
export const PICTURES_AT_ONCE = 3

/**
 * The scrollbars of the canvas's browser: `classic` ones take room from the page beside them, and
 * `overlay` ones are drawn over it, out of sight until it scrolls, as on a Mac. A picture's page is
 * laid out with the same, or its text can wrap otherwise than on the canvas.
 */
export type Scrollbars = 'classic' | 'overlay'

/**
 * The pictures the canvas shows: of pages in the system's mode, sharp up to PICTURE_ZOOM at the
 * screen's density, and laid out with its browser's scrollbars.
 */
export interface PictureAsk {
  scheme: 'light' | 'dark'
  /** Device px per CSS px of the page: PICTURE_ZOOM, twice that on a screen of twice the density. */
  scale: number
  scrollbars: Scrollbars
}

/** A picture as the server keeps it. */
export interface KeptPicture {
  url: string
  /** The height its page had: the design's, for one that grows with its page. */
  height: number
  /** None of the files its page used has changed since it was made. */
  fresh: boolean
}

/** A picture a design shows. */
export interface Picture extends PictureAsk {
  url: string
  /** The size of the frame it was made in. */
  width: number
  height: number
  fresh: boolean
  /** Made by the canvas: of which load of its page (see Page.load). */
  load?: number
}

/** How far the pictures made out of sight have got: of the ones asked for since they were last all made. */
export interface Progress {
  done: number
  total: number
}

/**
 * The pictures for a canvas in the system's dark mode or not, on a screen of a pixel ratio, in a
 * browser whose scrollbars take `scrollbarWidth` px from a page: none when they're drawn over it.
 */
export function pictureAsk(dark: boolean, pixelRatio: number, scrollbarWidth: number): PictureAsk {
  const ratio = Number.isFinite(pixelRatio) ? Math.min(2, Math.max(1, pixelRatio)) : 1
  return {
    scheme: dark ? 'dark' : 'light',
    scale: Math.round(PICTURE_ZOOM * ratio * 1000) / 1000,
    scrollbars: scrollbarWidth > 0 ? 'classic' : 'overlay',
  }
}

/** What a request says about the pictures it wants, checked: the system's mode, a scale and the scrollbars. */
export function pictureParams(
  { scheme, scale, scrollbars }: { scheme?: unknown; scale?: unknown; scrollbars?: unknown } = {},
): PictureAsk {
  const value = Number(scale)
  return {
    scheme: scheme === 'dark' ? 'dark' : 'light',
    scale: Number.isFinite(value) && value > 0 && value <= 2 ? Math.round(value * 1000) / 1000 : PICTURE_ZOOM,
    scrollbars: scrollbars === 'overlay' ? 'overlay' : 'classic',
  }
}

export const sameAsk = (a: PictureAsk, b: PictureAsk): boolean =>
  a.scheme === b.scheme && a.scale === b.scale && a.scrollbars === b.scrollbars

/**
 * The part of a page of `width` × `height` CSS px that a screenshot at `scale` takes for its picture:
 * whole pixels of the picture. A phone's page 390 px wide is 97.5 px at 0.25, so a screenshot of all
 * of it is 98 px, and its last column is half what's beside the page: Chromium's tab out of sight
 * shows the page on white, which makes a light line down a dark page's edge. Instead, up to a pixel
 * of the picture's worth of the page's right and bottom is left out, and the canvas stretches the
 * picture over its frame.
 */
export function pictureClip(width: number, height: number, scale: number): Size {
  // Never past the page: a length already whole at the scale can come out a hair longer
  const whole = (length: number) => Math.min(length, Math.max(1, Math.floor(length * scale + 1e-6)) / scale)
  return { width: whole(width), height: whole(height) }
}

/**
 * A design's name for its pictures: its page's address and its size as the board gives it (no height
 * for one that grows with its page).
 */
export function designKey(design: Pick<Design, 'url' | 'width' | 'height'>): string {
  return `${design.url}|${design.width}|${design.height ?? ''}`
}

/** One picture of a design: in a system mode, at a scale, with a kind of scrollbars. */
export function pictureKey(design: Pick<Design, 'url' | 'width' | 'height'>, ask: PictureAsk): string {
  return `${designKey(design)}|${ask.scheme}|${ask.scale}|${ask.scrollbars}`
}

/** The design key a picture key starts with. */
export function designKeyOf(key: string): string {
  return key.split('|').slice(0, 3).join('|')
}

/**
 * Whether a design's picture shows its page as it is now: at the size of its frame, in the mode,
 * scale and scrollbars the canvas shows, of files that haven't changed since (the server says), and
 * when the canvas made it, of the page as it's loaded now.
 */
export function isFresh(picture: Picture | undefined, size: Size, ask: PictureAsk, page: Page | undefined): boolean {
  if (picture === undefined || !picture.fresh) return false
  return (
    picture.width === size.width &&
    picture.height === size.height &&
    sameAsk(picture, ask) &&
    (picture.load === undefined || page === undefined || picture.load === page.load)
  )
}

/** Whether a page is loaded and has been drawn DRAWN_MS: it shows, and its picture can go. */
export function shownAt(page: Page): number | null {
  if (!page.loaded || page.drawnSince === null) return null
  return Math.max(page.loadedAt, page.drawnSince) + DRAWN_MS
}

/**
 * When a loaded page that's drawn can be pictured: once it has been drawn DRAWN_MS, and has built
 * itself. A page that says it's building (Melzin's frames, on <html data-melzin-status>) has built
 * once it says it's done; then, as a page that doesn't say, once it has been quiet QUIET_MS, or
 * BUILD_MS after it loaded or said it was done, if it keeps changing. Null while it isn't drawn.
 */
export function pictureReadyAt(page: Page): number | null {
  if (!page.loaded || page.drawnSince === null) return null
  const built = page.building ? page.builtFrom + LOAD_MS : Math.min(page.changedAt + QUIET_MS, page.builtFrom + BUILD_MS)
  return Math.max(page.drawnSince + DRAWN_MS, built)
}

/**
 * Whether a file a picture's page used has changed since: its size and modification time then
 * (`saved`, null when it wasn't there) against now (`now`, null when it isn't).
 */
export function fileChanged(saved: readonly [number, number] | null, now: readonly [number, number] | null): boolean {
  if (saved === null) return now !== null
  return now === null || now[0] !== saved[0] || now[1] !== saved[1]
}

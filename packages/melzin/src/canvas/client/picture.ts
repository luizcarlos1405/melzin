// A design as an image. The browser draws it from the page as its frame has it: a copy of the page's
// HTML and CSS goes into an SVG <foreignObject>, with the files they use (stylesheets, fonts, images)
// inlined, since an image can't load anything. Scripts don't run in an image, so it shows the page as
// built when it was taken. An image is a document of its own, in XML, whose root is the <svg>, with
// nothing open in its top layer, where animations start again and nothing can be scrolled: the copy
// makes up for each, as core/drawing.ts decides. The canvas draws its own pictures this way when no
// browser out of sight can, and so does Firefox out of sight; Chromium out of sight takes screenshots
// instead (server/makers.ts).
//
// What it can't show: files from another site that doesn't allow reading them (CORS), pages inside
// the page (iframes), shadow DOM, backdrop-filter, a page scrolled in its frame, and a box scrolled
// right to left, from its end (a reversed flex box) or with only text in it. An SVG's own animations
// (SMIL) show at their start. What has the browser's focus doesn't show it in an image, but what has
// the focus of its own that a page on the canvas keeps does: the page marks it, and what it's in, with
// an attribute its rules match (focus.ts), which the copy keeps. The page's background images, when
// one is fixed to the window, spaced to fit, in image-set() or of no size of its own, cover only the
// box they're from (placedBackground). An image of another site that doesn't allow reading it leaves its place empty,
// and a video shows the frame it is at, or its poster, without its controls. A rule a script added or
// changed, or with the selector of one a script added or deleted, and a rule nested in another or with
// rules nested in it, lose a shorthand that uses var() when they set one of its longhands after it
// (lostDeclarations in core/drawing.ts).

import { layersOf } from '../core/contrast.ts'
import {
  DEFINED,
  FOREIGN_OBJECT_STYLE,
  GROUPING,
  HELD,
  MODAL,
  PAST_END,
  POPOVER_OPEN,
  QUIET_END,
  ROOT,
  SCROLLED,
  SNAP_ONLY,
  STILL,
  anchoredStyle,
  animatedProperties,
  backdropStyle,
  canvasBackground,
  filledStyle,
  heldRule,
  imageCss,
  keyPart,
  lostDeclarations,
  onTopStyle,
  placedBackground,
  rootSizeProbes,
  rulesByKey,
  sameRule,
  schemeOf,
  scrollStyles,
  sourceRules,
  svgFileSize,
  svgRootStyle,
  unreadImage,
  xmlAttribute,
  xmlCss,
  xmlName,
  xmlText,
  type Backdrop,
  type Background,
  type OnTop,
  type RootBoxes,
  type RootFont,
  type SourceRule,
} from '../core/drawing.ts'
import type { Rect, Size } from '../core/types.ts'
import { topLayer } from './fit.ts'

/** px: the longest side browsers draw a canvas at. */
const MAX_SIDE = 16384
/** px: about 256 MB of pixels. */
const MAX_AREA = 64e6
/** px: the most a page is drawn at its size before it's shrunk (see drawPage). */
const FULL_AREA = 16e6
const LOAD_MS = 10_000
const TRANSPARENT = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
const URL_RE = /url\(\s*(['"]?)(.*?)\1\s*\)/gi
const STYLE_RULE = 1
const IMPORT_RULE = 3
const MEDIA_RULE = 4
const FONT_FACE_RULE = 5
const PREFERS_SCHEME = /prefers-color-scheme/i
const LEFT_OUT = new Set(['script', 'noscript', 'style', 'link', 'source', 'track'])

/** A linked stylesheet's CSS, read once for each set of its fonts the pages used (and each mode a frame decides). */
interface SheetEntry {
  fonts: string[]
  css: Map<string, string>
}

/**
 * What pictures of several designs share, read once for all of them: the files (fonts, images) as
 * data: URLs, each linked stylesheet's CSS, the SVG files icons are drawn from, and the stylesheets'
 * own text, where their CSS needs it, with its rules read by the text.
 */
interface Cache {
  files: Map<string, Promise<string>>
  sheets: Map<string, SheetEntry>
  svgs: Map<string, Promise<Document | null>>
  texts: Map<string, Promise<string>>
  sources: Map<string, Source>
}

const newCache = (): Cache => ({ files: new Map(), sheets: new Map(), svgs: new Map(), texts: new Map(), sources: new Map() })
const shared = newCache()

/** Forgets the files the pictures shared: after a file changes, or once every picture is made. */
export function forgetFiles(): void {
  shared.files.clear()
  shared.sheets.clear()
  shared.svgs.clear()
  shared.texts.clear()
  shared.sources.clear()
}

/** Reads the files a page uses, each once (once for all the pictures sharing its cache). */
export interface Files {
  /** The files the page loaded, to leave out the fonts it never needed; null when it can't tell. */
  used: Set<string> | null
  sheets: Map<string, SheetEntry>
  /** A frame that decides the page's mode (its color-scheme set), whose rules for it are decided by the frame. */
  frame: Window | null
  /** A file as a data: URL, '' when it can't be read: missing, or another site's that doesn't allow it. */
  dataUrl(url: string): Promise<string>
  /** An SVG file, parsed (a sprite of icons that <use> draws from); null when it can't be read. */
  svg(url: string): Promise<Document | null>
  /** A file's text, '' when it can't be read. */
  text(url: string): Promise<string>
  /** A stylesheet's text, as its style rules (read once for every picture). */
  source(css: string): Source
  /** For this page: each stylesheet's own text, read where its rules need it, and its rules as the browser has them (see restored). */
  own: Map<CSSStyleSheet, Promise<Source | null>>
  rules: Map<CSSStyleSheet, BrowserRules>
}

export interface DrawOptions {
  /** The page's size, in CSS px. */
  width: number
  height: number
  /** Device px per CSS px (less when that would make a canvas too big to draw). */
  scale?: number
  /** Only that box of the page, in CSS px. */
  crop?: { x: number; y: number; width: number; height: number } | null
  /** Its files read again, not shared with other pictures (a shot right after a save). */
  fresh?: boolean
}

/** The page in `iframe` drawn on a canvas. */
export async function drawDesign(iframe: HTMLIFrameElement, { width, height, scale = 1, crop = null, fresh = false }: DrawOptions): Promise<HTMLCanvasElement> {
  const canvas = await drawPage(iframe, { width, height, scale, cache: fresh ? newCache() : shared })
  if (crop === null) return canvas
  const factor = canvas.width / width // the scale it was drawn at
  const part = sized(crop.width * factor, crop.height * factor)
  part.getContext('2d')!.drawImage(canvas, crop.x * factor, crop.y * factor, crop.width * factor, crop.height * factor, 0, 0, part.width, part.height)
  canvas.width = 0 // its pixels can go
  return part
}

async function drawPage(iframe: HTMLIFrameElement, { width, height, scale, cache }: { width: number; height: number; scale: number; cache: Cache }): Promise<HTMLCanvasElement> {
  const doc = await loaded(iframe)
  const win = iframe.contentWindow as Window & typeof globalThis
  await doc.fonts?.ready
  const files = reader(win, cache)
  // A frame shown in light or dark (its color-scheme set) prefers that mode, where the image drawn
  // from it would prefer the system's: the page's rules for prefers-color-scheme are decided by the
  // frame, and its <html> keeps the mode it has there (light-dark(), the browser's own colours).
  if (iframe.style.colorScheme) files.frame = win
  const [css, { copy: root, positioned }] = await Promise.all([styles(doc, files), copyPage(doc, files)])
  const scheme = usedScheme(doc, win)
  if (files.frame !== null) addStyle(root, [`color-scheme: ${scheme}`])
  // A box placed against an anchor with a fallback keeps the place the frame shows; only a page whose
  // CSS says so has one, and looking at every box costs a big page more than the rest of its copy
  if (/position-try/i.test(css) || root.querySelector('[style*="position-try" i]') !== null) {
    for (const [element, out] of positioned) holdAnchored(win, element, out)
  }
  // In an image the root is the <svg>: the copy of <html> is marked for the page's rules for :root
  // (imageCss), and the <svg> has the font, the font size and the line height of the page's root, for
  // rem, rch and rlh, and its colour, which a root takes from its color-scheme (svgRootStyle)
  const rootStyle = win.getComputedStyle(doc.documentElement)
  const font: RootFont = { fontSize: rootStyle.fontSize, lineHeight: rootStyle.lineHeight, fontFamily: rootStyle.fontFamily, color: rootStyle.color }
  root.setAttribute(ROOT, '')
  // A page's root lays out what's in it on its own, and the margins in it (a first heading's) stay in
  // it; its copy, a box like any other, would let them through, and start lower than the root does
  if (rootStyle.display === 'block') pin(root, [['display', 'flow-root']])
  // A root whose font size is a share of the root's own (rem) would count it twice there: its copy has
  // the size the frame computed, when a drawing of it says so, which only a root of another size than
  // the browser's needs (rootSizeProbes)
  if (font.fontSize !== browserFontSize() && (await rootSizeDiffers(root, css, font, width, height))) pin(root, [['font-size', font.fontSize]])
  // The background the frame paints all over behind the page is the <svg>'s, and not the box's it's
  // from. Its images too, where the drawing can tell their sizes (placedBackground); else they stay on
  // the box, as main drew them, and only its colour is the <svg>'s.
  const behind = canvasBackground(backgroundOf(rootStyle), doc.body === null ? null : backgroundOf(win.getComputedStyle(doc.body)))
  let background: Background | null = null
  if (behind !== null) {
    const from = behind === 'root' ? rootStyle : win.getComputedStyle(doc.body!)
    const own = backgroundOf(from)
    const image = own.image === 'none' ? 'none' : await inlineUrls(own.image, doc.baseURI, files)
    const placed = placedBackground({ ...own, image }, from.backgroundPositionX, from.backgroundPositionY, rootBoxes(doc.documentElement, rootStyle, win), await naturalSizes(image))
    background = placed ?? { ...own, image: 'none' }
    const box = behind === 'root' ? root : root.querySelector(`:scope > ${doc.body!.localName}`)
    if (box !== null) pin(box, placed === null ? [['background-color', 'transparent']] : [['background', 'none']])
  }
  const style = doc.createElement('style')
  style.textContent = css
  ;(root.querySelector('head') ?? root).append(style)
  // Each character XML can't hold, in the page's text and attributes, as U+FFFD (core/drawing.ts):
  // once for the whole copy, which is quicker than for each of its texts
  const markup = xmlText(new XMLSerializer().serializeToString(root))
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" style="${xmlAttribute(svgRootStyle(font, background))}">` +
    `<foreignObject x="0" y="0" width="${width}" height="${height}" style="${FOREIGN_OBJECT_STYLE}">${markup}</foreignObject></svg>`
  const image = new Image()
  // A data: URL, not a blob: one, which would keep the canvas from being read (Chromium)
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  try {
    await image.decode()
  } catch {
    throw new Error('the browser couldn’t draw this page')
  }
  const most = Math.min(MAX_SIDE / width, MAX_SIDE / height, Math.sqrt(MAX_AREA / (width * height)))
  scale = Math.min(scale, most)
  const canvas = sized(width * scale, height * scale)
  const context = canvas.getContext('2d')!
  context.fillStyle = behindPage(iframe, scheme)
  context.fillRect(0, 0, canvas.width, canvas.height)
  // Drawn smaller than its size, Firefox lays the page out in a window that small, so its media
  // queries and vw/vh units would make another page (a desktop design in its phone layout): there
  // it's drawn at its size first, then shrunk.
  const full = Math.min(1, most, Math.sqrt(FULL_AREA / (width * height)))
  if (scale < full && (await shrinksImages())) {
    let page = sized(width * full, height * full)
    page.getContext('2d')!.drawImage(image, 0, 0, page.width, page.height)
    // Halved until it's at most twice the size: shrunk at once, most of its pixels would be skipped
    while (page.width > canvas.width * 2 || page.height > canvas.height * 2) {
      const half = sized(page.width / 2, page.height / 2)
      half.getContext('2d')!.drawImage(page, 0, 0, half.width, half.height)
      page.width = 0 // its pixels can go
      page = half
    }
    context.drawImage(page, 0, 0, canvas.width, canvas.height)
    page.width = 0
  } else {
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
  }
  image.src = '' // the copy of the page it holds can go now, not when memory runs short
  return canvas
}

function sized(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

// Whether the browser lays out an image drawn smaller than its size in a window of the smaller size
// (Firefox), told once: a box 100vw × 100vh fills an image 40 px wide, drawn at 10.
let shrinking: Promise<boolean> | null = null
function shrinksImages(): Promise<boolean> {
  shrinking ??= (async () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><foreignObject width="40" height="40">' +
      '<div xmlns="http://www.w3.org/1999/xhtml" style="width: 100vw; height: 100vh; background: #000"></div>' +
      '</foreignObject></svg>'
    const image = new Image()
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    await image.decode()
    const canvas = sized(10, 10)
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0, 10, 10)
    return context.getImageData(9, 9, 1, 1).data[3]! < 128 // laid out 10 px wide, the box is 2.5 px
  })().catch(() => false)
  return shrinking
}

/** The frame's page once it has loaded (a frame reloading is waited for). */
function loaded(iframe: HTMLIFrameElement): Promise<Document> {
  const ready = () => {
    const doc = iframe.contentDocument
    return doc !== null && doc.readyState === 'complete' && doc.URL !== 'about:blank' ? doc : null
  }
  const now = ready()
  if (now !== null) return Promise.resolve(now)
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer)
      iframe.removeEventListener('load', done)
      const doc = ready()
      if (doc !== null) resolve(doc)
      else reject(new Error('the page didn’t load'))
    }
    const timer = setTimeout(done, LOAD_MS)
    iframe.addEventListener('load', done)
  })
}

// ---------------------------------------------------------------- the files the page uses

function reader(win: Window, cache: Cache): Files {
  let used: Set<string> | null = null
  try {
    const entries = win.performance.getEntriesByType('resource')
    // Browsers stop listing at 250, unless the page asked for more, as the probe does: 250 exactly
    // may be a full list
    if (entries.length !== 250) used = new Set(entries.map((entry) => entry.name))
  } catch {
    // Can't tell
  }
  const read = cache.files
  return {
    used,
    sheets: cache.sheets,
    frame: null,
    dataUrl(url) {
      let reading = read.get(url)
      if (reading === undefined) {
        reading = fetch(url)
          .then((response) => (response.ok ? response.blob() : null))
          .then((blob) => (blob === null ? '' : asDataUrl(blob)))
          .catch(() => '')
        read.set(url, reading)
      }
      return reading
    },
    svg(url) {
      let reading = cache.svgs.get(url)
      if (reading === undefined) {
        reading = fetch(url)
          .then((response) => (response.ok ? response.text() : ''))
          .then((text) => {
            const parsed = text === '' ? null : new DOMParser().parseFromString(text, 'image/svg+xml')
            return parsed !== null && parsed.querySelector('parsererror') === null ? parsed : null
          })
          .catch(() => null)
        cache.svgs.set(url, reading)
      }
      return reading
    },
    text(url) {
      let reading = cache.texts.get(url)
      if (reading === undefined) {
        reading = fetch(url)
          .then((response) => (response.ok ? response.text() : ''))
          .catch(() => '')
        cache.texts.set(url, reading)
      }
      return reading
    },
    source(css) {
      let found = cache.sources.get(css)
      if (found === undefined) {
        // As XML can hold it, read the same (a form feed, a control character in a string)
        const rules = sourceRules(xmlCss(css))
        found = { rules, byKey: rulesByKey(rules), written: new Map() }
        cache.sources.set(css, found)
      }
      return found
    },
    own: new Map(),
    rules: new Map(),
  }
}

function asDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const fileReader = new FileReader()
    fileReader.onload = () => resolve(String(fileReader.result))
    fileReader.onerror = () => resolve('')
    fileReader.readAsDataURL(blob)
  })
}

function absolute(url: string, base: string): string | null {
  try {
    return new URL(url, base).href
  } catch {
    return null
  }
}

/** CSS with every url(…) in it as a data: URL (an empty one for a file it can't read). */
async function inlineUrls(css: string, base: string, files: Files): Promise<string> {
  const urls = new Map<string, Promise<string>>()
  for (const [, , raw] of css.matchAll(URL_RE)) {
    const url = raw!.trim()
    if (url === '' || urls.has(url) || /^(data:|#|about:)/i.test(url)) continue
    const full = absolute(url, base)
    if (full !== null) urls.set(url, files.dataUrl(full))
  }
  if (urls.size === 0) return css
  const data = new Map<string, string>()
  for (const [url, reading] of urls) data.set(url, await reading)
  return css.replace(URL_RE, (whole, _quote: string, raw: string) => {
    const value = data.get(raw.trim())
    return value === undefined ? whole : `url("${value || 'data:,'}")`
  })
}

// ---------------------------------------------------------------- the page's CSS

/** All the CSS the page has, in its order, with the files it uses inlined. */
async function styles(doc: Document, files: Files): Promise<string> {
  const parts: string[] = []
  for (const sheet of doc.styleSheets) if (!sheet.disabled) parts.push(await sheetCss(sheet, doc.baseURI, files, []))
  for (const sheet of doc.adoptedStyleSheets ?? []) parts.push(await rulesCss(sheet.cssRules, doc.baseURI, files, []))
  return parts.join('\n')
}

/** The mode a page is in: light or dark, from its root's color-scheme, or else its <meta name="color-scheme">, and the one its frame prefers. */
function usedScheme(doc: Document, win: Window): 'light' | 'dark' {
  let own = win.getComputedStyle(doc.documentElement).colorScheme || 'normal'
  if (own === 'normal') own = doc.querySelector('meta[name="color-scheme" i]')?.getAttribute('content') ?? 'normal'
  return schemeOf(own, win.matchMedia('(prefers-color-scheme: dark)').matches)
}

/**
 * What the frame shows behind its page, where the page paints nothing: the canvas's white. But a page
 * in a mode its frame isn't in gets the browser's own background for its mode behind it, which for a
 * dark page in a light frame is dark.
 */
function behindPage(iframe: HTMLIFrameElement, scheme: 'light' | 'dark'): string {
  if (scheme === 'light' || schemeOf(getComputedStyle(iframe).colorScheme, matchMedia('(prefers-color-scheme: dark)').matches) === 'dark') return '#FFFFFF'
  darkCanvas ??= (() => {
    const probe = document.createElement('div')
    probe.style.cssText = 'display: none; color-scheme: dark; background-color: Canvas'
    document.body.append(probe)
    const color = getComputedStyle(probe).backgroundColor
    probe.remove()
    return color
  })()
  return darkCanvas
}
let darkCanvas: string | undefined

/** A box's background, as its computed style gives it. */
function backgroundOf(style: CSSStyleDeclaration): Background {
  return {
    color: style.backgroundColor,
    image: style.backgroundImage,
    position: style.backgroundPosition,
    size: style.backgroundSize,
    repeat: style.backgroundRepeat,
    origin: style.backgroundOrigin,
    clip: style.backgroundClip,
    attachment: style.backgroundAttachment,
  }
}

/** The root's boxes in the page, which its background is sized and placed against (placedBackground). */
function rootBoxes(root: Element, style: CSSStyleDeclaration, win: Window): RootBoxes {
  const { left, top, width, height } = root.getBoundingClientRect()
  const border = { x: left + win.scrollX, y: top + win.scrollY, width, height }
  const inside = (box: Rect, sides: string[]): Rect => {
    const [t, r, b, l] = sides.map((side) => Number.parseFloat(side) || 0) as [number, number, number, number]
    return { x: box.x + l, y: box.y + t, width: box.width - l - r, height: box.height - t - b }
  }
  const padding = inside(border, [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth])
  return { 'border-box': border, 'padding-box': padding, 'content-box': inside(padding, [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft]) }
}

/**
 * The size of each file in a background (its layers), as data: URLs, where it's sure: a picture's, or
 * an SVG's own (svgFileSize). Null for a gradient, a file it can't read, and another image (image-set()).
 * Each file is decoded first, as Firefox draws a file in an image only once it has decoded it before.
 */
function naturalSizes(image: string): Promise<(Size | null)[]> {
  return Promise.all(
    layersOf(image).map(async (layer) => {
      const url = /^url\(\s*(['"]?)(.*)\1\s*\)$/is.exec(layer)?.[2]
      if (!url || !/^data:image\//i.test(url)) return null
      const file = new Image()
      file.src = url
      try {
        await file.decode()
      } catch {
        return null
      }
      if (/^data:image\/svg\+xml[;,]/i.test(url)) return svgFileSize(dataText(url))
      if (!/^data:image\/(?:png|jpeg|gif|webp|avif|bmp)[;,]/i.test(url)) return null
      return file.naturalWidth > 0 && file.naturalHeight > 0 ? { width: file.naturalWidth, height: file.naturalHeight } : null
    }),
  )
}

/** What a data: URL holds, as text ('' when it can't be read). */
function dataText(url: string): string {
  const comma = url.indexOf(',')
  const data = url.slice(comma + 1)
  if (/;base64$/i.test(url.slice(0, comma))) {
    try {
      return new TextDecoder().decode(Uint8Array.from(atob(data), (char) => char.charCodeAt(0)))
    } catch {
      return ''
    }
  }
  try {
    return decodeURIComponent(data)
  } catch {
    return data // written in the CSS with a % of its own
  }
}

/**
 * Whether the copy of the page's root, in an image, has another font size than the frame computed for
 * the root (rootSizeProbes): told by drawing the root's copy with the page's CSS, its <body>'s copy for
 * the rules that ask what's in it, and the probes, in an image as big as the page's, which its media
 * queries ask about. Not drawn, it's taken as the same.
 */
async function rootSizeDiffers(root: HTMLElement, css: string, font: RootFont, width: number, height: number): Promise<boolean> {
  const doc = root.ownerDocument
  const html = root.cloneNode(false) as HTMLElement
  // (without the files its style holds for the page's elements, StyleVars, which can be big)
  html.setAttribute('style', (html.getAttribute('style') ?? '').replace(/(?:^|;)\s*--melzin-file-\d+:\s*url\("[^"]*"\)/g, ''))
  pin(html, [['background', 'none']])
  const head = doc.createElement('head')
  const style = doc.createElement('style')
  style.textContent = css
  head.append(style)
  const body = root.querySelector(':scope > body')
  html.append(head, pin(body === null ? doc.createElement('body') : (body.cloneNode(false) as Element), [['display', 'none']]))
  for (const probe of rootSizeProbes(font.fontSize)) html.append(pin(doc.createElement('div'), probe))
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" style="${xmlAttribute(svgRootStyle(font, null))}">` +
    `<foreignObject x="0" y="0" width="${width}" height="${height}" style="${FOREIGN_OBJECT_STYLE}">${xmlText(new XMLSerializer().serializeToString(html))}</foreignObject></svg>`
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  try {
    await image.decode()
  } catch {
    return false
  }
  // The probes' first pixels, at the left of the first two rows
  const canvas = sized(Math.min(width, 16), 2)
  const context = canvas.getContext('2d')!
  context.drawImage(image, 0, 0, canvas.width, 2, 0, 0, canvas.width, 2)
  const pixels = context.getImageData(0, 0, canvas.width, 2).data
  image.src = ''
  canvas.width = 0
  for (let at = 0; at < pixels.length; at += 4) {
    if (pixels[at]! > 192 && pixels[at + 1]! < 64 && pixels[at + 2]! < 64 && pixels[at + 3]! > 192) return true
  }
  return false
}

/** The browser's own font size (`medium`), px, read once. */
function browserFontSize(): string {
  ownFontSize ??= (() => {
    const probe = document.createElement('div')
    probe.style.cssText = 'display: none !important; font-size: medium !important'
    document.body.append(probe)
    const size = getComputedStyle(probe).fontSize
    probe.remove()
    return size
  })()
  return ownFontSize
}
let ownFontSize: string | undefined

/** Whether rules for `media` apply, when the frame decides (prefers-color-scheme, see drawPage); else null. */
function decided(media: string, files: Files): boolean | null {
  return files.frame !== null && PREFERS_SCHEME.test(media) ? files.frame.matchMedia(media).matches : null
}

// `fonts` collects the files of the font faces read, to tell which of them a page used.
async function sheetCss(sheet: CSSStyleSheet, base: string, files: Files, fonts: string[], media = sheet.media?.mediaText): Promise<string> {
  if (media && decided(media, files) === false) return ''
  let css: string
  if (sheet.href) {
    // A linked stylesheet, often the same in every design: read once for each set of its fonts used
    // (and in each mode, when the frame decides the rules for it)
    const saved = files.sheets.get(sheet.href)
    const key = saved === undefined ? null : sheetKey(saved.fonts, files)
    if (saved !== undefined && key !== null && saved.css.has(key)) {
      css = saved.css.get(key)!
      fonts.push(...saved.fonts)
    } else {
      const own: string[] = []
      css = await readSheet(sheet, sheet.href, files, own)
      fonts.push(...own)
      const entry = saved ?? { fonts: own, css: new Map<string, string>() }
      entry.css.set(sheetKey(entry.fonts, files), css)
      files.sheets.set(sheet.href, entry)
    }
  } else {
    css = await readSheet(sheet, base, files, fonts)
  }
  return media && media !== 'all' && decided(media, files) === null ? `@media ${media} {\n${css}\n}` : css
}

async function readSheet(sheet: CSSStyleSheet, base: string, files: Files, fonts: string[]): Promise<string> {
  try {
    return await rulesCss(sheet.cssRules, base, files, fonts)
  } catch {
    // Another site's stylesheet, which the page can use but not read: fetched again, as most allow
    // (font services and CDNs do), and as XML can hold it.
    const css = sheet.href ? await fetch(sheet.href).then((response) => (response.ok ? response.text() : '')).catch(() => '') : ''
    return inlineUrls(imageCss(xmlCss(css)), base, files)
  }
}

async function rulesCss(rules: CSSRuleList, base: string, files: Files, fonts: string[]): Promise<string> {
  const parts: string[] = []
  for (const rule of rules) {
    if (rule.type === IMPORT_RULE) {
      const imported = rule as CSSImportRule & { supportsText?: string | null; layerName?: string | null }
      let css = imported.styleSheet ? await sheetCss(imported.styleSheet, base, files, fonts, imported.media?.mediaText) : ''
      if (imported.supportsText) css = `@supports ${imported.supportsText} {\n${css}\n}`
      if (imported.layerName != null) css = `@layer${imported.layerName ? ` ${imported.layerName}` : ''} {\n${css}\n}`
      parts.push(css)
    } else if (rule.type === FONT_FACE_RULE) {
      const urls = fontFiles(rule, base)
      fonts.push(...urls)
      if (!unusedFont(urls, files.used)) parts.push(rule.cssText)
    } else if (rule.type === MEDIA_RULE && decided((rule as CSSMediaRule).media.mediaText, files) !== null) {
      const { mediaText } = (rule as CSSMediaRule).media
      if (decided(mediaText, files)) parts.push(await rulesCss((rule as CSSMediaRule).cssRules, base, files, fonts))
    } else {
      const css = rule.cssText
      if (!lostDeclarations(css)) {
        parts.push(imageCss(css))
      } else if (rule.type === STYLE_RULE) {
        parts.push(imageCss(await restored(rule as CSSStyleRule, files)))
      } else {
        // An at-rule with rules in it that lost declarations: written rule by rule
        const prelude = css.slice(0, Math.max(0, css.indexOf('{'))).trim()
        const inner = GROUPING.test(prelude) && 'cssRules' in rule ? (rule.cssRules as CSSRuleList) : null
        parts.push(inner === null ? imageCss(css) : `${imageCss(prelude)} {\n${await rulesCss(inner, base, files, fonts)}\n}`)
      }
    }
  }
  return inlineUrls(parts.join('\n'), base, files)
}

/** What an at-rule that holds rules says before its block (`@media print`); null for another rule. */
function preludeOf(rule: CSSRule): string | null {
  switch (rule.constructor.name) {
    case 'CSSMediaRule':
      return `@media ${(rule as CSSMediaRule).media.mediaText}`
    case 'CSSSupportsRule':
      return `@supports ${(rule as CSSSupportsRule).conditionText}`
    case 'CSSLayerBlockRule':
      return `@layer ${(rule as CSSLayerBlockRule).name}`.trim()
    case 'CSSContainerRule':
    case 'CSSScopeRule':
    case 'CSSStartingStyleRule': {
      const css = rule.cssText
      return css.slice(0, Math.max(0, css.indexOf('{'))).trim()
    }
    default:
      return null
  }
}

/** A stylesheet's own text, as its style rules, found by their keys (ruleKey), and how the browser writes back the declarations of each it was asked for. */
interface Source {
  rules: SourceRule[]
  byKey: Map<string, number[]>
  written: Map<number, string | null>
}

/** A stylesheet's style rules as the browser has them: each one's key, those with each key in order, and how it writes back each one asked for. */
interface BrowserRules {
  keys: Map<CSSStyleRule, string>
  byKey: Map<string, CSSStyleRule[]>
  written: Map<CSSStyleRule, string>
}

/**
 * A style rule that lost declarations as the browser wrote it back (lostDeclarations), as its
 * stylesheet's text has it, when it's sure which rule there it is (sameRule): of the rules with its
 * key that the browser writes back as this one, the one at its place. A rule a script added or
 * changed, or with the selector of one a script added or deleted, a rule with rules in it or in
 * another, and one in a stylesheet with no text to read (a script's) stay as the browser wrote them.
 */
async function restored(rule: CSSStyleRule, files: Files): Promise<string> {
  const sheet = rule.parentStyleSheet
  if (sheet === null || hasRules(rule) || rule.parentRule?.type === STYLE_RULE) return rule.cssText
  const source = await sourceOf(sheet, files)
  if (source === null) return rule.cssText
  const browser = browserRules(sheet, files)
  const key = browser.keys.get(rule)
  const candidates = key === undefined ? undefined : source.byKey.get(key)
  if (key === undefined || candidates === undefined) return rule.cssText
  const written = writtenOf(rule, browser)
  const mine = browser.byKey.get(key)!.filter((other) => writtenOf(other, browser) === written)
  const theirs = candidates.filter((i) => sourceWritten(source, i) === written)
  const i = sameRule(mine.indexOf(rule), mine.length, theirs)
  return i === null ? rule.cssText : `${rule.selectorText} { ${source.rules[i]!.declarations} }`
}

const hasRules = (rule: CSSStyleRule) => ((rule as CSSStyleRule & { cssRules?: CSSRuleList }).cssRules?.length ?? 0) > 0

// The style rules of a stylesheet's own text: a <style>'s, or the file of a <link> or an @import
function sourceOf(sheet: CSSStyleSheet, files: Files): Promise<Source | null> {
  let reading = files.own.get(sheet)
  if (reading === undefined) {
    const owner = sheet.ownerNode
    const text = owner?.nodeName.toLowerCase() === 'style' ? Promise.resolve(owner.textContent ?? '') : sheet.href ? files.text(sheet.href) : Promise.resolve('')
    reading = text.then((css) => (css === '' ? null : files.source(css)))
    files.own.set(sheet, reading)
  }
  return reading
}

// The style rules of a stylesheet as the browser has it, by their keys: read once a rule of it lost declarations
function browserRules(sheet: CSSStyleSheet, files: Files): BrowserRules {
  let found = files.rules.get(sheet)
  if (found === undefined) {
    const rules: BrowserRules = { keys: new Map(), byKey: new Map(), written: new Map() }
    // `within`: the keys of the at-rules these rules are in (keyPart)
    const walk = (list: CSSRuleList, within: string) => {
      for (const rule of list) {
        if (rule.type === STYLE_RULE) {
          // As sourceRules leaves a rule with rules in it out, with what's in it
          if (hasRules(rule as CSSStyleRule)) continue
          const selector = keyPart((rule as CSSStyleRule).selectorText)
          const key = within === '' ? selector : `${within}|${selector}`
          rules.keys.set(rule as CSSStyleRule, key)
          const same = rules.byKey.get(key)
          if (same === undefined) rules.byKey.set(key, [rule as CSSStyleRule])
          else same.push(rule as CSSStyleRule)
        } else {
          const prelude = preludeOf(rule)
          if (prelude !== null) walk((rule as CSSGroupingRule).cssRules, within === '' ? keyPart(prelude) : `${within}|${keyPart(prelude)}`)
        }
      }
    }
    walk(sheet.cssRules, '')
    files.rules.set(sheet, rules)
    found = rules
  }
  return found
}

function writtenOf(rule: CSSStyleRule, rules: BrowserRules): string {
  let written = rules.written.get(rule)
  if (written === undefined) rules.written.set(rule, (written = rule.style.cssText))
  return written
}

function sourceWritten(source: Source, i: number): string | null {
  let written = source.written.get(i)
  if (written === undefined) source.written.set(i, (written = writtenBack(source.rules[i]!.declarations)))
  return written
}

let probe: CSSStyleSheet | undefined

// How the browser writes back declarations; null when it can't read them
function writtenBack(declarations: string): string | null {
  try {
    probe ??= new CSSStyleSheet()
    probe.replaceSync(`a { ${declarations} }`)
    const rule = probe.cssRules[0]
    return rule?.type === STYLE_RULE ? (rule as CSSStyleRule).style.cssText : null
  } catch {
    return null
  }
}

// The files a font face loads from (not the ones inside it, as data: URLs)
function fontFiles(rule: CSSRule, base: string): string[] {
  return [...rule.cssText.matchAll(URL_RE)]
    .map((match) => match[2]!.trim())
    .filter((url) => !/^data:/i.test(url))
    .map((url) => absolute(url, base))
    .filter((url): url is string => url !== null)
}

// A font face whose files the page never loaded
function unusedFont(urls: string[], used: Set<string> | null): boolean {
  return used !== null && urls.length > 0 && !urls.some((url) => used.has(url))
}

// Which of a stylesheet's fonts a page loaded: pages that loaded the same ones get the same CSS
function fontsKey(fonts: string[], used: Set<string> | null): string {
  return used === null ? '*' : fonts.filter((url) => used.has(url)).join(' ')
}

// The fonts it loaded, and the mode its frame decides the stylesheet's rules for, if it does
function sheetKey(fonts: string[], files: Files): string {
  const mode = files.frame === null ? '' : files.frame.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  return `${mode}|${fontsKey(fonts, files.used)}`
}

// ---------------------------------------------------------------- the page's HTML

/** Where inline styles' files go: absolute URL → the custom property on the root that holds it. */
export type StyleVars = Map<string, { name: string; data: string; reading: Promise<void> }>

/**
 * A copy of the page as it is now: without scripts and stylesheets (their CSS comes whole), with what
 * the page's elements hold but their markup doesn't say (the image each <img> chose, form values, a
 * canvas's drawing) and its files inlined. And the page's HTML elements with their copies, but what's
 * open in the top layer, for what's placed against an anchor (holdAnchored).
 */
async function copyPage(doc: Document, files: Files): Promise<{ copy: HTMLElement; positioned: [HTMLElement, Element][] }> {
  const win = doc.defaultView!
  const root = doc.documentElement
  // Where the frame shows what's open over the page, and what its animations make of it now, read
  // before the page can change
  const onTop = openOnTop(win, doc)
  const held = heldAnimations(win, doc)
  const heldRules: string[] = []
  const scrollPins = new Map<Element, [property: string, value: string][]>() // what starts the scrolled boxes where they are
  const live = [root, ...root.querySelectorAll('*')]
  // The boxes the frame shows scrolled, read in one go, before the copy changes: read between its
  // changes, each costs more, and so does scrollTop read before scrollLeft (Chromium). A box with no
  // box in it can't be started where it's scrolled.
  const scrolled = new Set(live.filter((element) => element.firstElementChild !== null && element !== doc.scrollingElement && (element.scrollLeft !== 0 || element.scrollTop !== 0)))
  const copy = root.cloneNode(true) as HTMLElement
  const copies = [copy, ...copy.querySelectorAll('*')] // the same elements, in the same order
  const positioned: [HTMLElement, Element][] = []
  const waits: Promise<unknown>[] = []
  const vars: StyleVars = new Map()
  const symbols = new Map<string, Promise<string>>() // another file's symbol that <use> draws (`file#id`) → its id in the copy
  let sprite: SVGSVGElement | null = null // where the copy keeps them
  let count = 0
  const symbolFrom = (file: string, id: string): Promise<string> => {
    const key = `${file}#${id}`
    let found = symbols.get(key)
    if (found === undefined) {
      found = files.svg(file).then((svg) => {
        const symbol = svg?.getElementById(id)
        if (symbol === null || symbol === undefined) return ''
        if (sprite === null) {
          sprite = doc.createElementNS('http://www.w3.org/2000/svg', 'svg')
          sprite.setAttribute('aria-hidden', 'true')
          sprite.setAttribute('style', 'position: absolute; width: 0; height: 0; overflow: hidden')
          pastEnd(copy).append(sprite)
        }
        const inlined = doc.importNode(symbol, true)
        inlined.id = `melzin-symbol-${++count}`
        sprite.append(inlined)
        return inlined.id
      })
      symbols.set(key, found)
    }
    return found
  }
  live.forEach((element, index) => {
    let out = copies[index]!
    const tag = element.localName
    if (LEFT_OUT.has(tag)) {
      out.remove()
      return
    }
    if (out.prefix === null && !xmlName(tag)) out = asSpan(out)
    keepXml(out)
    // An element's own style a script set, which the browser wrote back without what it lost
    // (lostDeclarations), with the values the frame shows; and as XML can hold it
    const own = out.getAttribute('style')
    if (own !== null) {
      const kept = xmlCss(lostDeclarations(own) ? filledStyle(own, (property) => win.getComputedStyle(element).getPropertyValue(property)) : own)
      if (kept !== own) out.setAttribute('style', kept)
    }
    // No custom element is defined in an image, where no script runs: the page's rules for :defined match this
    if (tag.includes('-') && element.matches(':defined')) out.setAttribute(DEFINED, '')
    const hold = held.get(element)
    if (hold !== undefined) {
      pin(out, hold.own)
      const n = heldRules.length + 1
      const rules = [...hold.pseudos].flatMap(([pseudo, declarations]) => heldRule(n, pseudo, declarations) ?? [])
      if (rules.length > 0) {
        out.setAttribute(HELD, String(n))
        heldRules.push(rules.join('\n'))
      }
    }
    if (scrolled.has(element) && holdScroll(win, element, scrollPins)) out.setAttribute(SCROLLED, '')
    const scrollPin = scrollPins.get(element)
    if (scrollPin !== undefined) pin(out, scrollPin)
    const lifted = onTop.get(element)
    if (lifted !== undefined) lifted.copy = out
    else if ('offsetLeft' in element) positioned.push([element as HTMLElement, out])
    if (tag === 'img') {
      const img = element as HTMLImageElement
      const src = img.currentSrc || img.src
      for (const attribute of ['srcset', 'sizes', 'loading']) out.removeAttribute(attribute)
      if (src) {
        waits.push(
          files.dataUrl(src).then((data) => {
            out.setAttribute('src', data || unreadImage(img.naturalWidth, img.naturalHeight))
          }),
        )
      }
    } else if (tag === 'image' && (element.getAttribute('href') || element.getAttribute('xlink:href'))) {
      const full = absolute(element.getAttribute('href') || element.getAttribute('xlink:href')!, doc.baseURI)
      if (full !== null) {
        waits.push(
          files.dataUrl(full).then((data) => {
            out.removeAttribute('xlink:href')
            out.setAttribute('href', data || TRANSPARENT)
          }),
        )
      }
    } else if (tag === 'use') {
      // A symbol from another file (a sprite of icons), which an image can't load: brought in
      const href = element.getAttribute('href') ?? element.getAttribute('xlink:href') ?? ''
      const hash = href.indexOf('#')
      const file = hash > 0 ? absolute(href.slice(0, hash), doc.baseURI) : null
      if (file !== null && hash < href.length - 1) {
        waits.push(
          symbolFrom(file, href.slice(hash + 1)).then((id) => {
            if (id === '') return
            out.removeAttribute('xlink:href')
            out.setAttribute('href', `#${id}`)
          }),
        )
      }
    } else if (tag === 'canvas') {
      // Without scripts (as in an image), a canvas shows what it holds instead of its drawing
      asImage(element as HTMLElement, out, canvasData(element as HTMLCanvasElement))
    } else if (tag === 'video') {
      const video = element as HTMLVideoElement
      const frame = videoFrame(video)
      const img = asImage(video, out, frame, 'contain')
      if (!frame && video.poster) {
        waits.push(
          files.dataUrl(video.poster).then((data) => {
            if (data) img.setAttribute('src', data)
          }),
        )
      }
    } else if (tag === 'iframe' || tag === 'frame' || tag === 'embed' || tag === 'object') {
      for (const attribute of ['src', 'srcdoc', 'data']) out.removeAttribute(attribute)
    } else if (tag === 'input') {
      const input = element as HTMLInputElement
      if (input.type === 'checkbox' || input.type === 'radio') out.toggleAttribute('checked', input.checked)
      else if (input.type !== 'file') out.setAttribute('value', xmlText(input.value))
    } else if (tag === 'textarea') {
      out.textContent = (element as HTMLTextAreaElement).value
    } else if (tag === 'option') {
      out.toggleAttribute('selected', (element as HTMLOptionElement).selected)
    } else if (tag === 'template' && 'content' in out) {
      // Never shown, and what it holds is written out too, where XML may not hold it
      ;(out as HTMLTemplateElement).content.replaceChildren()
    }
  })
  withoutComments(doc, copy)
  // The page's animations stopped, where they'd start again, and what they make of its pseudo-elements
  // held; in a scrolled box, nothing snaps but what starts it where it is; and past the <body>, nothing
  // of its own is drawn
  const still = doc.createElement('style')
  still.textContent = [STILL, SNAP_ONLY, QUIET_END, ...heldRules].join('\n')
  ;(copy.querySelector(':scope > head') ?? copy).append(still)
  if (/url\(/i.test(still.textContent)) waits.push(inlineUrls(still.textContent, doc.baseURI, files).then((css) => (still.textContent = css)))
  liftOnTop(doc, copy, [...onTop.values()])
  // The files inline styles use, once each style has all it holds
  for (const out of [copy, ...copy.querySelectorAll('[style]')]) {
    const style = out.getAttribute('style')
    if (style && /url\(/i.test(style)) waits.push(styleUrls(style, doc.baseURI, files, vars).then((css) => out.setAttribute('style', css)))
  }
  await Promise.all(waits)
  if (vars.size > 0) {
    const held = [...vars.values()].map(({ name, data }) => `${name}: url("${data || 'data:,'}")`)
    copy.setAttribute('style', [copy.getAttribute('style'), ...held].filter(Boolean).join('; '))
  }
  return { copy, positioned }
}

/**
 * Where the copy keeps something it adds that isn't the page's: past its end, after its <body> and what
 * it added before, in a copy of the <body> of its own that draws nothing, for the page's rules for
 * what's in the <body> (PAST_END).
 */
function pastEnd(copy: Element): Element {
  const body = copy.querySelector(':scope > body')
  if (body === null) return copy
  const end = pin(body.cloneNode(false) as Element, [['display', 'contents']])
  end.setAttribute(PAST_END, '')
  copy.append(end)
  return end
}

/**
 * An inline style with each file it uses as var(--melzin-file-N), the custom property `vars` keeps
 * for that file (shared by the elements of a copy, whose root then holds each file once). Inlined in
 * every element instead, an image a hundred elements use would be in the picture a hundred times
 * (90 MB for one page).
 */
export async function styleUrls(css: string, base: string, files: Pick<Files, 'dataUrl'>, vars: StyleVars): Promise<string> {
  const urls = new Map<string, { name: string; data: string; reading: Promise<void> }>()
  for (const [, , raw] of css.matchAll(URL_RE)) {
    const url = raw!.trim()
    if (url === '' || urls.has(url) || /^(data:|#|about:)/i.test(url)) continue
    const full = absolute(url, base)
    if (full === null) continue
    let entry = vars.get(full)
    if (entry === undefined) {
      const made = { name: `--melzin-file-${vars.size + 1}`, data: '', reading: Promise.resolve() }
      made.reading = files.dataUrl(full).then((data) => {
        made.data = data
      })
      vars.set(full, made)
      entry = made
    }
    urls.set(url, entry)
  }
  for (const entry of urls.values()) await entry.reading
  return css.replace(URL_RE, (whole, _quote: string, raw: string) => {
    const entry = urls.get(raw.trim())
    return entry === undefined ? whole : `var(${entry.name})`
  })
}

// ---------------------------------------------------------------- what animations make of the page

/** What the page's animations and transitions make of an element in the frame: its own properties, and its pseudo-elements'. */
interface Held {
  own: [property: string, value: string][]
  pseudos: Map<string, [property: string, value: string][]>
}

/**
 * What the page's animations and transitions make of each element now, as the frame shows it: an
 * intro that ended, a spinner half way round, a script's element.animate(). An image would start
 * each again from its start (core/drawing.ts), so the copy holds the values they give.
 */
function heldAnimations(win: Window, doc: Document): Map<Element, Held> {
  const held = new Map<Element, Held>()
  let animations: Animation[]
  try {
    animations = doc.getAnimations()
  } catch {
    return held // a browser without them
  }
  for (const animation of animations) {
    const effect = animation.effect as KeyframeEffect | null
    const target = effect?.target
    if (effect === null || !target || typeof effect.getKeyframes !== 'function') continue
    const style = win.getComputedStyle(target, effect.pseudoElement)
    const declarations: [property: string, value: string][] = []
    for (const property of animatedProperties(effect.getKeyframes())) {
      const value = style.getPropertyValue(property)
      if (value !== '') declarations.push([property, value])
    }
    let found = held.get(target)
    if (found === undefined) held.set(target, (found = { own: [], pseudos: new Map() }))
    if (effect.pseudoElement === null) found.own.push(...declarations)
    else found.pseudos.set(effect.pseudoElement, [...(found.pseudos.get(effect.pseudoElement) ?? []), ...declarations])
  }
  return held
}

// ---------------------------------------------------------------- what's scrolled

/**
 * Starts the copy of a box the frame shows scrolled where the frame has it (core/drawing.ts): the
 * declarations for it, and for the box in it that it snaps to, go in `pins`. Whether it could: not
 * for a box laid out right to left or from its end (a reversed flex box, which scrolls from there),
 * nor one with no box in it to snap to (only text), which an image draws from its start: a browser
 * doesn't snap them as it lays them out. A box in columns snaps as any other.
 */
function holdScroll(win: Window, element: Element, pins: Map<Element, [property: string, value: string][]>): boolean {
  if (element.scrollTop < 0 || element.scrollLeft < 0) return false
  const style = win.getComputedStyle(element)
  if (style.writingMode !== 'horizontal-tb' || style.direction !== 'ltr') return false
  if (style.display.includes('flex') && (style.flexDirection.endsWith('reverse') || style.flexWrap === 'wrap-reverse')) return false
  const target = snapTarget(win, element)
  if (target === null) return false
  const box = element.getBoundingClientRect()
  const at = target.getBoundingClientRect()
  const styles = scrollStyles({
    top: element.scrollTop,
    left: element.scrollLeft,
    target: { x: at.left - box.left - element.clientLeft + element.scrollLeft, y: at.top - box.top - element.clientTop + element.scrollTop },
  })
  pins.set(element, [...(pins.get(element) ?? []), ...styles.scroller])
  pins.set(target, [...(pins.get(target) ?? []), ...styles.target])
  return true
}

/**
 * The first box in a scrolled box that scrolls with it: in its flow and drawn. One a transform moves
 * does too, as both browsers snap to the box as drawn, where its client rect is.
 */
function snapTarget(win: Window, parent: Element): Element | null {
  for (const child of parent.children) {
    const style = win.getComputedStyle(child)
    if (style.display === 'contents') {
      const inner = snapTarget(win, child)
      if (inner !== null) return inner
    } else if ((style.position === 'static' || style.position === 'relative') && child.getClientRects().length > 0) {
      return child
    }
  }
  return null
}

// ---------------------------------------------------------------- what's open over the page

/** A box open in the page's top layer: where the frame shows it, its backdrop, and its copy once made. */
interface Lifted {
  onTop: OnTop
  backdrop: Backdrop
  popover: boolean
  modal: boolean
  copy: Element | null
}

/** What's open in the page's top layer and drawn, by element, in the order of the page. */
function openOnTop(win: Window, doc: Document): Map<Element, Lifted> {
  const found = new Map<Element, Lifted>()
  for (const element of topLayer(doc)) {
    if (element.getClientRects().length === 0) continue
    const style = win.getComputedStyle(element)
    const behind = win.getComputedStyle(element, '::backdrop')
    found.set(element, {
      onTop: {
        box: layoutBox(element, style),
        width: style.width,
        height: style.height,
        display: style.display,
        overflowX: style.overflowX,
        overflowY: style.overflowY,
        visibility: style.visibility,
      },
      backdrop: {
        backgroundColor: behind.backgroundColor,
        backgroundImage: behind.backgroundImage,
        backgroundPosition: behind.backgroundPosition,
        backgroundSize: behind.backgroundSize,
        backgroundRepeat: behind.backgroundRepeat,
        opacity: behind.opacity,
        filter: behind.filter,
        mixBlendMode: behind.mixBlendMode,
      },
      popover: element.matches(':popover-open'),
      modal: element.matches(':modal'),
      copy: null,
    })
  }
  return found
}

/** Where a box is in its window, its border included, before its transforms: as drawn, or else as its offsets say. */
function layoutBox(element: Element, style: CSSStyleDeclaration): Rect {
  const transformed = style.transform !== 'none' || style.translate !== 'none' || style.rotate !== 'none' || style.scale !== 'none'
  if (transformed && 'offsetLeft' in element) {
    const box = element as HTMLElement
    return { x: box.offsetLeft, y: box.offsetTop, width: box.offsetWidth, height: box.offsetHeight }
  }
  const { x, y, width, height } = element.getBoundingClientRect()
  return { x, y, width, height }
}

/**
 * Draws what's open in the top layer over the page, as the frame does (core/drawing.ts), in the
 * page's order (the frame's is the order they opened in, which a page can't read). Each moves past
 * the end of the page (pastEnd), over the rest, with its backdrop under it, and is fixed where the
 * frame shows it. There it has the same place it had in the page: its ancestors, as boxes that draw
 * nothing, and at each level the boxes beside them and beside it, which draw nothing either, so that
 * the page's rules find it as they did, by what it's in and by its place among them (`:first-child`,
 * `:nth-child()`, `.trigger + .menu`). The page's own fixed boxes, its transforms and its opacity
 * can't be over it, nor fade it, as in the frame. In its place in the page an empty box stays, which
 * the page's rules can find as they found it (`:has()`).
 */
function liftOnTop(doc: Document, copy: HTMLElement, opened: Lifted[]): void {
  const body = copy.querySelector(':scope > body')
  if (body === null) return
  for (const { onTop, backdrop, popover, modal, copy: out } of opened) {
    if (out === null) continue
    // Its ancestors up to the <body>, or to what holds what's on top, where one in another is now
    const ancestors: Element[] = []
    let top = out.parentElement
    for (; top !== null && top !== body && !top.hasAttribute(PAST_END); top = top.parentElement) ancestors.unshift(top)
    if (top === null) continue
    if (popover) out.setAttribute(POPOVER_OPEN, '')
    if (modal) out.setAttribute(MODAL, '')
    const stand = pin(out.cloneNode(false) as Element, [['display', 'none']])
    out.replaceWith(stand)
    const behind = backdropStyle(backdrop)
    if (behind !== null) pastEnd(copy).append(pin(doc.createElement('div'), behind))
    let into = pastEnd(copy)
    let level: Element = top
    for (const next of [...ancestors, stand]) {
      let inner = into
      for (const child of [...level.children]) {
        if (child !== next) into.append(pin(child.cloneNode(false) as Element, [['display', 'none']]))
        else into.append((inner = next === stand ? pin(out, onTopStyle(onTop)) : pin(next.cloneNode(false) as Element, [['display', 'contents']])))
      }
      into = inner
      level = next
    }
  }
}

/**
 * A box placed against an anchor with a fallback, kept where the frame shows it: the browser keeps
 * the place it took in the window it opened in, and the image's window can be taller (core/drawing.ts).
 */
function holdAnchored(win: Window, box: HTMLElement, out: Element): void {
  const style = win.getComputedStyle(box)
  if (style.position !== 'absolute' && style.position !== 'fixed') return
  const tries = style.getPropertyValue('position-try-fallbacks')
  if (tries === '' || tries === 'none') return
  pin(out, anchoredStyle({ x: box.offsetLeft, y: box.offsetTop, width: box.offsetWidth, height: box.offsetHeight }, style.width, style.height))
}

/** An element with these declarations in its own style, ahead of any of the page's. */
function pin<T extends Element>(element: T, declarations: [property: string, value: string][]): T {
  return addStyle(element, declarations.map(([property, value]) => `${property}: ${value} !important`))
}

/**
 * An element with these declarations added to its own style, as text: set through its style object,
 * the browser would write all of its style again, and lose what it can't write back (lostDeclarations).
 */
function addStyle<T extends Element>(element: T, declarations: string[]): T {
  const own = (element.getAttribute('style') ?? '').trim().replace(/;$/, '')
  element.setAttribute('style', [own, ...declarations].filter(Boolean).join('; '))
  return element
}

// An image is XML, and draws nothing at all from markup XML can't read (core/drawing.ts). These keep
// what the page shows and leave out the rest: attributes of names it can't hold, like Alpine's
// `@click` and `x-on:click`, and comments, where `--` breaks it.

// Its attributes of names XML can hold (their values are made so with the rest, in drawPage). One with
// a namespace (xlink:href on SVG) the serializer writes with its own. (By their names: reading each as
// an attribute costs a page of thousands of elements more.)
function keepXml(out: Element): void {
  if (!out.hasAttributes()) return
  for (const name of out.getAttributeNames()) {
    if (PLAIN_NAME.test(name) || xmlName(name)) continue
    if (out.getAttributeNode(name)?.namespaceURI === null) out.removeAttribute(name)
  }
}

/** A name of the letters, digits and marks most have, which XML holds: told quicker than xmlName can. */
const PLAIN_NAME = /^[A-Za-z_][\w.-]*$/

// An element XML can't name, like Word's <o:p>, as a <span>: the page shows it as one, an element it
// doesn't know. Its attributes and what it holds stay.
function asSpan(out: Element): Element {
  const span = out.ownerDocument.createElement('span')
  for (const attribute of out.attributes) {
    if (attribute.namespaceURI !== null) span.setAttributeNS(attribute.namespaceURI, attribute.name, attribute.value)
    else if (xmlName(attribute.name)) span.setAttribute(attribute.name, attribute.value)
  }
  span.append(...out.childNodes)
  out.replaceWith(span)
  return span
}

// The copy without its comments, which draw nothing, and where `--` would break the XML.
function withoutComments(doc: Document, copy: Element): void {
  const walker = doc.createTreeWalker(copy, NodeFilter.SHOW_COMMENT)
  const comments: Node[] = []
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) comments.push(node)
  for (const comment of comments) (comment as Comment).remove()
}

// An <img> of what a canvas or a video shows, in its place: its attributes (for the page's CSS) and
// the size the page gave it.
function asImage(element: HTMLElement, out: Element, data: string, fit = 'fill'): HTMLImageElement {
  const img = element.ownerDocument.createElement('img')
  for (const { name, value } of out.attributes) {
    if (!['src', 'poster', 'autoplay', 'controls', 'width', 'height'].includes(name)) img.setAttribute(name, value)
  }
  const style = element.ownerDocument.defaultView!.getComputedStyle(element)
  addStyle(img, [`width: ${style.width}`, `height: ${style.height}`, `object-fit: ${fit}`])
  img.src = data || TRANSPARENT
  out.replaceWith(img)
  return img
}

function canvasData(canvas: HTMLCanvasElement): string {
  try {
    return canvas.toDataURL()
  } catch {
    return 'data:,' // drawn from another site: unreadable
  }
}

function videoFrame(video: HTMLVideoElement): string {
  try {
    if (video.readyState < 2 || !video.videoWidth) return ''
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d')!.drawImage(video, 0, 0)
    return canvas.toDataURL('image/jpeg', 0.9)
  } catch {
    return ''
  }
}

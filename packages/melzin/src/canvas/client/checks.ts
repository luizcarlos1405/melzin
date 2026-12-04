// htmlboard's page checks, run in a design's page by the inspector once it has settled, framework-
// free: the same for stories and HTML designs. They find:
//
//   - a page that shows nothing;
//   - custom elements nothing defines, fonts that didn't load, and icons drawn from a sprite
//     (<use href="icons.svg#name">) that it doesn't have;
//   - layout: content cut at the frame's right edge; text cut off by a box that hides what overflows
//     it; text spilling out of its box;
//   - as notes, which don't fail the check: content below a frame with a height of its own, and text
//     too close in color to its background (WCAG AA), since faint text can be meant.
//
// What a design means to do is left alone: text that ends in an ellipsis or is clamped, boxes that
// scroll, content hidden or moved off the page on purpose. Files that aren't there, scripts that
// throw and console errors are read from outside the page (server/pages.ts). The math of contrast is
// in core/contrast.ts. Ported from htmlboard's client/check.js.

import type { InPageProblem } from '../core/checks.ts'
import { colorsBehind, imagesBehind, needs, rgbOf, shownRatio, worstContrast, type Rgba } from '../core/contrast.ts'
import type { CheckOptions } from '../core/inspector.ts'
import { selectorOf } from './elements.ts'

/** Elements listed for a problem; the rest are counted. */
const MOST = 5

const MEDIA = 'img, svg, video, canvas, picture, iframe, embed, object, input, select, textarea, button'
const NOT_TEXT = new Set(['script', 'style', 'noscript', 'template', 'textarea', 'option', 'title'])
const PICTURES = new Set(['img', 'svg', 'video', 'canvas', 'picture', 'iframe', 'embed', 'object'])
const CLIPS = new Set(['hidden', 'clip'])
const SCROLLS = new Set(['auto', 'scroll'])
/** Melzin's error box and Vite's overlay: custom elements that are the tools', defined or not. */
const TOOLS_ELEMENTS = new Set(['melzin-error', 'vite-error-overlay'])

/** What a page's checks find. */
export async function checkPage(win: Window, doc: Document, { fixedHeight, most = MOST }: CheckOptions): Promise<InPageProblem[]> {
  const problems: InPageProblem[] = [...undefinedElements(doc), ...missingFonts(doc), ...(await missingIcons(win, doc))]
  const measures = measurer(win, doc)
  if (isBlank(doc, measures)) return [{ level: 'error', kind: 'blank' }, ...problems]

  const { beyond, cut, spilled, bottom } = layoutProblems(win, doc, measures)
  if (beyond.length > 0) {
    const elements = beyond.slice(0, most).map(({ el, right }) => ({ selector: selectorOf(el), right }))
    problems.push({ level: 'layout', kind: 'beyond', frame: win.innerWidth, elements, ...more(beyond.length, most) })
  }
  for (const [el, { overflow, text, count }] of [...cut].slice(0, most)) {
    problems.push({ level: 'layout', kind: 'cut', selector: selectorOf(el), overflow, text, ...counted(count) })
  }
  if (cut.size > most) problems.push({ level: 'layout', kind: 'cut', more: cut.size - most })
  for (const [el, { text, count }] of [...spilled].slice(0, most)) {
    problems.push({ level: 'layout', kind: 'spill', selector: selectorOf(el), text, ...counted(count) })
  }
  if (spilled.size > most) problems.push({ level: 'layout', kind: 'spill', more: spilled.size - most })

  // Text too close in color to what's behind it: a note for each pair of colors, the worst first; and
  // a note for the text over a picture, which can't be measured
  const { low, unmeasured } = lowContrast(win, doc, measures)
  const pairs = new Map<string, { ratio: number; needs: number; color: string; background: string; el: Element; text: string; count: number }>()
  for (const found of low) {
    const key = `${found.color} ${found.background} ${found.needs}`
    const pair = pairs.get(key)
    if (pair === undefined) pairs.set(key, { ...found, ratio: shownRatio(found.ratio), count: 1 })
    else pair.count++
  }
  const worst = [...pairs.values()].sort((a, b) => a.ratio - b.ratio)
  for (const { ratio, needs, color, background, el, text, count } of worst.slice(0, most)) {
    problems.push({ level: 'note', kind: 'contrast', ratio, needs, color, background, selector: selectorOf(el), text, ...counted(count) })
  }
  if (worst.length > most) problems.push({ level: 'note', kind: 'contrast', more: worst.length - most })
  const [first] = unmeasured
  if (first !== undefined) {
    problems.push({ level: 'note', kind: 'contrast', unmeasured: true, selector: selectorOf(first.el), text: first.text, ...counted(unmeasured.length) })
  }

  // A frame with a height of its own cuts what goes past it: fine for a screen that scrolls, not for a poster
  if (fixedHeight && bottom > win.innerHeight + 1) problems.push({ level: 'note', kind: 'below', bottom: Math.round(bottom), frame: win.innerHeight })
  return problems
}

/** A page's measures, each taken once: an element's computed style, its box, whether it's hidden. */
export interface Measures {
  style(el: Element): CSSStyleDeclaration
  rect(el: Element): DOMRect
  /** It's hidden, or in something hidden: visibility, or no opacity. */
  hidden(el: Element): boolean
  /** It hides or scrolls what overflows it. */
  keeps(el: Element): boolean
}

export function measurer(win: Window, doc: Document): Measures {
  const cache = <T>(measure: (el: Element) => T) => {
    const known = new Map<Element, T>()
    return (el: Element): T => {
      if (!known.has(el)) known.set(el, measure(el))
      return known.get(el)!
    }
  }
  const style = cache((el) => win.getComputedStyle(el))
  const rect = cache((el) => el.getBoundingClientRect())
  const hidden: (el: Element) => boolean = cache((el) => {
    const own = style(el)
    return own.visibility !== 'visible' || own.opacity === '0' || (el.parentElement !== null && el.parentElement !== doc.documentElement && hidden(el.parentElement))
  })
  const keeps = (el: Element) => style(el).overflowX !== 'visible' || style(el).overflowY !== 'visible'
  return { style, rect, hidden, keeps }
}

/** Where a page's layout goes wrong. */
export interface Layout {
  /** The outermost boxes with something to see in them that cross the frame's right edge, or start past it in the page's flow. */
  beyond: { el: Element; right: number }[]
  /** The boxes that cut text off: their overflow, the first text cut, and how many are. */
  cut: Map<Element, { overflow: string; text: string; count: number }>
  /** The boxes text spills out of. */
  spilled: Map<Element, { text: string; count: number }>
  /** Where the content that no box keeps inside ends. */
  bottom: number
}

/**
 * Where a page's layout goes wrong, by element. Each text is measured against the boxes around it,
 * from the nearest, up to the first it doesn't fit in, or to one that keeps its overflow inside: past
 * that, nothing can cut it.
 */
export function layoutProblems(win: Window, doc: Document, measures: Measures = measurer(win, doc)): Layout {
  const { style, rect, hidden, keeps } = measures
  const body = doc.body

  // Content cut at the right edge: a box that hides or scrolls its overflow keeps it inside
  const width = win.innerWidth
  const beyond: Layout['beyond'] = []
  const hasContent = (el: Element) => el.matches(MEDIA) || el.querySelector(MEDIA) !== null || Boolean((el as HTMLElement).innerText?.trim())
  const visit = (el: Element) => {
    for (const child of el.children) {
      const own = style(child)
      if (NOT_TEXT.has(child.localName) || own.display === 'none' || own.position === 'fixed') continue
      const r = rect(child)
      const crosses = r.left < width - 1 && r.right > width + 1
      const past = r.left >= width && own.position === 'static' && own.transform === 'none'
      if ((crosses || past) && r.width > 0 && r.height > 0 && !hidden(child) && hasContent(child)) beyond.push({ el: child, right: Math.round(r.right) })
      else if (own.overflowX === 'visible') visit(child)
    }
  }
  if (rect(body).right > width + 1 && hasContent(body)) beyond.push({ el: body, right: Math.round(rect(body).right) })
  else visit(body)

  // Text cut off by a box that hides what overflows it, or spilling out of its box
  const cut: Layout['cut'] = new Map()
  const spilled: Layout['spilled'] = new Map()
  let bottom = 0
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  const range = doc.createRange()
  for (let node = walker.nextNode() as Text | null; node !== null; node = walker.nextNode() as Text | null) {
    const parent = node.parentElement
    if (!node.data.trim() || parent === null || NOT_TEXT.has(parent.localName) || hidden(parent)) continue
    range.selectNodeContents(node)
    const lines = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0)
    if (lines.length === 0) continue
    const text = {
      left: Math.min(...lines.map((r) => r.left)),
      right: Math.max(...lines.map((r) => r.right)),
      top: Math.min(...lines.map((r) => r.top)),
      bottom: Math.max(...lines.map((r) => r.bottom)),
    }
    // A line's box is taller than its line when the line height is small: that much isn't overflow
    const slack = parseFloat(style(parent).fontSize) * 0.35 + 1 || 6
    let kept = false
    for (let el: Element | null = parent; el !== null && el !== body; el = el.parentElement) {
      const own = style(el)
      if (own.display === 'inline' || own.display === 'contents') continue
      const r = rect(el)
      const overX = text.left < r.left - 1 || text.right > r.right + 1
      const overY = text.top < r.top - slack || text.bottom > r.bottom + slack
      if (!overX && !overY) {
        if (keeps(el)) {
          kept = true
          break
        }
        continue
      }
      kept = true
      const meant = own.textOverflow === 'ellipsis' || (Boolean(own.webkitLineClamp) && own.webkitLineClamp !== 'none') || r.width <= 2 || r.height <= 2
      if (meant) break
      const cuts = (overX && CLIPS.has(own.overflowX)) || (overY && CLIPS.has(own.overflowY))
      const scrolls = (overX && SCROLLS.has(own.overflowX)) || (overY && SCROLLS.has(own.overflowY))
      if (cuts) note(cut, el, node, { overflow: overX && CLIPS.has(own.overflowX) ? own.overflowX : own.overflowY })
      else if (!scrolls) note(spilled, el, node, {})
      break
    }
    if (!kept) bottom = Math.max(bottom, text.bottom)
  }
  for (const media of body.querySelectorAll(MEDIA)) {
    const r = rect(media)
    if (r.width > 0 && r.height > 0 && !hidden(media) && ![...ancestors(media, body)].some(keeps)) bottom = Math.max(bottom, r.bottom)
  }
  return { beyond, cut, spilled, bottom }
}

/** A text too close in color to what's behind it, by WCAG AA. */
export interface LowContrast {
  el: Element
  text: string
  ratio: number
  needs: number
  color: string
  background: string
}

/**
 * The page's texts too close in color to what's behind them for AA (`low`), and the ones over a
 * picture, which can't be measured (`unmeasured`): an image, or an image file as a background.
 * What's behind a text is what the page shows under the middle of its first line: the boxes there,
 * blended down to the first opaque color, else to the page's own backdrop (the Canvas color of its
 * color scheme). A gradient may put any of its stops behind the text, and the worst counts; a box
 * between the text and its background that fades (opacity) fades the text.
 *
 * Left alone: text hidden, transparent, visually hidden (in a box of 2 px or less that hides its
 * overflow), disabled or aria-hidden, covered by something that paints (a dialog's backdrop), or
 * outside the frame.
 */
export function lowContrast(win: Window, doc: Document, measures: Measures = measurer(win, doc)): { low: LowContrast[]; unmeasured: { el: Element; text: string }[] } {
  const { style, rect, hidden, keeps } = measures
  const color = (text: string) => colorOf(doc, text)
  const probe = doc.createElement('span')
  probe.style.cssText = 'display: none; color: Canvas;'
  doc.documentElement.append(probe)
  const backdrop = color(win.getComputedStyle(probe).color)
  probe.remove()
  const paints = (box: Element) => PICTURES.has(box.localName) || style(box).backgroundImage !== 'none' || color(style(box).backgroundColor)[3] > 0
  const tucked = (el: Element) => {
    for (let box: Element | null = el; box !== null && box !== doc.body; box = box.parentElement) {
      const r = rect(box)
      if ((r.width <= 2 || r.height <= 2) && keeps(box)) return true
    }
    return false
  }

  const low: LowContrast[] = []
  const unmeasured: { el: Element; text: string }[] = []
  const seen = new Set<Element>()
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  const range = doc.createRange()
  for (let node = walker.nextNode() as Text | null; node !== null; node = walker.nextNode() as Text | null) {
    const el = node.parentElement
    if (!node.data.trim() || el === null || seen.has(el) || NOT_TEXT.has(el.localName) || hidden(el)) continue
    seen.add(el)
    if (el.closest('svg, [aria-hidden="true"], :disabled, [aria-disabled="true"], [inert]') !== null) continue
    const ink = color(style(el).webkitTextFillColor || style(el).color)
    if (ink[3] === 0) continue // transparent on purpose, like a button that covers a dialog's backdrop
    range.selectNodeContents(node)
    const line = [...range.getClientRects()].find((r) => r.width > 0 && r.height > 0)
    if (line === undefined) continue
    const x = line.left + line.width / 2
    const y = line.top + line.height / 2
    if (x < 0 || y < 0 || x >= win.innerWidth || y >= win.innerHeight || tucked(el)) continue
    const text = snippet(node.data)
    // What the page shows there, the box on top first: what's over the text, then it and what's under it
    const stack = doc.elementsFromPoint(x, y)
    const at = stack.indexOf(el)
    if (at > 0 && stack.slice(0, at).some((box) => !el.contains(box) && paints(box))) continue
    const under = at >= 0 ? stack.slice(at) : [el, ...ancestors(el)] // one that takes no pointer: what's around it
    // The boxes behind it, down to the first with a solid color of its own; a picture among them, and
    // it can't be measured
    const boxes: Element[] = []
    let picture = false
    for (const box of under) {
      const own = style(box)
      if ((PICTURES.has(box.localName) && box !== el) || imagesBehind(own, rect(box)).picture) {
        picture = true
        break
      }
      boxes.push(box)
      if (color(own.backgroundColor)[3] >= 1) break
    }
    if (picture) {
      unmeasured.push({ el, text })
      continue
    }
    const behind = colorsBehind(
      backdrop,
      boxes.reverse().map((box) => ({ color: color(style(box).backgroundColor), stops: imagesBehind(style(box), rect(box)).stops.map(color) })),
    )
    // The boxes from the text up to the first with a background of its own fade it with their opacity
    let fade = 1
    for (let box: Element | null = el; box !== null && box !== doc.documentElement; box = box.parentElement) {
      if (paints(box)) break
      fade *= parseFloat(style(box).opacity)
    }
    const needed = needs(style(el).fontSize, style(el).fontWeight)
    const worst = worstContrast(ink, fade, behind)
    if (worst.ratio < needed) low.push({ el, text, needs: needed, ...worst })
  }
  return { low, unmeasured }
}

/** A bit of a text, on one line: at most 40 characters, counted by code point so an emoji isn't cut in half. */
export function snippet(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  const chars = Array.from(flat)
  return chars.length > 40 ? `${chars.slice(0, 39).join('')}…` : flat
}

/** Nothing shows: no text, and no element with a size that isn't hidden. */
function isBlank(doc: Document, { rect, hidden }: Measures): boolean {
  const body = doc.body
  if (body === null) return true
  if (body.innerText.trim() !== '') return false
  return ![...body.querySelectorAll('*')].some((el) => !hidden(el) && rect(el).width > 0 && rect(el).height > 0)
}

/** Elements of tags nothing defined with customElements.define. */
function undefinedElements(doc: Document): InPageProblem[] {
  const tags = new Set([...doc.querySelectorAll(':not(:defined)')].map((el) => el.localName).filter((name) => name.includes('-') && !TOOLS_ELEMENTS.has(name)))
  return [...tags].map((tag) => ({ level: 'error', kind: 'element', tag }))
}

/** Fonts the page asked for that didn't load. */
function missingFonts(doc: Document): InPageProblem[] {
  const families = new Set<string>()
  for (const face of doc.fonts ?? []) if (face.status === 'error') families.add(face.family.replace(/^(["'])(.*)\1$/, '$2'))
  return [...families].map((family) => ({ level: 'error', kind: 'font', family }))
}

/**
 * Icons drawn from a sprite that doesn't have them: <use href="#name"> with no such element in the
 * page, and <use href="/icons.svg#name"> with no such id in the file. Each file is read once, from
 * the browser's cache where it can be. A file that isn't there is a missing file, which its request
 * says (server/pages.ts), so it's left to that; another site's isn't read.
 */
async function missingIcons(win: Window, doc: Document): Promise<InPageProblem[]> {
  const inPage = new Map<string, number>()
  const files = new Map<string, { url: string; ids: Map<string, number> }>()
  for (const use of doc.querySelectorAll('use')) {
    const href = use.getAttribute('href') || use.getAttribute('xlink:href') || ''
    const hash = href.indexOf('#')
    if (hash < 0) continue
    let id = href.slice(hash + 1)
    try {
      id = decodeURIComponent(id)
    } catch {
      // as it is
    }
    if (id === '') continue
    if (hash === 0) {
      if (doc.getElementById(id) === null) inPage.set(id, (inPage.get(id) ?? 0) + 1)
      continue
    }
    let url: URL
    try {
      url = new URL(href.slice(0, hash), doc.baseURI)
    } catch {
      continue
    }
    if (url.origin !== win.location.origin) continue
    const path = pathOf(url)
    const file = files.get(path) ?? { url: url.href, ids: new Map<string, number>() }
    file.ids.set(id, (file.ids.get(id) ?? 0) + 1)
    files.set(path, file)
  }
  const problems: InPageProblem[] = [...inPage].map(([id, count]) => ({ level: 'error', kind: 'icon', id, ...counted(count) }))
  if (files.size === 0) return problems

  // How each file's request answered, as the page loaded it: a sprite's entry is its address with the icon's hash
  const answered = new Map<string, number>()
  for (const entry of win.performance.getEntriesByType('resource') as PerformanceResourceTiming[]) {
    try {
      const url = new URL(entry.name)
      if (url.origin === win.location.origin && entry.responseStatus > 0) answered.set(pathOf(url), entry.responseStatus)
    } catch {
      // not an address
    }
  }
  const read = await Promise.all(
    [...files].map(async ([path, file]) => {
      if ((answered.get(path) ?? 200) >= 400) return null // missing: its request says so
      try {
        const response = await win.fetch(file.url, { cache: 'force-cache' })
        if (!response.ok) return null
        const ids = new Set([...(await response.text()).matchAll(/\bid\s*=\s*["']([^"']+)["']/g)].map((match) => match[1]))
        return { path, file, ids }
      } catch {
        return null // can't tell
      }
    }),
  )
  for (const found of read) {
    if (found === null) continue
    for (const [id, count] of found.file.ids) if (!found.ids.has(id)) problems.push({ level: 'error', kind: 'icon', path: found.path, id, ...counted(count) })
  }
  return problems
}

/** A same-origin address as its path from the server's root, and its query: /icons.svg. */
function pathOf(url: URL): string {
  let path = url.pathname
  try {
    path = decodeURIComponent(path)
  } catch {
    // as it is
  }
  return `${path}${url.search}`
}

// The same thing found again: counted, with the first text it was found in
function note<T extends { text: string; count: number }>(map: Map<Element, T>, box: Element, node: Text, detail: Omit<T, 'text' | 'count'>): void {
  const known = map.get(box)
  if (known !== undefined) known.count++
  else map.set(box, { ...detail, text: snippet(node.data), count: 1 } as T)
}

function counted(count: number): { count?: number } {
  return count > 1 ? { count } : {}
}

function more(found: number, most: number): { more?: number } {
  return found > most ? { more: found - most } : {}
}

function* ancestors(el: Element, until?: Element): Generator<Element> {
  for (let node = el.parentElement; node !== null && node !== until; node = node.parentElement) yield node
}

/** Colors as the page computes them, in any syntax (rgb(), oklch(), color(display-p3 …)), in sRGB: read from rgb(), else painted on a 1 × 1 canvas and read back. */
const colors = new Map<string, Rgba>()
let swatch: CanvasRenderingContext2D | null | undefined

function colorOf(doc: Document, color: string): Rgba {
  const known = colors.get(color)
  if (known !== undefined) return known
  let value = rgbOf(color)
  if (value === undefined) {
    swatch ??= Object.assign(doc.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
    if (swatch === null) {
      value = [0, 0, 0, 1]
    } else {
      swatch.clearRect(0, 0, 1, 1)
      swatch.fillStyle = '#000'
      swatch.fillStyle = color
      swatch.fillRect(0, 0, 1, 1)
      const [r = 0, g = 0, b = 0, a = 255] = swatch.getImageData(0, 0, 1, 1).data
      value = [r, g, b, a / 255]
    }
  }
  colors.set(color, value)
  return value
}

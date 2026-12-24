// What a page paints at its texts, whether it takes the pointer or not: the boxes over each text and
// the ones behind it, with what each paints. The page is asked with elementsFromPoint, and
// core/stack.ts reads its answer.
//
// The page leaves out of its answer what takes no pointer, and lists a pseudo-element as its element.
// So while it's asked, it wears a stylesheet that says what takes the pointer: every element, then
// each kind of pseudo-element by itself, then the elements with that kind. The sheet changes nothing in
// the DOM, starts no transition but in the few elements it can't reach (ANY), and is off before any
// script of the page's runs. A page that leaves out and mixes up nothing is asked as it is. What a modal
// dialog makes inert stays out of the answer: no one can use it.

import { imagesBehind, isClear, isPicture, type Painted } from '../core/contrast.ts'
import { aroundText, layersAt, PSEUDOS, type Around, type Layer, type PseudoElement, type PseudoName } from '../core/stack.ts'
import type { Measures } from './checks.ts'
import { colorOf } from './colors.ts'

type Win = Window & typeof globalThis
type StyleOf = Measures['style']

const PICTURES = new Set(['img', 'svg', 'video', 'canvas', 'picture', 'iframe', 'embed', 'object'])
/** A pseudo-element of less than this, across or down, is a dot, a line or a divider: no text's background. */
const SMALL = 10

/** A text to look at, and where. */
interface Spot {
  el: Element
  x: number
  y: number
}

/** A box painted at a text. */
export type Box = Painted & { el: Element }

/** What a box paints under what's in it. */
type Fill = Pick<Painted, 'color' | 'stops' | 'paints' | 'picture' | 'width' | 'height' | 'pointer'>
const NOTHING: Fill = { color: [0, 0, 0, 0], stops: [], paints: false, picture: false, width: 0, height: 0, pointer: true }

/** A pseudo-element: its computed style, what it paints, and whether that could be behind a text. */
interface Pseudo {
  own: CSSStyleDeclaration
  fill: Fill
  counts: boolean
}
type Pseudos = ReadonlyMap<PseudoName, ReadonlyMap<Element, Pseudo>>

/**
 * The texts the page shows where they say, each with the boxes over it and behind it, from the top
 * down. A text it doesn't show there is left out: inert, as behind a modal dialog, or cut to a shape.
 * One that isn't in its element's own box, as one that runs out of it, has to be on top, of all there
 * or of what takes the pointer.
 */
export function stacksAt<T extends Spot>(win: Window, doc: Document, texts: readonly T[], measures: Measures): (T & { over: Box[]; behind: Box[] })[] {
  const { style } = measures
  const pseudos = pseudosOf(win, doc)
  const paintedAt = painter(doc, measures, pseudos)
  const placed = (el: Element, pseudo: PseudoName): PseudoElement<Element> => {
    const found = pseudos.get(pseudo)!.get(el)
    const z = found === undefined ? 0 : zOf(found.own)
    // A stacking context keeps it over its background, unless it's inline: it paints that with its text
    const sunk = z < 0 && (style(el).display === 'inline' || !isContext(el, style))
    // The page lists its root everywhere, so nobody can tell whether one of the root's is there
    return { el, pseudo, paints: found?.counts === true, z, sunk, unsure: el === doc.documentElement }
  }
  return listsAt(win, doc, texts, measures, pseudos).flatMap(({ text, own, top, kinds, both }) => {
    const el = boxOf(text.el, style)
    if (!own.includes(el) && top !== text.el && doc.elementFromPoint(text.x, text.y) !== text.el) return []
    const listed = layersAt(
      own,
      kinds.map(({ name, here, all }) => ({ all, here: here.map((each) => placed(each, name)) })),
      both,
    )
    const layers = withRows(listed, own, el, pseudos, style)
    const { over, behind } = aroundText(
      el,
      layers.map((layer) => (el.contains(layer.el) ? { ...layer, level: levelIn(el, layer, pseudos, style) } : layer)),
    )
    // What has no opacity isn't painted
    const painted = (these: Around<Element>[]) => these.map((layer) => paintedAt(text, layer)).filter(({ opacity }) => opacity > 0)
    return [{ ...text, over: painted(over), behind: painted(behind) }]
  })
}

/** What the page lists at a text: its elements, and for each kind of pseudo-element that counts there, the elements with it among them, and the ones that have it there. */
interface Listed<T> {
  text: T
  own: Element[]
  /** The element on top of them all, asked for only when the text's own isn't there. */
  top: Element | null
  kinds: { name: PseudoName; all: Element[]; here: Element[] }[]
  /** With two kinds there, the elements that have either. */
  both: Element[]
}

/**
 * About how long the page is asked, in ms. An answer takes longer the more there is on the page, and a
 * page of thousands of texts on as many pseudo-elements would take longer than a check waits. A note
 * isn't worth a check that fails, so the texts there's no time for are left out.
 */
const MOST_MS = 5000

function listsAt<T extends Spot>(win: Window, doc: Document, texts: readonly T[], { style }: Measures, pseudos: Pseudos): Listed<T>[] {
  const mixed = [...pseudos.values()].some((found) => found.size > 0)
  const asIs = !mixed && ![...doc.querySelectorAll('body, body *')].some((el) => style(el).pointerEvents === 'none')
  const counted = [...pseudos].filter(([, found]) => [...found.values()].some(({ counts }) => counts))
  return asking(win as Win, doc, asIs, (takes) => {
    const at = ({ x, y }: Spot) => doc.elementsFromPoint(x, y)
    takes('')
    // Each kind is asked for twice, and two once more: this much of the time is for the elements
    const until = win.performance.now() + MOST_MS / (1 + 2 * counted.length + (counted.length > 1 ? 1 : 0))
    const listed: Listed<T>[] = []
    for (const text of texts) {
      if (win.performance.now() > until) break
      const own = at(text)
      listed.push({ text, own, top: own.includes(text.el) ? null : doc.elementFromPoint(text.x, text.y), kinds: [], both: [] })
    }
    for (const [name, found] of counted) {
      takes(name)
      const here = listed.map(({ text }) => at(text))
      takes('', name)
      for (const [i, { text, kinds }] of listed.entries()) {
        if (here[i]!.some((el) => found.get(el)?.counts)) kinds.push({ name, all: at(text), here: here[i]! })
      }
    }
    const withBoth = listed.filter(({ kinds }) => kinds.length > 1)
    if (withBoth.length > 0) takes(...PSEUDOS)
    for (const each of withBoth) each.both = at(each.text)
    return listed
  })
}

/**
 * With the rows of the tables there, and the groups they're in, like a tbody: the page never lists
 * them, so they're found from what's right in one, as a cell is, or the text itself. Each is painted
 * under what's in it, but for what a z-index below 0 takes under it too, when it isn't a stacking
 * context.
 */
function withRows(layers: readonly Layer<Element>[], own: readonly Element[], text: Element, pseudos: Pseudos, style: StyleOf): Layer<Element>[] {
  const all = [...layers]
  for (const each of [text, ...own]) {
    for (let box = isRow(each, style) ? each : boxAround(each, style); box !== null && isRow(box, style); box = boxAround(box, style)) {
      const row = box
      if (all.some(({ el, pseudo }) => pseudo === undefined && el === row)) continue
      const keeps = isContext(row, style)
      const last = all.findLastIndex((layer) => row.contains(layer.el) && (keeps || (levelIn(row, layer, pseudos, style) ?? 0) >= 0))
      all.splice(last < 0 ? all.findIndex(({ el, pseudo }) => pseudo === undefined && el.contains(row)) : last + 1, 0, { el: row })
    }
  }
  return all
}

/** Whether an element is laid out as a table's row, or as a group of them. */
function isRow(el: Element, style: StyleOf): boolean {
  return /^table-(?:row|header|footer)/.test(style(el).display)
}

/** What a layer paints at a text: its fill, read once for all the texts on it, and how it sits to this one. */
function painter(doc: Document, { style, rect }: Measures, pseudos: Pseudos): (text: Spot, layer: Around<Element>) => Box {
  // The body's background is the page's, painted under everything in it, unless the page's root has one
  const root = doc.documentElement
  const paper = isBare(style(root)) ? doc.body : root
  const fills = new Map<Element, Fill>([[root, fillOf(doc, style(paper), rect(root))]])
  if (paper === doc.body) fills.set(doc.body, NOTHING)
  const fillAt = (el: Element, { x, y }: Spot): Fill => {
    if (!fills.has(el)) fills.set(el, fillOf(doc, style(el), rect(el)))
    // One with padding is also listed where its lines run out below its box, and its background isn't
    // there. A row's is behind the whole of its cells, also where one goes on into the next row.
    const { left, right, top, bottom } = rect(el)
    return el === root || style(el).display === 'table-row' || (x >= left && x < right && y >= top && y < bottom) ? fills.get(el)! : NOTHING
  }
  return (spot, { el, pseudo, inside, unsure }) => {
    const text = spot.el
    const found = pseudo === undefined ? undefined : pseudos.get(pseudo)!.get(el)!
    const fill = found?.fill ?? fillAt(el, spot)
    // A picture around the text, like an <object> that didn't load, shows the text in place of itself
    const around = el.contains(text)
    const image = !around && PICTURES.has(el.localName)
    // The boxes it's in that the text isn't draw it their way too
    const through = found === undefined ? [] : [found.own]
    for (let box: Element | null = el; box !== null && !box.contains(text); box = box.parentElement) through.push(style(box))
    return {
      ...fill,
      el,
      paints: fill.paints || image,
      picture: fill.picture || image,
      place: inside ? 'inside' : around ? 'around' : 'beside',
      pseudo: found !== undefined,
      opacity: through.reduce((opacity, own) => opacity * parseFloat(own.opacity), 1),
      plain: through.every((own) => own.filter === 'none' && own.maskImage === 'none' && own.mixBlendMode === 'normal'),
      ...(unsure ? { unsure } : {}),
    }
  }
}

function fillOf(doc: Document, own: CSSStyleDeclaration, { width, height }: { width: number; height: number }): Fill {
  const { picture, stops } = imagesBehind(own, { width, height })
  return { color: colorOf(doc, own.backgroundColor), stops: stops.map((stop) => colorOf(doc, stop)), paints: !isBare(own), picture, width, height, pointer: own.pointerEvents !== 'none' }
}

/** Whether a box has no background of its own. */
function isBare(own: CSSStyleDeclaration): boolean {
  return own.backgroundImage === 'none' && isClear(own.backgroundColor)
}

/** The page's pseudo-elements, by kind and element. */
function pseudosOf(win: Window, doc: Document): Pseudos {
  const pseudos = new Map(PSEUDOS.map((name) => [name, new Map<Element, Pseudo>()]))
  for (const el of doc.querySelectorAll('html, body, body *')) {
    for (const [name, found] of pseudos) {
      const own = win.getComputedStyle(el, name)
      if (own.content === 'none') continue
      // One in the line, like a quote mark, has no size to read: nobody can tell how much of a text it's under
      const [width, height] = [parseFloat(own.width), parseFloat(own.height)]
      const small = width < SMALL || height < SMALL
      const fill = fillOf(doc, own, { width: width || 0, height: height || 0 })
      if (isPicture(own.content)) fill.paints = fill.picture = true
      found.set(el, { own, fill, counts: !small && own.opacity !== '0' && (fill.color[3] > 0 || fill.stops.length > 0 || fill.picture) })
    }
  }
  return pseudos
}

function zOf(own: CSSStyleDeclaration): number {
  return parseInt(own.zIndex, 10) || 0
}

/** The element whose box a text's element is laid out as: itself, or the one around it when it has none (display: contents). */
function boxOf(el: Element, style: StyleOf): Element {
  return style(el).display === 'contents' && el.parentElement !== null ? boxOf(el.parentElement, style) : el
}

/** The nearest element around another that has a box. */
function boxAround(el: Element, style: StyleOf): Element | null {
  return el.parentElement === null ? null : boxOf(el.parentElement, style)
}

/** The z-index a box is painted at among what's in an element (Layer's level): the outermost stacking context's that holds it there, or its own. */
function levelIn(root: Element, { el, pseudo }: Layer<Element>, pseudos: Pseudos, style: StyleOf): number | null {
  const own = pseudo === undefined ? undefined : pseudos.get(pseudo)!.get(el)!.own
  let level = own === undefined || own.position === 'static' ? null : zOf(own)
  for (let box: Element | null = el; box !== null && box !== root; box = box.parentElement) {
    if (isContext(box, style)) level = isPlaced(box, style) ? zOf(style(box)) : 0
    else if (style(box).position !== 'static') level ??= 0
  }
  return level
}

/** Whether an element's z-index counts: it's positioned, or an item of a flex or grid box. */
function isPlaced(el: Element, style: StyleOf): boolean {
  const box = boxAround(el, style)
  return style(el).position !== 'static' || (box !== null && /flex|grid/.test(style(box).display))
}

/** What makes an element a stacking context when it isn't as it starts, or when will-change names it. */
const STACKS = {
  opacity: '1',
  isolation: 'auto',
  'mix-blend-mode': 'normal',
  transform: 'none',
  translate: 'none',
  rotate: 'none',
  scale: 'none',
  perspective: 'none',
  'transform-style': 'flat',
  filter: 'none',
  'backdrop-filter': 'none',
  'clip-path': 'none',
  'mask-image': 'none',
}

/** Whether an element is a stacking context: what's in it is painted with it, however low or high its z-index. */
function isContext(el: Element, style: StyleOf): boolean {
  const own = style(el)
  if (el === el.ownerDocument.documentElement || own.position === 'fixed' || own.position === 'sticky') return true
  if (own.zIndex !== 'auto' && isPlaced(el, style)) return true
  if (Object.entries(STACKS).some(([name, start]) => (own.getPropertyValue(name) || start) !== start)) return true
  return /\b(?:layout|paint|strict|content)\b/.test(own.contain) || own.willChange.split(', ').some((name) => name in STACKS)
}

/**
 * Any element, with an id's weight: a class of the page's that says `pointer-events: none !important`
 * loses to it. What says so in a style attribute, in a cascade layer or with more weight doesn't, and
 * what's in a shadow root is out of reach.
 */
const ANY = ':is(*, #_)'
/** With a modal dialog's backdrop, which takes the pointer when its dialog does, and could start a transition. */
const EVERYTHING = ['', ...PSEUDOS, '::backdrop'].map((part) => ANY + part).join(', ')
/**
 * An element with `transition: all` and `allow-discrete` would start a transition as pointer-events
 * changes: it would keep the value it had, and the page would hear of it.
 */
const AT_ONCE = 'transition-behavior: normal !important;'

/**
 * Asks the page what's at its points: `ask` says with `takes` what takes the pointer, elements ('') or
 * a kind of pseudo-element. The page is as it was after, also when something throws. `asIs`: the page
 * is asked as it is.
 */
function asking<T>(win: Win, doc: Document, asIs: boolean, ask: (takes: (...parts: ('' | PseudoName)[]) => void) => T): T {
  if (asIs) return ask(() => {})
  const sheet = new win.CSSStyleSheet()
  const sheets = [...doc.adoptedStyleSheets]
  try {
    doc.adoptedStyleSheets = [...sheets, sheet]
    return ask((...parts) => sheet.replaceSync(`${EVERYTHING} { pointer-events: none !important; ${AT_ONCE} } ${parts.map((part) => ANY + part).join(', ')} { pointer-events: auto !important; }`))
  } finally {
    // Every element takes the pointer as it did before the page's own transitions count again
    sheet.replaceSync(`${EVERYTHING} { ${AT_ONCE} }`)
    doc.documentElement.getBoundingClientRect()
    doc.adoptedStyleSheets = sheets
  }
}

// htmlboard's page checks, run in a design's page by the inspector once it has settled and been
// brought to rest (rest.ts), framework-free: the same for stories and HTML designs. They find:
//
//   - a page that shows nothing;
//   - custom elements nothing defines, fonts that didn't load, and icons drawn from a sprite
//     (<use href="icons.svg#name">) that it doesn't have;
//   - layout: content cut at the frame's right edge; text cut off by a box that hides what overflows
//     it; text spilling out of its box; in the page, and in what's open in its top layer (popovers
//     and modal dialogs);
//   - as notes, which don't fail the check: content below a frame with a height of its own, and text
//     too close in color to its background (WCAG AA), since faint text can be meant.
//
// What a design means to do is left alone: text that ends in an ellipsis or is clamped, boxes that
// scroll, content hidden or moved off the page on purpose, boxes placed out of the flow, like a
// dropdown or a tooltip, past the boxes around them, and text a negative margin, a relative offset or
// a translation moves past a box that draws no edge, onto nothing. Files that aren't there, scripts
// that throw and console errors are read from outside the page (server/pages.ts). What's behind a text
// is read by stack.ts, and the math of contrast is in core/contrast.ts. Ported from htmlboard's
// client/check.js.

import type { InPageProblem } from '../core/checks.ts'
import { contrastAt, needs, onlyEmoji, over, shownRatio, type Rgba } from '../core/contrast.ts'
import type { CheckOptions } from '../core/inspector.ts'
import { insideOf, shownPart, type Edges } from '../core/stack.ts'
import { colorOf } from './colors.ts'
import { generatedPattern, selectorOf } from './elements.ts'
import { inTopLayer, modalOf, topLayer } from './fit.ts'
import { toRest, travelOf } from './rest.ts'
import { stacksAt } from './stack.ts'

/** Elements listed for a problem; the rest are counted. */
const MOST = 5

const MEDIA = 'img, svg, video, canvas, picture, iframe, embed, object, input, select, textarea, button'
const NOT_TEXT = new Set(['script', 'style', 'noscript', 'template', 'textarea', 'option', 'title'])
const CLIPS = new Set(['hidden', 'clip'])
const SCROLLS = new Set(['auto', 'scroll'])
/** The colors in a computed value, like a box's shadows: rgb() and the functions of wider gamuts. */
const COLORS = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)/g
/** Melzin's error box: a custom element of the frame's, defined or not. The server's own (`overlays`) aren't the page's either. */
const FRAME_ELEMENTS = ['melzin-error']

/** What a page's checks find. */
export async function checkPage(win: Window, doc: Document, { fixedHeight, most = MOST, layoutOnly = false, generatedClasses, overlays = [] }: CheckOptions): Promise<InPageProblem[]> {
  await toRest(win, doc)
  // An element by a selector without the classes the build makes up
  const generated = generatedPattern(generatedClasses)
  const named = (el: Element) => selectorOf(el, generated)
  const problems: InPageProblem[] = layoutOnly ? [] : [...undefinedElements(doc, overlays), ...missingFonts(doc), ...(await missingIcons(win, doc))]
  const measures = measurer(win, doc)
  if (isBlank(doc, measures)) return [{ level: 'error', kind: 'blank' }, ...problems]

  const { beyond, cut, spilled, bottom } = layoutProblems(win, doc, measures)
  if (beyond.length > 0) {
    const elements = beyond.slice(0, most).map(({ el, right }) => ({ selector: named(el), right }))
    problems.push({ level: 'layout', kind: 'beyond', frame: win.innerWidth, elements, ...more(beyond.length, most) })
  }
  for (const [el, { overflow, text, count }] of [...cut].slice(0, most)) {
    problems.push({ level: 'layout', kind: 'cut', selector: named(el), overflow, text, ...counted(count) })
  }
  if (cut.size > most) problems.push({ level: 'layout', kind: 'cut', more: cut.size - most })
  for (const [el, { text, count }] of [...spilled].slice(0, most)) {
    problems.push({ level: 'layout', kind: 'spill', selector: named(el), text, ...counted(count) })
  }
  if (spilled.size > most) problems.push({ level: 'layout', kind: 'spill', more: spilled.size - most })
  if (layoutOnly) return problems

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
    problems.push({ level: 'note', kind: 'contrast', ratio, needs, color, background, selector: named(el), text, ...counted(count) })
  }
  if (worst.length > most) problems.push({ level: 'note', kind: 'contrast', more: worst.length - most })
  const [first] = unmeasured
  if (first !== undefined) {
    problems.push({ level: 'note', kind: 'contrast', unmeasured: true, selector: named(first.el), text: first.text, ...counted(unmeasured.length) })
  }

  // A frame with a height of its own cuts what goes past it: fine for a screen that scrolls, not for a poster
  if (fixedHeight && bottom > win.innerHeight + 1) problems.push({ level: 'note', kind: 'below', bottom: Math.round(bottom), frame: win.innerHeight })
  return problems
}

/** A page's measures, each taken once: an element's computed style and box, whether it or a text is hidden. */
export interface Measures {
  style(el: Element): CSSStyleDeclaration
  rect(el: Element): DOMRect
  /**
   * It's hidden, or in something hidden: by visibility, no opacity, or a closed <details>, whose content
   * the browser gives a size and a place all the same.
   */
  hidden(node: Element | Text): boolean
  /** It hides or scrolls what overflows it. */
  keeps(el: Element): boolean
  /** Where what's in it can show: inside it and the boxes around it that keep what overflows them, and the window. */
  sight(el: Element): Edges
}

export function measurer(win: Window, doc: Document): Measures {
  const cache = <K, T>(measure: (key: K) => T) => {
    const known = new Map<K, T>()
    return (key: K): T => {
      if (!known.has(key)) known.set(key, measure(key))
      return known.get(key)!
    }
  }
  const style = cache((el: Element) => win.getComputedStyle(el))
  const rect = cache((el: Element) => el.getBoundingClientRect())
  const hidden: (node: Element | Text) => boolean = cache((node) => {
    const own = 'localName' in node ? style(node) : undefined
    if (own !== undefined && (own.visibility !== 'visible' || own.opacity === '0')) return true
    const up = node.parentElement
    if (up === null || up === doc.documentElement) return false
    const summary = 'localName' in node && node.localName === 'summary'
    const closed = up.localName === 'details' && !(up as HTMLDetailsElement).open && !summary
    return closed || style(up).contentVisibility === 'hidden' || hidden(up)
  })
  const keeps = (el: Element) => style(el).overflowX !== 'visible' || style(el).overflowY !== 'visible'
  const sight: (el: Element) => Edges = cache((el) => {
    const page = { left: 0, right: win.innerWidth, top: 0, bottom: win.innerHeight }
    if (el === doc.body) return page // what the body hides, the window's edge does
    const own = style(el)
    const around = own.position === 'absolute' || own.position === 'fixed' ? containerOf(el, style) : el.parentElement
    const past = around === null ? page : sight(around)
    if (!keeps(el) || own.display === 'inline' || own.display === 'contents') return past
    const r = rect(el)
    const px = (value: string) => parseFloat(value) || 0
    const inside = { ...past }
    if (own.overflowX !== 'visible') Object.assign(inside, { left: r.left + px(own.borderLeftWidth), right: r.right - px(own.borderRightWidth) })
    if (own.overflowY !== 'visible') Object.assign(inside, { top: r.top + px(own.borderTopWidth), bottom: r.bottom - px(own.borderBottomWidth) })
    return insideOf(inside, past)
  })
  return { style, rect, hidden, keeps, sight }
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

/** A way a text or a box can go past another: across or down. */
type Axis = 'x' | 'y'
/** Where a text or a box starts and ends, each way. */
const SIDES = { x: ['left', 'right'], y: ['top', 'bottom'] } as const
/** How many px past a box still count as inside it, each way. */
type Slack = Record<Axis, number>

/**
 * Where a page's layout goes wrong, by element. Each text is measured against the boxes around it,
 * from the nearest out (textLayout says how).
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
      if (NOT_TEXT.has(child.localName) || own.display === 'none' || own.position === 'fixed' || inTopLayer(child)) continue
      const r = rect(child)
      const crosses = r.left < width - 1 && r.right > width + 1
      const past = r.left >= width && own.position === 'static' && own.transform === 'none'
      if ((crosses || past) && r.width > 0 && r.height > 0 && !hidden(child) && hasContent(child)) beyond.push({ el: child, right: Math.round(r.right) })
      else if (own.overflowX === 'visible') visit(child)
    }
  }
  if (rect(body).right > width + 1 && hasContent(body)) beyond.push({ el: body, right: Math.round(rect(body).right) })
  else visit(body)
  // What's open in the top layer is placed against the window, out of the boxes around it, and the
  // window's edge cuts it as it does the page
  for (const open of topLayer(doc)) {
    const r = rect(open)
    if (r.left < width - 1 && r.right > width + 1 && r.height > 0 && !hidden(open) && hasContent(open)) beyond.push({ el: open, right: Math.round(r.right) })
    else if (style(open).overflowX === 'visible') visit(open)
  }

  // The texts, each with its lines
  const texts: { node: Text; parent: Element; lines: Edges[] }[] = []
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  const range = doc.createRange()
  for (let node = walker.nextNode() as Text | null; node !== null; node = walker.nextNode() as Text | null) {
    const parent = node.parentElement
    if (!node.data.trim() || parent === null || NOT_TEXT.has(parent.localName) || hidden(node)) continue
    range.selectNodeContents(node)
    const lines = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0)
    if (lines.length > 0) texts.push({ node, parent, lines })
  }

  // What a text moved on purpose may land on: the other texts' lines, the controls and the pictures,
  // gathered when first asked
  let shown: { node: Node; boxes: Edges[] }[] | undefined
  const landsOn = (lines: Edges[], slack: Slack, box: Element) => {
    shown ??= [
      ...texts.map(({ node, lines }) => ({ node, boxes: lines })),
      ...[...body.querySelectorAll(MEDIA)].filter((el) => !hidden(el)).map((el) => ({ node: el, boxes: [rect(el)] })),
    ]
    const overlap = (a: Edges, b: Edges, axis: Axis) => Math.min(a[SIDES[axis][1]], b[SIDES[axis][1]]) - Math.max(a[SIDES[axis][0]], b[SIDES[axis][0]])
    return shown.some(
      ({ node, boxes }) => !box.contains(node) && !node.contains(box) && boxes.some((other) => lines.some((line) => overlap(line, other, 'x') > slack.x && overlap(line, other, 'y') > slack.y)),
    )
  }
  const moves = new Map<Element, Edges>()
  const movedBy = (el: Element) => {
    if (!moves.has(el)) moves.set(el, movesOf(el, measures))
    return moves.get(el)!
  }

  // Text cut off by a box that hides what overflows it, or spilling out of its box
  const cut: Layout['cut'] = new Map()
  const spilled: Layout['spilled'] = new Map()
  let bottom = 0
  for (const { node, parent, lines } of texts) {
    const text = {
      left: Math.min(...lines.map((r) => r.left)),
      right: Math.max(...lines.map((r) => r.right)),
      top: Math.min(...lines.map((r) => r.top)),
      bottom: Math.max(...lines.map((r) => r.bottom)),
    }
    // A line's box is taller than its letters: that much isn't overflow, in any direction on a path
    const tall = parseFloat(style(parent).fontSize) * 0.35 + 1 || 6
    const slack = { x: parent.closest('textPath') === null ? 1 : tall, y: tall }
    const found = textLayout(text, slack, parent, body, measures, { of: movedBy, lands: (box) => landsOn(lines, slack, box) })
    if (found.cut !== undefined) note(cut, found.cut.el, node, { overflow: found.cut.overflow })
    if (found.spill !== undefined) note(spilled, found.spill, node, {})
    if (!found.kept) bottom = Math.max(bottom, text.bottom)
  }
  for (const media of body.querySelectorAll(MEDIA)) {
    const r = rect(media)
    if (r.width > 0 && r.height > 0 && !hidden(media) && ![...ancestors(media, body)].some(keeps)) bottom = Math.max(bottom, r.bottom)
  }
  return { beyond, cut, spilled, bottom }
}

/** How the boxes around a text moved it on purpose, and what it would land on. */
interface Moves {
  /** How far a box moved toward each side, with what's in it (movesOf). */
  of(el: Element): Edges
  /** Whether the text lies on another text, a control or a picture, one that isn't in `box` or around it. */
  lands(box: Element): boolean
}

/**
 * What the boxes around a text do to it, from the nearest out:
 *
 *   - It spills out of the first box it goes past that shows what goes past it, unless a box further
 *     out hides or scrolls that part, or shows it in a track moved past its own edge: a carousel at
 *     its second slide.
 *   - A box moved on purpose takes its text with it (movesOf): a status line tucked under a title. The
 *     text goes past a box on purpose only as far as the boxes it's in moved it, past a box that draws
 *     no edge (draws), and onto nothing: no other text, control or picture. Moved across a border, a
 *     background, a shadow or an outline, or onto something, it spills all the same, unless it's in a
 *     badge moved onto the box's corner (onCorner).
 *   - A box that hides what goes past it cuts the text off, in part or whole. Text that something put
 *     wholly outside it is hidden on purpose, like a carousel's other slides (putOutside).
 *   - A box that scrolls shows what goes past it when scrolled to, like chips in a row that scrolls
 *     sideways. Text that spills the other way spills all the same: out of a card below the fold.
 *   - A box positioned absolutely or fixed goes where it's put, past the boxes around it: a count on
 *     a bell, an open dropdown, a tooltip. From it out, only boxes that hide or scroll what goes past
 *     them count, and only from its containing block out, as the boxes before that don't clip it.
 *   - Text inside a box that hides or scrolls what goes past it: nothing further out can cut it.
 *   - An ellipsis, a clamp or a box of 2 px or less (text only a screen reader reads) is meant.
 *
 * `kept`: a box keeps the text inside it, or the text was found wrong, so it doesn't count for where
 * the page's content ends.
 */
function textLayout(text: Edges, slack: Slack, parent: Element, body: Element, measures: Measures, moves: Moves): { cut?: { el: Element; overflow: string }; spill?: Element; kept: boolean } {
  const { style, rect, keeps } = measures
  /** The first box the text goes past that shows what goes past it, and which ways. */
  let spill: { el: Element; past: Axis[] } | undefined
  /** The spill, unless it's one of these ways. */
  const spilt = (except: Axis[] = []) => (spill === undefined || spill.past.some((axis) => except.includes(axis)) ? {} : { spill: spill.el })
  /** Past a box positioned absolutely or fixed: only boxes that hide or scroll what goes past them count. */
  let loose = false
  /** Its containing block: the boxes before it don't clip it. Null: none around it do. */
  let skip: Element | null | undefined
  /** Where the text would be if the boxes it's in so far hadn't moved, and the nearest of them that did. */
  const back = { ...text }
  let moved: Element | undefined
  /** Whether the text lies on something where it was moved, asked the first time a move explains it. */
  let landed: boolean | undefined
  for (let el: Element | null = parent; el !== null && el !== body; el = el.parentElement) {
    if (skip !== undefined) {
      if (el !== skip) continue
      skip = undefined
    }
    const own = style(el)
    if (own.display === 'contents') continue
    if (own.display !== 'inline' && (!loose || keeps(el))) {
      const r = rect(el)
      const past = waysPast(text, r, slack)
      if (past.length === 0) {
        // It shows here: a box it goes past on the way, moved past this one's edge, is a track
        if (keeps(el)) return { ...spilt(spill && waysPast(rect(spill.el), r)), kept: true }
      } else {
        const meant = own.textOverflow === 'ellipsis' || (Boolean(own.webkitLineClamp) && own.webkitLineClamp !== 'none') || r.width <= 2 || r.height <= 2
        if (meant) return { kept: true }
        const overflow: Record<Axis, string> = { x: own.overflowX, y: own.overflowY }
        const hides = past.filter((axis) => CLIPS.has(overflow[axis]))
        if (hides.some((axis) => putOutside(text, slack, parent, el, axis, measures) || passesThrough(text, parent, el, axis, measures))) return { kept: true }
        if (hides[0] !== undefined) return { cut: { el, overflow: overflow[hides[0]] }, kept: true }
        const scrolls = past.filter((axis) => SCROLLS.has(overflow[axis]))
        if (scrolls.length > 0) return { ...spilt(scrolls), kept: true }
        if (!loose && spill === undefined) {
          // The ways it goes past further than the boxes it's in moved it; and the ways they moved it,
          // across an edge this box draws or onto something
          let spills = waysPast(back, r, slack)
          if (moved !== undefined && spills.length < past.length) {
            const across = draws(el, measures) && !onCorner(parent, moved, r, measures)
            if (across || (landed ??= moves.lands(moved))) spills = past
          }
          if (spills.length > 0) spill = { el, past: spills }
        }
      }
    }
    if (!loose && spill === undefined) {
      // How far this box moved the text, for the boxes further out
      const by = moves.of(el)
      if (by.left > 0 || by.right > 0 || by.top > 0 || by.bottom > 0) moved ??= el
      back.left += by.left
      back.right -= by.right
      back.top += by.top
      back.bottom -= by.bottom
    }
    if (own.position === 'absolute' || own.position === 'fixed') {
      loose = true
      skip = containerOf(el, style)
      if (skip === null) break
    }
  }
  return { ...spilt(), kept: spill !== undefined }
}

/** Which ways a text or a box goes past a box by more than `slack`. */
function waysPast(inner: Edges, outer: Edges, slack: Slack = { x: 1, y: 1 }): Axis[] {
  return (['x', 'y'] as const).filter((axis) => {
    const [start, end] = SIDES[axis]
    return inner[start] < outer[start] - slack[axis] || inner[end] > outer[end] + slack[axis]
  })
}

type Side = keyof Edges
const OPPOSITE = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const
/** Where a box's lines and its blocks start, by its writing mode, its direction left to right. */
const FLOWS: Record<string, { block: Side; start: Side }> = {
  'horizontal-tb': { block: 'top', start: 'left' },
  'vertical-rl': { block: 'right', start: 'top' },
  'vertical-lr': { block: 'left', start: 'top' },
  'sideways-rl': { block: 'right', start: 'top' },
  'sideways-lr': { block: 'left', start: 'bottom' },
}

/**
 * How far a box moved toward each side on purpose, with what's in it:
 *
 *   - A relative offset moves it, and a translation: translate, and the transform's own, unless rotate
 *     or scale turn or scale it too, or the transform goes into depth. What turns, scales or skews it
 *     isn't given back, nor a translation given with calc(). An inline box takes no transform.
 *   - A negative margin moves it only on a side the layout packs it against: its margin edge lies on
 *     the edge of the content of the box around it, to a tenth of a pixel. That's the side its blocks
 *     start on, the top, where a status line is tucked under a title; the side its lines start on, where
 *     a quote mark hangs; and the side they end on for a box that fills its line, like a full bleed.
 *     Never the bottom: a negative margin there pulls up what follows or shortens the box around, and
 *     moves nothing. Nor a side the box isn't packed against, like the top of a column packed to its
 *     end, or the end of a row of tags packed to its start: the margin moves the others, or nothing.
 *     An inline box takes margins only along its line.
 */
function movesOf(el: Element, { style, rect }: Measures): Edges {
  const own = style(el)
  const inline = own.display === 'inline'
  const r = rect(el)
  let x = 0
  let y = 0
  if (own.position === 'relative') {
    x += parseFloat(own.left) || 0
    y += parseFloat(own.top) || 0
  }
  const [across = '0px', down = '0px'] = own.translate === '' || own.translate === 'none' ? [] : own.translate.split(' ')
  const matrix = new DOMMatrixReadOnly(own.transform === '' ? 'none' : own.transform)
  const turned = !matrix.is2D || [own.rotate, own.scale].some((value) => value !== '' && value !== 'none')
  // translate's share of the box's size is of its size before anything turns or scales it, the
  // transform too: its size as drawn only when nothing does (SVG has no offsets). A calc() doesn't parse.
  const plain = !turned && matrix.a === 1 && matrix.b === 0 && matrix.c === 0 && matrix.d === 1
  const size = plain ? r : { width: (el as HTMLElement).offsetWidth ?? r.width, height: (el as HTMLElement).offsetHeight ?? r.height }
  const length = (value: string, of: number) => parseFloat(value) * (value.endsWith('%') ? of / 100 : 1)
  const shift = { x: length(across, size.width) + (turned ? 0 : matrix.e), y: length(down, size.height) + (turned ? 0 : matrix.f) }
  if (!inline && Number.isFinite(shift.x) && Number.isFinite(shift.y)) {
    x += shift.x
    y += shift.y
  }
  const moves: Edges = { left: Math.max(0, -x), right: Math.max(0, x), top: Math.max(0, -y), bottom: Math.max(0, y) }

  // The box around it: the next out that isn't inline or only its children's
  let around = el.parentElement
  while (around !== null && ['inline', 'contents'].includes(style(around).display)) around = around.parentElement
  if (around === null) return moves
  const out = style(around)
  const box = rect(around)
  const inset = (side: 'Left' | 'Right' | 'Top' | 'Bottom') => (parseFloat(out[`border${side}Width`]) || 0) + (parseFloat(out[`padding${side}`]) || 0)
  const content: Edges = { left: box.left + inset('Left'), right: box.right - inset('Right'), top: box.top + inset('Top'), bottom: box.bottom - inset('Bottom') }
  const margin: Edges = { left: parseFloat(own.marginLeft) || 0, right: parseFloat(own.marginRight) || 0, top: parseFloat(own.marginTop) || 0, bottom: parseFloat(own.marginBottom) || 0 }
  // Its margin edges, where the layout put it
  const edge: Edges = { left: r.left - x - margin.left, right: r.right - x + margin.right, top: r.top - y - margin.top, bottom: r.bottom - y + margin.bottom }
  const packed = (side: Side) => Math.abs(edge[side] - content[side]) <= 0.1
  const flow = FLOWS[out.writingMode] ?? FLOWS['horizontal-tb']!
  const start = out.direction === 'rtl' ? OPPOSITE[flow.start] : flow.start
  const end = OPPOSITE[start]
  const reach = (side: Side) => (packed(side) ? Math.max(0, -margin[side]) : 0)
  if (!inline) moves[flow.block] += reach(flow.block)
  moves[start] += reach(start)
  if (packed(start)) moves[end] += reach(end)
  return moves
}

/** Whether a box draws its edge: a border, a background, a shadow or an outline that shows. */
function draws(el: Element, { style }: Measures): boolean {
  const own = style(el)
  const shows = (color: string) => colorOf(el.ownerDocument, color)[3] > 0
  const border = (['Top', 'Right', 'Bottom', 'Left'] as const).some((side) => parseFloat(own[`border${side}Width`]) > 0 && shows(own[`border${side}Color`]))
  const shadow = own.boxShadow !== 'none' && [...own.boxShadow.matchAll(COLORS)].some(([color]) => shows(color))
  const outline = own.outlineStyle !== 'none' && parseFloat(own.outlineWidth) > 0 && shows(own.outlineColor)
  return border || shadow || outline || paints(el, style)
}

/** Whether a box paints a background of its own: a color that shows, or an image. */
function paints(el: Element, style: Measures['style']): boolean {
  return style(el).backgroundImage !== 'none' || colorOf(el.ownerDocument, style(el).backgroundColor)[3] > 0
}

/**
 * Whether a text moved past `box` is in a badge on one of its corners: the nearest box around the text
 * with a background of its own, up to `moved`, the nearest that moved, goes past `box` one way across
 * and one way down. The text is inside it, or it would have spilled out of it first. A badge drawn
 * over a card's corner covers the card's border; a line moved across the border, or a bar across both
 * sides, doesn't.
 */
function onCorner(parent: Element, moved: Element, box: Edges, { style, rect }: Measures): boolean {
  for (let el: Element | null = parent; el !== null; el = el === moved ? null : el.parentElement) {
    if (!paints(el, style)) continue
    const r = rect(el)
    const across = r.left < box.left - 1 !== r.right > box.right + 1
    const down = r.top < box.top - 1 !== r.bottom > box.bottom + 1
    return across && down
  }
  return false
}

/**
 * Whether text past a box that hides it, one way, is wholly outside because something put it there:
 *
 *   - It's in a box positioned absolutely or fixed that is wholly outside too: a closed drawer.
 *   - Across, it's on another slide, about as wide as the box that hides it, or in a row that has
 *     moved, or is about to: a carousel's track.
 *   - Down, it's on another slide in something that moves: a counter's digits. A block below the edge
 *     that doesn't move is most often one that didn't fit.
 */
function putOutside(text: Edges, slack: Slack, parent: Element, hider: Element, axis: Axis, { style, rect }: Measures): boolean {
  const [start, end] = SIDES[axis]
  // A box hides what's past the inside of its border
  const border = parseFloat(style(hider)[axis === 'x' ? 'borderLeftWidth' : 'borderTopWidth']) || 0
  const from = rect(hider)[start] + border
  const to = rect(hider)[end] - border
  const outside = (r: Edges, room: number) => r[start] >= to - room || r[end] <= from + room
  if (!outside(text, slack[axis])) return false
  let slide = false
  let moves = false
  for (let el: Element | null = parent; el !== null && el !== hider; el = el.parentElement) {
    const own = style(el)
    if (own.display === 'inline' || own.display === 'contents') continue
    const r = rect(el)
    if ((own.position === 'absolute' || own.position === 'fixed') && outside(r, 1)) return true
    slide ||= r[end] - r[start] > (to - from) * 0.75 && outside(r, (to - from) * 0.25)
    moves ||= [own.transform, own.translate].some((value) => value !== '' && value !== 'none') || /\b(?:transform|translate)\b/.test(own.willChange)
  }
  return axis === 'x' ? slide || moves : slide && moves
}

/**
 * Whether text past a box that hides it, one way, shows in turn: an endless animation, stopped by now
 * (rest.ts), moves it by as much as it's past the box, or through more than half of the box. A ticker,
 * words that take turns on a line, a long title that slides to its end; not a label that wiggles.
 */
function passesThrough(text: Edges, parent: Element, hider: Element, axis: Axis, { rect }: Measures): boolean {
  const [start, end] = SIDES[axis]
  const box = rect(hider)
  const past = Math.max(box[start] - text[start], text[end] - box[end])
  const enough = Math.min(past, (box[end] - box[start]) / 2)
  for (let el: Element | null = parent; el !== null && el !== hider; el = el.parentElement) {
    if (travelOf(el, start) > enough - 1) return true
  }
  return false
}

/**
 * The box a box positioned absolutely or fixed is placed in, its containing block: the nearest
 * around it that's positioned (for an absolute one), or transformed, filtered or contained; null for
 * the page's, and for what's open in the top layer, which nothing around it holds.
 */
function containerOf(el: Element, style: Measures['style']): Element | null {
  if (inTopLayer(el)) return null
  const absolute = style(el).position === 'absolute'
  for (let up = el.parentElement; up !== null && up !== el.ownerDocument.documentElement; up = up.parentElement) {
    const own = style(up)
    if (absolute && own.position !== 'static') return up
    const changed = [own.transform, own.translate, own.rotate, own.scale, own.perspective, own.filter, own.backdropFilter].some((value) => value !== '' && value !== 'none')
    if (changed || /\b(?:layout|paint|strict|content)\b/.test(own.contain) || /\b(?:transform|translate|rotate|scale|perspective|filter)\b/.test(own.willChange)) return up
  }
  return null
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

/** What an unknown page may be, at most: a text that's too faint on both is too faint on any color. */
const EXTREMES: Rgba[] = [
  [0, 0, 0, 1],
  [255, 255, 255, 1],
]

/**
 * The page's texts too close in color to what's behind them for AA (`low`), and the ones over a
 * picture, which can't be measured (`unmeasured`): an image, or an image file as a background.
 * What's behind a text is what the page paints under the middle of the part of its first line that
 * shows (stack.ts): the boxes there, blended down to the first opaque color, else to the page's own
 * backdrop (the Canvas color of its color scheme). Pseudo-elements count, and so do the layers that
 * take no pointer. A box between the text and its background that fades (opacity) fades the text.
 *
 * Where nobody can tell what's behind the text, it gets the benefit of the doubt (looksOf in
 * core/contrast.ts): on a gradient it's too faint only when it is on each of the stops, and a
 * decoration that's blurred or smaller than the line may not be there. Over a picture in one, a text
 * is `unmeasured` only when it's too faint without the picture.
 *
 * Left alone: text hidden, transparent, disabled or aria-hidden; with nothing left of it to see, cut
 * away by the boxes around it (visually hidden in a box of 2 px or less, scrolled out of one) or
 * outside the frame; hidden by a solid color, or under something that paints and takes the pointer (a
 * dialog's backdrop); out of reach, inert or behind a modal dialog; and emoji, drawn in colors of
 * their own. Text in a shadow root or a form field isn't looked at, nor are the last texts of a page
 * with too many to look at in time (MOST_MS in stack.ts).
 */
export function lowContrast(win: Window, doc: Document, measures: Measures = measurer(win, doc)): { low: LowContrast[]; unmeasured: { el: Element; text: string }[] } {
  const { style } = measures
  const color = (text: string) => colorOf(doc, text)
  const probe = doc.createElement('span')
  probe.style.cssText = 'display: none; color: Canvas;'
  doc.documentElement.append(probe)
  const backdrop = color(win.getComputedStyle(probe).color)
  probe.remove()

  const low: LowContrast[] = []
  const unmeasured: { el: Element; text: string }[] = []
  for (const { el, text, ink, line, over: above, behind } of stacksAt(win, doc, inkedTexts(win, doc, measures), measures)) {
    // Behind a modal dialog that lets the page show through, nobody can tell the page's color: it's inert
    const modal = modalOf(el)
    const under = modal === null ? behind : behind.filter((box) => modal.contains(box.el))
    const backdrops = modal === null ? [backdrop] : EXTREMES.map((page) => over(color(win.getComputedStyle(modal, '::backdrop').backgroundColor), page))
    // The boxes from the text up to the first with something behind the text in it fade it with their opacity
    let fade = 1
    for (let box: Element | null = el; box !== null && box !== doc.documentElement; box = box.parentElement) {
      if (under.some((each) => each.paints && box!.contains(each.el))) break
      fade *= parseFloat(style(box).opacity)
    }
    const needed = needs(style(el).fontSize, style(el).fontWeight)
    const found = contrastAt({ ink, fade, needs: needed, width: line.right - line.left, height: line.bottom - line.top }, { over: above, behind: under }, backdrops)
    if (found === 'picture') unmeasured.push({ el, text })
    else if (found !== null) low.push({ el, text, needs: needed, ...found })
  }
  return { low, unmeasured }
}

/** A text to measure: its color, the part of its first line that shows, and the middle of it. */
interface InkedText {
  el: Element
  text: string
  ink: Rgba
  line: Edges
  x: number
  y: number
}

/** The page's texts that show in a color of their own, one for each element: the first in it that isn't all emoji. */
function inkedTexts(win: Window, doc: Document, { style, hidden, sight }: Measures): InkedText[] {
  const texts: InkedText[] = []
  const seen = new Set<Element>()
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  const range = doc.createRange()
  for (let node = walker.nextNode() as Text | null; node !== null; node = walker.nextNode() as Text | null) {
    const el = node.parentElement
    if (!node.data.trim() || el === null || seen.has(el) || NOT_TEXT.has(el.localName) || onlyEmoji(node.data) || hidden(node)) continue
    seen.add(el)
    if (el.closest('svg, [aria-hidden="true"], :disabled, [aria-disabled="true"], [inert]') !== null) continue
    const ink = colorOf(doc, style(el).webkitTextFillColor || style(el).color)
    if (ink[3] === 0) continue // transparent on purpose, like a button that covers a dialog's backdrop
    range.selectNodeContents(node)
    for (const r of range.getClientRects()) {
      const line = shownPart(r, sight(el))
      if (line === null) continue
      texts.push({ el, text: snippet(node.data), ink, line, x: (line.left + line.right) / 2, y: (line.top + line.bottom) / 2 })
      break
    }
  }
  return texts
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

/** Elements of tags nothing defined with customElements.define, but for the frame's and the server's (`overlays`). */
function undefinedElements(doc: Document, overlays: readonly string[]): InPageProblem[] {
  const tools = new Set([...FRAME_ELEMENTS, ...overlays])
  const tags = new Set([...doc.querySelectorAll(':not(:defined)')].map((el) => el.localName).filter((name) => name.includes('-') && !tools.has(name)))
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

// What an image of a page changes in the page's copy, decided without the page. The browser draws a
// design as an image from a copy of its page in an SVG <foreignObject> (client/picture.ts): a document
// of its own, in XML, which reads nothing it can't parse, whose root is the <svg>, not the page's
// <html>, which has nothing in its top layer, where each animation starts again, and where nothing can
// be scrolled. So the copy holds what the page's CSS asks of the page in attributes that CSS can match
// instead, what's open in the top layer is drawn over the page where the frame shows it, each
// animation is held where the frame has it, and each scrolled box starts where the frame has it
// scrolled. The copy's CSS is what the browser read of the page's, written back, and where the browser
// can't write a rule back whole, the copy takes it from its stylesheet's text (lostDeclarations).
// Pure: the page is read in the browser, and this says what to write.

import { isClear, layersOf } from './contrast.ts'
import type { Rect, Size } from './types.ts'

/** On the copy of the page's <html>, which `:root` means in the page's CSS. */
export const ROOT = 'data-melzin-root'
/** On the copies of the custom elements the page had defined: in an image, none is. */
export const DEFINED = 'data-melzin-defined'
/** On the copies of the popovers open in the page's top layer. */
export const POPOVER_OPEN = 'data-melzin-popover-open'
/** On the copies of the dialogs open as modal ones, in the page's top layer. */
export const MODAL = 'data-melzin-modal'

/** The pseudo-classes of the page's CSS an image can't match, and what matches the same elements in the copy, with the same weight. */
const STATES: Record<string, string> = {
  root: `[${ROOT}]`,
  defined: `:is(:defined, [${DEFINED}])`,
  'popover-open': `[${POPOVER_OPEN}]`,
  modal: `[${MODAL}]`,
}

/** A string, an unquoted url() or a comment, which stay as they are; or one of STATES, not escaped. */
const IN_CSS = /"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'|\burl\(\s*[^\s"')][^)]*\)|\/\*[\s\S]*?\*\/|(?<!\\):(root|defined|popover-open|modal)(?![\w-])/gi

/**
 * The page's CSS for its copy: the pseudo-classes an image can't match as the attributes the copy
 * has in their place. In an image `:root` is the <svg>, so `:root[data-theme="dark"]` would never
 * match; no custom element is defined; and nothing is open in the top layer, so the rules for an open
 * popover or a modal dialog wouldn't apply. Strings, url()s and comments stay as they are.
 */
export function imageCss(css: string): string {
  // (Most CSS has none of them: told at once, which costs a stylesheet of thousands of rules less)
  if (!MAY_HAVE_STATES.test(css)) return css
  return css.replace(IN_CSS, (whole, state: string | undefined) => (state === undefined ? whole : STATES[state.toLowerCase()]!))
}
const MAY_HAVE_STATES = /:(?:root|defined|popover-open|modal)/i

/**
 * The style of the <foreignObject>, which the copy of the page's root inherits from: the font size a
 * page's root inherits, `medium`, as that keyword. Inherited from the <svg>, the size would be the
 * page's root's in px: a percentage on the root would count twice, and monospace text, which a browser
 * shows at 13 px when the size comes from the keyword, would be 16 px.
 */
export const FOREIGN_OBJECT_STYLE = 'font-size: medium !important'

/** A value for an attribute XML holds in double quotes: what would end it or start markup, escaped. */
export function xmlAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
}

/** A box's background, as its computed style gives it. */
export interface Background {
  color: string
  image: string
  position: string
  size: string
  repeat: string
  origin: string
  clip: string
  attachment: string
}

/** Whether a background paints anything: a colour that shows, or an image. */
function paints(background: Background): boolean {
  return !isClear(background.color) || background.image !== 'none'
}

/**
 * Whose background the frame paints all over, behind the page: the root's, or the body's when the
 * root has none, as browsers do; null when neither has one.
 */
export function canvasBackground(root: Background, body: Background | null): 'root' | 'body' | null {
  if (paints(root)) return 'root'
  return body !== null && paints(body) ? 'body' : null
}

/** The mode an element is in for its color-scheme: dark when it allows only dark, or both and dark is preferred. */
export function schemeOf(colorScheme: string, prefersDark: boolean): 'light' | 'dark' {
  const schemes = colorScheme.split(/\s+/)
  if (!schemes.includes('dark')) return 'light'
  return schemes.includes('light') && !prefersDark ? 'light' : 'dark'
}

/** The page's root's font, line height and colour, as computed. */
export interface RootFont {
  fontSize: string
  lineHeight: string
  fontFamily: string
  color: string
}

/**
 * The style of the image's <svg>, its root. The page's rules for `svg` and `*` would style it too (a
 * colour for icons would be the whole page's, an opacity would fade it all), so it's reset, with the
 * font, the font size and the line height the page's root has, which `rem`, `rch` and `rlh` are shares
 * of, and its colour, which the copy of the page's root inherits where the page sets none: as a root,
 * it takes the browser's text colour for its color-scheme, and in an image, the <svg>'s, for light.
 * And it paints the background the frame paints all over behind the page, if there's one: in an
 * image, the copy of the page's root is a box like any other, and its background would cover only its
 * box (placedBackground sizes and places its images as the frame does).
 */
export function svgRootStyle(root: RootFont, background: Background | null): string {
  const declarations = [
    `all: initial !important`,
    `font-family: ${root.fontFamily} !important`,
    `font-size: ${root.fontSize} !important`,
    `line-height: ${root.lineHeight} !important`,
    `color: ${root.color} !important`,
  ]
  if (background !== null) {
    declarations.push(
      `background-color: ${background.color} !important`,
      `background-image: ${background.image} !important`,
      `background-position: ${background.position} !important`,
      `background-size: ${background.size} !important`,
      `background-repeat: ${background.repeat} !important`,
      `background-origin: ${background.origin} !important`,
      `background-clip: ${background.clip} !important`,
      `background-attachment: ${background.attachment} !important`,
    )
  }
  return declarations.join('; ')
}

/**
 * Two boxes that tell whether the copy of the page's root, in an image, has the font size the frame
 * computed for the root (`size`, px). For the page's root, rem is a share of the browser's font size,
 * and in an image, of the <svg>'s, which has the root's (svgRootStyle): `html { font-size: 1.25rem }`
 * would count it twice. Such a root's copy is given the size the frame computed instead, but only
 * then: given in px, a size in em or % would no longer show monospace text at its own size
 * (FOREIGN_OBJECT_STYLE). In a little image of the root's copy, each box is ten times as wide as one
 * size is over the other, in its own row, from the left: the image differs if either has a width.
 */
export function rootSizeProbes(size: string): [property: string, value: string][][] {
  return [`calc((1em - ${size}) * 10)`, `calc((${size} - 1em) * 10)`].map((width, row) => [
    ['all', 'initial'],
    ['display', 'block'],
    ['position', 'fixed'],
    ['left', '0'],
    ['top', `${row}px`],
    ['width', width],
    ['height', '1px'],
    ['font-size', 'inherit'],
    ['background', PROBE_COLOUR],
  ])
}

/** What the boxes of rootSizeProbes are drawn in. */
export const PROBE_COLOUR = 'rgb(255, 0, 0)'

/** The root's boxes in the page, px from its corner, by the background-origin each is. */
export interface RootBoxes {
  'border-box': Rect
  'padding-box': Rect
  'content-box': Rect
}

/**
 * The background the frame paints all over behind the page, for the image's <svg> (svgRootStyle),
 * with its images sized and placed as the frame does. The frame sizes and places them against the
 * root's box, as if painted for the root alone, and then paints them all over: a gradient on a page
 * shorter than its frame is as tall as the page and repeats down the frame, and an image centred
 * against the root is centred on the page, not the frame. Placed on the <svg> against the whole
 * image, they'd be another size and elsewhere: here each layer gets the px from the image's corner it
 * has in the frame. Only when that's sure for each: null when a layer is fixed to the window, spaced
 * or rounded to fit, or a file of no size it knows (`natural`, by layer: null for a gradient, which
 * has none, and for a file whose size it can't tell), and the images then stay on the box they're
 * from. `x` and `y`: the computed background-position-x and -y.
 */
export function placedBackground(background: Background, x: string, y: string, boxes: RootBoxes, natural: readonly (Size | null)[]): Background | null {
  const images = layersOf(background.image)
  const at = (list: string, i: number) => {
    const layers = layersOf(list)
    return layers[i % layers.length] ?? ''
  }
  if (images.every((image) => image === 'none')) return background
  const positions: string[] = []
  const sizes: string[] = []
  for (const [i, image] of images.entries()) {
    const placed = image === 'none' ? { position: '0px 0px', size: 'auto' } : placedLayer(image, at(x, i), at(y, i), at(background.size, i), at(background.repeat, i), at(background.attachment, i), boxes[at(background.origin, i) as keyof RootBoxes], natural[i] ?? null)
    if (placed === null) return null
    positions.push(placed.position)
    sizes.push(placed.size)
  }
  return { ...background, position: positions.join(', '), size: sizes.join(', '), origin: images.map(() => 'padding-box').join(', ') }
}

function placedLayer(image: string, x: string, y: string, size: string, repeat: string, attachment: string, area: Rect | undefined, natural: Size | null): { position: string; size: string } | null {
  if (area === undefined || attachment === 'fixed' || /space|round/.test(repeat)) return null
  const gradient = /^(?:repeating-)?(?:linear|radial|conic)-gradient\(/i.test(image)
  if (!gradient && natural === null) return null
  const drawn = layerSize(size, area, gradient ? null : natural)
  if (drawn === null) return null
  const left = offset(x, area.width - drawn.width)
  const top = offset(y, area.height - drawn.height)
  if (left === null || top === null) return null
  return { position: `${px(area.x + left)} ${px(area.y + top)}`, size: `${px(drawn.width)} ${px(drawn.height)}` }
}

/**
 * The size an SVG file has of its own: its root's width and height, in px or with no unit. Null when
 * it has none, as one with only a viewBox, which CSS sizes by its ratio and the box it's in, or one in
 * % or em: placedBackground can't tell how it's drawn.
 */
export function svgFileSize(svg: string): Size | null {
  const tag = /<svg\b[^>]*>/i.exec(svg)?.[0]
  if (tag === undefined) return null
  const length = (name: string) => {
    const value = new RegExp(`\\s${name}\\s*=\\s*(["'])\\s*(\\d*\\.?\\d+)(?:px)?\\s*\\1`, 'i').exec(tag)?.[2]
    return value === undefined ? 0 : Number(value)
  }
  const width = length('width')
  const height = length('height')
  return width > 0 && height > 0 ? { width, height } : null
}

const px = (value: number) => `${Math.round(value * 1000) / 1000}px`

// A layer's size, as CSS draws it in `area`: an image of no size of its own (a gradient) fills it
function layerSize(size: string, area: Rect, natural: Size | null): Size | null {
  const ratio = natural !== null && natural.width > 0 && natural.height > 0 ? natural.width / natural.height : null
  if (size === 'cover' || size === 'contain') {
    if (ratio === null) return { width: area.width, height: area.height }
    const wide = area.width / area.height > ratio
    const byWidth = size === 'cover' ? wide : !wide
    return byWidth ? { width: area.width, height: area.width / ratio } : { width: area.height * ratio, height: area.height }
  }
  const [w = 'auto', h = 'auto'] = size.split(/\s+(?![^(]*\))/)
  const width = w === 'auto' ? null : offset(w, area.width)
  const height = h === 'auto' ? null : offset(h, area.height)
  if ((w !== 'auto' && width === null) || (h !== 'auto' && height === null)) return null
  if (width !== null && height !== null) return { width, height }
  if (width !== null) return { width, height: ratio === null ? area.height : width / ratio }
  if (height !== null) return { width: ratio === null ? area.width : height * ratio, height }
  return natural === null ? { width: area.width, height: area.height } : natural
}

// A length or a percentage of `whole`, as computed: 10px, 50%, calc(100% - 10px); null for another form
function offset(value: string, whole: number): number | null {
  const one = (term: string): number | null => {
    const match = /^(-?[\d.]+(?:e-?\d+)?)(px|%)?$/i.exec(term.trim())
    if (match === null) return null
    const n = Number(match[1])
    if (Number.isNaN(n)) return null
    if (match[2] === '%') return (n / 100) * whole
    return match[2] === undefined && n !== 0 ? null : n
  }
  const calc = /^calc\((.+)\)$/i.exec(value.trim())
  if (calc === null) return one(value)
  const terms = /^(.+?)\s+([+-])\s+(.+)$/.exec(calc[1]!)
  if (terms === null) return one(calc[1]!)
  const a = one(terms[1]!)
  const b = one(terms[3]!)
  return a === null || b === null ? null : terms[2] === '+' ? a + b : a - b
}

/**
 * A name XML can hold with no namespace given (XML 1.0's Name, but for its prefix): a letter of any
 * script or an underscore, then letters, digits, `-`, `.` and a few marks. The prefix can only be
 * `xml:`, the one XML always knows: any other, as in Alpine's `x-on:click`, it would look up and not
 * find.
 */
const XML_NAME =
  /^(?:xml:)?[A-Z_a-z\u{C0}-\u{D6}\u{D8}-\u{F6}\u{F8}-\u{2FF}\u{370}-\u{37D}\u{37F}-\u{1FFF}\u{200C}\u{200D}\u{2070}-\u{218F}\u{2C00}-\u{2FEF}\u{3001}-\u{D7FF}\u{F900}-\u{FDCF}\u{FDF0}-\u{FFFD}\u{10000}-\u{EFFFF}][-.0-9\u{B7}\u{300}-\u{36F}\u{203F}\u{2040}A-Z_a-z\u{C0}-\u{D6}\u{D8}-\u{F6}\u{F8}-\u{2FF}\u{370}-\u{37D}\u{37F}-\u{1FFF}\u{200C}\u{200D}\u{2070}-\u{218F}\u{2C00}-\u{2FEF}\u{3001}-\u{D7FF}\u{F900}-\u{FDCF}\u{FDF0}-\u{FFFD}\u{10000}-\u{EFFFF}]*$/u

/**
 * Whether the copy can keep an attribute or an element of this name, as it has no namespace: not
 * `@click`, `:class` or `x-on:click`, which pages that bind events in their HTML have, nor Word's `<o:p>`.
 */
export function xmlName(name: string): boolean {
  return XML_NAME.test(name)
}

/** A character XML can't hold: a control character but the tab and line breaks, half of a surrogate pair, U+FFFE and U+FFFF. */
const NOT_XML = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/u
const EVERY_NOT_XML = new RegExp(NOT_XML.source, 'gu')

/** Text as XML can hold it: each character it can't as U+FFFD, the replacement character, which shows where one was. */
export function xmlText(text: string): string {
  return NOT_XML.test(text) ? text.replace(EVERY_NOT_XML, '\u{FFFD}') : text
}

/**
 * CSS as XML can hold it, which a browser reads as it read the CSS: its line breaks (a form feed, a
 * carriage return) as \n and NUL as U+FFFD, as CSS reads them anyway, and each other character XML
 * can't hold as an escape (`\1 `), which CSS reads as that character. As U+FFFD, a form feed between
 * two declarations would be part of the next one's name, and lose it.
 */
export function xmlCss(css: string): string {
  if (!NOT_XML.test(css)) return css
  return css
    .replace(/\r\n?|\f/g, '\n')
    .replace(/\0/g, '\u{FFFD}')
    .replace(EVERY_NOT_XML, (char) => (/^[\u{D800}-\u{DFFF}]$/u.test(char) ? '\u{FFFD}' : `\\${char.codePointAt(0)!.toString(16)} `))
}

/** A box open in the page's top layer, as the frame shows it. */
export interface OnTop {
  /** Where its layout puts it in the window, its border included, before its transforms: px. */
  box: Rect
  /** Its width and height as computed, for its box-sizing. */
  width: string
  height: string
  /** Its computed display, overflow and visibility, which the browser's rules for the top layer set. */
  display: string
  overflowX: string
  overflowY: string
  visibility: string
}

/** Above whatever the page puts highest: the top layer is above it all. */
export const ON_TOP = '2147483647'

/**
 * On a copy of the page's <body> after it, a box that draws nothing (display: contents), which holds
 * something the copy adds: what's open in the top layer, its backdrop, the icons it brings in, each in
 * one of its own. In the <body>, they'd be its last children, and the page's rules for `body >
 * :last-child`, `:nth-last-child()` or `~` would find them in place of the page's own.
 */
export const PAST_END = 'data-melzin-end'

/**
 * That copy of the <body> draws no ::before or ::after either, which the page's rules for the <body>
 * would give it: above any of theirs, with three ids' weight, which no rule of a page has.
 */
export const QUIET_END = `:is(#melzin#past#end, [${PAST_END}])::before, :is(#melzin#past#end, [${PAST_END}])::after { content: none !important }`

/**
 * The declarations that draw a box open in the top layer over the page, where the frame shows it. An
 * image has no top layer: there the box is fixed to the window where its layout put it, as wide and as
 * tall, shown as it was (the browser hides a closed popover), and placed afresh by nothing (an anchor
 * with a fallback, which the browser keeps once it's taken). Its transforms stay its CSS's.
 */
export function onTopStyle({ box, width, height, display, overflowX, overflowY, visibility }: OnTop): [property: string, value: string][] {
  return [
    ['display', display],
    ['position', 'fixed'],
    ...placed(box, width, height),
    ['overflow-x', overflowX],
    ['overflow-y', overflowY],
    ['visibility', visibility],
    ['z-index', ON_TOP],
  ]
}

/**
 * The declarations that keep a box placed against an anchor with a fallback where the frame shows it,
 * at `box`, from where its containing block starts: the browser keeps the place a box took, and the
 * image would find another for its own window, which can be taller than the one the box opened in.
 */
export function anchoredStyle(box: Rect, width: string, height: string): [property: string, value: string][] {
  return placed(box, width, height)
}

function placed(box: Rect, width: string, height: string): [property: string, value: string][] {
  return [
    ['inset', 'auto'],
    ['left', `${box.x}px`],
    ['top', `${box.y}px`],
    ['width', width],
    ['height', height],
    ['max-width', 'none'],
    ['max-height', 'none'],
    ['margin', '0'],
    ['position-area', 'none'],
    ['position-try-fallbacks', 'none'],
  ]
}

/** What a ::backdrop draws, as its computed style gives it. */
export interface Backdrop {
  backgroundColor: string
  backgroundImage: string
  backgroundPosition: string
  backgroundSize: string
  backgroundRepeat: string
  opacity: string
  filter: string
  mixBlendMode: string
}

/**
 * The declarations of a box that draws a top-layer box's ::backdrop just under it, over the whole
 * window; null when it draws nothing, as a popover's doesn't unless the page styles it. Reset first,
 * so that the page's rules for the boxes it's among can't change it.
 */
export function backdropStyle(backdrop: Backdrop): [property: string, value: string][] | null {
  if (isClear(backdrop.backgroundColor) && backdrop.backgroundImage === 'none') return null
  if (Number.parseFloat(backdrop.opacity) === 0) return null
  return [
    ['all', 'initial'],
    ['display', 'block'],
    ['position', 'fixed'],
    ['inset', '0'],
    ['z-index', ON_TOP],
    ['background-color', backdrop.backgroundColor],
    ['background-image', backdrop.backgroundImage],
    ['background-position', backdrop.backgroundPosition],
    ['background-size', backdrop.backgroundSize],
    ['background-repeat', backdrop.backgroundRepeat],
    ['opacity', backdrop.opacity],
    ['filter', backdrop.filter],
    ['mix-blend-mode', backdrop.mixBlendMode],
  ]
}

/**
 * The CSS that stops the page's animations and transitions in an image, where each would start again
 * from its start: an intro that ended in the frame would show as it begins, hidden or out of place,
 * and a spinner at its first turn. What they make of each box in the frame is held in its place
 * instead: in the copy's own style, and for a ::before, an ::after or a ::marker in `heldRule`'s.
 */
export const STILL = '*, ::before, ::after, ::marker { animation: none !important; transition: none !important }'

/** On the copies of the elements whose ::before, ::after or ::marker an animation holds: the number `heldRule` finds them by. */
export const HELD = 'data-melzin-held'

/** The keys of a keyframe that time it, and aren't properties. */
const TIMING = new Set(['offset', 'computedOffset', 'easing', 'composite'])

/** The properties keyframes animate, by their names in CSS, as `getKeyframes()` gives them. */
export function animatedProperties(keyframes: readonly object[]): string[] {
  const names = new Set<string>()
  for (const keyframe of keyframes) {
    for (const key of Object.keys(keyframe)) if (!TIMING.has(key)) names.add(cssProperty(key))
  }
  return [...names]
}

/** A property's name in CSS, from its name in keyframes: `background-color` for `backgroundColor`, `float` for `cssFloat`. */
export function cssProperty(key: string): string {
  if (key.startsWith('--')) return key
  if (key === 'cssFloat') return 'float'
  if (key === 'cssOffset') return 'offset'
  const name = key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
  return name.startsWith('webkit-') ? `-${name}` : name
}

/** The pseudo-elements whose animations the copy holds: those a page animates. */
const ANIMATED_PSEUDOS = new Set(['::before', '::after', '::marker'])

/**
 * The rule that holds what animations make of a pseudo-element in the frame, for the copy of its
 * element marked `n` (HELD); null for a pseudo-element the copy doesn't hold.
 */
export function heldRule(n: number, pseudo: string, declarations: readonly [property: string, value: string][]): string | null {
  if (!ANIMATED_PSEUDOS.has(pseudo) || declarations.length === 0) return null
  return `[${HELD}="${n}"]${pseudo} { ${declarations.map(([property, value]) => `${property}: ${value} !important`).join('; ')} }`
}

/** On the copies of the boxes the frame shows scrolled, which `SNAP_ONLY` finds. */
export const SCROLLED = 'data-melzin-scrolled'

/** In a scrolled box, no box snaps but the one `scrollStyles` says: the page's own would pull it elsewhere. */
export const SNAP_ONLY = `[${SCROLLED}] * { scroll-snap-align: none !important }`

/**
 * A box the frame shows scrolled, from where its content starts (its padding box's corner, at no
 * scroll), px: how far it's scrolled, and where a box in it is (its border box's corner), which
 * it can snap to.
 */
export interface Scrolled {
  top: number
  left: number
  target: { x: number; y: number }
}

/**
 * The declarations that start a scrolled box where the frame shows it, and those of the box in it
 * that it snaps to. An image can't be scrolled, but Chromium and Firefox snap a box that must snap as
 * they lay it out: here to its one box that snaps, whose margin for snapping puts the place it snaps
 * to at the scroll position.
 */
export function scrollStyles({ top, left, target }: Scrolled): { scroller: [property: string, value: string][]; target: [property: string, value: string][] } {
  return {
    scroller: [
      ['scroll-snap-type', 'both mandatory'],
      ['scroll-padding', '0'],
    ],
    target: [
      ['scroll-snap-align', 'start start'],
      ['scroll-margin-top', `${target.y - top}px`],
      ['scroll-margin-left', `${target.x - left}px`],
    ],
  }
}

/**
 * The file of an image whose own the copy can't read, for it to show as the frame does: for a file the
 * frame shows but the page can't read (another site's), nothing, at its size, which keeps the layout
 * around it; for a missing file, which the frame shows broken, an empty file (`data:,`), which an image
 * shows broken the same way, with its alt text. (With no file at all, one without alt text would be
 * laid out as no image.)
 */
export function unreadImage(naturalWidth: number, naturalHeight: number): string {
  if (naturalWidth <= 0 || naturalHeight <= 0) return 'data:,'
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${naturalWidth}" height="${naturalHeight}"/>`)}`
}

/** A declaration a browser wrote back with no value (lostDeclarations): its property, and !important if it had it. */
const LOST = /(?<=^|[{;])(\s*)((?!--)[a-z-]+):\s*(!important\s*)?;/g
// (Told without looking behind each character, which costs a stylesheet of thousands of rules more)
const ANY_LOST = /(?:^|[{;])\s*(?!--)[a-z-]+:\s*(?:!important\s*)?;/

/**
 * Whether CSS a browser wrote back (cssText) lost declarations. A browser keeps a shorthand that uses
 * var() as its text, to read once it knows the variables, and when the rule sets one of its longhands
 * after it ("border: 1px solid var(--line); border-left-width: 4px"), it writes each of the others
 * with no value ("border-top-color: ;", "border-top-color:  !important;"), which it drops when it
 * reads the rule again: the copy would have no border. An empty custom property is no loss. An
 * element's own style a script set, as Svelte does, is written back the same way.
 */
export function lostDeclarations(css: string): boolean {
  return ANY_LOST.test(css)
}

/**
 * An element's own style that lost declarations (lostDeclarations), with the value of each it lost:
 * `value`, the element's computed value of a property, which the frame shows. One with no value to
 * give is left out.
 */
export function filledStyle(style: string, value: (property: string) => string): string {
  return style.replace(LOST, (_whole, space: string, property: string, important?: string) => {
    const shown = value(property)
    return shown === '' ? '' : `${space}${property}: ${shown}${important === undefined ? '' : ' !important'};`
  })
}

/** A style rule as a stylesheet's text has it: the at-rules it's in, outermost first, its selector and what its block declares. */
export interface SourceRule {
  within: string[]
  selector: string
  declarations: string
}

/** The at-rules whose blocks hold rules, whose style rules `sourceRules` lists too. */
export const GROUPING = /^@(?:media|supports|layer|container|scope|starting-style)\b/i

/**
 * The style rules a stylesheet's text has, in its order, those in the at-rules that hold rules
 * (GROUPING) too, with comments made spaces. A rule with a block in its block (rules nested in it) is
 * left out, and so are the at-rules that hold anything else (@keyframes, @font-face, @page…).
 */
export function sourceRules(css: string): SourceRule[] {
  const text = withoutComments(css)
  const rules: SourceRule[] = []
  readRules(text, 0, text.length, [], rules)
  return rules
}

/**
 * The key a style rule is found by in its stylesheet's text: the at-rules it's in and its selector,
 * as they stay when a browser writes them back, without spaces, quotes or capitals, a
 * pseudo-element's two colons as one, no `all and` in a media query, `odd` and `even` as `2n+1` and
 * `2n`, and a number's 0 before its point (`.5em`). A frame's mode as the canvas's probe writes it in
 * the page, `(width >= 0px)` or `(width < 0px)` for `(prefers-color-scheme: dark)` (probe.ts), is the
 * mode as the text says it, and so is a page's own focus as it writes the focus's pseudo-classes,
 * `:is(:focus-within, [data-melzin-focus~="within"])` for `:focus-within` (focus.ts). Rules that
 * aren't the same can share a key (`.a .b` and `.a.b`), which only gives more rules to compare.
 */
export function ruleKey(within: readonly string[], selector: string): string {
  return [...within, selector].map(keyPart).join('|')
}

/** A part of a rule's key (ruleKey): an at-rule it's in, or its selector. Each change only where it can be, as a stylesheet can have thousands of rules. */
export function keyPart(part: string): string {
  let key = part.replace(/["'\s]/g, '').toLowerCase()
  if (key.includes('::')) key = key.replace(/::/g, ':')
  if (key.startsWith('@media')) key = key.replace(/^@mediaalland(?=\()/, '@media').replace(/\(prefers-color-scheme(?::[a-z-]+)?\)|\(width(?:>=|<)0px\)/g, '(mode)')
  if (key.includes('data-melzin-focus')) key = key.replace(/:is\(:(focus(?:-visible|-within)?),\[data-melzin-focus~=(?:focus|visible|within)\]\)/g, ':$1')
  if (key.includes('(odd)') || key.includes('(even)')) key = key.replace(/\(odd\)/g, '(2n+1)').replace(/\(even\)/g, '(2n)')
  if (/\.\d/.test(key)) key = key.replace(/(?<![\w.\\])\.(?=\d)/g, '0.')
  return key
}

/** The rules of a stylesheet's text, found by their keys (ruleKey): the indexes of those with each, in order. */
export function rulesByKey(rules: readonly SourceRule[]): Map<string, number[]> {
  const byKey = new Map<string, number[]>()
  rules.forEach((rule, i) => {
    const key = ruleKey(rule.within, rule.selector)
    const found = byKey.get(key)
    if (found === undefined) byKey.set(key, [i])
    else found.push(i)
  })
  return byKey
}

/**
 * Which rule of a stylesheet's text a rule the browser has is, when that's sure: the rules with its key
 * that the browser writes back as it writes this one, `mine` in the browser's stylesheet and `theirs`
 * in the text, are the same ones in the same order when there are as many of each. When a script
 * added or deleted one of them, or changed one, which rule is which can't be told (two rules that
 * differ only in what the browser lost are written back the same): null, and the rule stays as the
 * browser wrote it. `at`: where this rule is among `mine`.
 */
export function sameRule(at: number, mine: number, theirs: readonly number[]): number | null {
  return mine === theirs.length && at >= 0 && at < mine ? theirs[at]! : null
}

function readRules(text: string, from: number, to: number, within: string[], rules: SourceRule[]): void {
  let start = from
  let i = from
  while (i < to) {
    const c = text[i]
    if (c === '{') {
      const [end, nested] = blockEnd(text, i, to)
      // (HTML's comment marks, which a stylesheet's text may start with, aren't part of a selector)
      const prelude = text.slice(start, i).replace(/^(?:\s|<!--|-->)+/, '').trim()
      if (prelude.startsWith('@')) {
        if (GROUPING.test(prelude)) readRules(text, i + 1, end, [...within, prelude], rules)
      } else if (prelude !== '' && !nested) {
        rules.push({ within, selector: prelude, declarations: text.slice(i + 1, end).trim() })
      }
      i = end + 1
      start = i
    } else if (c === ';' || c === '}') {
      i++
      start = i
    } else {
      i = past(text, i)
    }
  }
}

// Where the block that opens at `open` ends (its '}', or `to`), and whether a block opens in it.
function blockEnd(text: string, open: number, to: number): [end: number, nested: boolean] {
  let depth = 0
  let nested = false
  let i = open
  while (i < to) {
    const c = text[i]
    if (c === '{') {
      depth++
      if (depth > 1) nested = true
      i++
    } else if (c === '}') {
      depth--
      if (depth === 0) return [i, nested]
      i++
    } else {
      i = past(text, i)
    }
  }
  return [to, nested]
}

function withoutComments(css: string): string {
  if (!css.includes('/*')) return css
  let out = ''
  let from = 0
  let i = 0
  while (i < css.length) {
    if (css[i] === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2)
      out += `${css.slice(from, i)} `
      i = end === -1 ? css.length : end + 2
      from = i
    } else {
      i = past(css, i)
    }
  }
  return out + css.slice(from)
}

// Just past what starts at `i`: a string, an escaped character or a url() without quotes, whose
// braces, semicolons and slashes don't count (a data: URL has a ';'); else the next character.
function past(text: string, i: number): number {
  const c = text[i]
  if (c === '"' || c === "'") {
    let at = i + 1
    while (at < text.length && text[at] !== c && text[at] !== '\n') at += text[at] === '\\' ? 2 : 1
    return Math.min(at + 1, text.length)
  }
  if (c === '\\') return Math.min(i + 2, text.length)
  if ((c === 'u' || c === 'U') && /^url\(\s*[^\s"')]/i.test(text.slice(i, i + 40)) && !/[\w-]/.test(text[i - 1] ?? '')) {
    const end = text.indexOf(')', i)
    return end === -1 ? text.length : end + 1
  }
  return i + 1
}

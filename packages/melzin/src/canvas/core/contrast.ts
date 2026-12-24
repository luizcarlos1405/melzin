// Contrast between a text's color and what's behind it, as WCAG 2 measures it: the ratio of their
// relative luminances, from 1:1 (the same) to 21:1 (black on white). AA asks for 4.5:1, or 3:1 for
// large text (24 px, or 18.66 px and bold). Colors are [r, g, b, a] in sRGB: r, g and b from 0 to 255,
// and a, the alpha, from 0 to 1. Pure: the page checks (client/checks.ts) read the colors and boxes
// from the page, and this does the math. Ported from htmlboard's client/contrast.js and the parts of
// its client/check.js that need no page.

export type Rgba = readonly [r: number, g: number, b: number, a: number]

/** What WCAG AA asks of normal text, and of large text. */
export const AA = { normal: 4.5, large: 3 } as const

/** A color's relative luminance (WCAG 2): 0 for black to 1 for white. */
export function luminance([r, g, b]: Rgba): number {
  const linear = (channel: number) => {
    const c = channel / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

/** The contrast ratio of two opaque colors, from 1 to 21. */
export function contrastRatio(a: Rgba, b: Rgba): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (light + 0.05) / (dark + 0.05)
}

/** A color with alpha painted over another: what shows. */
export function over(top: Rgba, bottom: Rgba): Rgba {
  const alpha = top[3]
  const under = bottom[3]
  const shown = alpha + under * (1 - alpha)
  if (shown === 0) return [0, 0, 0, 0]
  const mix = (i: 0 | 1 | 2) => (top[i] * alpha + bottom[i] * under * (1 - alpha)) / shown
  return [mix(0), mix(1), mix(2), shown]
}

/** The ratio a text needs (AA), from its computed font size and weight: 3 for large text (24 px, or 18.66 px and bold), else 4.5. */
export function needs(fontSize: string, fontWeight: string): number {
  const size = parseFloat(fontSize) || 0
  const bold = (parseInt(fontWeight, 10) || 400) >= 700
  return size >= 24 || (size >= 18.66 && bold) ? AA.large : AA.normal
}

/** A ratio as the report says it: one decimal, never rounded up to what it needs (4.47 is 4.4). */
export function shownRatio(ratio: number): number {
  return Math.floor(ratio * 10) / 10
}

/** An opaque color as #rrggbb. */
export function hex([r, g, b]: Rgba): string {
  return `#${[r, g, b].map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('')}`
}

/**
 * A color written as rgb() or rgba(), as browsers give the colors of sRGB's own syntaxes (names, hex,
 * hsl()); undefined for any other, like oklch() or color(display-p3 …), which the page paints to read.
 */
export function rgbOf(color: string): Rgba | undefined {
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/.exec(color.trim())
  if (rgb === null) return undefined
  const alpha = rgb[4] === undefined ? 1 : Number(rgb[4]) / (rgb[5] ? 100 : 1)
  return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), Math.min(1, alpha)]
}

/** Whether a colour shows nothing: transparent, or with an alpha of 0, in any syntax. Black, rgb(0, 0, 0), shows. */
export function isClear(color: string): boolean {
  const value = color.trim()
  if (value === '' || /^transparent$/i.test(value)) return true
  const rgb = rgbOf(value)
  return rgb === undefined ? /\/\s*0(?:\.0*)?%?\s*\)$/.test(value) : rgb[3] === 0
}

/** Whether a colour hides what's under it: it has no alpha, or an alpha of 1, in any syntax. */
function isOpaque(color: string): boolean {
  const rgb = rgbOf(color)
  return rgb === undefined ? !color.includes('/') : rgb[3] === 1
}

/** Whether a computed image is an image file, or one for each density: a picture, whose colors can't be read. */
export function isPicture(image: string): boolean {
  return /^(?:-webkit-)?(?:url|image-set)\(/i.test(image)
}

/** A computed list (background-image, -size or -repeat) split at its top-level commas. */
export function layersOf(list: string): string[] {
  const layers: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i <= list.length; i++) {
    const char = list[i]
    if (char === '(') depth++
    else if (char === ')') depth--
    else if ((char === ',' && depth === 0) || i === list.length) {
      layers.push(list.slice(start, i).trim())
      start = i + 1
    }
  }
  return layers
}

/** A box's computed background images, as getComputedStyle gives them. */
export interface Backgrounds {
  backgroundImage: string
  backgroundSize: string
  backgroundRepeat: string
}

/**
 * What a box's background images put behind its text: whether one is a picture (an image file), and
 * the colors of its gradients' stops, as written. Only a layer that covers the box counts, repeating
 * or as big as it: a small one is a decoration beside the text (a select's arrow, an icon, an
 * underline). A pattern drawn in a data: URL (a button's noise) is taken as a texture that leaves the
 * color under it as it is. What's under a gradient that nothing shows through doesn't count, like the
 * colors of a border drawn as a gradient under the box's paper.
 */
export function imagesBehind(own: Backgrounds, box: { width: number; height: number }): { picture: boolean; stops: string[] } {
  const found = { picture: false, stops: [] as string[] }
  if (!own.backgroundImage || own.backgroundImage === 'none') return found
  const sizes = layersOf(own.backgroundSize || 'auto')
  const repeats = layersOf(own.backgroundRepeat || 'repeat')
  const covers = (size: string, full: number) => !/^[\d.]+(px|%)$/.test(size) || (size.endsWith('%') ? parseFloat(size) >= 100 : parseFloat(size) >= full - 1)
  for (const [i, layer] of layersOf(own.backgroundImage).entries()) {
    if (layer === 'none' || /^url\(\s*["']?data:/i.test(layer)) continue
    const [width = 'auto', height = width] = sizes[i % sizes.length]!.split(/\s+/)
    const repeat = repeats[i % repeats.length]!.split(/\s+/)
    const [across, down] =
      repeat.length === 2 ? repeat.map((each) => each !== 'no-repeat') : [!['no-repeat', 'repeat-y'].includes(repeat[0]!), !['no-repeat', 'repeat-x'].includes(repeat[0]!)]
    if (!(across || covers(width, box.width)) || !(down || covers(height, box.height))) continue
    if (isPicture(layer)) {
      found.picture = true
      continue
    }
    const stops = layer.match(/(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|#[0-9a-f]{3,8}\b/gi) ?? []
    found.stops.push(...stops)
    if (stops.length > 0 && stops.every(isOpaque)) break
  }
  return found
}

/** A text's contrast with what's behind it: the ratio, and the two colors as #rrggbb. */
export interface Contrast {
  ratio: number
  color: string
  background: string
}

/** The contrast a text's ink has with the color behind it, faded by the boxes around it that fade (opacity). */
export function contrastOn(ink: Rgba, fade: number, behind: Rgba): Contrast {
  const shown = over([ink[0], ink[1], ink[2], ink[3] * fade], behind)
  return { ratio: contrastRatio(shown, behind), color: hex(shown), background: hex(behind) }
}

/** A box painted at a text, over it or behind it: what it paints, and how. */
export interface Painted {
  color: Rgba
  /** Its gradients' stops, painted over its color. */
  stops: readonly Rgba[]
  /** Whether it has a background, or is a picture. */
  paints: boolean
  /** Whether it's a picture, or has one behind what's in it (imagesBehind). */
  picture: boolean
  width: number
  height: number
  /** Whether it's around the text, as its element is; in that element, over its box; or neither. */
  place: 'around' | 'inside' | 'beside'
  /** Whether it's a pseudo-element. */
  pseudo: boolean
  /** Whether it takes the pointer. */
  pointer: boolean
  /** Its opacity, with that of the boxes it's in that the text isn't. */
  opacity: number
  /** Whether it looks as its colors say: nothing filters, masks or blends it, nor those boxes. */
  plain: boolean
  /** Nobody can tell whether it shows behind the text. */
  unsure?: boolean
}

/** A text on a page: its color, its opacity, the ratio it needs, and the size of the line looked at. */
export interface Inked {
  ink: Rgba
  fade: number
  needs: number
  width: number
  height: number
}

/** A way a box may look at a text: a color, or a picture, whose colors nobody can tell. */
export interface Look {
  color: Rgba
  picture: boolean
}

const NOTHING: Look = { color: [0, 0, 0, 0], picture: false }

/**
 * The ways a box may look at a text. The text may be on any part of a gradient, so each stop is a way.
 *
 * - A box around the text, or a layer beside it that takes the pointer, looks as its colors say.
 * - A decoration is faded by its opacity: a pseudo-element, a layer that takes no pointer, or a box
 *   between the text and its element's own, like a button's fill. One that's blurred, masked or
 *   blended, smaller than the line, or listed where nobody can tell may not be there at all, and
 *   neither may its picture.
 * - A layer that takes the pointer and is faded or blurred looks as a decoration. When it's blurred,
 *   like a glow, or put on a picture for a text to be read on (`onPicture`), it may look as its colors
 *   say too.
 */
export function looksOf(box: Painted, line: { width: number; height: number }, onPicture = false): Look[] {
  const { picture, opacity, plain } = box
  const colors = box.stops.length === 0 ? [box.color] : box.stops.map((stop) => over(stop, box.color))
  const asSaid = colors.map((color): Look => ({ color, picture }))
  const faded = colors.map(([r, g, b, a]): Look => ({ color: [r, g, b, a * opacity], picture: false }))
  const mayBeGone = !plain || box.unsure || box.width < line.width - 1 || box.height < line.height - 1
  const decorated = [...faded, ...(mayBeGone ? [NOTHING] : [])]
  const decoration = box.pseudo || box.place === 'inside' || (box.place === 'beside' && !box.pointer)
  let looks = asSaid
  if (decoration) looks = [...decorated, ...(picture ? asSaid : [])]
  else if (!picture && (!plain || opacity < 1)) looks = [...decorated, ...(!plain || onPicture ? asSaid : [])]
  return [...new Map(looks.map((look) => [JSON.stringify(look), look])).values()]
}

/** Whether nothing under a box that looks so can be seen. */
function isSolid({ color }: Look): boolean {
  return color[3] >= 1
}

/** At most this many ways the page may look behind a text: with more, nobody can tell. */
const MOST_WAYS = 64

/**
 * The ways the page may look behind a text, each as the looks of the boxes there from the top down, to
 * the first that's solid or a picture. Undefined with too many ways to tell.
 */
function waysBehind(boxes: readonly Painted[], line: { width: number; height: number }): Look[][] | undefined {
  const ways: Look[][] = []
  let open: Look[][] = [[]]
  for (const [i, box] of boxes.entries()) {
    const looks = looksOf(
      box,
      line,
      boxes.slice(i + 1).some(({ picture }) => picture),
    )
    const longer = open.flatMap((way) => looks.map((look) => [...way, look]))
    const ended = (way: Look[]) => way.at(-1)!.picture || isSolid(way.at(-1)!)
    ways.push(...longer.filter(ended))
    open = longer.filter((way) => !ended(way))
    if (open.length === 0) return ways
    if (ways.length + open.length > MOST_WAYS) return undefined
  }
  return [...ways, ...open]
}

/**
 * How a text reads on what the page paints at it, the boxes over it and behind it from the top down:
 * its contrast, when it's too low; `picture`, when it's over one, which can't be measured; or null,
 * when it reads well or something covers it. Under the boxes is one of `backdrops`.
 *
 * What covers it hides it, or paints something and takes the pointer, like a dialog's backdrop. A layer
 * that lets the pointer through is made to be read through, like a page's grain, and so is a
 * pseudo-element over the text, like a card's tint.
 *
 * Where the page may look one way or another behind the text (looksOf), the way that suits it best
 * counts: it's too faint only when it is in all of them.
 */
export function contrastAt(text: Inked, stack: { over: readonly Painted[]; behind: readonly Painted[] }, backdrops: readonly Rgba[]): Contrast | 'picture' | null {
  const covers = (box: Painted) => looksOf(box, text).every(isSolid) || (!box.pseudo && box.place !== 'inside' && box.pointer && box.paints)
  if (stack.over.some(covers)) return null
  const ways = waysBehind(stack.behind, text)
  if (ways === undefined) return null
  const known = ways.filter((way) => !way.at(-1)?.picture)
  const shown = known.flatMap((way) => backdrops.map((backdrop) => way.reduceRight((under, { color }) => over(color, under), backdrop)))
  const contrasts = shown.map((behind) => contrastOn(text.ink, text.fade, behind))
  if (contrasts.some(({ ratio }) => ratio >= text.needs)) return null
  if (known.length < ways.length) return 'picture'
  return contrasts.reduce((best, each) => (each.ratio > best.ratio ? each : best))
}

/**
 * Emoji drawn as pictures, and the space between them. Each is one shown so by itself (a flag's
 * letters and a skin tone are too), or one that U+FE0F or a skin tone after it asks to be; what a
 * joiner adds to it; a keycap; or the tags that make a black flag England's.
 */
const EMOJI = /^(?:\s|\p{Emoji_Presentation}\u{FE0F}?|(?!\p{Emoji_Presentation})\p{Extended_Pictographic}[\u{FE0F}\p{Emoji_Modifier}]|\u{200D}\p{Extended_Pictographic}\u{FE0F}?|[0-9#*]\u{FE0F}\u{20E3}|[\u{E0020}-\u{E007F}])+$/u

/**
 * Whether a text is only emoji drawn as pictures, in colors of their own whatever the text's. A check
 * mark, an arrow, ©, or a heart without U+FE0F are drawn in the text's color.
 */
export function onlyEmoji(text: string): boolean {
  return EMOJI.test(text)
}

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
 * color under it as it is.
 */
export function imagesBehind(own: Backgrounds, box: { width: number; height: number }): { picture: boolean; stops: string[] } {
  const found = { picture: false, stops: [] as string[] }
  if (!own.backgroundImage || own.backgroundImage === 'none') return found
  const sizes = layersOf(own.backgroundSize || 'auto')
  const repeats = layersOf(own.backgroundRepeat || 'repeat')
  const covers = (size: string, full: number) => !/^[\d.]+(px|%)$/.test(size) || (size.endsWith('%') ? parseFloat(size) >= 100 : parseFloat(size) >= full - 1)
  layersOf(own.backgroundImage).forEach((layer, i) => {
    if (layer === 'none' || /^url\(\s*["']?data:/i.test(layer)) return
    const [width = 'auto', height = width] = sizes[i % sizes.length]!.split(/\s+/)
    const repeat = repeats[i % repeats.length]!.split(/\s+/)
    const [across, down] =
      repeat.length === 2 ? repeat.map((each) => each !== 'no-repeat') : [!['no-repeat', 'repeat-y'].includes(repeat[0]!), !['no-repeat', 'repeat-x'].includes(repeat[0]!)]
    if (!(across || covers(width, box.width)) || !(down || covers(height, box.height))) return
    if (/^url\(/i.test(layer)) found.picture = true
    else found.stops.push(...(layer.match(/(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|#[0-9a-f]{3,8}\b/gi) ?? []))
  })
  return found
}

/** A box behind a text: its background color, and its gradients' stops, in sRGB. */
export interface Behind {
  color: Rgba
  stops: readonly Rgba[]
}

/** At most this many colors can be behind a text: gradients over gradients multiply them. */
const MOST_BEHIND = 16

/**
 * The colors that can be behind a text: the page's backdrop, with each box's color over it and each
 * stop of its gradients over that, the boxes from the bottom up. A gradient may put any of its stops
 * behind the text, so each is one more color it can be.
 */
export function colorsBehind(backdrop: Rgba, boxes: readonly Behind[]): Rgba[] {
  let behind: Rgba[] = [backdrop]
  for (const box of boxes) {
    if (box.color[3] > 0) behind = behind.map((under) => over(box.color, under))
    if (box.stops.length > 0) {
      const each = box.stops.flatMap((stop) => behind.map((under) => over(stop, under)))
      behind = [...new Map(each.map((color) => [hex(color), color])).values()].slice(0, MOST_BEHIND)
    }
  }
  return behind
}

/**
 * The worst contrast a text's ink has with what can be behind it, faded by the boxes around it that
 * fade (opacity): the ratio, and the two colors as #rrggbb.
 */
export function worstContrast(ink: Rgba, fade: number, behind: readonly Rgba[]): { ratio: number; color: string; background: string } {
  let worst = { ratio: Infinity, color: hex(ink), background: hex(behind[0] ?? [255, 255, 255, 1]) }
  for (const under of behind) {
    const shown = over([ink[0], ink[1], ink[2], ink[3] * fade], under)
    const ratio = contrastRatio(shown, under)
    if (ratio < worst.ratio) worst = { ratio, color: hex(shown), background: hex(under) }
  }
  return worst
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

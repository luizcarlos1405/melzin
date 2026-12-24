// Contrast as WCAG 2 measures it, and what can be behind a text: the math of the page checks' notes on
// faint text (canvas/core/contrast.ts), with no page. The page reads the colors and boxes; this
// decides.

import { describe, expect, test } from 'bun:test'
import {
  contrastAt,
  contrastOn,
  contrastRatio,
  hex,
  imagesBehind,
  isClear,
  layersOf,
  looksOf,
  luminance,
  needs,
  onlyEmoji,
  over,
  rgbOf,
  shownRatio,
  type Inked,
  type Painted,
  type Rgba,
} from '../src/canvas/core/contrast.ts'

const BLACK: Rgba = [0, 0, 0, 1]
const WHITE: Rgba = [255, 255, 255, 1]
const NONE: Rgba = [0, 0, 0, 0]
const gray = (value: number): Rgba => [value, value, value, 1]

describe('ratios', () => {
  test('from 1:1, the same color, to 21:1, black on white, either way round', () => {
    expect([luminance(BLACK), luminance(WHITE)]).toEqual([0, 1])
    expect(contrastRatio(BLACK, WHITE)).toBe(21)
    expect(contrastRatio(WHITE, BLACK)).toBe(21)
    expect(contrastRatio(gray(0x80), gray(0x80))).toBe(1)
  })

  test('#767676 is the lightest gray that passes AA on white', () => {
    expect(contrastRatio(gray(0x76), WHITE)).toBeCloseTo(4.54, 2)
    expect(contrastRatio(gray(0x77), WHITE)).toBeLessThan(4.5)
  })

  test('are shown floored to one decimal, never rounded up to what they need', () => {
    expect(shownRatio(contrastRatio(gray(0x77), WHITE))).toBe(4.4)
    expect(shownRatio(4.47)).toBe(4.4)
    expect(shownRatio(4.5)).toBe(4.5)
    expect(shownRatio(21)).toBe(21)
    expect(shownRatio(2.6479)).toBe(2.6)
  })
})

test('the large-text rule: 3 for 24 px, or 18.66 px and bold; 4.5 for the rest', () => {
  expect(needs('24px', '400')).toBe(3)
  expect(needs('32px', '300')).toBe(3)
  expect(needs('18.66px', '700')).toBe(3)
  expect(needs('20px', '900')).toBe(3)
  expect(needs('23.9px', '400')).toBe(4.5)
  expect(needs('18.66px', '600')).toBe(4.5)
  expect(needs('18px', '700')).toBe(4.5)
  expect(needs('16px', '400')).toBe(4.5)
  expect(needs('', '')).toBe(4.5)
})

describe('compositing', () => {
  test('a color with alpha over another shows a mix of both', () => {
    expect(over([0, 0, 0, 0.5], WHITE)).toEqual([127.5, 127.5, 127.5, 1])
    expect(over([255, 0, 0, 0.25], [0, 0, 255, 1])).toEqual([63.75, 0, 191.25, 1])
    expect(over(WHITE, BLACK)).toEqual(WHITE)
    expect(over(NONE, gray(0x22))).toEqual(gray(0x22))
    expect(over(NONE, NONE)).toEqual(NONE)
  })

  test('text faded by the boxes around it is mixed with what is behind it', () => {
    expect(contrastOn(BLACK, 0.5, WHITE)).toEqual({ ratio: expect.closeTo(3.98, 2), color: '#808080', background: '#ffffff' })
    expect(contrastOn(gray(0x63), 1, gray(0x22))).toEqual({ ratio: expect.closeTo(2.65, 2), color: '#636363', background: '#222222' })
  })
})

describe('colors as computed styles give them', () => {
  test("rgb() and rgba(), in either syntax; any other is the page's to paint", () => {
    expect(rgbOf('rgb(255, 0, 0)')).toEqual([255, 0, 0, 1])
    expect(rgbOf('rgba(0, 0, 0, 0.5)')).toEqual([0, 0, 0, 0.5])
    expect(rgbOf('rgb(0 128 255 / 25%)')).toEqual([0, 128, 255, 0.25])
    expect(rgbOf('rgba(0, 0, 0, 0)')).toEqual(NONE)
    expect(rgbOf('oklch(0.5 0 0)')).toBeUndefined()
    expect(rgbOf('color(display-p3 1 0 0)')).toBeUndefined()
    expect(hex([254.6, 0.4, 16, 1])).toBe('#ff0010')
  })

  test('a colour that shows nothing: transparent, or no alpha in any syntax; black shows', () => {
    for (const color of ['transparent', 'rgba(0, 0, 0, 0)', 'rgba(255, 0, 0, 0)', 'rgb(0 0 0 / 0%)', 'oklch(0.5 0.1 200 / 0)', 'color(display-p3 1 0 0 / 0.0)', '']) expect([color, isClear(color)]).toEqual([color, true])
    for (const color of ['rgb(0, 0, 0)', 'rgb(0 0 0)', 'rgba(0, 0, 0, 0.5)', 'rgb(10, 20, 0)', 'oklch(0 0 0)', 'oklch(0.5 0.1 200 / 0.5)', 'color(srgb 0 0 0)']) expect([color, isClear(color)]).toEqual([color, false])
  })

  test('lists split at their top-level commas', () => {
    expect(layersOf('linear-gradient(rgb(0, 0, 0), rgba(0, 0, 0, 0.5)), url("a.png"), none')).toEqual([
      'linear-gradient(rgb(0, 0, 0), rgba(0, 0, 0, 0.5))',
      'url("a.png")',
      'none',
    ])
    expect(layersOf('auto')).toEqual(['auto'])
  })

  test("a background's pictures and gradients count only when they cover the box", () => {
    const box = { width: 200, height: 40 }
    const image = (backgroundImage: string, backgroundSize = 'auto', backgroundRepeat = 'repeat') => imagesBehind({ backgroundImage, backgroundSize, backgroundRepeat }, box)
    expect(image('none')).toEqual({ picture: false, stops: [] })
    for (const photo of ['url("photo.jpg")', 'image-set(url("photo.jpg") 1x)']) expect(image(photo, 'cover', 'no-repeat')).toEqual({ picture: true, stops: [] })
    expect(image('linear-gradient(rgb(255, 255, 255), oklch(0.2 0 0))')).toEqual({ picture: false, stops: ['rgb(255, 255, 255)', 'oklch(0.2 0 0)'] })
    // A select's arrow, an icon: beside the text, not behind it
    expect(image('url("arrow.svg")', '16px 16px', 'no-repeat')).toEqual({ picture: false, stops: [] })
    expect(image('linear-gradient(rgb(0, 0, 0), rgb(0, 0, 0))', '100% 2px', 'no-repeat')).toEqual({ picture: false, stops: [] })
    // A texture in a data: URL leaves the color under it as it is
    expect(image('url("data:image/png;base64,AAAA")')).toEqual({ picture: false, stops: [] })
    expect(image('url("grain.png"), linear-gradient(#000000, #222222)')).toEqual({ picture: true, stops: ['#000000', '#222222'] })
    // A gradient hides the layers under it, unless one of its stops lets them show
    for (const paper of ['rgb(255, 255, 255)', 'oklch(1 0 0)']) expect(image(`linear-gradient(${paper}, ${paper}), url("photo.jpg")`)).toEqual({ picture: false, stops: [paper, paper] })
    for (const veil of ['rgba(255, 255, 255, 0.9)', 'oklch(1 0 0 / 0.9)']) expect(image(`linear-gradient(#ffffff, ${veil}), url("photo.jpg")`)).toEqual({ picture: true, stops: ['#ffffff', veil] })
    // What isn't known hides nothing
    expect(image('paint(dots), url("photo.jpg")')).toEqual({ picture: true, stops: [] })
    // Each layer with its own size and repeat
    expect(image('url("icon.svg"), linear-gradient(#000000, #ffffff)', '16px, auto', 'no-repeat, repeat')).toEqual({ picture: false, stops: ['#000000', '#ffffff'] })
  })
})

describe('what the page paints at a text', () => {
  const HALF: Rgba = [0, 0, 0, 0.5]
  /** A box around the text, white and bigger than its line, unless it says otherwise. */
  const box = (own: Partial<Painted> = {}): Painted => ({ color: WHITE, stops: [], paints: true, picture: false, width: 100, height: 40, place: 'around', pseudo: false, pointer: true, opacity: 1, plain: true, ...own })
  /** A layer beside the text that takes no pointer. */
  const layer = (own: Partial<Painted> = {}): Painted => box({ place: 'beside', pointer: false, ...own })
  const line = { width: 50, height: 20 }

  describe('the ways a box may look', () => {
    const look = (color: Rgba, picture = false) => ({ color, picture })

    test('as its color says, for a box around the text or a layer that takes the pointer', () => {
      for (const own of [box(), box({ pointer: false, width: 5 }), box({ place: 'beside', width: 5, unsure: true })]) expect(looksOf(own, line)).toEqual([look(WHITE)])
      expect(looksOf(box({ place: 'beside', picture: true, opacity: 0.3 }), line)).toEqual([look(WHITE, true)])
    })

    test('one for each stop of a gradient, over its color', () => {
      expect(looksOf(box({ stops: [BLACK, HALF, BLACK] }), line)).toEqual([look(BLACK), look([127.5, 127.5, 127.5, 1])])
      expect(looksOf(box({ stops: [BLACK, HALF], picture: true }), line)).toEqual([look(BLACK, true), look([127.5, 127.5, 127.5, 1], true)])
    })

    test("a decoration's, faded by its opacity", () => {
      for (const own of [layer(), box({ pseudo: true }), box({ place: 'inside' })]) expect(looksOf(own, line)).toEqual([look(WHITE)])
      expect(looksOf(layer({ stops: [BLACK, HALF], opacity: 0.5 }), line)).toEqual([look([0, 0, 0, 0.5]), look([127.5, 127.5, 127.5, 0.5])])
    })

    test("a decoration may not be there when it's blurred, smaller than the line, or nobody can tell where it is", () => {
      for (const own of [{ plain: false }, { width: 48 }, { height: 18 }, { unsure: true }]) expect([own, looksOf(layer(own), line)]).toEqual([own, [look(WHITE), look(NONE)]])
      // A line's box is measured to a fraction of a pixel
      expect(looksOf(layer({ width: 49.5, height: 19.5 }), line)).toEqual([look(WHITE)])
    })

    test("a decoration's picture may be anything, or not be there", () => {
      expect(looksOf(layer({ color: NONE, picture: true }), line)).toEqual([look(NONE), look(NONE, true)])
    })

    test('a layer that takes the pointer and is faded or blurred looks as a decoration, and maybe as its colors say when it is blurred, or on a picture', () => {
      const faint = look([255, 255, 255, 0.2])
      expect(looksOf(box({ place: 'beside', opacity: 0.2 }), line)).toEqual([faint])
      expect(looksOf(box({ place: 'beside', opacity: 0.2 }), line, true)).toEqual([faint, look(WHITE)])
      expect(looksOf(box({ place: 'beside', plain: false }), line)).toEqual([look(WHITE), look(NONE)])
      expect(looksOf(box({ place: 'beside', opacity: 0.2, plain: false }), line)).toEqual([faint, look(NONE), look(WHITE)])
      // A decoration takes no part in it
      expect(looksOf(layer({ opacity: 0.2 }), line, true)).toEqual([faint])
    })
  })

  describe('how the text reads on it', () => {
    /** Black text, unless it says otherwise, on a black page. */
    const reads = ({ over = [], behind = [], pages = [BLACK], ...text }: Partial<Inked> & { over?: Painted[]; behind?: Painted[]; pages?: Rgba[] }) => {
      const found = contrastAt({ ink: BLACK, fade: 1, needs: 4.5, ...line, ...text }, { over, behind }, pages)
      return found === null || found === 'picture' ? found : `${shownRatio(found.ratio)}, ${found.color} on ${found.background}`
    }

    test('null when it reads well, and its contrast when it is too faint', () => {
      expect(reads({})).toBe('1, #000000 on #000000')
      expect(reads({ behind: [box()] })).toBeNull()
      expect(reads({ behind: [box()], ink: gray(0x94) })).toBe('3, #949494 on #ffffff')
      expect(reads({ behind: [box()], ink: gray(0x94), needs: 3 })).toBeNull()
      expect(reads({ behind: [box()], fade: 0.5 })).toBe('3.9, #808080 on #ffffff')
    })

    test('the boxes behind it count down to the first that hides the rest', () => {
      expect(reads({ behind: [box(), box({ color: BLACK })] })).toBeNull()
      expect(reads({ behind: [box({ color: BLACK }), box()] })).toBe('1, #000000 on #000000')
      expect(reads({ behind: [box({ color: HALF }), box()] })).toBeNull()
      expect(reads({ behind: [layer({ color: [0, 0, 0, 0.8] }), box()] })).toBe('1.6, #000000 on #333333')
      expect(reads({ behind: [layer({ color: BLACK, opacity: 0.8 }), box()] })).toBe('1.6, #000000 on #333333')
    })

    test('on a gradient, the stop it reads best on counts', () => {
      for (const own of [box, layer]) {
        expect(reads({ behind: [own({ stops: [WHITE, BLACK] })] })).toBeNull()
        expect(reads({ behind: [own({ stops: [BLACK, gray(0x22)] })] })).toBe('1.3, #000000 on #222222')
      }
      // One stop of it shows the white under it
      expect(reads({ behind: [box({ color: NONE, stops: [NONE, BLACK] }), box()] })).toBeNull()
    })

    test("it's too faint only when it is whichever way the page looks behind it", () => {
      // A white glow over the black page: there, it reads well, and not without it
      expect(reads({ behind: [layer({ plain: false })] })).toBeNull()
      expect(reads({ behind: [layer({ plain: false, color: gray(0x22) }), layer({ plain: false, color: gray(0x44) })] })).toBe('2.1, #000000 on #444444')
      // Nobody can tell the page's color under a modal dialog that shows it
      expect(reads({ pages: [BLACK, WHITE] })).toBeNull()
      expect(reads({ pages: [BLACK, WHITE], ink: gray(0x94), behind: [box({ color: [255, 255, 255, 0.99] })] })).toBe('3, #949494 on #ffffff')
      // With too many ways to tell, it's left alone
      const glows = (count: number, alpha: number) => Array.from({ length: count }, (_, i) => layer({ plain: false, color: [i, i, i, alpha] }))
      expect(reads({ behind: glows(6, 1) })).toBe('1, #000000 on #050505')
      expect(reads({ behind: glows(6, 0.5) })).toBe('1, #000000 on #030303')
      expect(reads({ behind: glows(7, 0.5) })).toBeNull()
    })

    test("over a picture it can't be measured, unless a decoration draws it and the text reads well without it", () => {
      const picture = { color: NONE, picture: true }
      expect(reads({ behind: [box(picture), box()] })).toBe('picture')
      expect(reads({ behind: [box({ ...picture, place: 'beside' }), box()] })).toBe('picture')
      expect(reads({ behind: [box(), box(picture)] })).toBeNull()
      expect(reads({ behind: [layer(picture), box()] })).toBeNull()
      expect(reads({ behind: [layer(picture)] })).toBe('picture')
      expect(reads({ behind: [layer({ color: HALF }), box(picture)] })).toBe('picture')
      // A shade on the picture, put there for the text: it reads well on its color, or can't be measured
      const shade = box({ place: 'beside', color: BLACK, opacity: 0.5 })
      expect(reads({ behind: [shade, box(picture)], ink: WHITE })).toBeNull()
      expect(reads({ behind: [shade, box(picture)], ink: gray(0x33) })).toBe('picture')
      // With no picture under it, it's as faded as it says
      expect(reads({ behind: [shade, box()], ink: WHITE })).toBe('3.9, #ffffff on #808080')
      expect(reads({ behind: [layer(picture), shade, box()], ink: WHITE })).toBe('picture')
    })

    test('null when a layer over it hides it, or paints something and takes the pointer', () => {
      const covered = (own: Painted) => reads({ over: [own] }) === null
      expect(covered(box({ place: 'beside', color: HALF }))).toBe(true)
      expect(covered(box({ place: 'beside', color: NONE, picture: true }))).toBe(true)
      expect(covered(box({ place: 'beside', color: NONE, paints: false }))).toBe(false)
      // Whatever takes the pointer or not, a solid color over the whole line hides it
      for (const own of [layer(), box({ pseudo: true }), box({ pseudo: true, pointer: false }), box({ place: 'inside' }), layer({ stops: [WHITE, BLACK] }), layer({ picture: true })]) expect([own, covered(own)]).toEqual([own, true])
      for (const changed of [{ color: HALF }, { opacity: 0.5 }, { width: 20 }, { plain: false }, { stops: [WHITE, HALF], color: NONE }, { color: NONE, picture: true }]) {
        for (const own of [layer(changed), box({ pseudo: true, ...changed }), box({ place: 'inside', ...changed })]) expect([own, covered(own)]).toEqual([own, false])
      }
    })
  })
})

test('text that is only emoji drawn as pictures, in colors of their own', () => {
  const pictures = {
    'shown so by themselves': '\u{1F3E1} \u{2705}\u{2B50}',
    'asked to be': '\u{2764}\u{FE0F}',
    'with a skin tone': '\u{1F44D}\u{1F3FD} \u{261D}\u{1F3FD}',
    joined: '\u{1F469}\u{200D}\u{1F4BB} \u{1F3F3}\u{FE0F}\u{200D}\u{1F308}',
    'a flag': '\u{1F1E7}\u{1F1F7}',
    "England's": '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}',
    'a keycap': '1\u{FE0F}\u{20E3}#\u{FE0F}\u{20E3}',
  }
  const text = {
    'a word too': '\u{1F3E1} Home',
    'a check mark': '\u{2713}',
    'a heart, as text': '\u{2764}',
    'a heart, asked to be text': '\u{2764}\u{FE0E}',
    'a sign': '\u{A9}',
    'an arrow': '\u{2192}',
    digits: '12#*',
    'a digit asked to be a picture': '1\u{FE0F}',
  }
  for (const [what, each] of Object.entries(pictures)) expect([what, onlyEmoji(each)]).toEqual([what, true])
  for (const [what, each] of Object.entries(text)) expect([what, onlyEmoji(each)]).toEqual([what, false])
  // A long text is read once through, not again from each letter
  const start = performance.now()
  expect(onlyEmoji(`${'\u{1F3E1}\u{FE0F}'.repeat(50_000)}.`)).toBe(false)
  expect(performance.now() - start).toBeLessThan(1000)
})

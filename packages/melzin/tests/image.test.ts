// A design as an image (client/picture.ts), as Copy image and Save image make it, and as the canvas
// draws its pictures when no browser out of sight can: drawn in a real browser and compared with a
// screenshot of the same frame. And what the copy of its page changes for it, decided without the page
// (core/drawing.ts).

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import type { drawDesign } from '../src/canvas/client/picture.ts'
import {
  anchoredStyle,
  animatedProperties,
  backdropStyle,
  canvasBackground,
  cssProperty,
  filledStyle,
  heldRule,
  imageCss,
  lostDeclarations,
  onTopStyle,
  placedBackground,
  rootSizeProbes,
  ruleKey,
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
  type Background,
  type RootBoxes,
} from '../src/canvas/core/drawing.ts'
import { focusSelector } from '../src/canvas/focus.ts'
import { withProbe } from '../src/canvas/probe.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, launchBrowser } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const PICTURE = join(import.meta.dir, '..', 'src', 'canvas', 'client', 'picture.ts')

describe('markup XML can hold', () => {
  test('names: no prefix but xml:, and only the characters XML 1.0 allows in a name', () => {
    for (const name of ['class', 'data-x', 'aria-label', 'viewBox', 'xml:lang', 'xmlns', 'x-data', 'x-on', '_private', 't\u{E9}', 'my-\u{E9}l\u{E9}ment', 'a.b', 'o-p', 'a\u{B7}\u{301}']) expect([name, xmlName(name)]).toEqual([name, true])
    // U+00B5, the micro sign, is a letter, but not one XML starts a name with
    for (const name of ['@click', ':class', 'x-on:click', 'v-on:click', '(click)', '[hidden]', '#ref', 'o:p', 'xlink:href', 'xmlns:foo', '1st', '-a', '.a', '\u{B5}', 'a b', '']) expect([name, xmlName(name)]).toEqual([name, false])
  })

  test("text: each character XML can't hold as the replacement character", () => {
    expect(xmlText('Pizza or tacos?\tYes\r\n')).toBe('Pizza or tacos?\tYes\r\n')
    expect(xmlText('a\0b\vc\x1Fd')).toBe('a\u{FFFD}b\u{FFFD}c\u{FFFD}d')
    // Half of a surrogate pair, as cutting a string can leave; a whole pair stays
    expect(xmlText('\u{1F355} \u{1F355}'.slice(0, -1))).toBe('\u{1F355} \u{FFFD}')
    expect(xmlText('\u{1F355}'.slice(1) + 'x\u{FFFE}\u{FFFF}')).toBe('\u{FFFD}x\u{FFFD}\u{FFFD}')
    expect(xmlText('\u{E000} \u{FFFD} \u{10FFFF}')).toBe('\u{E000} \u{FFFD} \u{10FFFF}')
  })

  test("CSS: what XML can't hold as CSS reads it, line breaks as \\n and NUL as the replacement character, the rest escaped", () => {
    const css = '.a { color: red }\r\n.b { margin: 0 }'
    expect(xmlCss(css)).toBe(css) // XML holds a carriage return
    expect(xmlCss('.a { color: red;\fbackground: blue }\r\n')).toBe('.a { color: red;\nbackground: blue }\n')
    expect(xmlCss('.a::after { content: "\x01\0" }')).toBe('.a::after { content: "\\1 \u{FFFD}" }')
    expect(xmlCss(`.a { content: "\u{1F355}\u{FFFE}${'\u{1F355}'.slice(1)}" }`)).toBe('.a { content: "\u{1F355}\\fffe \u{FFFD}" }')
  })
})

describe("the page's root, which is the image's <svg>", () => {
  test(':root and :defined in the CSS as the attributes the copy has in their place, with the same weight', () => {
    expect(imageCss(':root { --accent: blue }\n:root[data-theme="dark"] .card, html:not(:ROOT) { color: red }')).toBe(
      '[data-melzin-root] { --accent: blue }\n[data-melzin-root][data-theme="dark"] .card, html:not([data-melzin-root]) { color: red }',
    )
    expect(imageCss('x-badge:not(:defined) { display: none }')).toBe('x-badge:not(:is(:defined, [data-melzin-defined])) { display: none }')
    expect(imageCss('@media (width > 40rem) { :root { font-size: 18px } }')).toBe('@media (width > 40rem) { [data-melzin-root] { font-size: 18px } }')
  })

  test('strings, url()s, comments and escaped colons stay as they are', () => {
    const css = `a::after { content: ":root" } [data-x=':defined'] { background: url(icons/a:root.svg) } /* :root */ .md\\:root { color: red } .x { content: "\\":root" }`
    expect(imageCss(css)).toBe(css)
  })

  test("the <svg>'s style: reset, with the font, the font size, the line height and the colour of the page's root", () => {
    expect(svgRootStyle({ fontSize: '10px', lineHeight: '25px', fontFamily: '"Inter", sans-serif', color: 'rgb(255, 255, 255)' }, null)).toBe(
      'all: initial !important; font-family: "Inter", sans-serif !important; font-size: 10px !important; line-height: 25px !important; color: rgb(255, 255, 255) !important',
    )
  })

  test("the probes that tell whether the root's copy has the font size the frame computed: each as wide as ten times what one is over the other", () => {
    const [over, under] = rootSizeProbes('20px').map((probe) => Object.fromEntries(probe))
    expect(over).toEqual({ all: 'initial', display: 'block', position: 'fixed', left: '0', top: '0px', width: 'calc((1em - 20px) * 10)', height: '1px', 'font-size': 'inherit', background: 'rgb(255, 0, 0)' })
    expect([under!.top, under!.width]).toEqual(['1px', 'calc((20px - 1em) * 10)'])
  })

  test("the root's background, sized and placed against the root's box as the frame does, then painted all over", () => {
    const box = { x: 0, y: 0, width: 320, height: 50 }
    const boxes: RootBoxes = { 'border-box': box, 'padding-box': box, 'content-box': { x: 10, y: 10, width: 300, height: 30 } }
    const background: Background = { color: 'rgb(238, 238, 238)', image: 'linear-gradient(rgb(255, 255, 255), rgb(47, 111, 222))', position: '0% 0%', size: 'auto', repeat: 'repeat', origin: 'padding-box', clip: 'border-box', attachment: 'scroll' }
    // A gradient on a page shorter than its frame: as tall as the root, and repeated
    const gradient = placedBackground(background, '0%', '0%', boxes, [null])!
    expect([gradient.position, gradient.size, gradient.origin, gradient.repeat]).toEqual(['0px 0px', '320px 50px', 'padding-box', 'repeat'])
    // A file of its own size, centred on the root, from its content box, and one at the right
    const file = 'url("data:image/png;base64,AAAA")'
    const centred = placedBackground({ ...background, image: file, repeat: 'no-repeat', origin: 'content-box' }, '50%', '50%', boxes, [{ width: 40, height: 40 }])!
    expect([centred.position, centred.size, centred.origin]).toEqual(['140px 5px', '40px 40px', 'padding-box'])
    const right = placedBackground({ ...background, image: file, size: '40px auto' }, 'calc(100% - 10px)', '0px', boxes, [{ width: 20, height: 10 }])!
    expect([right.position, right.size]).toEqual(['270px 0px', '40px 20px'])
    // Covering and contained, by its ratio; a gradient fills the box
    expect(placedBackground({ ...background, image: file, size: 'cover' }, '50%', '50%', boxes, [{ width: 100, height: 50 }])!.size).toBe('320px 160px')
    expect(placedBackground({ ...background, image: file, size: 'contain' }, '50%', '50%', boxes, [{ width: 100, height: 50 }])!.size).toBe('100px 50px')
    expect(placedBackground({ ...background, size: '50% auto' }, '0%', '0%', boxes, [null])!.size).toBe('160px 50px')
    // Two layers, the second placed: each its own
    const two = placedBackground({ ...background, image: `${file}, ${background.image}`, size: 'auto, contain', repeat: 'no-repeat, repeat', origin: 'padding-box, padding-box' }, '0%, 5px', '0%, 5px', boxes, [{ width: 16, height: 16 }, null])!
    expect([two.position, two.size]).toEqual(['0px 0px, 5px 5px', '16px 16px, 320px 50px'])
    // A background with no image is as it is
    expect(placedBackground({ ...background, image: 'none' }, '0%', '0%', boxes, [null])).toEqual({ ...background, image: 'none' })
    // What it can't work out leaves all its images where they were: fixed to the window, spaced or
    // rounded, a file of no size it knows, another image, a size it can't work out, in any layer
    for (const changed of [
      { attachment: 'fixed' },
      { repeat: 'space' },
      { repeat: 'round no-repeat' },
      { image: file },
      { image: `image-set(${file} 1x)` },
      { size: 'calc(10px + 1em) auto' },
      { image: `${background.image}, ${file}` },
    ]) {
      expect([changed, placedBackground({ ...background, ...changed }, '50%', 'calc(100% - 4px)', boxes, [null, null])]).toEqual([changed, null])
    }
  })

  test("an SVG file's own size: its root's width and height in px, and none with only a viewBox or in % or em", () => {
    expect(svgFileSize('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20.5"><rect width="1" height="1"/></svg>')).toEqual({ width: 40, height: 20.5 })
    expect(svgFileSize("<svg xmlns='http://www.w3.org/2000/svg' height='16px' width='24px'/>")).toEqual({ width: 24, height: 16 })
    for (const svg of ['<svg viewBox="0 0 40 20"></svg>', '<svg width="100%" height="20"></svg>', '<svg width="1em" height="1em"></svg>', '<svg width="40"></svg>', 'not an svg']) {
      expect([svg, svgFileSize(svg)]).toEqual([svg, null])
    }
  })

  test("the background the frame paints behind the page: the root's, or else the body's", () => {
    const none: Background = { color: 'rgba(0, 0, 0, 0)', image: 'none', position: '0% 0%', size: 'auto', repeat: 'repeat', origin: 'padding-box', clip: 'border-box', attachment: 'scroll' }
    const black = { ...none, color: 'rgb(0, 0, 0)' }
    const gradient = { ...none, image: 'linear-gradient(rgb(0, 0, 0), rgb(255, 255, 255))' }
    expect(canvasBackground(black, gradient)).toBe('root')
    expect(canvasBackground(gradient, black)).toBe('root')
    expect(canvasBackground(none, black)).toBe('body')
    expect(canvasBackground({ ...none, color: 'rgba(11, 13, 19, 0.8)' }, null)).toBe('root')
    expect(canvasBackground(none, none)).toBeNull()
    expect(canvasBackground(none, null)).toBeNull()
    // Painted on the <svg> all over the image, reset as it is
    expect(svgRootStyle({ fontSize: '16px', lineHeight: 'normal', fontFamily: 'serif', color: 'rgb(0, 0, 0)' }, gradient)).toBe(
      'all: initial !important; font-family: serif !important; font-size: 16px !important; line-height: normal !important; color: rgb(0, 0, 0) !important; background-color: rgba(0, 0, 0, 0) !important; background-image: linear-gradient(rgb(0, 0, 0), rgb(255, 255, 255)) !important; background-position: 0% 0% !important; background-size: auto !important; background-repeat: repeat !important; background-origin: padding-box !important; background-clip: border-box !important; background-attachment: scroll !important',
    )
  })

  test('the mode a color-scheme puts an element in, and the frame its page', () => {
    expect([schemeOf('normal', true), schemeOf('light', true), schemeOf('only light', true)]).toEqual(['light', 'light', 'light'])
    expect([schemeOf('dark', false), schemeOf('only dark', false)]).toEqual(['dark', 'dark'])
    expect([schemeOf('light dark', false), schemeOf('light dark', true), schemeOf('dark light', false)]).toEqual(['light', 'dark', 'light'])
  })

  test('a value in an attribute, as XML holds it in double quotes', () => {
    expect(xmlAttribute(`background-image: url("data:image/svg+xml;utf8,<svg width='2'>&amp;</svg>")`)).toBe(
      `background-image: url(&quot;data:image/svg+xml;utf8,&lt;svg width='2'>&amp;amp;&lt;/svg>&quot;)`,
    )
  })
})

describe('what an image has nothing of: the top layer', () => {
  test(':popover-open and :modal in the CSS as the attributes the copy has in their place', () => {
    expect(imageCss('.menu:popover-open { display: grid } dialog:modal::backdrop, .card:has(:popover-open) { color: red }')).toBe(
      '.menu[data-melzin-popover-open] { display: grid } dialog[data-melzin-modal]::backdrop, .card:has([data-melzin-popover-open]) { color: red }',
    )
  })

  test('a box open in the top layer: fixed where the frame shows it, as it was shown, over all', () => {
    const box = { x: 24.5, y: 100, width: 168, height: 40 }
    expect(Object.fromEntries(onTopStyle({ box, width: '152px', height: '24px', display: 'flex', overflowX: 'auto', overflowY: 'auto', visibility: 'visible' }))).toEqual({
      display: 'flex',
      position: 'fixed',
      inset: 'auto',
      left: '24.5px',
      top: '100px',
      width: '152px',
      height: '24px',
      'max-width': 'none',
      'max-height': 'none',
      margin: '0',
      'position-area': 'none',
      'position-try-fallbacks': 'none',
      'overflow-x': 'auto',
      'overflow-y': 'auto',
      visibility: 'visible',
      'z-index': '2147483647',
    })
    // One placed against an anchor outside the top layer keeps its place, and its position
    expect(Object.fromEntries(anchoredStyle(box, '168px', '40px'))).toEqual({
      inset: 'auto',
      left: '24.5px',
      top: '100px',
      width: '168px',
      height: '40px',
      'max-width': 'none',
      'max-height': 'none',
      margin: '0',
      'position-area': 'none',
      'position-try-fallbacks': 'none',
    })
  })

  test('a backdrop that draws something, reset first; none for one that draws nothing', () => {
    const backdrop = { backgroundColor: 'rgba(0, 0, 0, 0.1)', backgroundImage: 'none', backgroundPosition: '0% 0%', backgroundSize: 'auto', backgroundRepeat: 'repeat', opacity: '1', filter: 'none', mixBlendMode: 'normal' }
    expect(backdropStyle(backdrop)?.slice(0, 6)).toEqual([
      ['all', 'initial'],
      ['display', 'block'],
      ['position', 'fixed'],
      ['inset', '0'],
      ['z-index', '2147483647'],
      ['background-color', 'rgba(0, 0, 0, 0.1)'],
    ])
    expect(backdropStyle({ ...backdrop, backgroundColor: 'rgba(0, 0, 0, 0)' })).toBeNull()
    expect(backdropStyle({ ...backdrop, backgroundColor: 'rgba(0, 0, 0, 0)', backgroundImage: 'linear-gradient(red, blue)' })).not.toBeNull()
    expect(backdropStyle({ ...backdrop, opacity: '0' })).toBeNull()
  })
})

describe('animations, which an image would start again from their start', () => {
  test('the properties keyframes animate, by their names in CSS', () => {
    expect(['backgroundColor', 'cssFloat', 'cssOffset', '--angle', 'webkitTextStrokeColor', 'opacity'].map(cssProperty)).toEqual([
      'background-color',
      'float',
      'offset',
      '--angle',
      '-webkit-text-stroke-color',
      'opacity',
    ])
    const keyframes = [
      { offset: 0, computedOffset: 0, easing: 'ease', composite: 'auto', transform: 'none', backgroundColor: 'red' },
      { offset: 1, computedOffset: 1, easing: 'linear', composite: 'replace', transform: 'rotate(1turn)', '--angle': '1turn' },
    ]
    expect(animatedProperties(keyframes)).toEqual(['transform', 'background-color', '--angle'])
    expect(animatedProperties([])).toEqual([])
  })

  test('what an animation makes of a pseudo-element, held by a rule for its element', () => {
    expect(heldRule(3, '::after', [['transform', 'matrix(1, 0, 0, 1, 100, 0)'], ['opacity', '0.5']])).toBe(
      '[data-melzin-held="3"]::after { transform: matrix(1, 0, 0, 1, 100, 0) !important; opacity: 0.5 !important }',
    )
    expect(heldRule(3, '::after', [])).toBeNull()
    expect(heldRule(3, '::view-transition', [['opacity', '0.5']])).toBeNull()
  })
})

describe('a scrolled box, which an image can only start where it snaps', () => {
  test('it snaps to a box in it, whose margin for snapping is where the frame has it scrolled to', () => {
    // Scrolled 130 px down, with the box it snaps to 8 px down, past the padding: it snaps 122 px above that box
    expect(scrollStyles({ top: 130, left: 0, target: { x: 8, y: 8 } })).toEqual({
      scroller: [
        ['scroll-snap-type', 'both mandatory'],
        ['scroll-padding', '0'],
      ],
      target: [
        ['scroll-snap-align', 'start start'],
        ['scroll-margin-top', '-122px'],
        ['scroll-margin-left', '8px'],
      ],
    })
    expect(scrollStyles({ top: 0, left: 260.5, target: { x: 390, y: 0 } }).target).toEqual([
      ['scroll-snap-align', 'start start'],
      ['scroll-margin-top', '0px'],
      ['scroll-margin-left', '129.5px'],
    ])
  })
})

describe("a rule a browser can't write back whole, which the copy takes from its stylesheet's text", () => {
  test('lost declarations: a property written with no value, important or not, and not an empty custom property', () => {
    expect(lostDeclarations('.a { border-top-color: ; border-left: 4px solid var(--x); }')).toBe(true)
    expect(lostDeclarations('right: ; top: 0px;')).toBe(true)
    expect(lostDeclarations('@media (width > 1px) {\n  .f { -webkit-margin-end: ; margin-top: 0px; }\n}')).toBe(true)
    expect(lostDeclarations('.a { border-top-color:  !important; border-left: 4px solid var(--x) !important; }')).toBe(true)
    expect(lostDeclarations('.a { border: 1px solid var(--x); border-radius: 4px; }')).toBe(false)
    expect(lostDeclarations('.e { --x: ; margin: 0px; }')).toBe(false)
    expect(lostDeclarations('.e { --x:  !important; }')).toBe(false)
    expect(lostDeclarations('.f { content: "a:b"; }')).toBe(false)
  })

  test("an element's own style that lost declarations, with the value the frame shows for each", () => {
    const shown: Record<string, string> = { 'border-top-color': 'rgb(18, 183, 106)', 'border-top-width': '6px' }
    expect(filledStyle('border-top-color: ; border-top-width: ; border-image-source: ; border-left: 16px solid rgb(217, 45, 32);', (property) => shown[property] ?? '')).toBe(
      'border-top-color: rgb(18, 183, 106); border-top-width: 6px; border-left: 16px solid rgb(217, 45, 32);',
    )
    expect(filledStyle('color: red; border-top-color:  !important;', (property) => shown[property] ?? '')).toBe('color: red; border-top-color: rgb(18, 183, 106) !important;')
    expect(filledStyle('--x: ; color: red;', () => 'blue')).toBe('--x: ; color: red;')
  })

  test("a stylesheet's style rules, in its order, with the at-rules that hold them, and comments as spaces", () => {
    const css = `@charset "utf-8"; @import url(theme.css);
      <!-- /* .old { color: red } */ .a, .b > .c { border: 1px solid var(--x); border-left: 0 }
      @media (min-width: 600px) { @supports (display: grid) { .d { background: url(data:image/svg+xml;utf8,<svg><style>a{}</style></svg>) } } }
      @font-face { font-family: X; src: url(x.woff2) }
      @keyframes spin { to { rotate: 1turn } }
      .e { content: "}{"; --y: ';'; background: url(img/*/x.png) }
      .f { color: red; &:hover { color: blue } }
      .g::before { margin: 0/* top */auto } -->`
    expect(sourceRules(css)).toEqual([
      { within: [], selector: '.a, .b > .c', declarations: 'border: 1px solid var(--x); border-left: 0' },
      { within: ['@media (min-width: 600px)', '@supports (display: grid)'], selector: '.d', declarations: 'background: url(data:image/svg+xml;utf8,<svg><style>a{}</style></svg>)' },
      { within: [], selector: '.e', declarations: `content: "}{"; --y: ';'; background: url(img/*/x.png)` },
      { within: [], selector: '.g::before', declarations: 'margin: 0 auto' },
    ])
    // Not ended: what there is
    expect(sourceRules('.a { color: red; ')).toEqual([{ within: [], selector: '.a', declarations: 'color: red;' }])
  })

  test('the key a rule is found by: the same for its text and for how a browser writes it back, and not for another at-rule', () => {
    expect(ruleKey(['@media (min-width:600px)'], 'a>b:before,[type=text]')).toBe(ruleKey(['@media (min-width: 600px)'], 'a > b::before, [type="text"]'))
    expect(ruleKey(['@MEDIA print'], 'DIV.Box')).toBe(ruleKey(['@media print'], 'div.box'))
    expect(ruleKey(['@media all and (min-width: 1px)'], '.a')).toBe(ruleKey(['@media (min-width: 1px)'], '.a'))
    expect(ruleKey(['@media (min-width:.5em)'], 'li:nth-child(odd), li:nth-child(EVEN)')).toBe(ruleKey(['@media (min-width: 0.5em)'], 'li:nth-child(2n+1), li:nth-child(2n)'))
    expect(ruleKey([], '.w-1\\.5')).toBe(ruleKey([], '.w-1\\.5'))
    // A frame's mode as the canvas's probe writes it in the page
    expect(ruleKey(['@media (prefers-color-scheme: dark)'], '.a')).toBe(ruleKey(['@media (width >= 0px)'], '.a'))
    expect(ruleKey(['@media screen and (prefers-color-scheme:light)'], '.a')).toBe(ruleKey(['@media screen and (width < 0px)'], '.a'))
    // And a page's own focus, as it writes the focus's pseudo-classes in its stylesheets
    expect(ruleKey([], '.menu:not(:focus-within) a:focus, a:focus-visible')).toBe(ruleKey([], focusSelector('.menu:not(:focus-within) a:focus, a:focus-visible')))
    expect(ruleKey([], '.a:focus')).not.toBe(ruleKey([], '.a[data-melzin-focus~="focus"]'))
    expect(ruleKey([], '.w-1\\.5')).not.toBe(ruleKey([], '.w-10\\.5'))
    expect(ruleKey(['@media all and (min-width: 1px)'], '.a')).not.toBe(ruleKey(['@media all'], '.a'))
    expect(ruleKey([], '.a')).not.toBe(ruleKey(['@media print'], '.a'))
  })

  test('which rule of the text a rule is: sure only when there are as many with its key, written back the same, in each', () => {
    const rules = sourceRules('.bar { width: 1px } .bar { border: 1px solid var(--red) } .bar { border: 1px solid var(--blue) } @media print { .bar { color: red } }')
    expect([...rulesByKey(rules)]).toEqual([
      ['.bar', [0, 1, 2]],
      ['@mediaprint|.bar', [3]],
    ])
    // The second of two the browser has, as the text has two: the second of them
    expect(sameRule(1, 2, [1, 2])).toBe(2)
    expect(sameRule(0, 2, [1, 2])).toBe(1)
    // A script deleted one, or added one: which is which can't be told
    expect(sameRule(0, 1, [1, 2])).toBeNull()
    expect(sameRule(1, 3, [1, 2])).toBeNull()
    expect(sameRule(0, 1, [])).toBeNull()
    expect(sameRule(-1, 2, [1, 2])).toBeNull()
  })
})

describe("an image whose file the copy can't read", () => {
  test('nothing, at the size the frame has it, for a file the frame shows; an empty file, for a missing one, which the frame shows broken', () => {
    const shown = unreadImage(200, 100)
    expect(shown.startsWith('data:image/svg+xml,')).toBe(true)
    expect(decodeURIComponent(shown.slice(shown.indexOf(',') + 1))).toBe('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"/>')
    expect(unreadImage(0, 0)).toBe('data:,')
  })
})

type Drawing = { drawDesign: typeof drawDesign }
interface Compared {
  /** Why it didn't draw. */
  error?: string
  /** The share of its pixels that differ from the screenshot's by more than antialiasing does. */
  differs?: number
  /** The share of its pixels of the colour asked for (`count`). */
  counted?: number
}

describe.skipIf(BROWSER_PATH === undefined)('an image of a page, beside a screenshot of its frame', () => {
  const ORIGIN = 'http://melzin.test'
  const CDN = 'http://cdn.melzin.test'
  const OTHER = 'http://other.melzin.test'
  const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml' }
  const files = new Map<string, string>()
  let browser: Browser
  let page: Page
  let pages = 0

  beforeAll(async () => {
    // The drawing code for the page, which offers it as window.drawing
    const dir = await mkdtemp(join(tmpdir(), 'melzin-drawing-'))
    let script: string
    try {
      const entry = join(dir, 'entry.ts')
      await writeFile(entry, `import { drawDesign } from ${JSON.stringify(PICTURE)}\nObject.assign(window, { drawing: { drawDesign } })\n`)
      const built = await Bun.build({ entrypoints: [entry], target: 'browser', format: 'iife' })
      if (!built.success) throw new AggregateError(built.logs, 'the drawing code did not build')
      script = await built.outputs[0]!.text()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
    // With its scrollbars, as the image draws them. And with its text in grey, as an image draws it: on
    // a system that asks for subpixel text, as Ubuntu does in CI, the frame's text would have coloured
    // edges, which an image never has, and a page with a lot of text would differ by more than 1%
    browser = await launchBrowser({ ignoreDefaultArgs: ['--hide-scrollbars'], args: ['--disable-lcd-text'] })
    page = await browser.newPage({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 })
    await page.route(`${ORIGIN}/**`, (route) => {
      const path = new URL(route.request().url()).pathname
      const body = path === '/' ? '<!DOCTYPE html><html><body style="margin: 0"></body></html>' : files.get(path)
      return body === undefined ? route.fulfill({ status: 404 }) : route.fulfill({ status: 200, contentType: TYPES[extname(path)] ?? 'text/plain', body })
    })
    // Another site, a CDN's, which lets any page read its files
    await page.route(`${CDN}/**`, (route) => {
      const body = files.get(`${CDN}${new URL(route.request().url()).pathname}`)
      const headers = { 'Access-Control-Allow-Origin': '*' }
      return body === undefined ? route.fulfill({ status: 404, headers }) : route.fulfill({ status: 200, contentType: TYPES[extname(route.request().url())] ?? 'text/plain', body, headers })
    })
    // And one that doesn't, whose files a page can show but not read: it lets another site read them
    // (with none, Playwright would let any)
    await page.route(`${OTHER}/**`, (route) => {
      const body = files.get(`${OTHER}${new URL(route.request().url()).pathname}`)
      const headers = { 'Access-Control-Allow-Origin': 'http://elsewhere.melzin.test' }
      return body === undefined ? route.fulfill({ status: 404, headers }) : route.fulfill({ status: 200, contentType: TYPES[extname(route.request().url())] ?? 'text/plain', body, headers })
    })
    await page.goto(`${ORIGIN}/`)
    await page.addScriptTag({ content: script })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
  }, HOOK_TIMEOUT)

  /**
   * Shows `html` in a frame `width` × `from` px, as the canvas does, makes it `height` px tall if that's
   * another height, then shoots the frame and draws it: why it didn't draw, or how much of it differs
   * from the screenshot. A frame in a `scheme` prefers that mode, as the canvas's rows of themes do:
   * Firefox's page does, and Chromium's when the system is in it too (`system`, the scheme by default)
   * or when the page has the canvas's probe (`probe`), which gives the page a focus of its own in a frame
   * that says so, as the canvas's do (`own`). `then` runs in the frame after the shot and before the
   * drawing, to see that the drawing leaves out what it changes; `count`, a colour, how much of the
   * drawing is of it.
   */
  async function compare(
    html: string,
    {
      width = 320,
      height = 240,
      from = height,
      scheme = null,
      system = scheme ?? 'light',
      probe = false,
      own = false,
      then = null,
      count = null,
    }: {
      width?: number
      height?: number
      from?: number
      scheme?: 'light' | 'dark' | null
      system?: 'light' | 'dark'
      probe?: boolean
      own?: boolean
      then?: string | null
      count?: [number, number, number] | null
    } = {},
  ): Promise<Compared> {
    const path = `/page-${++pages}.html`
    files.set(path, probe ? withProbe(html) : html)
    await page.emulateMedia({ colorScheme: system })
    await page.evaluate(
      async ([path, width, height, from, scheme, own]) => {
        const iframe = document.createElement('iframe')
        iframe.style.cssText = `position: absolute; left: 0; top: 0; width: ${width}px; height: ${from}px; border: 0`
        if (scheme !== null) iframe.style.colorScheme = scheme
        if (own) iframe.dataset.focus = 'own'
        iframe.src = path
        await new Promise((resolve) => {
          iframe.onload = resolve
          document.body.replaceChildren(iframe)
        })
        await iframe.contentDocument!.fonts.ready
        // What it does as it loads, and its first frames
        const frames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        await frames()
        // A frame made taller once its page has opened what it shows, as the canvas fits a story's
        if (from !== height) {
          iframe.style.height = `${height}px`
          await frames()
        }
      },
      [path, width, height, from, scheme, own] as const,
    )
    const shot = (await page.screenshot({ clip: { x: 0, y: 0, width, height } })).toString('base64')
    return page.evaluate(
      async ([shot, width, height, then, count]) => {
        const iframe = document.querySelector('iframe')!
        if (then !== null) (iframe.contentWindow as unknown as { eval: (code: string) => unknown }).eval(then)
        let drawn: HTMLCanvasElement
        try {
          drawn = await (window as unknown as { drawing: Drawing }).drawing.drawDesign(iframe, { width, height, scale: 1 })
        } catch (error) {
          return { error: error instanceof Error ? error.message : String(error) }
        }
        const frame = document.createElement('canvas')
        frame.width = width
        frame.height = height
        frame.getContext('2d')!.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob()), 0, 0)
        const a = frame.getContext('2d')!.getImageData(0, 0, width, height).data
        const b = drawn.getContext('2d')!.getImageData(0, 0, width, height).data
        let differ = 0
        let counted = 0
        for (let at = 0; at < a.length; at += 4) {
          if (Math.max(Math.abs(a[at]! - b[at]!), Math.abs(a[at + 1]! - b[at + 1]!), Math.abs(a[at + 2]! - b[at + 2]!)) > 32) differ++
          if (count !== null && Math.max(Math.abs(count[0] - b[at]!), Math.abs(count[1] - b[at + 1]!), Math.abs(count[2] - b[at + 2]!)) <= 32) counted++
        }
        return { differs: differ / (width * height), counted: counted / (width * height) }
      },
      [shot, width, height, then, count] as const,
    )
  }

  /** That it drew, and the image looks like the frame: at most 1% of it differs. */
  function expectLike({ error, differs }: Compared): void {
    expect(error).toBeUndefined()
    expect(differs!).toBeLessThan(0.01)
  }

  /** A page of `body`, with `css`. */
  const html = (body: string, css = '') => `<!DOCTYPE html>\n<html>\n<head>\n<style>\n${css}\n</style>\n</head>\n<body>\n${body}\n</body>\n</html>\n`
  const BOXES = 'body { margin: 0 } .box { width: 120px; height: 60px; margin: 10px; background: #2f6fde } .box.on { background: #d92d20 }'

  test("markup XML can't hold: attributes that bind events, comments with --, a prefix, odd characters", async () => {
    const page = html(
      `<!-- the boxes -- one red -->
      <div class="box" @click="go()" x-on:click="go()" :class="{ on: true }" (click)="go()" [hidden]="false" #ref></div>
      <!--ends with a dash--->
      <p class="box on">Word<o:p class="box"></o:p></p>
      <template><!-- a -- b --><p @click="go()"></p></template>
      <div class="box odd" id="odd"></div>
      <input class="odd" id="field">
      <script>
        document.getElementById('odd').setAttribute('title', 'a\\u0001b')
        document.getElementById('odd').append('\\u000B \\uD83D')
        document.getElementById('field').value = 'a\\u0001'
      </script>`,
      // The frame shows a control character as a box with its name in it, the image as U+FFFD
      `${BOXES} .odd { color: transparent }`,
    )
    expectLike(await compare(page, { height: 320 }))
  })

  test("the page's root: its rules for :root, rem as a share of its font size, and rules for svg that aren't the image's", async () => {
    const page = html(
      `<div class="box"></div>
      <div class="em"></div>
      <pre class="code">mmmmmmmmmmmmmmmmmmmm\nmmmmmmmmmmmmmmmmmmmm</pre>
      <svg width="40" height="40"><circle cx="20" cy="20" r="20" fill="currentColor"></circle></svg>
      <p>Pizza or tacos?</p>`,
      `:root { --accent: #2f6fde }
      :root[data-theme="dark"] { --accent: #d92d20 }
      html { font-size: 62.5% }
      body { margin: 0; font-family: sans-serif }
      .box { width: 12rem; height: 6rem; margin: 1rem; background: var(--accent) }
      .em { width: 12em; height: 2em; margin: 1em; background: #2f6fde }
      .code { display: inline-block; margin: 0; background: #12b76a }
      p { font-size: 2rem }
      svg { color: #12b76a; opacity: 0.5 }`,
    ).replace('<html>', '<html data-theme="dark">')
    expectLike(await compare(page, { height: 400 }))
    // Its font size as the browser's: monospace text at its own size, 13 px, not 16
    expectLike(await compare(page.replace('html { font-size: 62.5% }', ''), { height: 400 }))
  })

  test("another site's stylesheet, which the page can use but not read: its rules for :root too", async () => {
    files.set(`${CDN}/theme.css`, ':root[data-theme="dark"] .box { background: #d92d20 }')
    const page = html('<div class="box"></div>', BOXES)
      .replace('<html>', '<html data-theme="dark">')
      .replace('</head>', `<link rel="stylesheet" href="${CDN}/theme.css">\n</head>`)
    expectLike(await compare(page))
  })

  test("the page's background, all over the image, as the frame paints it: black, see-through, a gradient, an image", async () => {
    // Black was taken for transparent, with white behind the page, and the body's margins white
    expectLike(await compare(html('<p>Black</p>', 'body { background: #000; color: #fff }'), { height: 300 }))
    expectLike(await compare(html('<p>Black</p>', 'html { background: rgb(0 0 0) } body { color: #fff }'), { height: 300 }))
    // See-through, over the frame's white: painted twice, it was darker
    expectLike(await compare(html('<p>Gray</p>', 'html { background: rgba(11, 13, 19, 0.8) } body { color: #fff }'), { height: 300 }))
    expectLike(await compare(html('<p>Gray</p>', 'body { background: rgb(11 13 19 / 50%) }'), { height: 300 }))
    // Images, a file's and one written in the CSS, placed against the page
    files.set('/dot.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="10" height="10" fill="#d92d20"/></svg>`)
    const dots = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16'><circle cx='8' cy='8' r='4' fill='%232f6fde'/></svg>")`
    expectLike(await compare(html('<p>Dots</p>', `html { height: 100% } body { background: ${dots}, url(dot.svg) 4px 4px, linear-gradient(#ffffff, #12b76a) }`), { height: 300 }))
  })

  test("a dark page with no background of its own, in a light frame: the browser's dark behind it, and its controls dark", async () => {
    // Its text in the browser's colour for dark, which the page's root has, big enough to count
    const page = html('<p>Dark</p><button>Vote</button>', 'p { margin: 0; font: 64px sans-serif } button { width: 200px; height: 60px }')
    expectLike(await compare(page.replace('<head>', '<head>\n<meta name="color-scheme" content="dark">')))
    expectLike(await compare(page.replace('button {', ':root { color-scheme: dark } button {')))
    expectLike(await compare(page.replace('button {', ':root { color-scheme: light dark } button {')))
  })

  test("what's open in the top layer, over the page where the frame shows it: a popover placed against its button, with the page's rules for it open", async () => {
    const page = html(
      `<div class="holder">
        <button class="swatch" popovertarget="picker">Color</button>
        <div id="picker" class="picker" popover></div>
      </div>
      <div class="bar"></div>
      <script>document.getElementById('picker').showPopover()</script>`,
      `body { margin: 0; font: 16px sans-serif }
      .swatch { anchor-name: --swatch; margin: 24px; width: 96px; height: 32px }
      .picker { position-anchor: --swatch; position-area: bottom span-right; inset: auto; margin: 4px 0 0; border: 0; padding: 8px; width: 160px; height: 40px; background: #12b76a }
      .picker:popover-open { outline: 4px solid #d92d20 }
      .holder:has(:popover-open) .swatch { background: #d92d20 }
      /* The page's own box fixed over the rest, which the top layer is over */
      .bar { position: fixed; left: 0; right: 0; top: 64px; height: 40px; background: #2f6fde; z-index: 2147483647 }`,
    )
    expectLike(await compare(page))
  })

  test('a modal dialog, with its backdrop, over all and not faded or moved by the boxes it is in; and one with the browser\'s own backdrop', async () => {
    const page = html(
      `<p>Behind</p>
      <div class="faded"><dialog id="confirm"><p>Delete this poll?</p></dialog></div>
      <script>
        document.getElementById('confirm').showModal()
        document.activeElement.blur()
      </script>`,
      `body { margin: 0; font: 16px sans-serif }
      .faded { opacity: 0.5; transform: translateX(40px); position: relative; z-index: 1 }
      dialog { width: 200px; height: 100px; border: 0; padding: 16px; background: #d92d20; color: white }
      dialog:modal { background: #2f6fde }
      dialog::backdrop { background: rgb(0 0 0 / 0.5) }`,
    )
    expectLike(await compare(page))
    expectLike(await compare(page.replace('dialog::backdrop { background: rgb(0 0 0 / 0.5) }', '')))
  })

  test('two popovers open at once, the later over the earlier, as they opened', async () => {
    const page = html(
      `<div id="first" popover="manual"></div>
      <div id="second" popover="manual"></div>
      <script>
        document.getElementById('first').showPopover()
        document.getElementById('second').showPopover()
      </script>`,
      `body { margin: 0 }
      [popover] { inset: auto; margin: 0; border: 0; padding: 0; width: 120px; height: 80px }
      #first { left: 40px; top: 40px; background: #d92d20 }
      #second { left: 100px; top: 80px; background: #2f6fde }`,
    )
    expectLike(await compare(page))
  })

  test('a box fixed to the window, at its bottom, where the frame has it; and a popover centred with a transform', async () => {
    const page = html('<p>Saved?</p><div class="toast" role="status"></div>', 'body { margin: 0 } .toast { position: fixed; left: 16px; right: 16px; bottom: 16px; height: 48px; background: #333 }')
    expectLike(await compare(page))
    const centred = html(
      `<p>Behind</p><div id="note" popover></div><script>document.getElementById('note').showPopover()</script>`,
      'body { margin: 0 } #note { inset: auto; top: 50%; left: 50%; margin: 0; border: 0; width: 160px; height: 80px; transform: translate(-50%, -50%) rotate(10deg); background: #2f6fde }',
    )
    expectLike(await compare(centred))
  })

  test("a popover, and a box placed against an anchor, that took their fallback above in a short window: where the frame keeps them once it's taller", async () => {
    const page = html(
      `<div class="space"></div>
      <button class="swatch" popovertarget="picker">Color</button>
      <div id="picker" class="picker" popover></div>
      <div class="note"></div>
      <script>document.getElementById('picker').showPopover()</script>`,
      `body { margin: 0 }
      .space { height: 140px }
      .swatch { anchor-name: --swatch; margin: 0 24px; width: 96px; height: 32px }
      .picker, .note { position-anchor: --swatch; position-area: bottom span-right; position-try-fallbacks: flip-block; inset: auto; margin: 4px 0; border: 0; width: 120px; height: 40px; background: #12b76a }
      .note { position: absolute; position-area: bottom span-left; background: #d92d20 }`,
    )
    expectLike(await compare(page, { from: 200, height: 400 }))
  })

  test('animations and transitions as the frame shows them, not from their start', async () => {
    const frames = `@keyframes grow { from { width: 0 } }
      @keyframes spin { to { transform: rotate(1turn) } }
      @keyframes slide { to { transform: translateX(160px) } }`
    // An intro that ended, without filling: in the frame it ended long ago
    expectLike(await compare(html('<div class="box"></div><script>for (const animation of document.getAnimations()) animation.finish()</script>', `${BOXES} ${frames} .box { animation: grow 60s }`)))
    // A spinner a quarter of the way round, and an ::after half way along
    const spinner = html(
      `<div class="bar"></div><div class="badge"></div>
      <script>
        for (const animation of document.getAnimations()) {
          animation.pause()
          animation.currentTime = animation.animationName === 'spin' ? 15000 : 30000
        }
      </script>`,
      `${frames} body { margin: 0 }
      .bar { margin: 80px 40px; width: 160px; height: 40px; background: #2f6fde; animation: spin 60s linear infinite }
      .badge::after { content: ''; display: block; width: 40px; height: 40px; background: #d92d20; animation: slide 60s linear }`,
    )
    expectLike(await compare(spinner))
    // A script's intro, which fills forwards: there's nothing of it in the page's CSS
    expectLike(
      await compare(
        html('<div class="box" id="reveal"></div><script>document.getElementById("reveal").animate({ opacity: [0, 1] }, { duration: 60000, fill: "forwards" }).finish()</script>', `${BOXES} #reveal { opacity: 0 }`),
      ),
    )
    // A transition half way, and an intro from @starting-style that ended
    const transition = html(
      `<div class="box" id="fading"></div><div class="box" id="entering"></div>
      <script>
        const fading = document.getElementById('fading')
        fading.getBoundingClientRect()
        fading.classList.add('on')
        for (const animation of fading.getAnimations()) {
          animation.pause()
          animation.currentTime = 30000
        }
        for (const animation of document.getElementById('entering').getAnimations()) animation.finish()
      </script>`,
      `${BOXES} #fading { transition: background-color 60s linear }
      #entering { transition: opacity 60s }
      @starting-style { #entering { opacity: 0 } }`,
    )
    expectLike(await compare(transition))
  })

  test('boxes scrolled where the frame has them: by a script, to their end, and where they snap', async () => {
    const lines = Array.from({ length: 12 }, (_, n) => `<div class="line">${n}</div>`).join('')
    const page = html(
      `<div class="list" id="list"><div class="head"></div>${lines}</div>
      <div class="log" id="log"><div>${lines}</div></div>
      <script>
        document.getElementById('list').scrollTop = 130
        const log = document.getElementById('log')
        log.scrollTop = log.scrollHeight
      </script>`,
      `body { margin: 0; display: flex; gap: 10px; align-items: start; font: 12px sans-serif }
      .list, .log { width: 120px; height: 150px; overflow: auto; margin: 10px; border: 2px solid #333 }
      .list { padding: 8px; scroll-padding-top: 30px }
      .head { position: sticky; top: 0; height: 24px; background: #12b76a }
      .line { height: 30px; background: #2f6fde }
      .line:nth-child(odd) { background: #d92d20 }`,
    )
    expectLike(await compare(page))
    const cards = Array.from({ length: 6 }, (_, n) => `<div class="card">${n}</div>`).join('')
    const rows = html(
      `<div class="row" id="snapping">${cards}</div>
      <div class="row" id="hidden">${cards}</div>
      <script>
        document.getElementById('snapping').scrollLeft = 250
        document.getElementById('hidden').scrollLeft = 100
      </script>`,
      `body { margin: 0; font: 12px sans-serif }
      .row { display: flex; gap: 10px; width: 300px; margin: 10px; overflow-x: auto }
      #snapping { scroll-snap-type: x mandatory }
      #hidden { overflow: hidden }
      .card { flex: none; width: 120px; height: 60px; background: #2f6fde; scroll-snap-align: start }
      .card:nth-child(odd) { background: #d92d20 }`,
    )
    expectLike(await compare(rows))
  })

  test("a shorthand with var() and a longhand of it after it, which a browser can't write back whole: in a <style>, a stylesheet and the one it imports, the rules for dark, and an element's own style", async () => {
    files.set('/lost.css', '@import url(lost-more.css);\n.panel { background: var(--blue); background-clip: content-box; padding: 6px }\n')
    files.set('/lost-more.css', '.wide { margin: 0 var(--gap); margin-top: 4px }\n')
    const page = html(
      `<p class="alert">Payment failed</p>
      <div class="row"><span class="tag">New</span><span class="bar"></span></div>
      <div class="panel wide">Panel</div>
      <div class="spin" style="border: 10px solid var(--ring); border-top-color: var(--red)"></div>
      <div class="row"><div class="card"></div><canvas width="40" height="20" style="border: 6px solid var(--blue); border-left-width: 20px"></canvas></div>
      <script>document.styleSheets[0].insertRule('.card { border: 10px solid var(--blue); border-left-width: 0; background: #12b76a }', 0)</script>`,
      `:root { --line: #8a1c12; --red: #d92d20; --blue: #2f6fde; --ring: #98a2b3; --gap: 40px }
      body { margin: 0; font: 14px sans-serif }
      .alert { margin: 8px; padding: 8px; border: 2px solid var(--line); border-left: 16px solid var(--red); background: #fdecea }
      .row { display: flex; gap: 12px; margin: 8px }
      @media (min-width: 1px) {
        .tag { padding: 8px 12px; background: var(--blue); background-clip: padding-box; color: white }
      }
      .bar { width: 100px; height: 20px }
      .bar { border: 10px solid var(--blue); border-right-width: 0 }
      .bar { border: 10px solid var(--red); border-right-width: 0 }
      .spin { width: 40px; height: 40px; margin: 8px; border-radius: 50%; animation: turn 1s linear -0.125s infinite paused }
      @keyframes turn { to { rotate: 1turn } }
      .card { width: 80px; height: 20px; border: 10px solid var(--red); border-left-width: 0 }`,
    ).replace('</head>', '<link rel="stylesheet" href="/lost.css">\n</head>')
    // (and the rule the script adds, which the <style>'s text doesn't have, keeps what the browser wrote)
    expectLike(await compare(page, { height: 320 }))
    // In a frame that prefers dark, the copy keeps the rules for dark, out of their @media
    const dark = html(
      '<div class="night"></div>',
      `body { margin: 0 } :root { --blue: #2f6fde }
      .night { width: 100px; height: 40px; margin: 10px }
      @media (prefers-color-scheme: dark) { .night { border: 10px solid var(--blue); border-left-width: 40px } }`,
    )
    expectLike(await compare(dark, { scheme: 'dark' }))
  })

  test("more rules a browser can't write back whole: important, by odd children, in a media query with .5em, with a form feed or a control character, and in a stylesheet the page can't read", async () => {
    files.set(`${CDN}/fed.css`, `:root { --line: #2f6fde }\n.cdn { height: 10px; margin: 8px;\fborder: 6px solid var(--line); border-left-width: 30px }\n`)
    const page = html(
      `<p class="loud">Loud</p>
      <ul class="list"><li>One</li><li>Two</li></ul>
      <div class="wide"></div>
      <div class="fed"></div>
      <p class="odd">Odd</p>
      <div class="cdn"></div>
      <div style="height: 10px; margin: 8px;\fbackground: #12b76a"></div>`,
      `:root { --red: #d92d20; --blue: #2f6fde }
      body { margin: 0; font: 14px sans-serif }
      .loud { margin: 8px; border: 4px solid var(--red) !important; border-left-width: 20px !important }
      .list { margin: 8px; padding: 0; list-style: none }
      li:nth-child(odd) { border: 3px solid var(--blue); border-left-width: 12px }
      @media (min-width:.5em) { .wide { height: 10px; margin: 8px; border: 4px solid var(--red); border-left-width: 30px } }
      .fed { height: 10px; margin: 8px;\fborder: 4px solid var(--blue); border-left-width: 30px }
      .odd::after { content: "a\x01b"; color: transparent; border: 2px solid var(--red); border-left-width: 10px }`,
    ).replace('</head>', `<link rel="stylesheet" href="${CDN}/fed.css">\n</head>`)
    expectLike(await compare(page, { height: 300 }))
  })

  test("rules a browser can't write back whole, in a stylesheet a script changed, and in an element's own style a script set, as Svelte does", async () => {
    const bars = `:root { --red: #d92d20; --blue: #2f6fde }
      body { margin: 0 }
      .bar { width: 200px; height: 30px; margin: 10px }
      .bar { border: 10px solid var(--red); border-left-width: 0 }
      .bar { border: 10px solid var(--blue); border-left-width: 0 }`
    // A script deleted the red one, which the blue one can't be told from in the stylesheet's text: as
    // the browser wrote it back, with no border, and not the red one's
    const deleted = await compare(html('<div class="bar"></div><script>document.styleSheets[0].deleteRule(2)</script>', bars), { count: [217, 45, 32] })
    expect(deleted.error).toBeUndefined()
    expect(deleted.counted).toBe(0)
    // A rule with rules nested in it, which stays as the browser wrote it, written back as the other
    expectLike(await compare(html('<div class="bar"></div>', bars.replace('.bar { border: 10px solid var(--red); border-left-width: 0 }', '.bar { border: 10px solid var(--red); border-left-width: 0; &:hover { color: red } }'))))
    // The same rule in an at-rule the browser drops and the text keeps, which is another rule
    expectLike(await compare(html('<div class="bar"></div>', bars.replace('.bar { border: 10px solid var(--red)', '@supports foo { .bar { border: 10px solid var(--red); border-left-width: 0 } }\n.bar { border: 10px solid var(--red)'))))
    // An element's own style, which a script set whole (Svelte) or a property of
    const own = html(
      `<div class="card" id="whole">Whole</div><div class="card" id="one" style="border: 6px solid var(--line)">One</div>
      <script>
        document.getElementById('whole').style.cssText = 'border: 6px solid var(--line); border-left: 16px solid #d92d20'
        document.getElementById('one').style.borderLeftColor = '#d92d20'
      </script>`,
      ':root { --line: #12b76a } body { margin: 0; font: 16px sans-serif } .card { width: 200px; height: 40px; margin: 10px }',
    )
    expectLike(await compare(own))
  })

  test("images the drawing can't read: a missing file, broken as in the frame, and another site's, in the place the frame gives it", async () => {
    files.set(`${OTHER}/wide.svg`, '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#2f6fde"/></svg>')
    const page = html(
      `<div class="box"><img src="/missing.png" alt="The logo, in orange"></div>
      <p>Below the logo</p>
      <div class="box"><img class="hidden" src="${OTHER}/wide.svg" alt=""></div>
      <p>Below the picture</p>`,
      `body { margin: 0; font: 14px sans-serif }
      .box { width: 300px; background: #111; color: #eee }
      .box img { display: block; width: 100%; height: auto }
      .hidden { visibility: hidden }
      p { margin: 4px 0; background: #fdecea }`,
    )
    expectLike(await compare(page, { height: 320 }))
    // A missing file with no alt text, which the frame lays out as a broken image, not as no image
    expectLike(await compare(page.replace(' alt="The logo, in orange"', ''), { height: 320 }))
  })

  test('a custom element the page defined, which no script defines in an image', async () => {
    const page = html(
      `<x-badge></x-badge>
      <script>customElements.define('x-badge', class extends HTMLElement {})</script>`,
      `body { margin: 0 }
      x-badge { display: block; width: 120px; height: 40px; margin: 10px; background: #12b76a }
      x-badge:not(:defined) { display: none }`,
    )
    expectLike(await compare(page))
  })

  test("what has a page's own focus on the canvas, as its frame shows it: the rules for :focus and :focus-within, the menu they open, and the browser's ring", async () => {
    // The menu's border is a rule a browser can't write back whole, which the copy finds in the
    // stylesheet's text, by the selector the page's own focus rewrote
    const page = html(
      `<div class="menu"><input id="search" value="Pizza"><div class="list"></div></div>
      <script>document.getElementById('search').focus()</script>`,
      `:root { --line: #12b76a } body { margin: 0; font: 16px sans-serif } .menu { padding: 10px }
      input { width: 160px; font: inherit; border: 2px solid #98a2b3 } input:focus { border-color: #2f6fde }
      .list { display: none; height: 80px; margin-top: 10px; background: #d92d20 }
      .menu:focus-within .list { display: block; border: 6px solid var(--line); border-left-width: 30px }`,
    )
    const drawn = await compare(page, { probe: true, own: true, count: [217, 45, 32] })
    expectLike(drawn)
    // The menu its focus opens is in the image: 80 px of it, across the frame but for the menu's padding
    expect(drawn.counted!).toBeGreaterThan(0.25)
  })

  test("a root font size in rem, which an image would count twice: the copy of the root has the size the frame computed, where a drawing of it says so", async () => {
    const body = `<div class="em"></div><p>Pizza or tacos?</p><pre>${'mmmmmmmmmmmmmmmmmmmmmmmm\n'.repeat(4)}</pre>`
    const css = 'body { margin: 0; font-family: sans-serif } .em { width: 10em; height: 2em; margin: 10px; background: #2f6fde } p, pre { margin: 4px 10px }'
    for (const root of [
      'html { font-size: 1.25rem }',
      'html { font-size: clamp(1rem, 0.9rem + 2vw, 2rem) }',
      ':root { --size: 1.25rem } html { font-size: var(--size) }',
      '@media (min-width: 1px) { :root { font: 1.25rem sans-serif } }',
      'html { font-size: 1.25em }',
      // In rem only where the frame is wider than any, and only in a rule nested in another
      'html { font-size: 62.5% } @media (min-width: 5000px) { html { font-size: 1.25rem } }',
      'html { font-size: 16px; @media (min-width: 1px) { font-size: 1.25rem } }',
      '@scope (html) { :scope { font-size: 1.25rem } }',
      // In rem, but a rule in % wins, which keeps monospace text at its own size
      'html { font-size: 1.25rem } html.small { font-size: 87.5% }',
      // In %, on a root that paints itself red, which the drawing that tells mustn't take for its probes
      'html { font-size: 62.5%; min-height: 100%; background: #d92d20 }',
    ]) {
      expectLike(await compare(html(body, `${root} ${css}`).replace('<html>', '<html class="small">')))
    }
    expectLike(await compare(html(body, css).replace('<html>', '<html style="font-size: 1.25rem">')))
    // Only for print: in a <style>, and in what an @import brings
    expectLike(await compare(html(body, css).replace('</head>', '<style media="print">html { font-size: 2rem }</style>\n</head>')))
    files.set('/print.css', 'html { font-size: 2rem }')
    expectLike(await compare(html(body, `@import url(/print.css) print; ${css}`)))
    // In another site's stylesheet, which the drawing can only fetch
    files.set(`${CDN}/rem.css`, 'html { font-size: 1.25rem }')
    expectLike(await compare(html(body, css).replace('</head>', `<link rel="stylesheet" href="${CDN}/rem.css">\n</head>`)))
    // In a stylesheet the pictures share, drawn twice: the second time from what was read the first
    files.set('/rem.css', 'html { font-size: 1.25rem }')
    const linked = html(body, css).replace('</head>', '<link rel="stylesheet" href="/rem.css">\n</head>')
    expectLike(await compare(linked))
    expectLike(await compare(linked))
  })

  test("the root's line height and font, which rlh and rch are shares of", async () => {
    expectLike(await compare(html('<div class="a"></div><div class="b"></div>', 'html { line-height: 2.5 } body { margin: 0 } .a, .b { height: 1rlh; margin-bottom: 1rlh; background: #2f6fde } .b { width: 50% }')))
    expectLike(await compare(html('<div class="a"></div>', 'html { font: 16px/1.2 monospace } body { margin: 0 } .a { width: 30rch; height: 40px; background: #2f6fde }')))
  })

  test("the root's background on a page shorter than its frame: sized and placed against the root, and painted all over", async () => {
    const short = '<p>Short</p>'
    // A gradient as tall as the page, repeated down the frame
    expectLike(await compare(html(short, 'body { margin: 0; background: linear-gradient(#ffffff, #2f6fde) }')))
    // A file centred on the page, and one at its bottom right, from its content box
    const square = (fill: string) => `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='40' height='40'><rect width='40' height='40' fill='%23${fill}'/></svg>")`
    expectLike(await compare(html(short, `html { background: #eee ${square('d92d20')} no-repeat center } body { margin: 0 }`)))
    expectLike(await compare(html(short, `html { padding: 20px; background: ${square('d92d20')} no-repeat right 10px bottom / 40px content-box, ${square('2f6fde')} 0 0 / 50% auto repeat-x } body { margin: 0 }`)))
    // A file of no size of its own (an SVG with only a viewBox) and another image (image-set()): left
    // on the root's box, as tall as the frame here, and its see-through colour painted once, all over
    files.set('/ratio.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="#d92d20"/></svg>')
    expectLike(await compare(html(short, 'html { min-height: 100%; background: rgb(11 13 19 / 50%) url(/ratio.svg) no-repeat center } body { margin: 0; color: #fff }')))
    expectLike(await compare(html(short, `html { min-height: 100%; background: #eee image-set(${square('2f6fde')} 1x) no-repeat center } body { margin: 0 }`)))
  })

  test("what's lifted past the page, out of the <body>: the page's rules find it where it was, find the page's own last child, and draw its ::before once", async () => {
    const page = html(
      `<div class="a"></div><div class="b"><div id="note" popover></div></div>
      <script>document.getElementById('note').showPopover()</script>`,
      `body { margin: 0 }
      body::before { content: ''; display: block; height: 20px; background: #12b76a }
      .a, .b { height: 40px; margin: 10px; background: #2f6fde }
      body > div:last-of-type, body > :last-child { background: #d92d20 }
      #note { inset: auto; left: 200px; top: 10px; margin: 0; border: 0; width: 60px; height: 60px; background: #12b76a }`,
    )
    expectLike(await compare(page))
    // Rules for where it is among the boxes beside it: after its button, second, not first
    const menu = (rule: string) =>
      html(
        `<div class="list"><button class="trigger">Menu</button><div class="menu" id="menu" popover>Item</div><div>Three</div></div>
        <script>document.getElementById('menu').showPopover()</script>`,
        `body { margin: 0; font: 14px sans-serif }
        .menu { inset: auto; margin: 0; border: 0; padding: 4px; left: 20px; top: 50px; width: 120px; height: 60px; background: #eee }
        ${rule}`,
      )
    for (const rule of ['.trigger + .menu { background: #2f6fde }', '.list > :nth-child(2) { background: #d92d20 }', '.list > :first-child { background: #12b76a }']) {
      expectLike(await compare(menu(rule)))
    }
    // Two popovers, each where it was among the <body>'s boxes, and a modal dialog first in it, with its backdrop
    const places = html(
      `<dialog id="ask">Sure?</dialog><div class="a"><div id="one" popover>One</div></div><div class="b"><div id="two" popover>Two</div></div>
      <script>
        document.getElementById('ask').showModal()
        document.getElementById('one').showPopover()
        document.getElementById('two').showPopover()
        document.activeElement.blur()
      </script>`,
      `body { margin: 0; font: 14px sans-serif }
      [popover] { inset: auto; margin: 0; border: 0; padding: 4px; width: 80px; height: 40px; background: #eee }
      #one { left: 20px; top: 150px } #two { left: 120px; top: 150px }
      body > :nth-child(2) > [popover] { background: #2f6fde }
      body > :nth-child(3) > [popover] { background: #12b76a }
      dialog { width: 120px; height: 40px; border: 0; background: #eee }
      body > :first-child { background: #d92d20 }
      dialog::backdrop { background: rgb(0 0 0 / 0.2) }`,
    )
    expectLike(await compare(places))
    // A popover in a modal dialog, and one in another, each over the one it's in
    const nested = html(
      `<dialog id="confirm"><p>Delete?</p><div id="menu" popover>Menu</div></dialog>
      <div id="outer" popover="manual">Outer<div id="inner" popover="manual">Inner</div></div>
      <script>
        document.getElementById('confirm').showModal()
        document.getElementById('menu').showPopover()
        document.getElementById('outer').showPopover()
        document.getElementById('inner').showPopover()
        document.activeElement.blur()
      </script>`,
      `body { margin: 0; font: 14px sans-serif }
      dialog { width: 160px; height: 80px; border: 0; background: #2f6fde; color: white }
      [popover] { inset: auto; margin: 0; border: 0; padding: 4px }
      #menu { left: 140px; top: 120px; width: 80px; height: 40px; background: #12b76a }
      #outer { left: 10px; top: 150px; width: 120px; height: 80px; background: #d92d20 }
      #inner { left: 90px; top: 190px; width: 80px; height: 40px; background: #f79009 }`,
    )
    expectLike(await compare(nested, { height: 260 }))
  })

  test('a scrolled box whose first box a transform moves, and one in columns; and those an image draws from their start: reversed, right to left', async () => {
    const cards = Array.from({ length: 8 }, (_, n) => `<div class="card">${n}</div>`).join('')
    const css = `body { margin: 0; font: 12px sans-serif }
      .row { display: flex; gap: 10px; width: 300px; margin: 10px; overflow-x: auto }
      .track { display: flex; gap: 10px; transform: translateX(-20px) }
      .card { flex: none; width: 80px; height: 60px; background: #2f6fde }
      .card:nth-child(odd) { background: #d92d20 }`
    expectLike(await compare(html(`<div class="row" id="row"><div class="track">${cards}</div></div><script>document.getElementById('row').scrollLeft = 100</script>`, css)))
    // Shot, then scrolled: the drawing is the shot
    const lines = Array.from({ length: 12 }, (_, n) => `<div class="line">${n}</div>`).join('')
    const boxes = html(
      `<div class="log" id="log">${lines}</div><div class="list" id="list" dir="rtl">${lines}</div>`,
      `body { margin: 0; display: flex; gap: 10px; align-items: start; font: 12px sans-serif }
      .log, .list { width: 120px; height: 150px; overflow: auto; margin: 10px; border: 2px solid #333 }
      .log { display: flex; flex-direction: column-reverse }
      .line { flex: none; height: 30px; background: #2f6fde }
      .line:nth-child(odd) { background: #d92d20 }`,
    )
    expectLike(await compare(boxes, { then: "document.getElementById('log').scrollTop = -100; document.getElementById('list').scrollTop = 100" }))
    // A box in columns, scrolled down, and sideways
    const lines40 = Array.from({ length: 40 }, (_, n) => `<p>Line ${n}</p>`).join('')
    expectLike(
      await compare(
        html(
          `<div class="down" id="down">${lines40}</div><div class="side" id="side">${lines40}</div>
          <script>document.getElementById('down').scrollTop = 200; document.getElementById('side').scrollLeft = 150</script>`,
          `body { margin: 0; font: 12px sans-serif }
          .down, .side { width: 300px; height: 90px; margin: 10px; border: 1px solid #333 }
          .down { columns: 2; overflow: auto }
          .side { columns: 80px; column-fill: auto; overflow-x: auto }
          p { margin: 0 0 4px; background: #2f6fde; color: white }`,
        ),
      ),
    )
  })

  test('a dark row of the canvas, where only the frame says dark: the probe makes the page dark, in Chromium too, and so does its image', async () => {
    const page = html(
      '<p>Dark</p><div class="card"></div>',
      `:root { color-scheme: light dark }
      body { margin: 0; font: 32px sans-serif }
      .card { width: 120px; height: 40px; margin: 10px; background: #2f6fde }
      @media (prefers-color-scheme: dark) { body { background: #0b0d13; color: #f2f4f7 } .card { border: 6px solid var(--line, #d92d20); border-left-width: 20px } }`,
    )
    expectLike(await compare(page, { scheme: 'dark', system: 'light', probe: true }))
  })

  test('drawing leaves the frame and the canvas as they were: its markup, its CSS, what it scrolled, opened and focused, its animations', async () => {
    const path = `/page-${++pages}.html`
    files.set(
      path,
      html(
        `<div class="list" id="list">${Array.from({ length: 12 }, (_, n) => `<p>${n}</p>`).join('')}</div>
        <div class="spin"></div>
        <div class="lost" style="border: 4px solid var(--c)"></div>
        <div class="a"></div><div class="b"><div id="note" popover>Note</div></div>
        <dialog id="confirm"><button>OK</button></dialog>
        <img src="/missing.png"><svg><use href="/icons.svg#dot"></use></svg>
        <script>
          document.getElementById('list').scrollTop = 60
          document.getElementById('note').showPopover()
          document.getElementById('confirm').showModal()
          document.querySelector('.lost').style.borderLeftColor = 'red'
        </script>`,
        `:root { --c: #2f6fde } html { font-size: 1.25rem; background: linear-gradient(#ffffff, #2f6fde) } body { margin: 0 }
        .list { height: 80px; overflow: auto } .spin { width: 20px; height: 20px; background: #d92d20; animation: turn 1s linear infinite }
        @keyframes turn { to { rotate: 1turn } }
        .lost { width: 40px; height: 20px; border: 4px solid var(--c); border-left-width: 10px }
        button:focus-visible { outline: 2px solid #d92d20 }`,
      ),
    )
    files.set('/icons.svg', '<svg xmlns="http://www.w3.org/2000/svg"><symbol id="dot" viewBox="0 0 2 2"><circle cx="1" cy="1" r="1"/></symbol></svg>')
    await page.emulateMedia({ colorScheme: 'light' })
    const [before, after] = await page.evaluate(async (path) => {
      const iframe = document.createElement('iframe')
      iframe.style.cssText = 'position: absolute; left: 0; top: 0; width: 320px; height: 240px; border: 0'
      iframe.src = path
      await new Promise((resolve) => {
        iframe.onload = resolve
        document.body.replaceChildren(iframe)
      })
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const doc = iframe.contentDocument!
      // Held still, so that what the drawing reads of them doesn't move on its own
      for (const animation of doc.getAnimations()) animation.pause()
      const state = () =>
        JSON.stringify({
          markup: doc.documentElement.outerHTML,
          scrolled: [...doc.querySelectorAll('*')].map((element) => `${element.scrollTop},${element.scrollLeft}`).join(' '),
          open: [...doc.querySelectorAll(':popover-open, :modal')].map((element) => element.id),
          focused: [doc.activeElement?.outerHTML, doc.hasFocus()],
          animations: doc.getAnimations().map((animation) => `${animation.playState} ${animation.currentTime}`),
          css: [...doc.styleSheets].map((sheet) => [...sheet.cssRules].map((rule) => rule.cssText).join('\n')),
          canvas: [document.head.innerHTML, [...document.body.children].map((child) => child.outerHTML), document.styleSheets.length, document.adoptedStyleSheets.length],
        })
      const before = state()
      await (window as unknown as { drawing: Drawing }).drawing.drawDesign(iframe, { width: 320, height: 240, scale: 1, fresh: true })
      return [before, state()]
    }, path)
    expect(after).toBe(before)
  })
})

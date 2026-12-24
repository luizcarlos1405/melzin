// What a page paints at a text, read from the elements it lists there: the part of a text's line that
// shows, where the pseudo-elements are among the boxes, and which boxes are over the text and behind it
// (canvas/core/stack.ts). An element is a name here. page-checks.test.ts asks real pages.

import { describe, expect, test } from 'bun:test'
import { aroundText, insideOf, layersAt, shownPart, type Kind, type Layer, type PseudoElement } from '../src/canvas/core/stack.ts'

describe('the part of a line that shows', () => {
  const line = { left: 10, right: 110, top: 20, bottom: 40 }

  test('is what is left inside the box that cuts it', () => {
    expect(insideOf(line, { left: 0, right: 60, top: 30, bottom: 90 })).toEqual({ left: 10, right: 60, top: 30, bottom: 40 })
    expect(shownPart(line, { left: 0, right: 390, top: 0, bottom: 600 })).toEqual(line)
    expect(shownPart(line, { left: 50, right: 60, top: 0, bottom: 30 })).toEqual({ left: 50, right: 60, top: 20, bottom: 30 })
  })

  test('is nothing when it is cut away, or down to 2 px either way', () => {
    expect(shownPart(line, { left: 200, right: 390, top: 0, bottom: 600 })).toBeNull()
    expect(shownPart(line, { left: 0, right: 12, top: 0, bottom: 600 })).toBeNull()
    expect(shownPart(line, { left: 0, right: 390, top: 38, bottom: 600 })).toBeNull()
    expect(shownPart(line, { left: 0, right: 12.5, top: 0, bottom: 600 })).toEqual({ ...line, right: 12.5 })
  })
})

/** Layers as names, from the top down: `card::before`, with a ? when nobody can tell whether it's there. */
const named = (layers: readonly Layer<string>[]) => layers.map(({ el, pseudo = '', unsure }) => `${el}${pseudo}${unsure ? '?' : ''}`).join(' > ')

describe('the pseudo-elements among the boxes', () => {
  type Placed = Partial<PseudoElement<string>> & { el: string }
  const kind = (pseudo: '::before' | '::after', all: string, ...here: Placed[]): Kind<string> => ({
    all: all.split(' > '),
    here: here.map((own) => ({ pseudo, paints: true, z: 0, sunk: false, ...own })),
  })
  const stack = (own: string, ...kinds: Kind<string>[]) => named(layersAt(own.split(' > '), kinds))
  /** With two kinds there, listed together too. */
  const stackOfTwo = (own: string, both: string, ...kinds: Kind<string>[]) => named(layersAt(own.split(' > '), kinds, both.split(' > ')))

  test('none: the elements as the page lists them', () => {
    expect(stack('p > card > html')).toBe('p > card > html')
  })

  test("one is where its element is listed once more: over a text, or behind a box between it and its element", () => {
    expect(stack('p > card > html', kind('::before', 'card > p > card > html', { el: 'card' }))).toBe('card::before > p > card > html')
    expect(stack('tag > row > html', kind('::before', 'tag > row > tag > html', { el: 'tag', z: -1, sunk: true }))).toBe('tag > row > tag::before > html')
  })

  test("one next to its element is listed with it as one: over its box, or under it when it's sunk there", () => {
    expect(stack('p > card > html', kind('::before', 'p > card > html', { el: 'card', z: -1 }))).toBe('p > card::before > card > html')
    expect(stack('p > card > html', kind('::before', 'p > card > html', { el: 'card', z: -1, sunk: true }))).toBe('p > card > card::before > html')
  })

  test("of an element with no box there, only its own is listed", () => {
    expect(stack('p > html', kind('::before', 'link > p > html', { el: 'link' }))).toBe('link::before > p > html')
    expect(stack('p > html', kind('::before', 'p > page > html', { el: 'page', z: -1, sunk: true }))).toBe('p > page::before > html')
  })

  test("an element's two: the one with the higher z-index first, and ::after when they have the same", () => {
    const both = (before: Placed, after: Placed) => stackOfTwo('p > card > html', 'card', kind('::before', 'p > card > html', before), kind('::after', 'p > card > html', after))
    expect(both({ el: 'card' }, { el: 'card' })).toBe('p > card::after > card::before > card > html')
    expect(both({ el: 'card', z: -1 }, { el: 'card', z: -2 })).toBe('p > card::before > card::after > card > html')
    expect(both({ el: 'card', z: -2 }, { el: 'card', z: -1 })).toBe('p > card::after > card::before > card > html')
    expect(both({ el: 'card', z: -1, sunk: true }, { el: 'card' })).toBe('p > card::after > card > card::before > html')
  })

  test("two elements', one of each kind: as the page lists the two kinds together, whatever their z-indexes", () => {
    const [before, after] = [kind('::before', 'link > card > html', { el: 'card' }), kind('::after', 'link > card > html', { el: 'link', z: -1, sunk: true })]
    expect(stackOfTwo('link > card > html', 'link > card', before, after)).toBe('link > link::after > card::before > card > html')
    expect(stackOfTwo('link > card > html', 'card > link', before, after)).toBe('link > card::before > link::after > card > html')
  })

  test("another element's between an element's two: the page lists the element twice, its upper one first", () => {
    const tagAndCard = [{ el: 'tag', z: -2, sunk: true }, { el: 'card', z: -3 }]
    const [before, after] = [kind('::before', 'p > tag > card > html', ...tagAndCard), kind('::after', 'p > card > html', { el: 'card', z: -1 })]
    expect(stackOfTwo('p > card > html', 'card > tag > card', before, after)).toBe('p > card::after > tag::before > card::before > card > html')
    const [upper, lower] = [kind('::before', 'p > card > html', { el: 'card', z: -1 }), kind('::after', 'p > tag > card > html', ...tagAndCard)]
    expect(stackOfTwo('p > card > html', 'card > tag > card', upper, lower)).toBe('p > card::before > tag::after > card::after > card > html')
  })

  test("those of several elements, each in its place", () => {
    expect(stack('p > tag > card > html', kind('::before', 'card > p > tag > card > tag > html', { el: 'card' }, { el: 'tag', z: -1, sunk: true }))).toBe('card::before > p > tag > card > tag::before > html')
    expect(stack('p > tag > card > html', kind('::before', 'p > tag > card > html', { el: 'tag' }, { el: 'card' }))).toBe('p > tag::before > tag > card::before > card > html')
  })

  test("an element listed twice with another's between: its own is over its box, or under it when it's sunk there", () => {
    expect(stack('p > card > html', kind('::before', 'p > card > mark > card > html', { el: 'card', z: -1 }, { el: 'mark', z: -2 }))).toBe('p > card::before > mark::before > card > html')
    expect(stack('p > card > html', kind('::before', 'p > card > mark > card > html', { el: 'mark', z: -1, sunk: true }, { el: 'card', z: -2, sunk: true }))).toBe('p > card > mark::before > card::before > html')
  })

  test("one that paints nothing is left out, and holds its place for the rest", () => {
    expect(stack('p > card > html', kind('::before', 'link > card > p > card > html', { el: 'link', paints: false }, { el: 'card' }))).toBe('card::before > p > card > html')
    expect(stack('p > card > html', kind('::before', 'card > p > card > html', { el: 'card', paints: false }))).toBe('p > card > html')
  })

  test('an element the page lists only with them, for a reason of its own, moves none of the rest', () => {
    expect(stack('p > card > html', kind('::before', 'p > odd > card > html', { el: 'card' }))).toBe('p > card::before > card > html')
  })

  test('one nobody can tell is there stays so', () => {
    expect(stack('p > html', kind('::before', 'p > html', { el: 'html', unsure: true }))).toBe('p > html::before? > html')
  })
})

describe('the boxes around a text', () => {
  /** The ones over it, a | and the ones behind it. In [], the ones in its element, over its box. */
  const around = (...layers: (string | Layer<string>)[]) => {
    const stack = aroundText(
      'p',
      layers.map((each) => (typeof each === 'string' ? { el: each } : each)),
    )
    return [stack.over, stack.behind].map((boxes) => boxes.map((box) => (box.inside ? `[${named([box])}]` : named([box]))).join(' > ')).join(' | ')
  }

  test("over it, what's listed over its element, and behind it, its element and what's under it", () => {
    expect(around('shade', 'p', 'card', 'html')).toBe('shade | p > card > html')
    expect(around('p', 'html')).toBe(' | p > html')
  })

  test("what's in its element is over it, or behind it at a z-index below 0; in the flow, nobody can tell", () => {
    expect(around({ el: 'badge', level: 0 }, { el: 'fill', level: -1 }, 'p', 'html')).toBe('[badge] | [fill] > p > html')
    expect(around({ el: 'cell', level: null }, 'p', 'html')).toBe(' | [cell?] > p > html')
    // Under its element's box, all of it is behind the text
    expect(around('p', { el: 'fill', level: -1 }, { el: 'cell', level: null }, 'html')).toBe(' | p > fill > cell > html')
  })

  test("its element's own pseudo-element isn't its box", () => {
    expect(around({ el: 'p', pseudo: '::after', level: 1 }, { el: 'p', pseudo: '::before', level: -1 }, 'p', 'html')).toBe('[p::after] | [p::before] > p > html')
  })

  test("a text that isn't in its element's box may be on any of what's there", () => {
    expect(around('card', 'html')).toBe(' | card? > html?')
  })
})

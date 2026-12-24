// What a page paints at a text, for the page checks' notes on faint text: the part of the text's line
// that shows, and at a point of it the boxes over the text and the ones behind it, each element's own
// and its pseudo-elements'. client/stack.ts asks the page what's there, and this reads its answer: the
// elements at the point, from the top down.
//
//   - A pseudo-element is listed as its element: `tag, row, tag, card` is a tag over a row, over the
//     tag's ::before, over a card. An element that follows itself is listed once, so without the row
//     that's `tag, card`. The page is asked for its list without a kind of pseudo-element, with it, and
//     with nothing else, and the three together say where each one is.
//   - A block is listed where its box is painted, under its text. What lies between the two, like a
//     button's fill at z-index: -1, is listed over the block, as what covers its text is.
//
// Pure: an element here is anything to tell apart.

/** The pseudo-elements that can paint something behind a text. */
export const PSEUDOS = ['::before', '::after'] as const
export type PseudoName = (typeof PSEUDOS)[number]

/** Where a box or a line starts and ends, each way. */
export type Edges = Record<'left' | 'right' | 'top' | 'bottom', number>

/** What's this thin or less can't be read, like the text only a screen reader reads in a box of 1 px. */
const THIN = 2

/** The part of a box inside another. With no part inside, it ends before it starts. */
export function insideOf(box: Edges, other: Edges): Edges {
  return {
    left: Math.max(box.left, other.left),
    right: Math.min(box.right, other.right),
    top: Math.max(box.top, other.top),
    bottom: Math.min(box.bottom, other.bottom),
  }
}

/** The part of a text's line that shows, inside what cuts it (`sight`); null with nothing left of it to read. */
export function shownPart(line: Edges, sight: Edges): Edges | null {
  const part = insideOf(line, sight)
  return part.right - part.left > THIN && part.bottom - part.top > THIN ? part : null
}

/** A box painted at a point: an element's own, or one of its pseudo-elements'. */
export interface Layer<T> {
  el: T
  pseudo?: PseudoName
  /**
   * For one in the text's element: the z-index it's painted at there, that of the outermost stacking
   * context there that holds it, or its own. Null when it's in the element's flow.
   */
  level?: number | null
  /** Nobody can tell whether it shows behind the text. */
  unsure?: boolean
}

/** A pseudo-element at a point, and how it's placed. */
export interface PseudoElement<T> extends Layer<T> {
  pseudo: PseudoName
  /** Whether it paints anything. One that doesn't, like a link's that covers its card, is listed too. */
  paints: boolean
  /** Its z-index, or 0 for auto. */
  z: number
  /** Whether it goes behind its element's own box: a z-index below 0 takes it there, unless the element keeps what's in it over its box. */
  sunk: boolean
}

/** A kind of pseudo-element at a point: the page's list with it, and the ones there, both from the top down. */
export interface Kind<T> {
  all: readonly T[]
  here: readonly PseudoElement<T>[]
}

/**
 * The boxes at a point, from the top down: the elements' own, as the page lists them without
 * pseudo-elements (`own`), and in their places the pseudo-elements that paint something.
 */
export function layersAt<T>(own: readonly T[], kinds: readonly Kind<T>[]): Layer<T>[] {
  // The pseudo-elements over each of `own`, and under them all
  const places = [...own, null].map((): PseudoElement<T>[] => [])
  // The later kind first, since an element's ::after goes over its ::before with the same z-index
  for (const { all, here } of [...kinds].reverse()) {
    let box = 0
    let next = 0
    for (const [i, el] of all.entries()) {
      const isBox = own[box] === el
      const found = here[next]?.el === el ? here[next] : undefined
      // Its box and its pseudo-element both come next: listed as one, or first the one that's over the other
      const asOne = isBox && !all.includes(el, i + 1)
      if (found !== undefined && (!isBox || asOne || !found.sunk)) {
        const place = places[asOne && found.sunk ? box + 1 : box]!
        // Under those of its kind, as the page lists them, and over the other kind's with a lower z-index
        const last = place.findLastIndex(({ pseudo }) => pseudo === found.pseudo)
        const lower = place.findIndex(({ z }, i) => i > last && z < found.z)
        place.splice(lower < 0 ? place.length : lower, 0, found)
        next++
        if (asOne) box++
      } else if (isBox) {
        box++
      }
    }
  }
  return places.flatMap((place, i) => [
    ...place.filter(({ paints }) => paints).map(({ el, pseudo, unsure }): Layer<T> => ({ el, pseudo, ...(unsure ? { unsure } : {}) })),
    ...own.slice(i, i + 1).map((el) => ({ el })),
  ])
}

/** A box over a text or behind it. */
export interface Around<T> extends Omit<Layer<T>, 'level'> {
  /** Whether it's in the text's element, over the element's own box. */
  inside: boolean
}

/** The boxes painted at a text, from the top down. */
export interface Stack<T> {
  over: Around<T>[]
  behind: Around<T>[]
}

/**
 * The boxes over a text and behind it, of the ones at its point. What's listed over the text's element
 * is over the text, unless it's in the element at a level below 0; in the element's flow, like a cell
 * of a grid that shares the text's place, it may be either. A text that isn't in its element's own box,
 * as one that runs out of it, is over what takes the pointer, and may be over the rest.
 */
export function aroundText<T>(text: T, layers: readonly Layer<T>[]): Stack<T> {
  const at = layers.findIndex(({ el, pseudo }) => el === text && pseudo === undefined)
  const stack: Stack<T> = { over: [], behind: [] }
  for (const [i, { level, ...layer }] of layers.entries()) {
    const inside = i < at && level !== undefined
    if (i < at && (!inside || (level !== null && level >= 0))) stack.over.push({ ...layer, inside })
    else stack.behind.push({ ...layer, inside, ...(at < 0 || (inside && level === null) ? { unsure: true } : {}) })
  }
  return stack
}

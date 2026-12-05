// A design's elements as rows, for `melzin inspect`, measured in its page by the inspector: an element
// and what's in it, a few levels deep; or, without a selector, the page's outline: its landmarks,
// headings, lists, tables, forms and buttons, in the whole body. Each row names its element with a
// selector that finds it and nothing else (elements.ts), gives its box, a bit of its text and the
// computed styles asked for, and says what the check finds wrong with it. The page is brought to rest
// first (rest.ts), so the boxes are where its animations end. Ported from htmlboard's
// client/inspect.js.

import { shownRatio } from '../core/contrast.ts'
import type { Inspection, InspectOptions, InspectRow } from '../core/inspector.ts'
import { layoutProblems, lowContrast, measurer } from './checks.ts'
import { generatedPattern, selectorOf, textOf } from './elements.ts'
import { toRest } from './rest.ts'

/** Rows at most; the rest are counted. */
const MOST = 60
/** Levels below the element asked for. */
const DEPTH = 3
/** Levels below the root, for a page with no outline to speak of. */
const TOP = 2
/**
 * Where a Melzin frame renders its story (html.ts): a box of the frame's, which the first levels pass
 * through. Named here, as open.ts names the status attribute, since the canvas doesn't import the frame.
 */
const ROOT_ID = 'melzin-root'
const OUTLINE = [
  // Landmarks
  'header, nav, main, aside, footer, section, article, dialog, search',
  '[role="banner"], [role="navigation"], [role="main"], [role="complementary"], [role="contentinfo"], [role="region"], [role="dialog"], [role="alertdialog"], [role="search"]',
  // Headings
  'h1, h2, h3, h4, h5, h6, [role="heading"]',
  // Lists
  'ul, ol, dl, menu, [role="list"], [role="listbox"], [role="menu"], [role="tablist"]',
  // Tables
  'table, [role="table"], [role="grid"]',
  // Forms and their fields
  'form, fieldset, [role="form"], input:not([type="hidden"]), select, textarea',
  // Buttons
  'button, [role="button"]',
].join(', ')
const NOT_SHOWN = new Set(['script', 'style', 'noscript', 'template', 'link', 'meta', 'title', 'base', 'br', 'wbr'])
/** Melzin's error box: the frame's, not the design's, as the server's own elements (`overlays`) aren't. */
const FRAME_ELEMENTS = ['melzin-error']

export async function inspectPage(
  win: Window,
  doc: Document,
  { selector, styles = [], depth = DEPTH, most = MOST, generatedClasses, overlays = [] }: InspectOptions,
): Promise<Inspection | { error: 'selector'; matches: 0; invalid?: boolean }> {
  await toRest(win, doc)
  const tools = new Set([...FRAME_ELEMENTS, ...overlays])
  const generated = generatedPattern(generatedClasses)
  let kind: Inspection['kind']
  let elements: [Element, number][]
  let matches: number | undefined
  if (selector !== undefined) {
    let found: NodeListOf<Element>
    try {
      found = doc.querySelectorAll(selector)
    } catch {
      return { error: 'selector', matches: 0, invalid: true }
    }
    const [first] = found
    if (first === undefined) return { error: 'selector', matches: 0 }
    kind = 'element'
    matches = found.length
    elements = levels(win, first, Number.isInteger(depth) && depth >= 0 ? depth : DEPTH)
  } else {
    // The whole body, not only the story's root: a dialog or a menu the story portals out of it shows too
    const root = doc.body ?? doc.documentElement
    kind = 'outline'
    elements = outline(root, tools)
    if (elements.length < 3) {
      kind = 'levels'
      elements = levels(win, root, TOP, tools)
        .slice(1)
        .map(([el, level]) => [el, level - 1])
    }
  }
  const marks = problemsByElement(win, doc)
  return {
    kind,
    ...(selector === undefined ? {} : { selector, matches }),
    rows: elements.slice(0, most).map(([el, level]) => row(win, el, level, marks, styles, generated)),
    more: Math.max(0, elements.length - most),
  }
}

/** It shows: it isn't a tag that never does, and it has a box. */
const shown = (el: Element) => !NOT_SHOWN.has(el.localName) && el.getClientRects().length > 0

/**
 * An element and what's in it that shows, `depth` levels down. A box that's only its children
 * (display: contents) is passed through. `tools`: for the page's first levels, the tags of the tools'
 * boxes, which are left out; the frame's root is passed through there too.
 */
function levels(win: Window, root: Element, depth: number, tools?: ReadonlySet<string>): [Element, number][] {
  const page = tools !== undefined
  const found: [Element, number][] = [[root, 0]]
  const visit = (el: Element, level: number) => {
    if (level > depth) return
    for (const child of el.children) {
      if (tools?.has(child.localName) === true) continue
      if (page && child.id === ROOT_ID) {
        visit(child, level)
      } else if (shown(child)) {
        found.push([child, level])
        visit(child, level + 1)
      } else if (!NOT_SHOWN.has(child.localName) && win.getComputedStyle(child).display === 'contents') {
        visit(child, level)
      }
    }
  }
  visit(root, 1)
  return found
}

/**
 * The landmarks, headings, lists, tables, forms, buttons and custom elements in `root` that show, each
 * as deep as those around it. The tools' custom elements (`tools`) aren't the design's.
 */
function outline(root: Element, tools: ReadonlySet<string>): [Element, number][] {
  const marked = [...root.querySelectorAll('*')].filter((el) => (el.matches(OUTLINE) || (el.localName.includes('-') && !tools.has(el.localName))) && shown(el))
  const inside = new Set(marked)
  return marked.map((el) => {
    let level = 0
    for (let up = el.parentElement; up !== null && up !== root; up = up.parentElement) if (inside.has(up)) level++
    return [el, level]
  })
}

/** What the check finds wrong in the page's layout and contrast, by the element it's about. */
function problemsByElement(win: Window, doc: Document): Map<Element, string[]> {
  const marks = new Map<Element, string[]>()
  if (doc.body === null) return marks
  const measures = measurer(win, doc)
  const { beyond, cut, spilled } = layoutProblems(win, doc, measures)
  const { low } = lowContrast(win, doc, measures)
  const add = (el: Element, problem: string) => marks.set(el, [...(marks.get(el) ?? []), problem])
  for (const { el, right } of beyond) add(el, `cut at the right edge: it reaches ${right} (the frame is ${win.innerWidth} px wide)`)
  for (const [el, { overflow }] of cut) add(el, `cuts text off (overflow: ${overflow})`)
  for (const el of spilled.keys()) add(el, 'text spills out of it')
  for (const { el, ratio, needs, color, background } of low) add(el, `contrast ${shownRatio(ratio)}:1, needs ${needs} (${color} on ${background})`)
  return marks
}

function row(win: Window, el: Element, depth: number, marks: ReadonlyMap<Element, string[]>, styles: readonly string[], generated: RegExp | undefined): InspectRow {
  const box = el.getBoundingClientRect()
  const found: InspectRow = {
    depth,
    selector: selectorOf(el, generated),
    x: Math.round(box.left + win.scrollX),
    y: Math.round(box.top + win.scrollY),
    width: Math.round(box.width),
    height: Math.round(box.height),
  }
  const text = textOf(el)
  if (text !== '') found.text = text
  if (styles.length > 0) {
    const computed = win.getComputedStyle(el)
    found.styles = Object.fromEntries(styles.map((name) => [name, computed.getPropertyValue(name)]))
  }
  const problems = marks.get(el)
  if (problems !== undefined) found.problems = problems
  return found
}

// The box `melzin shot` takes a picture of, in a design's page: the first element a selector finds,
// or the whole page. Before it's measured, the caret is hidden and the page brought to rest (rest.ts),
// so the picture shows it still. The server takes the picture (server/pages.ts), and clips it to the
// frame.

import type { Rect } from '../core/types.ts'
import { toRest } from './rest.ts'

export async function shootBox(
  win: Window,
  doc: Document,
  { selector }: { selector?: string },
): Promise<{ box: Rect; matches: number } | { error: 'selector' | 'empty'; matches: number; invalid?: boolean }> {
  hideCaret(doc)
  await toRest(win, doc)
  if (selector === undefined) {
    const root = doc.documentElement
    return { box: { x: 0, y: 0, width: root.clientWidth, height: Math.ceil(Math.max(root.scrollHeight, doc.body?.scrollHeight ?? 0)) }, matches: 1 }
  }
  let found: NodeListOf<Element>
  try {
    found = doc.querySelectorAll(selector)
  } catch {
    return { error: 'selector', matches: 0, invalid: true }
  }
  const [first] = found
  if (first === undefined) return { error: 'selector', matches: 0 }
  const rect = first.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return { error: 'empty', matches: found.length }
  // Whole px around it, from the page's top left
  const left = Math.floor(rect.left + win.scrollX)
  const top = Math.floor(rect.top + win.scrollY)
  const right = Math.ceil(rect.right + win.scrollX)
  const bottom = Math.ceil(rect.bottom + win.scrollY)
  return { box: { x: left, y: top, width: right - left, height: bottom - top }, matches: found.length }
}

function hideCaret(doc: Document): void {
  const style = doc.createElement('style')
  style.textContent = '*, *::before, *::after { caret-color: transparent !important; }'
  ;(doc.head ?? doc.documentElement).append(style)
}

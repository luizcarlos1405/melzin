// The box `melzin shot` takes a picture of, in a design's page: the element a selector finds, or the
// whole page. Not built yet: it's always the whole page.

import type { Rect } from '../core/types.ts'

export async function shootBox(_win: Window, doc: Document, _options: { selector?: string }): Promise<{ box: Rect; matches: number } | { error: 'selector' | 'empty'; matches: number }> {
  const root = doc.documentElement
  const height = Math.ceil(Math.max(root.scrollHeight, doc.body?.scrollHeight ?? 0))
  return { box: { x: 0, y: 0, width: root.clientWidth, height }, matches: 1 }
}

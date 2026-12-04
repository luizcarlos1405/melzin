// A design's elements as rows, for `melzin inspect`, measured in its page by the inspector: an
// element and what's in it, or the page's outline. Not built yet: it lists none.

import type { Inspection, InspectOptions } from '../core/inspector.ts'

export function inspectPage(_win: Window, _doc: Document, _options: InspectOptions): Inspection | { error: 'selector'; matches: 0 } {
  return { kind: 'outline', rows: [], more: 0 }
}

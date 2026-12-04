// htmlboard's page checks, run in a design's page by the inspector: a page that shows nothing, fonts
// and icons that didn't load, custom elements nothing defines, content cut at the frame's edge, text
// cut off or spilling out of its box, and, as notes, content below a fixed frame and low contrast.
// Not built yet: it finds nothing.

import type { InPageProblem } from '../core/checks.ts'
import type { CheckOptions } from '../core/inspector.ts'

export function checkPage(_win: Window, _doc: Document, _options: CheckOptions): InPageProblem[] {
  return []
}

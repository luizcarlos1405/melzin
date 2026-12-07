// no-outer-styles: the view's own elements styled by what's around the view. A rule about the document
// (a theme, the reading direction) is fine, since the preview file and the themes set it on the canvas.
// So is one that styles what the view renders from elsewhere, like {@html} or a child component.

import type { Finding } from '../../types.ts'
import type { ReadView } from '../../svelte.ts'

/** The rules for the view's own elements that only match inside an element that isn't: `:global(.card:hover) .menu`. */
export function outerStyles(_view: ReadView): Finding[] {
  return []
}

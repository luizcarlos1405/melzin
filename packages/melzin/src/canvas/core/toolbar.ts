// What the toolbar shows that the core works out: how far the pictures made out of sight have got,
// and the zoom typed in it. The toolbar's view (ui/Toolbar.svelte) shows them as they are.

import { clamp, MAX_ZOOM, MIN_ZOOM } from './camera.ts'
import type { Progress } from './pictures.ts'

/** What the toolbar says of the pictures made out of sight while they're made; null when none are left to make. */
export function picturesNote({ done, total }: Progress): string | null {
  return total > 0 && done < total ? `Pictures ${done} of ${total}` : null
}

/**
 * The zoom typed in the toolbar, in %, like "150", "150%" or "12,5": as the canvas's zoom (1.5 for
 * 150%), within the zooms it has. Null when what's typed isn't a zoom.
 */
export function typedZoom(text: string): number | null {
  const percent = /^\s*(\d+(?:[.,]\d*)?|[.,]\d+)\s*%?\s*$/.exec(text)?.[1]
  if (percent === undefined) return null
  const zoom = Number(percent.replace(',', '.')) / 100
  return zoom > 0 ? clamp(zoom, MIN_ZOOM, MAX_ZOOM) : null
}

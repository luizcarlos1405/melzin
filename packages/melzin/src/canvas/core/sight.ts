// What's in sight: which designs are well off screen, and how far each is from the middle of the
// screen. A design well off screen isn't drawn, so the designs on screen don't wait for the ones
// that aren't, and its page isn't needed.

import type { Layout } from './layout.ts'
import type { Rect, Size, View } from './types.ts'

/** A design further off screen than this, as a share of the screen's size, is away. */
export const AWAY_MARGIN = 0.25

/** Whether a box of the canvas is more than AWAY_MARGIN of the screen past one of its edges. */
export function isAway(rect: Rect, view: View, screen: Size): boolean {
  const mx = screen.width * AWAY_MARGIN
  const my = screen.height * AWAY_MARGIN
  const left = view.x + rect.x * view.z
  const top = view.y + rect.y * view.z
  return left + rect.width * view.z < -mx || left > screen.width + mx || top + rect.height * view.z < -my || top > screen.height + my
}

/** Whether any of a layout's designs is on the screen, even a bit of it. */
export function inSight(layout: Layout, view: View, screen: Size): boolean {
  for (const rect of layout.designs.values()) {
    const left = view.x + rect.x * view.z
    const top = view.y + rect.y * view.z
    if (left + rect.width * view.z > 0 && left < screen.width && top + rect.height * view.z > 0 && top < screen.height) return true
  }
  return false
}

/** The designs on the canvas that are away. */
export function awayOf(layout: Layout, view: View, screen: Size): Set<string> {
  const away = new Set<string>()
  for (const [id, rect] of layout.designs) if (isAway(rect, view, screen)) away.add(id)
  return away
}

/** How far a box's middle is from the screen's, in screen px. */
export function distanceOf(rect: Rect, view: View, screen: Size): number {
  return Math.hypot(view.x + (rect.x + rect.width / 2) * view.z - screen.width / 2, view.y + (rect.y + rect.height / 2) * view.z - screen.height / 2)
}

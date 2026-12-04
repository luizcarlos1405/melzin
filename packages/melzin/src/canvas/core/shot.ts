// What `melzin shot` takes a picture of, decided without the page: the box the inspector measured,
// clipped to the frame; the scale that keeps the image within the size asked for; and the size of the
// PNG the browser made. The server's shot route (routes/shot.ts) asks. Pure.

import type { Rect, Size } from './types.ts'

/** A box within the frame, in whole px around it; null when none of it is in the frame. */
export function clipToFrame(box: Rect, frame: Size): Rect | null {
  const left = Math.max(0, Math.floor(box.x))
  const top = Math.max(0, Math.floor(box.y))
  const right = Math.min(frame.width, Math.ceil(box.x + box.width))
  const bottom = Math.min(frame.height, Math.ceil(box.y + box.height))
  return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null
}

/** Image px per CSS px: the scale asked for (1 by default), less when the image's longest side would be more than `max` px. */
export function shotScale(box: Size, { scale = 1, max }: { scale?: number; max?: number }): number {
  return max === undefined ? scale : Math.min(scale, max / Math.max(box.width, box.height))
}

/** The size of a PNG, from its header; null for bytes that aren't one. */
export function pngSize(png: Uint8Array): Size | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (png.length < 24 || signature.some((byte, at) => png[at] !== byte)) return null
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

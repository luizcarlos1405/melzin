// Colors as a page computes them, in any syntax (rgb(), oklch(), color(display-p3 …)), in sRGB: read
// from rgb(), else painted on a 1 × 1 canvas and read back.

import { rgbOf, type Rgba } from '../core/contrast.ts'

const colors = new Map<string, Rgba>()
let swatch: CanvasRenderingContext2D | null | undefined

export function colorOf(doc: Document, color: string): Rgba {
  const known = colors.get(color)
  if (known !== undefined) return known
  let value = rgbOf(color)
  if (value === undefined) {
    swatch ??= Object.assign(doc.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
    if (swatch === null) {
      value = [0, 0, 0, 1]
    } else {
      swatch.clearRect(0, 0, 1, 1)
      swatch.fillStyle = '#000'
      swatch.fillStyle = color
      swatch.fillRect(0, 0, 1, 1)
      const [r = 0, g = 0, b = 0, a = 255] = swatch.getImageData(0, 0, 1, 1).data
      value = [r, g, b, a / 255]
    }
  }
  colors.set(color, value)
  return value
}

// POST /__melzin/shot: a PNG of a design, or of one element in it, for `melzin shot`. The design loads
// in a tab of its own (canvas/server/pages.ts); the inspector brings the page to rest and measures the
// box (canvas/client/shoot.ts); Chromium takes the picture, clipped to the frame and scaled
// (canvas/core/shot.ts).
//
//   {"design": "src-poll--as-designed:mobile", "selector": ".option", "scale": 1, "max": 1000}
//
//   200 {"png": "<base64>", "width": 358, "height": 56, "box": {…}, "scale": 1, "matches": 3, "said": {…}, "cause": null}
//   400 a body it can't read
//   404 no such design on the canvas, or no element matches: `reason` says which
//   422 the element has no size, or is outside the frame
//   503 no browser it can drive
//   504 the page didn't answer in time: `error` says what it was asked
//
// `said` is what the page says about itself, and `cause` why its story didn't load (causes.ts); an
// answer of 404 or 422 for the element has them too.

import type { IncomingMessage, ServerResponse } from 'node:http'
import { clipToFrame, pngSize, shotScale } from '../canvas/core/shot.ts'
import { NoBrowser, TimeUp } from '../canvas/server/pages.ts'
import { frameSays } from './causes.ts'
import { closed, readJson, sendJson } from './http.ts'
import type { RoutesContext, Shared } from './index.ts'
import { servedOf } from './served.ts'

/** What a shot asks for. */
export interface ShotRequest {
  design: string
  selector?: string
  scale?: number
  max?: number
}

export async function route(request: IncomingMessage, response: ServerResponse, context: RoutesContext, shared: Shared): Promise<void> {
  let asked: ShotRequest
  try {
    asked = shotRequest(await readJson(request))
  } catch (error) {
    sendJson(response, 400, { error: error instanceof Error ? error.message : String(error) })
    return
  }
  const board = context.board()
  const design = board.designs.find((each) => each.id === asked.design)
  if (design === undefined) {
    sendJson(response, 404, { error: `there's no design ${asked.design} on the canvas`, reason: 'design' })
    return
  }
  const signal = closed(response)
  try {
    const { status, body } = await shared.pages().use(design, { scheme: design.scheme ?? 'light', signal }, async (page) => {
      const about = await frameSays(page, context)
      const found = await page.call('shootBox', { ...(asked.selector === undefined ? {} : { selector: asked.selector }), ...servedOf(board) })
      const selector = asked.selector ?? ''
      if ('error' in found) {
        if (found.error === 'empty') return { status: 422, body: { error: `the first element ${selector} matches has no size: is it hidden?`, reason: 'empty', ...about } }
        return { status: 404, body: { error: found.invalid ? `${selector} isn't a CSS selector` : `no element matches ${selector}`, reason: 'selector', ...about } }
      }
      const box = clipToFrame(found.box, page)
      if (box === null) {
        const { x, y } = found.box
        return { status: 422, body: { error: `the first element ${selector} matches is outside the frame, at ${x},${y} (the frame is ${page.width} × ${page.height})`, reason: 'outside', ...about } }
      }
      const scale = shotScale(box, asked)
      const png = await page.screenshot(box, scale)
      const size = pngSize(png) ?? { width: Math.round(box.width * scale), height: Math.round(box.height * scale) }
      return { status: 200, body: { png: Buffer.from(png).toString('base64'), ...size, box, scale, matches: found.matches, ...about } }
    })
    sendJson(response, status, body)
  } catch (error) {
    if (signal.aborted) return // the asker went
    if (error instanceof NoBrowser) {
      sendJson(response, 503, { error: `needs Chrome, Chromium or Edge: ${error.message}` })
      return
    }
    if (error instanceof TimeUp) {
      sendJson(response, 504, { error: error.message, reason: 'timeout' })
      return
    }
    throw error
  }
}

/** A shot's request, checked; an Error says what's wrong with it. */
export function shotRequest(body: Record<string, unknown>): ShotRequest {
  const { design, selector, scale, max } = body
  if (typeof design !== 'string' || design === '') throw new Error('design must be the id of a design on the canvas')
  if (selector !== undefined && (typeof selector !== 'string' || selector.trim() === '')) throw new Error('selector must be a CSS selector')
  for (const [name, value] of [
    ['scale', scale],
    ['max', max],
  ] as const) {
    if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)) throw new Error(`${name} must be a number above 0`)
  }
  return {
    design,
    ...(selector === undefined ? {} : { selector: selector as string }),
    ...(scale === undefined ? {} : { scale: scale as number }),
    ...(max === undefined ? {} : { max: max as number }),
  }
}

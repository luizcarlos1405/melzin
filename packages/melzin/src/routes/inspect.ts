// POST /__melzin/inspect: a design's elements as rows, for `melzin inspect`. The design loads in a tab
// of its own (canvas/server/pages.ts), and the inspector measures them (canvas/client/inspect.ts).
//
//   {"design": "src-poll--as-designed:mobile", "selector": ".option", "styles": ["font-size", "gap"], "depth": 3}
//
//   200 {"width": 390, "height": 612, "kind": "element", "selector": ".option", "matches": 3, "rows": […], "more": 0, "said": {…}, "cause": null}
//   400 a body it can't read
//   404 no such design on the canvas, or no element matches: `reason` says which
//   503 no browser it can drive
//   504 the page didn't answer in time: `error` says what it was asked
//
// `said` is what the page says about itself, and `cause` why its story didn't load (causes.ts); an
// answer of 404 for the element has them too.

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { InspectOptions } from '../canvas/core/inspector.ts'
import { NoBrowser, TimeUp } from '../canvas/server/pages.ts'
import { frameSays } from './causes.ts'
import { closed, readJson, sendJson } from './http.ts'
import type { RoutesContext, Shared } from './index.ts'
import { servedOf } from './served.ts'

/** What an inspection asks for. */
export interface InspectRequest extends Pick<InspectOptions, 'selector' | 'styles' | 'depth'> {
  design: string
}

export async function route(request: IncomingMessage, response: ServerResponse, context: RoutesContext, shared: Shared): Promise<void> {
  let asked: InspectRequest
  try {
    asked = inspectRequest(await readJson(request))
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
  const { design: _, ...options } = asked
  const signal = closed(response)
  try {
    const { status, body } = await shared.pages().use(design, { scheme: design.scheme ?? 'light', signal }, async (page) => {
      const about = await frameSays(page, context)
      const inspection = await page.call('inspect', { ...options, ...servedOf(board) })
      if ('error' in inspection) {
        const selector = asked.selector ?? ''
        return { status: 404, body: { error: inspection.invalid ? `${selector} isn't a CSS selector` : `no element matches ${selector}`, reason: 'selector', ...about } }
      }
      return { status: 200, body: { width: page.width, height: page.height, ...inspection, ...about } }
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

/** An inspection's request, checked; an Error says what's wrong with it. */
export function inspectRequest(body: Record<string, unknown>): InspectRequest {
  const { design, selector, styles, depth } = body
  if (typeof design !== 'string' || design === '') throw new Error('design must be the id of a design on the canvas')
  if (selector !== undefined && (typeof selector !== 'string' || selector.trim() === '')) throw new Error('selector must be a CSS selector')
  if (styles !== undefined && !(Array.isArray(styles) && styles.every((name) => typeof name === 'string' && name !== ''))) throw new Error('styles must be a list of CSS properties')
  if (depth !== undefined && !(typeof depth === 'number' && Number.isInteger(depth) && depth >= 0)) throw new Error('depth must be a whole number of levels')
  return {
    design,
    ...(selector === undefined ? {} : { selector: selector as string }),
    ...(styles === undefined ? {} : { styles: styles as string[] }),
    ...(depth === undefined ? {} : { depth: depth as number }),
  }
}

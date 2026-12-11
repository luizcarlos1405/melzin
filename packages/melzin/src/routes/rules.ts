// GET /__melzin/rules.json: what breaks the isolation rules in the views and in what they import, read
// from the files as they are now (rules/build.ts). POST {"stories": ["src/Poll.stories.ts:AsDesigned", …]}:
// the same in those stories' views only, as a check of some stories asks, which reads only those views.
// It needs no browser.

import type { IncomingMessage, ServerResponse } from 'node:http'
import { buildRules } from '../rules/build.ts'
import { readJson, sendJson } from './http.ts'
import type { RoutesContext, Shared } from './index.ts'

const ASK = 'say whose views to check, as JSON: {"stories": ["<story file>:<export>", …]}'

export async function route(request: IncomingMessage, response: ServerResponse, context: RoutesContext, shared: Shared): Promise<void> {
  if (request.method !== 'POST') {
    sendJson(response, 200, await buildRules(context, shared.reads()))
    return
  }
  let stories: unknown
  try {
    ;({ stories } = await readJson(request))
  } catch {
    sendJson(response, 400, { error: ASK })
    return
  }
  if (!Array.isArray(stories) || stories.some((story) => typeof story !== 'string')) {
    sendJson(response, 400, { error: ASK })
    return
  }
  sendJson(response, 200, await buildRules(context, shared.reads(), new Set(stories as string[])))
}

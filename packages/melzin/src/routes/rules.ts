// GET /__melzin/rules.json: what breaks the isolation rules in the views and in what they import, read
// from the files as they are now (rules/build.ts). It needs no browser.

import type { IncomingMessage, ServerResponse } from 'node:http'
import { buildRules } from '../rules/build.ts'
import { sendJson } from './http.ts'
import type { RoutesContext } from './index.ts'

export async function route(_request: IncomingMessage, response: ServerResponse, context: RoutesContext): Promise<void> {
  sendJson(response, 200, await buildRules(context))
}

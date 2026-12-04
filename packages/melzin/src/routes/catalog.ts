// GET /__melzin/catalog.json: what the views share, read from the files as they are now
// (catalog/build.ts). It needs no browser.

import type { IncomingMessage, ServerResponse } from 'node:http'
import { buildCatalog } from '../catalog/build.ts'
import { sendJson } from './http.ts'
import type { RoutesContext } from './index.ts'

export async function route(_request: IncomingMessage, response: ServerResponse, context: RoutesContext): Promise<void> {
  sendJson(response, 200, await buildCatalog(context))
}

// GET /__melzin/catalog.json: what the views share. Not built yet: it answers 501.

import type { IncomingMessage, ServerResponse } from 'node:http'
import { sendJson } from './http.ts'

export async function route(_request: IncomingMessage, response: ServerResponse): Promise<void> {
  sendJson(response, 501, { error: "melzin catalog isn't built yet" })
}

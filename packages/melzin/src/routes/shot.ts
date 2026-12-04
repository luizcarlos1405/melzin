// POST /__melzin/shot: a PNG of a design, or of one element in it. Not built yet: it answers 501.

import type { IncomingMessage, ServerResponse } from 'node:http'
import { sendJson } from './http.ts'

export async function route(_request: IncomingMessage, response: ServerResponse): Promise<void> {
  sendJson(response, 501, { error: "melzin shot isn't built yet" })
}

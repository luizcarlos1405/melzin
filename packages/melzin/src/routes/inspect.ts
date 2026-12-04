// POST /__melzin/inspect: a design's elements, as rows. Not built yet: it answers 501.

import type { IncomingMessage, ServerResponse } from 'node:http'
import { sendJson } from './http.ts'

export async function route(_request: IncomingMessage, response: ServerResponse): Promise<void> {
  sendJson(response, 501, { error: "melzin inspect isn't built yet" })
}

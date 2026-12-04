// POST /__melzin/check: checks designs, a line for each as it's done. Not built yet: it answers 501.

import type { IncomingMessage, ServerResponse } from 'node:http'
import { sendJson } from './http.ts'

export async function route(_request: IncomingMessage, response: ServerResponse): Promise<void> {
  sendJson(response, 501, { error: "melzin check isn't built yet" })
}

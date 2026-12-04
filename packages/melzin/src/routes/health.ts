// GET /__melzin/health.json: which Melzin answers, so that a command finds the one running for its
// project (commands/project.ts): its version, its root, its config and its process.

import type { IncomingMessage, ServerResponse } from 'node:http'
import { sendJson } from './http.ts'
import type { RoutesContext } from './index.ts'

export interface Health {
  /** Melzin's version: a command uses only a server of its own version. */
  melzin: string
  /** The project's root: absolute, a real path. */
  root: string
  /** The config file's absolute path, a real path, or null for none. */
  config: string | null
  pid: number
}

export function healthOf(context: Pick<RoutesContext, 'version' | 'root' | 'configFile'>): Health {
  return { melzin: context.version, root: context.root, config: context.configFile() ?? null, pid: process.pid }
}

export async function route(_request: IncomingMessage, response: ServerResponse, context: RoutesContext): Promise<void> {
  sendJson(response, 200, healthOf(context))
}

// GET /__melzin/views.json: the views, each with its stories as `file:Export`, for the commands to know a
// view by its file. It only resolves the component each story file shows (views.ts), and reads no view, so a
// check of some stories asks for the rules of their views alone.

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { KnownView } from '../commands/addresses.ts'
import { projectViews } from '../rules/build.ts'
import { pathsFrom } from '../views.ts'
import { sendJson } from './http.ts'
import type { RoutesContext } from './index.ts'

/** What it answers. */
export interface ViewsJson {
  views: KnownView[]
}

export async function route(_request: IncomingMessage, response: ServerResponse, context: RoutesContext): Promise<void> {
  const paths = pathsFrom(context)
  const views = await projectViews(context, context.vite(), paths)
  const known = [...views].map(([file, stories]) => ({ file: paths.show(file), stories })).sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
  sendJson(response, 200, { views: known } satisfies ViewsJson)
}

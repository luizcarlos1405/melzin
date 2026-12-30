// GET /__melzin/takes.json?file=src/Poll.stories.ts: what each prop of the view that a story file shows can
// be, by its types (analyzer/shape.ts), for its frames to say so to a panel, which gives each arg a control
// of its own; and what it keys its lists by (analyzer/each-keys.ts), for a new item to have its own. The
// check asks for the types too, for what to change (limits.ts). The view, and the files that it uses and
// that its types come from, are read as they are now.

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ListKey } from '../analyzer/each-keys.ts'
import type { Fields } from '../analyzer/shape.ts'
import { filesUsed } from '../rules/graph.ts'
import { typeSources, viewFields, type TypeSources } from '../shapes.ts'
import type { StoryFile } from '../stories.ts'
import { pathsFrom, storyComponent } from '../views.ts'
import { sendJson } from './http.ts'
import type { RoutesContext, Shared } from './index.ts'

/** What it answers. */
export interface TakesJson {
  /** What each prop can be, by its name; left out when the view can't be read. */
  props?: Fields | undefined
  /** What the view, and those it uses, key their lists by. */
  keys: ListKey[]
}

/** The file of the view that a stories file shows, absolute; undefined when it names none that's there. */
async function viewOf(file: StoryFile, context: RoutesContext): Promise<string | undefined> {
  return (await storyComponent(context.vite(), pathsFrom(context).root, file)).files.at(-1)
}

/** The project's files, for what a view takes: read once while they stay as they are. */
function sourcesOf(context: RoutesContext, shared: Shared): TypeSources {
  const { show } = pathsFrom(context)
  return typeSources(context.vite(), (path) => shared.reads().read(path, show(path)))
}

/** What the view that a stories file shows takes, by its types; undefined when they can't be read. */
export async function takenBy(file: StoryFile, context: RoutesContext, shared: Shared): Promise<Fields | undefined> {
  const view = await viewOf(file, context)
  return view === undefined ? undefined : viewFields(view, sourcesOf(context, shared))
}

/** What the view that a stories file shows keys its lists by, and the views it uses, at any depth, once each. */
async function keysOf(file: StoryFile, context: RoutesContext, shared: Shared): Promise<ListKey[]> {
  const view = await viewOf(file, context)
  if (view === undefined) return []
  const { read, resolve } = sourcesOf(context, shared)
  const targetOf = async (specifier: string, importer: string) => {
    const path = await resolve(specifier, importer)
    return path === undefined ? 'elsewhere' : { file: path }
  }
  const keys = (await filesUsed(view, { read, resolve: targetOf })).flatMap((used) => used.keys ?? [])
  return [...new Map(keys.map((key) => [JSON.stringify(key), key])).values()]
}

export async function route(request: IncomingMessage, response: ServerResponse, context: RoutesContext, shared: Shared): Promise<void> {
  const name = new URL(request.url ?? '/', 'http://melzin.invalid').searchParams.get('file') ?? ''
  const file = context.index.get(name)
  if (file === undefined) {
    sendJson(response, 404, { error: `${JSON.stringify(name)} isn't a story file` })
    return
  }
  const [props, keys] = await Promise.all([takenBy(file, context, shared), keysOf(file, context, shared)])
  sendJson(response, 200, { props, keys } satisfies TakesJson)
}

// POST /__melzin/changed {"files": ["/home/ana/poll/src/Poll.svelte", …]}: the story files and HTML
// designs that these files touch, for `melzin check --changed`, once git has said which files changed,
// deleted ones too, by their whole paths. The server reads what the designs load (changes/build.ts),
// and touched.ts says which:
//
//   {"all": null, "storyFiles": ["src/Poll.stories.ts"], "designs": []}
//   {"all": {"file": "melzin.preview.ts", "why": "it's the preview file, which every story loads"}, "storyFiles": […], "designs": […]}
//   {"all": {"file": "src/hero.png", "why": "Melzin can't tell which designs load it, and a page can load it by its address"}, …}
//
// A view with no stories file, and a page that's a view, is its own story file. Which of the files are
// deleted, and which are folders, as a git submodule is, it finds on the disk. It needs no browser.

import { statSync, type Stats } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { isAbsolute } from 'node:path'
import { buildLoads } from '../changes/build.ts'
import { touched, type Touched } from '../changes/touched.ts'
import { pathsFrom } from '../views.ts'
import { readJson, sendJson } from './http.ts'
import type { RoutesContext, Shared } from './index.ts'

/** What it answers. */
export interface ChangedJson {
  all: Touched['all'] | null
  storyFiles: string[]
  designs: string[]
}

const ASK = 'say which files changed, by their whole paths, as JSON: {"files": ["/…/src/Poll.svelte", …]}'

export async function route(request: IncomingMessage, response: ServerResponse, context: RoutesContext, shared: Shared): Promise<void> {
  let files: unknown
  try {
    ;({ files } = await readJson(request))
  } catch {
    sendJson(response, 400, { error: ASK })
    return
  }
  if (!Array.isArray(files) || files.some((file) => typeof file !== 'string' || !isAbsolute(file))) {
    sendJson(response, 400, { error: ASK })
    return
  }
  const paths = pathsFrom(context)
  const changed = new Set<string>()
  const gone = new Set<string>()
  const folders = new Set<string>()
  for (const path of files as string[]) {
    const file = paths.show(path)
    changed.add(file)
    const stats = statOf(path)
    if (stats === undefined) gone.add(file)
    else if (stats.isDirectory()) folders.add(file)
  }
  const found = touched([...changed], await buildLoads(context, shared.reads()), { gone, folders })
  sendJson(response, 200, { all: found.all ?? null, storyFiles: found.storyFiles, designs: found.designs } satisfies ChangedJson)
}

/** What's at a path now: undefined for nothing, as when a folder above it is a file now. */
function statOf(path: string): Stats | undefined {
  try {
    return statSync(path, { throwIfNoEntry: false })
  } catch {
    return undefined
  }
}

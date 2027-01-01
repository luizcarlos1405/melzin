// The module that the frames of a story file load, which the server writes (server.ts), in Vite's module graph: which one
// it is, the frames that load a module of the project's, through those that import it, and the modules that none of them
// load.

import type { EnvironmentModuleGraph, EnvironmentModuleNode } from 'vite'

/** The address of the frames' modules, each with its story file in its query. */
export const FRAME_MODULE = '/@melzin/frame.js'
/** What Vite adds to the address of a file that a worker runs. */
const WORKER = /[?&]worker_file\b/

/** The story file whose frames load a module, by the module's id, from the root; undefined for any other module. */
export function frameFile(id: string | null): string | undefined {
  if (id?.startsWith(`\0${FRAME_MODULE}?`) !== true) return undefined
  return new URLSearchParams(id.slice(id.indexOf('?') + 1)).get('file') ?? ''
}

/** The frames' modules that load a module, through those that import it. */
export function framesAbove(module: EnvironmentModuleNode, seen = new Set<EnvironmentModuleNode>()): EnvironmentModuleNode[] {
  if (seen.has(module)) return []
  seen.add(module)
  if (frameFile(module.id) !== undefined) return [module]
  return [...module.importers].flatMap((importer) => framesAbove(importer, seen))
}

/** What Vite tells the pages of as files are saved, and what it can't tell them. */
export interface Told {
  modules: EnvironmentModuleNode[]
  /** The addresses of the modules that nothing imports: a page that has one loaded it by its address, if not before its import went. */
  addresses: string[]
}

/**
 * Has Vite take the modules that nothing imports for ones that were never loaded, those above these modules among them: a
 * component left unused, what only a file that's gone used, a plain page's own script, which the canvas loads again, or one
 * that a view adds to its page. Vite would find nobody above one to take a change in place, and have every page load again at
 * each save of what it imports. One that's imported again is read anew. Above a module that takes its own changes in place,
 * as a stylesheet does, Vite doesn't look.
 */
export function letGo(modules: Iterable<EnvironmentModuleNode>, graph: Pick<EnvironmentModuleGraph, 'invalidateModule'>): Told {
  const seen = new Set<EnvironmentModuleNode>()
  const addresses: string[] = []
  const look = (module: EnvironmentModuleNode) => {
    if (seen.has(module) || module.isSelfAccepting === true) return
    seen.add(module)
    for (const importer of module.importers) look(importer)
    if (!isLoose(module)) return
    graph.invalidateModule(module)
    module.isSelfAccepting = undefined
    if (module.id !== null) addresses.push(module.url)
  }
  for (const module of modules) look(module)
  // Vite takes none of what a stylesheet imports for never loaded, as those have no id
  return { modules: [...modules].filter((module) => module.id !== null || !isLoose(module)), addresses }
}

/** Whether nothing imports a module that takes no change by itself, as the frames' modules do. A worker starts from its own file, and the pages load again for that. */
function isLoose(module: EnvironmentModuleNode): boolean {
  return module.importers.size === 0 && module.isSelfAccepting !== true && !WORKER.test(module.url)
}

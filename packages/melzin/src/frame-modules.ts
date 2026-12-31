// The module that the frames of a story file load, which the server writes (server.ts), in Vite's module graph: which one
// it is, and the frames that load a module of the project's, through those that import it.

import type { EnvironmentModuleNode } from 'vite'

/** The address of the frames' modules, each with its story file in its query. */
export const FRAME_MODULE = '/@melzin/frame.js'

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

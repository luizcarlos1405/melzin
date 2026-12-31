// How Melzin's server serves the designs' pages, for what check, shot and inspect find in them: the
// canvas knows no server and no framework, so the routes tell it. Vite's names for what it serves and
// its error overlay, Melzin's own modules and a frame's copies of its errors, and the class names the
// pages' build makes up, which the board says.

import type { Where } from '../canvas/core/checks.ts'
import type { Served } from '../canvas/core/inspector.ts'
import type { Board } from '../canvas/core/types.ts'
import { answeredBy } from '../served.ts'
import type { RoutesContext } from './index.ts'

/** How the server names what it serves, for the problems (canvas/core/checks.ts). */
export const NAMING: Required<Omit<Where, 'origin' | 'root' | 'answeredBy'>> = {
  // Vite's client and the modules it serves by id, and Melzin's frame module and routes
  ownPaths: ['/@vite/', '/@id/', '/@melzin/', '/__melzin/'],
  // Where Vite serves a file by its absolute path: one outside the root's addresses
  filePaths: '/@fs/',
  // The time Vite adds to a module's address after a save, and import
  addedQuery: ['t', 'import'],
  // A frame's copies of its own errors, and what Vite's client says in every page
  ownLines: ['[melzin] ', '[vite] '],
}

/** Vite's error overlay, which it shows in every page connected to it when any module fails. */
const OVERLAYS = ['vite-error-overlay']

/** Where a design's page came from, and how the server names what it serves. */
export function whereOf(context: RoutesContext): Where {
  const { root } = context
  return { origin: context.origin(), root, ...NAMING, answeredBy: (path) => answeredBy(path, { root, publicDir: context.vite().config.publicDir || false }) }
}

/** What the inspector is told of the board's pages: the class names their build makes up, and Vite's overlay. */
export function servedOf(board: Board): Served {
  return { overlays: [...OVERLAYS], ...(board.generatedClasses === undefined ? {} : { generatedClasses: board.generatedClasses }) }
}

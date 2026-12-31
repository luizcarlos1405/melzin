// Checks the isolation rules in the server, which knows the views and where Vite resolves what they
// import. The shell around follow.ts, which decides: it resolves the files every time it's asked, and
// reads again those that changed (reads.ts), so the answer is never out of date.

import { isAbsolute } from 'node:path'
import { normalizePath, type Rolldown, type ViteDevServer } from 'vite'
import type { RoutesContext } from '../routes/index.ts'
import { findViews, packageOf, pathsFrom, type Paths } from '../views.ts'
import { checkRules, type Target } from './follow.ts'
import type { SourceReads } from './reads.ts'
import type { RulesJson } from './types.ts'

/** What breaks the rules in every view, or in the views of these stories (`file:Export`) when it's given. */
export async function buildRules(context: RoutesContext, reads: SourceReads, stories?: ReadonlySet<string>): Promise<RulesJson> {
  const vite = context.vite()
  const paths = pathsFrom(context)
  const views = await projectViews(context, vite, paths)
  const others = new Set<string>()
  for (const [file, shown] of views) {
    if (stories === undefined || shown.some((story) => stories.has(story))) continue
    views.delete(file)
    others.add(file)
  }
  const project = { show: paths.show, read: (file: string) => reads.read(file, paths.show(file)), resolve: (specifier: string, importer: string) => targetOf(vite, specifier, importer) }
  return checkRules(views, project, others)
}

/** The project's views, by file (absolute), each with its stories as `file:Export`: a package's aren't the project's to fix. */
export async function projectViews(context: RoutesContext, vite: ViteDevServer, paths: Paths): Promise<Map<string, string[]>> {
  // The story files whose view can't be found: the catalog says them, and their stories fail the check
  const views = await findViews(context.index.files(), vite, paths, [])
  for (const file of views.keys()) if (packageOf(file) !== undefined) views.delete(file)
  return views
}

/** Where an import leads, resolved as the frames resolve it: with the config's aliases, $lib, tsconfig paths and Meteor's /imports. */
async function targetOf(vite: ViteDevServer, specifier: string, importer: string): Promise<Target> {
  if (specifier.includes('?')) return 'elsewhere' // its text or its address, not its code: ./Poll.svelte?raw
  const resolved = await vite.environments.client.pluginContainer.resolveId(specifier, importer).catch(() => null)
  if (resolved === null || isMissing(resolved)) return 'nowhere'
  const file = normalizePath(resolved.id.replace(/[?#].*$/, ''))
  return !resolved.external && isAbsolute(file) && isProjects(file, vite.config.cacheDir) ? { file } : 'elsewhere'
}

/** Whether Vite's answer stands for what isn't there: one of Node's modules, which it gives the browser empty, or an alias that leads to no file. */
export function isMissing({ id, meta }: Rolldown.PartialResolvedId): boolean {
  return id.startsWith('__vite-browser-external') || meta?.['vite:alias']?.noResolved === true
}

/**
 * Whether a file is the project's own. An installed package's isn't: it's in node_modules, or bundled in
 * Vite's cache folder, which can be anywhere. A package of the same workspace is, as it is to Vite: its link
 * leads to its real folder, and what's wrong there can be fixed there.
 */
export function isProjects(file: string, cacheDir: string): boolean {
  return packageOf(file) === undefined && !file.startsWith(`${normalizePath(cacheDir)}/`)
}

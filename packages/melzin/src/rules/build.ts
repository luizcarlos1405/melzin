// Checks the isolation rules in the server, which knows the views and where Vite resolves what they
// import. The shell around follow.ts, which decides: it reads and resolves the files, every time it's
// asked, so the answer is never out of date.

import { readFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { normalizePath, type Rolldown, type ViteDevServer } from 'vite'
import { readSource } from '../analyzer/index.ts'
import type { RoutesContext } from '../routes/index.ts'
import { findViews, packageOf, pathsFrom } from '../views.ts'
import { checkRules, type Target } from './follow.ts'
import type { RulesJson } from './types.ts'

export async function buildRules(context: RoutesContext): Promise<RulesJson> {
  const vite = context.vite()
  const paths = pathsFrom(context)
  // The story files whose view can't be found: the catalog says them, and their stories fail the check
  const views = await findViews(context, vite, paths, [])
  for (const file of views.keys()) if (packageOf(file) !== undefined) views.delete(file)
  return checkRules(views, {
    show: paths.show,
    async read(file) {
      const source = await readFile(file, 'utf8').catch(() => undefined)
      return source === undefined ? undefined : readSource(paths.show(file), source, context.root)
    },
    resolve: (specifier, importer) => targetOf(vite, specifier, importer),
  })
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
function isMissing({ id, meta }: Rolldown.PartialResolvedId): boolean {
  return id.startsWith('__vite-browser-external') || meta?.['vite:alias']?.noResolved === true
}

/**
 * Whether a file is the project's own. An installed package's isn't: it's in node_modules, or bundled in
 * Vite's cache folder, which can be anywhere. A package of the same workspace is, as it is to Vite: its link
 * leads to its real folder, and what's wrong there can be fixed there.
 */
function isProjects(file: string, cacheDir: string): boolean {
  return packageOf(file) === undefined && !file.startsWith(`${normalizePath(cacheDir)}/`)
}

// Checks the isolation rules in the server, which knows the views and where Vite resolves what they
// import. The shell around follow.ts, which decides: it reads and resolves the files, every time it's
// asked, so the answer is never out of date.

import { readFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { normalizePath, type ViteDevServer } from 'vite'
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

async function targetOf(vite: ViteDevServer, specifier: string, importer: string): Promise<Target> {
  if (specifier.includes('?')) return 'elsewhere' // its text or its address, not its code: ./Poll.svelte?raw
  const resolved = await vite.environments.client.pluginContainer.resolveId(specifier, importer).catch(() => null)
  // Vite gives the browser an empty module for one of Node's, which throws when it's used
  if (resolved === null || resolved.id.startsWith('__vite-browser-external')) return 'nowhere'
  const file = normalizePath(resolved.id.replace(/[?#].*$/, ''))
  const isProjects = !resolved.external && isAbsolute(file) && packageOf(file) === undefined && !file.startsWith(`${normalizePath(vite.config.cacheDir)}/`)
  return isProjects ? { file } : 'elsewhere'
}

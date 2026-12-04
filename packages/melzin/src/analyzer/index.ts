// Reads a view's file for what the catalog lists, with the analyzer its extension calls for. Only
// Svelte's exists (decision 11): it's loaded when a view needs it, so nothing else loads Svelte's
// compiler.

import type { ViewInfo, ViewProblem } from './types.ts'

export type { ViewInfo, ViewProblem }

/**
 * What a view's file says: `file` is its path (from the project's root, for the messages), `source`
 * its text, and `root` the project's root, whose own Svelte reads it. Never throws: a view it can't
 * read at all is a problem, in a sentence.
 */
export async function analyzeView(file: string, source: string, root: string): Promise<ViewInfo | ViewProblem> {
  if (!file.endsWith('.svelte')) return { problem: "it isn't a .svelte file: Melzin reads Svelte views only" }
  const { analyzeSvelte, loadCompiler } = await import('./svelte.ts')
  let compiler: Awaited<ReturnType<typeof loadCompiler>>
  try {
    compiler = await loadCompiler(root)
  } catch (error) {
    return { problem: `Svelte's compiler couldn't load from ${root}: ${messageOf(error)}` }
  }
  try {
    return analyzeSvelte(compiler, source, file)
  } catch (error) {
    return { problem: messageOf(error) }
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

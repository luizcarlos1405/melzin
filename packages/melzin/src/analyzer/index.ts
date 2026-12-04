// Reads a view's file for what the catalog lists, with the analyzer its extension calls for, and
// says what else the catalog needs to know of the views' framework: which files are views, and the
// icon packages made for them. Only Svelte's analyzer exists (decision 11): it's loaded when a view
// needs it, so nothing else loads Svelte's compiler.

import type { IconPackage, ViewInfo, ViewProblem } from './types.ts'

export type { IconPackage, ViewInfo, ViewProblem }

/** The extensions of the files the analyzer reads as views. */
export const VIEW_EXTENSIONS: readonly string[] = ['.svelte']

/** The icon packages made for the views, by the name they're imported by. */
export const ICON_PACKAGES: readonly IconPackage[] = [
  { name: '@lucide/svelte' },
  { name: 'lucide-svelte' },
  { name: '@tabler/icons-svelte' },
  { name: 'phosphor-svelte' },
  { name: '@iconify/svelte' },
  // Its Icon takes the icon as a prop
  { name: 'svelte-hero-icons', helpers: ['Icon'] },
]

/** Whether a file is a view's, one the analyzer reads. */
export function isView(file: string): boolean {
  return VIEW_EXTENSIONS.some((extension) => file.endsWith(extension))
}

/**
 * What a view's file says: `file` is its path (from the project's root, for the messages), `source`
 * its text, and `root` the project's root, whose own Svelte reads it. Never throws: a view it can't
 * read at all is a problem, in a sentence.
 */
export async function analyzeView(file: string, source: string, root: string): Promise<ViewInfo | ViewProblem> {
  if (!isView(file)) return { problem: "it isn't a .svelte file: Melzin reads Svelte views only" }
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

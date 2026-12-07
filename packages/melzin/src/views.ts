// The views: the components the story files show, found where the server knows how Vite resolves a
// story file's imports, as its frames do (the config's aliases, $lib, tsconfig paths, Meteor's
// /imports). For the catalog and for the rules.

import { readFile } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import { normalizePath, parseSync, type ViteDevServer } from 'vite'
import { isView, VIEW_EXTENSIONS } from './analyzer/index.ts'
import type { RoutesContext } from './routes/index.ts'
import type { StoryFile } from './stories.ts'

/** The modules a component's import is followed through at most, to the file it's written in. */
const MOST_HOPS = 4

/** Paths as they're shown: from the project's root, as the index has it or with its links followed. */
export interface Paths {
  root: string
  show(path: string): string
}

export function pathsFrom(context: RoutesContext): Paths {
  const roots = [...new Set([context.index.root, context.root])]
  return {
    root: context.index.root,
    show(path) {
      for (const root of roots) {
        const from = relative(root, path)
        if (from !== '' && from !== '..' && !from.startsWith(`..${sep}`) && !isAbsolute(from)) return from.split(sep).join('/')
      }
      return normalizePath(path)
    },
  }
}

/** The views the story files show, by file (absolute), each with its stories as `file:Export`. */
export async function findViews(context: RoutesContext, vite: ViteDevServer, paths: Paths, problems: { file: string; message: string }[]): Promise<Map<string, string[]>> {
  const views = new Map<string, string[]>()
  for (const storyFile of context.index.files()) {
    if (storyFile.stories.length === 0) continue // the index says what's wrong with it
    const { component } = storyFile
    if (component === undefined) {
      problems.push({ file: storyFile.file, message: "its default export names no component it imports, so the catalog can't find its view" })
      continue
    }
    const path = await componentFile(vite, component, join(paths.root, storyFile.file))
    if (path === undefined) {
      problems.push({ file: storyFile.file, message: `${component.name} comes from ${component.specifier}, which doesn't resolve to a file` })
      continue
    }
    if (!isView(path)) {
      const message = `${component.name} comes from ${component.specifier}, which leads to ${paths.show(path)}, not a ${VIEW_EXTENSIONS.join(' or ')} file, so the catalog can't read its view`
      problems.push({ file: storyFile.file, message })
      continue
    }
    views.set(path, [...(views.get(path) ?? []), ...storyFile.stories.map((story) => `${story.file}:${story.story}`)])
  }
  return views
}

/**
 * The file a story file's component is written in: its import resolved as the frames resolve it, then
 * followed through the modules that export it again, like a folder's index.ts. Undefined when it
 * doesn't resolve.
 */
async function componentFile(vite: ViteDevServer, component: NonNullable<StoryFile['component']>, importer: string): Promise<string | undefined> {
  let file = await resolvedFile(vite, component.specifier, importer)
  let name = component.imported
  for (let hop = 0; hop < MOST_HOPS && file !== undefined && /\.[cm]?[jt]sx?$/.test(file); hop++) {
    let source: string
    try {
      source = await readFile(file, 'utf8')
    } catch {
      return file
    }
    const from = reexported(file, source, name)
    const next = from === undefined ? undefined : await resolvedFile(vite, from.specifier, file)
    if (from === undefined || next === undefined) return file
    file = next
    name = from.imported
  }
  return file
}

/**
 * Where a module gets what it exports as `name`, when it exports it again: the specifier, and the
 * name that module exports it by. `export { default as Card } from './Card.svelte'`, or
 * `import Root from './button.svelte'` with `export { Root as Button }`. Undefined when it defines
 * it, or that can't be told.
 */
export function reexported(file: string, source: string, name: string): { specifier: string; imported: string } | undefined {
  let body: Node[]
  try {
    body = (parseSync(file, source).program as unknown as { body: Node[] }).body
  } catch {
    return undefined
  }
  const imports = new Map<string, { specifier: string; imported: string }>()
  for (const statement of body) {
    if (statement.type !== 'ImportDeclaration' || statement.importKind === 'type') continue
    for (const each of (statement.specifiers ?? []) as Node[]) {
      const imported = each.type === 'ImportDefaultSpecifier' ? 'default' : each.type === 'ImportSpecifier' ? nameOf(each.imported) : undefined
      if (imported !== undefined && each.importKind !== 'type') imports.set(each.local.name, { specifier: statement.source.value, imported })
    }
  }
  for (const statement of body) {
    if (statement.type === 'ExportNamedDeclaration' && statement.exportKind !== 'type') {
      const each = ((statement.specifiers ?? []) as Node[]).find((specifier) => nameOf(specifier.exported) === name)
      const local = nameOf(each?.local)
      if (each === undefined || local === undefined) continue
      return statement.source ? { specifier: statement.source.value, imported: local } : imports.get(local)
    }
    if (statement.type === 'ExportDefaultDeclaration' && name === 'default' && statement.declaration?.type === 'Identifier') return imports.get(statement.declaration.name)
  }
  return undefined
}

// The few ESTree shapes read in a module, loosely typed: Vite's parser returns oxc's ESTree.
interface Node {
  type: string
  [key: string]: any
}

/** A name in an import or an export: `Card`, or `'Card'`. */
function nameOf(node: Node | undefined): string | undefined {
  return typeof node?.name === 'string' ? node.name : typeof node?.value === 'string' ? node.value : undefined
}

/** A specifier resolved as the frames resolve it, from `importer`: the file, absolute, or undefined. */
export async function resolvedFile(vite: ViteDevServer, specifier: string, importer: string): Promise<string | undefined> {
  try {
    const resolved = await vite.environments.client.pluginContainer.resolveId(specifier, importer)
    if (resolved === null || resolved.external || resolved.id.startsWith('\0')) return undefined
    const id = resolved.id.replace(/[?#].*$/, '')
    return isAbsolute(id) ? id : undefined
  } catch {
    return undefined
  }
}

/** The package a file under node_modules is in, like `@fontsource/inter`; undefined for the project's own. */
export function packageOf(path: string): string | undefined {
  const normalized = normalizePath(path)
  const at = normalized.lastIndexOf('/node_modules/')
  if (at < 0) return undefined
  const parts = normalized.slice(at + '/node_modules/'.length).split('/')
  return parts[0]?.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

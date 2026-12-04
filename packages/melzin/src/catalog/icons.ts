// The icons the views use, so an agent reuses them rather than adds look-alikes: what they import
// from icon packages, every icon in the project's own icons folders they import from, and which views
// draw <svg> in their markup. The analyzer, which knows the views' framework, names the icon packages
// made for it. Pure: the catalog resolves the imports and lists the folders.

import { ICON_PACKAGES, VIEW_EXTENSIONS } from '../analyzer/index.ts'
import type { ImportInfo, ViewInfo } from '../analyzer/types.ts'
import type { Icons } from './types.ts'

/** unplugin-icons' imports, one per icon, whatever the framework: `~icons/<set>/<name>`. */
const ICONS_PREFIX = '~icons/'
/** What an icon's file ends with: a view's extension, an image's or a module's. */
const ICON_EXTENSIONS: readonly string[] = [...VIEW_EXTENSIONS, '.svg', '.js', '.ts', '.mjs']

export interface ViewImports {
  /** The view's file, from the root. */
  file: string
  info: Pick<ViewInfo, 'imports' | 'svgs'>
  /** Where its imports into icons folders resolve, by specifier: files from the root. */
  resolved?: Readonly<Record<string, string>>
}

/**
 * The icons of these views. `folders`: the files in each icons folder the views import from, by
 * folder, from the root.
 */
export function iconsOf(views: readonly ViewImports[], folders: Readonly<Record<string, readonly string[]>> = {}): Icons {
  const sets = new Map<string, Map<string, Set<string>>>() // package → icon → views
  const local = new Map<string, Set<string>>() // file → views
  for (const files of Object.values(folders)) for (const file of files) local.set(file, local.get(file) ?? new Set())
  for (const view of views) {
    for (const entry of view.info.imports) {
      const found = iconSet(entry)
      if (found !== undefined) {
        let icons = sets.get(found.package)
        if (icons === undefined) sets.set(found.package, (icons = new Map()))
        for (const name of found.icons) icons.set(name, (icons.get(name) ?? new Set()).add(view.file))
        continue
      }
      const file = view.resolved?.[entry.specifier]
      const folder = file === undefined ? undefined : iconsFolder(file)
      if (file === undefined || folder === undefined) continue
      // From a folder's index, the icons it names, when the folder has files by those names
      const named = isIndex(file) ? valueNames(entry).flatMap((name) => matching(name, folders[folder] ?? [])) : []
      for (const each of named.length > 0 ? named : [file]) local.set(each, (local.get(each) ?? new Set()).add(view.file))
    }
  }
  return {
    sets: [...sets]
      .sort(([a], [b]) => byName(a, b))
      .map(([name, icons]) => ({ package: name, icons: [...icons].sort(([a], [b]) => byName(a, b)).map(([icon, users]) => ({ name: icon, views: [...users].sort(byName) })) })),
    local: [...local].sort(([a], [b]) => byName(a, b)).map(([file, users]) => ({ file, views: [...users].sort(byName) })),
    inline: views.filter((view) => view.info.svgs > 0).map((view) => view.file).sort(byName),
  }
}

/** The icon package an import is from, and the icons it takes: undefined when it isn't one. */
export function iconSet(entry: ImportInfo): { package: string; icons: string[] } | undefined {
  const { specifier } = entry
  if (specifier.startsWith(ICONS_PREFIX)) {
    const [set, ...name] = specifier.slice(ICONS_PREFIX.length).split('/')
    return set ? { package: `${ICONS_PREFIX}${set}`, icons: name.length > 0 ? [stripExtension(name.join('/'))] : valueNames(entry) } : undefined
  }
  const known = ICON_PACKAGES.find((each) => specifier === each.name || specifier.startsWith(`${each.name}/`))
  if (known === undefined) return undefined
  // One icon a file, like @lucide/svelte/icons/heart: the file names it
  if (specifier !== known.name) return { package: known.name, icons: [stripExtension(specifier.slice(specifier.lastIndexOf('/') + 1))] }
  // Not what draws no icon of its own, like an Icon that takes the icon as a prop
  return { package: known.name, icons: valueNames(entry).filter((icon) => !(known.helpers ?? []).includes(icon)) }
}

/** The nearest folder named icons that a file (from the root) is in; undefined for none, or one in a package. */
export function iconsFolder(file: string): string | undefined {
  const parts = file.split('/')
  if (parts.includes('node_modules')) return undefined
  for (let at = parts.length - 2; at >= 0; at--) if (/^icons$/i.test(parts[at]!)) return parts.slice(0, at + 1).join('/')
  return undefined
}

/** The names an import takes values by, as the module exports them: not its types or a namespace. */
function valueNames(entry: ImportInfo): string[] {
  return entry.names.filter((name) => !name.startsWith('type ') && !name.startsWith('* as ')).map((name) => name.split(' as ')[0]!.trim())
}

/** The files of a folder that an export's name stands for: Heart is Heart.svelte, heart.svg or heart-icon.svg. */
function matching(name: string, files: readonly string[]): string[] {
  const wanted = plain(name)
  return files.filter((file) => {
    const base = plain(stripExtension(file.slice(file.lastIndexOf('/') + 1)))
    return base === wanted || base.replace(/^icon|icon$/, '') === wanted.replace(/^icon|icon$/, '')
  })
}

function plain(name: string): string {
  return name.toLowerCase().replace(/[-_\s]/g, '')
}

function isIndex(file: string): boolean {
  return /(^|\/)index\.\w+$/.test(file)
}

function stripExtension(name: string): string {
  const file = name.replace(/\?.*$/, '')
  const extension = ICON_EXTENSIONS.find((each) => file.endsWith(each))
  return extension === undefined ? file : file.slice(0, -extension.length)
}

function byName(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

// The files the views load, and which of those they use: those where the names that their code imports are
// written. A module that exports a name again, like a folder's index.ts, only passes it on to who takes it
// there. So a view that takes one component from an index uses none of the others, though it loads them all.

import type { SourceRead } from '../analyzer/index.ts'
import { isAppModule, isMissed, type ValueImport } from '../analyzer/rules/script/imports.ts'

/** Where an import leads: to a file of the project's, to one the rules don't read (a package's, or one a plugin makes), or to nothing. */
export type Target = { file: string } | 'elsewhere' | 'nowhere'

export interface Project {
  /** A file read for the rules, undefined when it can't be. */
  read(file: string): Promise<SourceRead | undefined>
  resolve(specifier: string, importer: string): Promise<Target>
  /** A file's path as the report shows it: from the root. */
  show(file: string): string
}

/** A file that views load. */
export interface ProjectFile extends SourceRead {
  /** Its path, as the report shows it. */
  file: string
  /** The project's files that its imports lead to, by specifier. */
  targets: Map<string, string>
  /** Its imports of the app's modules that aren't there, which keep it from loading. */
  missing: ValueImport[]
  /** The files where what its own code imports is written. */
  uses: Set<string>
}

/** By path. A file that can't be read isn't there. */
export type Files = ReadonlyMap<string, ProjectFile>

/** A name in the file it's written in: 'vote', 'default', or '*' for the file as a whole. */
export interface Written {
  file: string
  name: string
}

/**
 * Every file the views load, at any depth. Each is read once. `every`: the project's views, when the
 * views are only some of them. A view that another loads can't have the app's modules either, so its
 * imports of them lead nowhere, as in a check of every view.
 */
export async function loadedFiles(views: ReadonlySet<string>, project: Project, every: ReadonlySet<string> = views): Promise<Files> {
  const files = new Map<string, ProjectFile>()
  const paths = new Set(views) // it grows while it's gone through
  for (const path of paths) {
    const read = await readIn(project, path)
    if (read === undefined) continue
    const file: ProjectFile = { ...read, file: project.show(path), targets: new Map(), missing: [], uses: new Set() }
    files.set(file.file, file)
    // From a view, the app's modules lead nowhere: it can't have them, even where they're there
    const targetOf = ({ specifier }: ValueImport) => (every.has(path) && isAppModule(specifier) ? 'nowhere' : project.resolve(specifier, path))
    const imports = await Promise.all(read.imports.map(async (each) => ({ each, target: await targetOf(each) })))
    for (const { each, target } of imports) {
      if (target === 'nowhere' && isMissed(each)) file.missing.push(each)
      if (typeof target !== 'object') continue
      file.targets.set(each.specifier, project.show(target.file))
      paths.add(target.file)
    }
  }
  for (const file of files.values()) file.uses = usesOf(file, files)
  return files
}

/** A file, read. When a rule fails on it, the error says which file that was. */
async function readIn(project: Project, path: string): Promise<SourceRead | undefined> {
  try {
    return await project.read(path)
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : String(error)} (in ${project.show(path)})`, { cause: error })
  }
}

function usesOf({ imports, targets }: ProjectFile, files: Files): Set<string> {
  const own = imports.filter((each) => !each.isPassedOn)
  return new Set(own.flatMap(({ specifier, names }) => names.flatMap((name) => filesWith(targets.get(specifier), name, files))))
}

/**
 * The files where what's taken from a file is written: one for a name, and for a module as a whole, the
 * module and what it passes on. `seen`: the modules taken whole, since they can import each other.
 */
function filesWith(file: string | undefined, name: string, files: Files, seen = new Set<string>()): string[] {
  const from = written(file, name, files)
  if (from === undefined) return []
  const module = files.get(from.file)
  if (from.name !== '*' || module === undefined || seen.has(from.file)) return [from.file]
  seen.add(from.file)
  const passedOn = module.imports.filter((each) => each.isPassedOn)
  return [from.file, ...passedOn.flatMap(({ specifier, names }) => names.flatMap((each) => filesWith(module.targets.get(specifier), each, files, seen)))]
}

/**
 * Where a name that a file exports is written: there, or in another file, through the modules that only
 * export it again. Undefined when a package has it, or it's only a type. `seen`: where it's been looked
 * for, since modules can import each other.
 */
export function written(file: string | undefined, name: string, files: Files, seen = new Set<string>()): Written | undefined {
  if (file === undefined || seen.has(`${name} ${file}`)) return undefined
  seen.add(`${name} ${file}`)
  const module = files.get(file)
  if (module?.exports === undefined || name === '*') return { file, name }
  const exported = module.exports.byName.get(name)
  if (exported !== undefined) return 'specifier' in exported ? written(module.targets.get(exported.specifier), exported.name, files, seen) : { file, name }
  if (name === 'default') return undefined // an export * leaves it out
  for (const specifier of module.exports.all) {
    const found = written(module.targets.get(specifier), name, files, seen)
    if (found !== undefined) return found
  }
  return undefined
}

/** The files that views use, at any depth, the views included. */
export function usedBy(views: Iterable<string>, files: Files): Set<string> {
  const used = new Set(views)
  for (const file of used) for (const each of files.get(file)?.uses ?? []) used.add(each)
  return used
}

/**
 * The files that a view uses, at any depth, with the view: those that usedBy finds, reading only the files
 * on the way to them. Of an index.ts with hundreds of components, that's the one that the view takes.
 */
export async function filesUsed(view: string, { read, resolve }: Pick<Project, 'read' | 'resolve'>): Promise<SourceRead[]> {
  const used = new Map<string, SourceRead>()
  const whole = new Set<string>()

  /** Where a name that a file imports is written, as `written` finds it. */
  const writtenIn = async (importer: string, specifier: string, name: string, seen = new Set<string>()): Promise<Written | undefined> => {
    const target = await resolve(specifier, importer)
    if (typeof target !== 'object' || seen.has(`${name} ${target.file}`)) return undefined
    const { file } = target
    seen.add(`${name} ${file}`)
    const exports = (await read(file))?.exports
    if (exports === undefined || name === '*') return { file, name }
    const exported = exports.byName.get(name)
    if (exported !== undefined) return 'specifier' in exported ? writtenIn(file, exported.specifier, exported.name, seen) : { file, name }
    if (name === 'default') return undefined
    for (const each of exports.all) {
      const found = await writtenIn(file, each, name, seen)
      if (found !== undefined) return found
    }
    return undefined
  }
  const use = async ({ file, name }: Written): Promise<void> => {
    const source = await read(file)
    if (source === undefined) return
    const isNew = !used.has(file)
    const isNewWhole = name === '*' && !whole.has(file)
    used.set(file, source)
    if (isNewWhole) whole.add(file)
    const taken = source.imports.filter(({ isPassedOn }) => (isPassedOn ? isNewWhole : isNew))
    await Promise.all(
      taken.flatMap(({ specifier, names }) =>
        names.map(async (each) => {
          const found = await writtenIn(file, specifier, each)
          if (found !== undefined) await use(found)
        }),
      ),
    )
  }
  await use({ file: view, name: 'default' })
  return [...used.values()]
}

/** The files a view loads, at any depth, nearest first, each with those in between. */
export function loadedBy(view: string, files: Files): Map<string, string[]> {
  const loaded = new Map<string, string[]>([[view, []]])
  for (const [file, through] of loaded) {
    for (const target of files.get(file)?.targets.values() ?? []) {
      if (!loaded.has(target)) loaded.set(target, file === view ? [] : [...through, file])
    }
  }
  loaded.delete(view)
  return loaded
}

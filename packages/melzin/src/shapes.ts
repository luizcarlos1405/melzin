// What a view takes, by the types it says (analyzer/shape.ts), through the project's files that they're
// imported from: the shell around it. Each import is resolved as the frames resolve it, and the files are
// read as the rules read them (rules/reads.ts), so one that didn't change isn't parsed again.

import type { SourceRead } from './analyzer/index.ts'
import { fieldsOf, type Fields, type TypeFile } from './analyzer/shape.ts'

/** The project's files, by their absolute paths. */
export interface TypeSources {
  /** A file as the analyzer reads it, undefined when it can't be. */
  read(path: string): Promise<SourceRead | undefined>
  /** Where an import leads: undefined when that isn't a file of the project's. */
  resolve(specifier: string, importer: string): Promise<string | undefined>
}

/** The files a view's types lead through, one after another, at most: past it, what's further is unknown. */
const MOST_ROUNDS = 24

/** The shape of each prop that the view in this file takes, by name; undefined when the file can't be read as one. */
export async function viewFields(view: string, sources: TypeSources): Promise<Fields | undefined> {
  const read = await sources.read(view)
  if (read?.takes === undefined) return undefined
  const { takes, types } = read
  const known = new Map<string, TypeFile | null>()
  const keyOf = (specifier: string, from: string) => `${from}\n${specifier}`
  const load = async (specifier: string, from: string): Promise<TypeFile | null> => {
    const path = await sources.resolve(specifier, from)
    const file = path === undefined ? undefined : await sources.read(path)
    return path === undefined || file === undefined ? null : { path, ...file.types }
  }
  for (let round = 1; ; round++) {
    const { fields, wanted } = fieldsOf(takes, { path: view, ...types }, (specifier, from) => known.get(keyOf(specifier, from)))
    if (wanted.length === 0 || round === MOST_ROUNDS) return fields
    await Promise.all(wanted.map(async ({ specifier, from }) => known.set(keyOf(specifier, from), await load(specifier, from))))
  }
}

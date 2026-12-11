// The project's files as the rules read them (the analyzer's readSource), kept while each stays as it
// was: by its size and times. The server reads the files again whenever it's asked, so an answer is never
// out of date, and one that didn't change since isn't parsed again: a check asks for what the stories
// load, then for the rules in their views, and the next check asks again.

import { readFile, stat } from 'node:fs/promises'
import { readSource, type SourceRead } from '../analyzer/index.ts'

export interface SourceReads {
  /** A file read for the rules, undefined when it can't be. `path`: absolute; `shown`: its path as the messages name it. */
  read(path: string, shown: string): Promise<SourceRead | undefined>
}

/** `root`: whose Svelte reads the views. */
export function sourceReads(root: string): SourceReads {
  const kept = new Map<string, { stamp: string; read: Promise<SourceRead | undefined> }>()
  return {
    async read(path, shown) {
      const stats = await stat(path).catch(() => undefined)
      if (stats === undefined) {
        kept.delete(path)
        return undefined
      }
      const stamp = `${stats.size} ${stats.mtimeMs} ${stats.ctimeMs} ${shown}`
      const found = kept.get(path)
      if (found?.stamp === stamp) return found.read
      const read = readFile(path, 'utf8').then(
        (source) => readSource(shown, source, root),
        () => undefined, // gone since, or a folder
      )
      kept.set(path, { stamp, read })
      // What couldn't be read for another reason, like Svelte's compiler not loading, is tried again
      read.catch(() => {
        if (kept.get(path)?.read === read) kept.delete(path)
      })
      return read
    },
  }
}

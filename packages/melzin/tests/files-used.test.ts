// The files that a view uses (src/rules/graph.ts), found in two ways: from all the files it loads, as the check's
// rules do with every view, and by reading only those on the way to them, for a panel that waits for one view's.

import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { readSource, type SourceRead } from '../src/analyzer/index.ts'
import { filesUsed, loadedFiles, usedBy, type Target } from '../src/rules/graph.ts'

const PACKAGE = join(import.meta.dir, '..')
const view = (...imports: string[]) => `<script lang="ts">\n${imports.join('\n')}\n</script>\n`

/** The files that View.svelte uses, found both ways, which have to agree, and those read on the shorter way. */
async function used(files: Record<string, string>): Promise<{ used: string[]; read: string[] }> {
  const all: Record<string, string> = { 'icons.ts': "export { default as Tick } from './Tick.svelte'\n", 'Tick.svelte': '<b></b>', 'Row.svelte': '<p></p>', 'Card.svelte': '<p></p>', ...files }
  const asked: string[] = []
  const pathOf = new Map<SourceRead, string>()
  const project = {
    async read(path: string) {
      asked.push(path)
      const text = all[path]
      const source = text === undefined ? undefined : await readSource(path, text, PACKAGE)
      if (source !== undefined) pathOf.set(source, path)
      return source
    },
    async resolve(specifier: string): Promise<Target> {
      if (!specifier.startsWith('./')) return 'elsewhere'
      const path = [specifier.slice(2), `${specifier.slice(2)}.ts`].find((path) => path in all)
      return path === undefined ? 'nowhere' : { file: path }
    },
    show: (path: string) => path,
  }
  const found = usedBy(['View.svelte'], await loadedFiles(new Set(['View.svelte']), project))
  asked.length = 0
  const names = (await filesUsed('View.svelte', project)).map((source) => pathOf.get(source)!).sort()
  // Data that a view imports is used too, and can't be read as code
  expect(names).toEqual([...found].filter((path) => !path.endsWith('.json')).sort())
  return { used: names, read: [...new Set(asked)].sort() }
}

describe('the files a view uses', () => {
  test('are those where what it imports is written, at any depth, and not the others that their index has', async () => {
    const { used: names, read } = await used({
      'View.svelte': view("import { Row } from './parts'"),
      'parts.ts': "export { default as Row } from './Row.svelte'\nexport { default as Card } from './Card.svelte'\nexport { default as Other } from './Other.svelte'\n",
      'Row.svelte': view("import { Tick } from './icons'", "import { onMount } from 'svelte'"),
      'Other.svelte': '<p></p>\n',
    })
    expect(names).toEqual(['Row.svelte', 'Tick.svelte', 'View.svelte'])
    // The index and those on the way are read, and nothing else in them
    expect(read).toEqual(['Row.svelte', 'Tick.svelte', 'View.svelte', 'icons.ts', 'parts.ts'])
  })

  test('are found through any way of passing a name on', async () => {
    const parts = {
      'parts.ts': "export * from './more'\nexport { Row as Line } from './rows'\nimport Card from './Card.svelte'\nexport { Card }\n",
      'more.ts': "export * from './parts'\nexport * from './icons'\nexport const size = 3\n",
      'rows.ts': "export { default as Row } from './Row.svelte'\n",
    }
    expect((await used({ ...parts, 'View.svelte': view("import { Line } from './parts'") })).used).toEqual(['Row.svelte', 'View.svelte'])
    expect((await used({ ...parts, 'View.svelte': view("import { Tick, size as big } from './parts'") })).used).toEqual(['Tick.svelte', 'View.svelte', 'more.ts'])
    // By its name first, and then whole
    expect((await used({ ...parts, 'View.svelte': view("import { size } from './more'", "import * as more from './more'") })).used).toContain('Tick.svelte')
    // One that a file imports and then exports is used by it
    expect((await used({ ...parts, 'View.svelte': view("import { Card } from './parts'") })).used).toContain('Card.svelte')
    // Taken whole, a module is used with all that it passes on
    expect((await used({ ...parts, 'View.svelte': view("import * as parts from './parts'") })).used).toEqual(expect.arrayContaining(['Card.svelte', 'Row.svelte', 'Tick.svelte', 'more.ts', 'parts.ts']))
  })

  test('are not what an `export *` leaves out: a default', async () => {
    expect((await used({ 'View.svelte': view("import Row from './all'"), 'all.ts': "export * from './Row.svelte'\n" })).used).toEqual(['View.svelte'])
  })

  test('are itself alone, when what it imports is a package’s, a type, or not there', async () => {
    expect((await used({ 'View.svelte': view("import { onMount } from 'svelte'", "import type { Row } from './rows'", "import { gone } from './gone'", "import { none } from './icons'") })).used).toEqual(['View.svelte'])
  })

  test('are not what is no code, like data', async () => {
    expect((await used({ 'View.svelte': view("import menu from './menu.json'", "import Row from './Row.svelte'"), 'menu.json': '{}' })).used).toEqual(['Row.svelte', 'View.svelte'])
  })

  test('are each there once, though they use each other', async () => {
    const files = {
      'View.svelte': view("import Tree from './Tree.svelte'", "import Branch from './Branch.svelte'"),
      'Tree.svelte': view("import Branch from './Branch.svelte'", "import Tree from './Tree.svelte'"),
      'Branch.svelte': view("import Tree from './Tree.svelte'"),
    }
    expect((await used(files)).used).toEqual(['Branch.svelte', 'Tree.svelte', 'View.svelte'])
  })
})

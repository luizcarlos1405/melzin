// Only the analyzer knows Svelte's compiler (decision 11): src/analyzer/svelte.ts is the one module in
// src/ that loads svelte/compiler, and the analyzer's index loads it only when a view is read. The
// renderer compiles views through vite-plugin-svelte, and the catalog reads them through the
// analyzer's index, knowing no Svelte: the analyzer says which files are views, and which icon
// packages are made for them.

import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'

const SRC = resolve(import.meta.dir, '..', 'src')

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : /\.(ts|js|mjs|cjs|svelte)$/.test(entry.name) ? [join(dir, entry.name)] : [],
  )
}

/** A file's code, without its comments. */
function code(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/g, '$1')
}

/** Every module the code imports, statically or not, as `{ to, dynamic }`: `to` is from src/ when it's relative. */
function imports(file: string, text: string): { to: string; dynamic: boolean }[] {
  const found: { to: string; dynamic: boolean }[] = []
  const patterns: [RegExp, boolean][] = [
    [/\b(?:import|export)\s[^'"]*?\bfrom\s*['"]([^'"]+)['"]/g, false],
    [/\bimport\s*['"]([^'"]+)['"]/g, false],
    [/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g, true],
  ]
  for (const [pattern, dynamic] of patterns) {
    for (const match of text.matchAll(pattern)) {
      const specifier = match[1]!
      const to = specifier.startsWith('.') ? relative(SRC, resolve(dirname(file), specifier)).split(sep).join('/') : specifier
      found.push({ to, dynamic })
    }
  }
  return found
}

const sources = files(SRC).map((file) => {
  const text = code(readFileSync(file, 'utf8'))
  return { file: relative(SRC, file).split(sep).join('/'), text, imports: imports(file, text) }
})

describe("Svelte's compiler", () => {
  test('has files to check', () => {
    expect(sources.map((source) => source.file)).toEqual(expect.arrayContaining(['analyzer/svelte.ts', 'analyzer/index.ts', 'catalog/build.ts', 'server.ts', 'client/Frame.svelte']))
  })

  test('is loaded only by src/analyzer/svelte.ts, whatever the form', () => {
    const loading = sources.filter((source) => /['"`]svelte\/compiler['"`]/.test(source.text)).map((source) => source.file)
    expect(loading).toEqual(['analyzer/svelte.ts'])
  })

  test("which only the analyzer's index imports, and only when a view is read", () => {
    const importing = sources.flatMap((source) => source.imports.filter((each) => each.to === 'analyzer/svelte.ts').map((each) => `${source.file}${each.dynamic ? '' : ' (static)'}`))
    expect(importing).toEqual(['analyzer/index.ts'])
  })

  test("the catalog knows no Svelte: it reads views through the analyzer's index and types", () => {
    const crossed = sources
      .filter((source) => source.file.startsWith('catalog/'))
      .flatMap((source) =>
        source.imports
          .filter((each) => /^svelte($|\/)/.test(each.to) || (each.to.startsWith('analyzer/') && !['analyzer/index.ts', 'analyzer/types.ts'].includes(each.to)))
          .map((each) => `${source.file} → ${each.to}`),
      )
    expect(crossed).toEqual([])
  })

  test("nor does it name Svelte: what's a view, and the icon packages for its views, come from the analyzer", () => {
    const catalog = sources.filter((source) => source.file.startsWith('catalog/') || ['routes/catalog.ts', 'commands/catalog.ts'].includes(source.file))
    expect(catalog.map((source) => source.file)).toEqual(expect.arrayContaining(['catalog/build.ts', 'catalog/icons.ts', 'routes/catalog.ts', 'commands/catalog.ts']))
    const naming = catalog.flatMap((source) => source.text.split('\n').filter((line) => /svelte/i.test(line)).map((line) => `${source.file}: ${line.trim()}`))
    expect(naming).toEqual([])
  })
})

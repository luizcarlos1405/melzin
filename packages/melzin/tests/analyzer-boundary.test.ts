// Only the analyzer knows Svelte's compiler (decision 11): src/analyzer/svelte.ts is the one module in
// src/ that loads svelte/compiler. With what tells whether a view asks about a callback (analyzer/asks.ts)
// and the rules about how Svelte writes a component (analyzer/rules/svelte/), it's loaded by the
// analyzer's index, only when a view is read, and by the plugin for ESLint. The rules about plain
// JavaScript (analyzer/rules/script/) need none of it. The renderer compiles views through
// vite-plugin-svelte, and the catalog and the isolation check read them through the analyzer's index,
// knowing no Svelte: the analyzer says which files are views, and which icon packages are made for them.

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
      if (specifier.includes('${')) continue // in a rule's message, which says what to import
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

  test("what knows Svelte is loaded by the analyzer's index, only when a view is read, and by the plugin for ESLint", () => {
    const importing = sources
      .filter((source) => !knowsSvelte(source.file))
      .flatMap((source) => source.imports.filter((each) => knowsSvelte(each.to)).map((each) => `${source.file}${each.dynamic ? '' : ' (static)'}`))
    expect([...new Set(importing)].sort()).toEqual(['analyzer/index.ts', 'eslint.ts (static)'])
  })

  test('the rules about plain JavaScript import only each other and the types', () => {
    const script = sources.filter((source) => source.file.startsWith('analyzer/rules/') && !knowsSvelte(source.file))
    expect(script.map((source) => source.file)).toEqual(expect.arrayContaining(['analyzer/rules/comments.ts', 'analyzer/rules/script/globals.ts', 'analyzer/rules/script/network.ts']))
    const own = new Set(['analyzer/types.ts', ...script.map((source) => source.file)])
    expect(script.flatMap((source) => source.imports.filter((each) => !own.has(each.to)).map((each) => `${source.file} → ${each.to}`))).toEqual([])
  })
})

/** The analyzer's modules about Svelte. */
function knowsSvelte(file: string): boolean {
  return ['analyzer/svelte.ts', 'analyzer/asks.ts'].includes(file) || file.startsWith('analyzer/rules/svelte/')
}

describe('the catalog and the isolation check', () => {
  const FILES = /^(catalog\/|rules\/|views\.ts$|(routes|commands)\/(catalog|rules(-report)?)\.ts$)/
  const readers = sources.filter((source) => FILES.test(source.file))

  test('know no Svelte: they read views through the analyzer', () => {
    expect(readers.map((source) => source.file)).toEqual(
      expect.arrayContaining(['catalog/build.ts', 'catalog/icons.ts', 'views.ts', 'rules/build.ts', 'rules/follow.ts', 'routes/catalog.ts', 'routes/rules.ts', 'commands/catalog.ts']),
    )
    const crossed = readers.flatMap((source) => source.imports.filter((each) => /^svelte($|\/)/.test(each.to) || knowsSvelte(each.to)).map((each) => `${source.file} → ${each.to}`))
    expect(crossed).toEqual([])
  })

  test("nor do they name it: what's a view, and the icon packages for its views, come from the analyzer", () => {
    const naming = readers.flatMap((source) => source.text.split('\n').filter((line) => /svelte/i.test(line)).map((line) => `${source.file}: ${line.trim()}`))
    expect(naming).toEqual([])
  })
})

describe('the plugin for ESLint', () => {
  test("loads no package, so neither ESLint nor Vite: it reads a view with the project's own Svelte", () => {
    const transpiler = new Bun.Transpiler({ loader: 'ts' })
    const own = new Set(['eslint.ts'])
    const packages: string[] = []
    // The loop goes on to the modules it adds: all that the plugin loads
    for (const file of own) {
      for (const { path } of transpiler.scanImports(readFileSync(join(SRC, file), 'utf8'))) {
        if (path.startsWith('.')) own.add(join(dirname(file), path))
        else if (!path.startsWith('node:')) packages.push(path)
      }
    }
    expect([...own]).toContain(join('analyzer', 'svelte.ts'))
    expect(packages).toEqual([])
  })
})

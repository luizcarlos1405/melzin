// src/canvas/ imports nothing outside itself, so the canvas knows designs and never stories, Svelte
// or Vite. Inside it, the core is pure (it imports only the core), the client runs in a browser (no
// Node), and the client and the server don't reach into each other.

import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'

const CANVAS = resolve(import.meta.dir, '..', 'src', 'canvas')

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : /\.(ts|js)$/.test(entry.name) ? [join(dir, entry.name)] : [],
  )
}

/** Every module a file imports or re-exports, statically or not: in its code, not its comments. */
function specifiers(source: string): string[] {
  const found: string[] = []
  const code = source.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/g, '$1')
  const patterns = [/\b(?:import|export)\s[^'"]*?\bfrom\s*['"]([^'"]+)['"]/g, /\bimport\s*['"]([^'"]+)['"]/g, /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g]
  for (const pattern of patterns) for (const match of code.matchAll(pattern)) found.push(match[1]!)
  return found
}

/** Where an import goes, from src/canvas: like "core/camera.ts", "node:fs", or "../stories.ts" outside. */
function target(file: string, specifier: string): string {
  if (!specifier.startsWith('.')) return specifier
  return relative(CANVAS, resolve(dirname(file), specifier)).split(sep).join('/')
}

const imports = files(CANVAS).map((file) => {
  const from = relative(CANVAS, file).split(sep).join('/')
  return { from, to: specifiers(readFileSync(file, 'utf8')).map((specifier) => target(file, specifier)) }
})

describe('the canvas', () => {
  test('has files to check', () => {
    expect(imports.map((file) => file.from)).toEqual(
      expect.arrayContaining(['core/state.ts', 'core/checks.ts', 'core/inspector.ts', 'client/canvas.ts', 'client/inspector.ts', 'client/elements.ts', 'server/routes.ts', 'server/pages.ts']),
    )
  })

  test('imports nothing outside src/canvas but Node built-ins', () => {
    const outside = imports.flatMap(({ from, to }) => to.filter((path) => path.startsWith('..') || (!path.startsWith('node:') && !/^[\w/.-]+\.ts$/.test(path))).map((path) => `${from} → ${path}`))
    expect(outside).toEqual([])
  })

  test('its core imports only its core', () => {
    const impure = imports
      .filter(({ from }) => from.startsWith('core/'))
      .flatMap(({ from, to }) => to.filter((path) => !path.startsWith('core/')).map((path) => `${from} → ${path}`))
    expect(impure).toEqual([])
  })

  test('its client runs in a browser, and its client and server stay apart', () => {
    const crossed = imports.flatMap(({ from, to }) =>
      to
        .filter(
          (path) =>
            (from.startsWith('client/') && (path.startsWith('node:') || path.startsWith('server/'))) ||
            (from.startsWith('server/') && path.startsWith('client/')),
        )
        .map((path) => `${from} → ${path}`),
    )
    expect(crossed).toEqual([])
  })
})

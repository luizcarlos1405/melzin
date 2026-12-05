// src/canvas/ imports nothing outside itself, so the canvas knows designs and never stories, Svelte
// or Vite: what it needs of them, the server side tells it. Inside it, the core is pure (it imports
// only the core), the client runs in a browser (no Node), and the client and the server don't reach
// into each other.

import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import type { Inspector } from '../src/canvas/core/inspector.ts'
import type { Design } from '../src/canvas/core/types.ts'
import type { OpenPage, Pages } from '../src/canvas/server/pages.ts'
import { route as checkRoute } from '../src/routes/check.ts'
import { route as inspectRoute } from '../src/routes/inspect.ts'
import { route as shotRoute } from '../src/routes/shot.ts'
import { askRoute } from './helpers.ts'

const CANVAS = resolve(import.meta.dir, '..', 'src', 'canvas')

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : /\.(ts|js)$/.test(entry.name) ? [join(dir, entry.name)] : [],
  )
}

/** A file's code without its comments, line for line. */
function codeOf(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/g, (comment: string, before = '') => before + comment.slice(before.length).replace(/[^\n]/g, ''))
}

/** Every module a file imports or re-exports, statically or not: in its code, not its comments. */
function specifiers(source: string): string[] {
  const found: string[] = []
  const code = codeOf(source)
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

  test('names neither Svelte nor Vite in its code', () => {
    const named = files(CANVAS).flatMap((file) =>
      codeOf(readFileSync(file, 'utf8'))
        .split('\n')
        .flatMap((line, index) => (/svelte|vite|\/@(?:fs|id)\//i.test(line) ? [`${relative(CANVAS, file).split(sep).join('/')}:${index + 1}: ${line.trim()}`] : [])),
    )
    expect(named).toEqual([])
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

test("the routes tell the inspector what the canvas doesn't know: the class names the board's build makes up, and Vite's overlay", async () => {
  const design: Design = { id: 'd', url: '/d', name: 'D', section: 's', width: 390 }
  const asked: unknown[] = []
  const answers: { [K in keyof Inspector]?: unknown } = { said: null, check: [], inspect: { kind: 'outline', rows: [], more: 0 }, shootBox: { error: 'selector', matches: 0 } }
  const page = {
    design,
    facts: { url: 'http://127.0.0.1:4321/d', ms: 10, finished: true, reloads: 0, exceptions: [], console: [], log: [], requests: [] },
    width: 390,
    height: 600,
    call: async (name: keyof Inspector, ...args: unknown[]) => {
      if (name !== 'said') asked.push([name, ...args])
      return answers[name]
    },
    screenshot: async () => new Uint8Array(),
  } as unknown as OpenPage
  const use: Pages['use'] = (_design, _options, use) => use(page)
  const board = { generatedClasses: '^made-up-[a-z]+$' }
  await askRoute(checkRoute, { designs: ['d'] }, [design], use, board)
  await askRoute(inspectRoute, { design: 'd' }, [design], use, board)
  await askRoute(shotRoute, { design: 'd' }, [design], use, board)
  const served = { overlays: ['vite-error-overlay'], generatedClasses: '^made-up-[a-z]+$' }
  expect(asked).toEqual([
    ['check', { fixedHeight: false, ...served }],
    ['inspect', served],
    ['shootBox', served],
  ])
})

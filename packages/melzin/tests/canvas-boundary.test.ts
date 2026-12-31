// src/canvas/ imports nothing outside itself, so the canvas knows designs and never stories, Vite or
// the project's Svelte: what it needs of them, the server side tells it. Inside it, the core is pure
// (it imports only the core), the client runs in a browser (no Node), and the client and the server
// don't reach into each other. Its controls are Svelte views (ui/, decision 17), which Melzin's build
// compiles with its own Svelte: only they, the module that mounts them and TypeScript's note on them
// know Svelte, and the views import only each other, Svelte and the core. Their stories, which Melzin
// reads and the canvas never loads, also take Melzin's story types.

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

/** The modules that know Svelte, by their path in src/canvas: the views, the module that mounts them, and what TypeScript 7 makes of them. */
const KNOWS_SVELTE = /^(?:ui\/|client\/chrome\.svelte\.ts$|client\/views\.d\.ts$)/

/** Melzin's story types, which a story of the views imports by the package's name, as a project's stories do. */
const STORY_TYPES = 'melzin'

const isSvelte = (path: string) => path === 'svelte' || path.startsWith('svelte/') || path.endsWith('.svelte')

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : /\.(ts|js|svelte)$/.test(entry.name) ? [join(dir, entry.name)] : [],
  )
}

/** A file's code without its comments, a view's markup's too, line for line. */
function codeOf(source: string): string {
  const blank = (comment: string, before = '') => before + comment.slice(before.length).replace(/[^\n]/g, '')
  return source.replace(/<!--[\s\S]*?-->/g, (comment) => blank(comment)).replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/g, blank)
}

/** Code without the modules it imports, which the tests of imports check: a module that knows Svelte can be imported by its file's name. */
function withoutImported(code: string): string {
  return code.replace(/(\bfrom\s*|\bimport\s*\(?\s*)(['"])[^'"\n]+\2/g, '$1$2$2')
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
      expect.arrayContaining([
        'core/state.ts',
        'core/checks.ts',
        'core/inspector.ts',
        'client/canvas.ts',
        'client/chrome.svelte.ts',
        'client/inspector.ts',
        'client/elements.ts',
        'server/routes.ts',
        'server/pages.ts',
        'ui/Shortcuts.svelte',
        'ui/Toolbar.svelte',
        'ui/Toolbar.stories.ts',
        'ui/DesignList.svelte',
        'ui/DesignList.stories.ts',
        'ui/Canvas.svelte',
        'ui/Canvas.stories.ts',
      ]),
    )
  })

  test('imports nothing outside src/canvas but Node built-ins, and Svelte in the modules that know it', () => {
    const allowed = (from: string, path: string) =>
      path.startsWith('node:') ||
      (isSvelte(path) && KNOWS_SVELTE.test(from) && !path.startsWith('..')) ||
      (from.startsWith('ui/') && from.endsWith('.stories.ts') && path === STORY_TYPES) ||
      (!path.startsWith('..') && /^[\w/.-]+\.ts$/.test(path))
    const outside = imports.flatMap(({ from, to }) => to.filter((path) => !allowed(from, path)).map((path) => `${from} → ${path}`))
    expect(outside).toEqual([])
  })

  test('its core imports only its core', () => {
    const impure = imports
      .filter(({ from }) => from.startsWith('core/'))
      .flatMap(({ from, to }) => to.filter((path) => !path.startsWith('core/')).map((path) => `${from} → ${path}`))
    expect(impure).toEqual([])
  })

  test('names Svelte only in the modules that know it, and Vite nowhere', () => {
    const named = files(CANVAS).flatMap((file) => {
      const from = relative(CANVAS, file).split(sep).join('/')
      const names = KNOWS_SVELTE.test(from) ? /vite|\/@(?:fs|id)\//i : /svelte|vite|\/@(?:fs|id)\//i
      return withoutImported(codeOf(readFileSync(file, 'utf8')))
        .split('\n')
        .flatMap((line, index) => (names.test(line) ? [`${from}:${index + 1}: ${line.trim()}`] : []))
    })
    expect(named).toEqual([])
  })

  test('its client runs in a browser, its views know only each other, Svelte and the core, and its client and server stay apart', () => {
    const crossed = imports.flatMap(({ from, to }) =>
      to
        .filter(
          (path) =>
            (from.startsWith('client/') && (path.startsWith('node:') || path.startsWith('server/'))) ||
            (from.startsWith('server/') && (path.startsWith('client/') || path.startsWith('ui/'))) ||
            (from.startsWith('ui/') && !(path.startsWith('ui/') || path.startsWith('core/') || isSvelte(path) || path === STORY_TYPES)) ||
            (path.startsWith('ui/') && !KNOWS_SVELTE.test(from)),
        )
        .map((path) => `${from} → ${path}`),
    )
    expect(crossed).toEqual([])
  })
})

test("a view's own classes aren't the canvas's stylesheet's, whose rules would reach them too", () => {
  /** The classes that CSS names in its selectors. */
  const classesIn = (css: string) => new Set([...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*)\{/g)].flatMap(([, selector]) => [...selector!.matchAll(/\.([a-z][\w-]*)/gi)].map(([, name]) => name!)))
  const shared = classesIn(readFileSync(join(CANVAS, 'client', 'canvas.css'), 'utf8'))
  const both = files(join(CANVAS, 'ui')).flatMap((file) => {
    const styles = /<style>([\s\S]*)<\/style>/.exec(readFileSync(file, 'utf8'))?.[1] ?? ''
    return [...classesIn(styles)].filter((name) => shared.has(name)).map((name) => `${relative(CANVAS, file).split(sep).join('/')}: .${name}`)
  })
  // A page's own toolbar, which is the canvas's in another place; and the stylesheet's .name is a list item's alone
  expect(both.toSorted()).toEqual(['ui/ArgRow.svelte: .name', 'ui/Opened.svelte: .tool', 'ui/Opened.svelte: .toolbar'])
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

// What a file in a direction imports (direction-imports.ts), as Vite resolves it on Melzin's server: what the
// direction has at that place, else what the project has. The frames of a direction are in directions.test.ts.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rm } from 'node:fs/promises'
import { join, relative } from 'node:path'
import type { EnvironmentModuleNode } from 'vite'
import { asIfIn, importerIn, outdatedBy, stylesInDirection } from '../src/direction-imports.ts'
import type { MelzinServer } from '../src/server.ts'
import { HOOK_TIMEOUT, TEST_TIMEOUT, makeProject, serve } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

describe('importerIn', () => {
  test("is a module's file in a direction, or a project's loaded as if it were in one, by the root its id is under", () => {
    const roots = ['/links/app', '/app']
    const bold = { direction: 'bold', path: 'src/Poll.svelte' }
    expect(importerIn('/app/explore/bold/src/Poll.svelte', roots)).toEqual({ ...bold, root: '/app' })
    expect(importerIn('/links/app/explore/bold/src/Poll.svelte?svelte&type=style&lang.css', roots)).toEqual({ ...bold, root: '/links/app' })
    expect(importerIn(asIfIn('bold', '/app/src/Poll.svelte'), roots)).toEqual({ ...bold, root: '/app' })
    expect(importerIn(`${asIfIn('bold & loud', '/app/src/Poll.svelte')}&t=12`, roots)).toEqual({ direction: 'bold & loud', path: 'src/Poll.svelte', root: '/app' })
  })

  test("is none for the project's other files, a module of no file, and a file elsewhere", () => {
    for (const id of ['/app/src/Poll.svelte', '/app/src/Poll.svelte?raw', '\0/@melzin/frame.js?file=explore/bold/src/Poll.svelte', 'explore/bold/src/Poll.svelte', '/other/explore/bold/src/Poll.svelte']) {
      expect(importerIn(id, ['/app'])).toBeUndefined()
    }
  })
})

describe('outdatedBy', () => {
  /** Who finds another file, by their ids from the root, as one comes to a direction or leaves it: `imported` says who imports each of the files there are. */
  const outdated = (type: 'create' | 'update' | 'delete', file: string, imported: Record<string, string[]>) => {
    const node = (id: string, importers: string[] = []): EnvironmentModuleNode => ({ id, importers: new Set(importers.map((importer) => node(`/app/${importer}`))) }) as unknown as EnvironmentModuleNode
    const fileToModulesMap = new Map(Object.entries(imported).map(([path, importers]) => [`/app/${path}`, new Set([node(`/app/${path}`, importers)])]))
    return outdatedBy({ type, file: `/app/${file}` }, ['/app'], { fileToModulesMap }).map(({ id }) => id!.replace('/app/', ''))
  }
  const [current, bold, calm] = ['src/Poll.svelte', 'explore/bold/src/Poll.svelte', 'explore/calm/src/Poll.svelte']

  test("is who imports, in the direction, the file whose place one takes, or the one that's gone", () => {
    const stories = asIfIn('bold', 'src/Poll.stories.js')
    expect(outdated('create', 'explore/bold/src/Badge.svelte', { 'src/Badge.svelte': [current, bold, calm, stories], 'src/Option.svelte': [bold] })).toEqual([bold, stories])
    expect(outdated('delete', 'explore/bold/src/Badge.svelte', { 'explore/bold/src/Badge.svelte': [bold, stories], 'src/Badge.svelte': [current] })).toEqual([bold, stories])
  })

  test('counts a file that the same import can name: with another extension, or the index of a folder', () => {
    const cases = { 'names.ts': 'names.js', 'names.js': 'names.ts', 'icons.js': 'icons/index.ts', 'icons/index.ts': 'icons.js', 'poll.svelte.js': 'poll.svelte.ts', 'people.json': 'people.js', 'theme.scss': 'theme/_index.scss', 'tokens.scss': '_tokens.scss', '_ink.scss': 'ink.css' }
    for (const [comes, there] of Object.entries(cases)) expect([comes, outdated('create', `explore/bold/src/${comes}`, { [`src/${there}`]: [bold] })]).toEqual([comes, [bold]])
    // Also one that the direction has: of two, an import finds the first by its extension
    expect(outdated('create', 'explore/bold/src/names.js', { 'explore/bold/src/names.ts': [bold] })).toEqual([bold])
    // At the root too, where there's no folder before the name
    expect(outdated('create', 'explore/bold/app.css', { 'app.css': [bold] })).toEqual([bold])
  })

  test('is nobody for a file of another kind or direction, one that no import finds elsewhere, and a save', () => {
    expect(outdated('create', 'explore/bold/src/Badge.css', { 'src/Badge.svelte': [bold], 'src/Badge.js': [bold] })).toEqual([])
    expect(outdated('create', 'explore/bold/src/mark.svg', { 'src/mark.png': [bold], 'src/mark/index.svelte': [bold] })).toEqual([])
    expect(outdated('create', 'explore/bold/src/names.js', { 'src/_names.js': [bold] })).toEqual([])
    expect(outdated('create', 'explore/bold/src/Badge.svelte', { 'explore/calm/src/Badge.svelte': [calm], 'src/Badge.svelte': [calm], 'src/lib/Badge.svelte': [bold] })).toEqual([])
    for (const type of ['create', 'delete'] as const) expect(outdated(type, 'src/Badge.svelte', { 'src/Badge.svelte': [current, bold] })).toEqual([])
    expect(outdated('update', 'explore/bold/src/Badge.svelte', { 'src/Badge.svelte': [bold], 'explore/bold/src/Badge.svelte': [bold] })).toEqual([])
  })
})

const VIEW = '<p>A view</p>\n'
const TYPED = '<script lang="ts">\n  import { text } from \'./text.js\'\n</script>\n\n<p>{text}</p>\n'
const PROJECT = {
  'package.json': '{ "name": "project", "private": true, "type": "module", "imports": { "#data/*": "./src/data/*" } }\n',
  'tsconfig.json': '{ "compilerOptions": { "paths": { "@ui/*": ["./src/ui/*"] } }, "include": ["src/**/*.svelte"] }\n',
  // And plugins of its own: one finds the files by other names before Vite does, and one goes by how a file's name ends
  'melzin.config.js': `import { join } from 'node:path'
const names = { name: 'names', enforce: 'pre', resolveId: (id) => (id.startsWith('ui:') ? join(import.meta.dirname, 'src/ui', id.slice(3) + '.svelte') : undefined) }
const words = { name: 'words', transform: (code, id) => (id.endsWith('.ts') ? code.replace('__WORD__', 'the word') : undefined) }
export default { alias: { $lib: 'src/lib' }, vite: { resolve: { tsconfigPaths: true }, plugins: [names, words] } }
`,
  'src/Poll.svelte': TYPED,
  'src/Poll.stories.ts': "import Poll from './Poll.svelte'\nexport default { component: Poll }\nexport const AsDesigned: object = {}\nexport const Word = { name: '__WORD__' }\n",
  'explore/bold/src/Poll.svelte': TYPED,
}
/** The files that both have, those of the project alone, and those of the direction alone. */
const BOTH = ['src/Badge.svelte', 'src/lib/Badge.svelte', 'src/icons/index.ts', 'src/data/options.ts', 'src/ui/Button.svelte', 'src/logo.svg', 'src/own.ts']
const PROJECTS = ['src/Option.svelte', 'src/lib/Option.svelte', 'src/shapes/index.ts', 'src/data/people.ts', 'src/ui/Card.svelte', 'src/mark.svg', 'src/text.ts']
const BOLDS = ['src/New.svelte', 'src/lib/New.svelte', 'node_modules/new/style.css']
/** Packages that both have, as where the direction is a worktree with its own: one at the root, and one that only an app of the monorepo has. */
const PACKAGES = ['node_modules/kit/style.css', 'packages/app/node_modules/theme/style.css']

describe('what a file in a direction imports', () => {
  let root: string
  let server: MelzinServer
  beforeAll(async () => {
    const files = [...BOTH, ...PACKAGES, ...PROJECTS, ...[...BOTH, ...PACKAGES, ...BOLDS].map((file) => `explore/bold/${file}`)]
    root = await makeProject({ ...PROJECT, ...Object.fromEntries(files.map((file) => [file, file.endsWith('.ts') ? 'export const text = 1\n' : VIEW])) })
    server = await serve('.', { root })
    // As a page that shows them does, which has Vite read their languages
    for (const file of ['src/Poll.svelte', 'explore/bold/src/Poll.svelte']) await server.vite.environments.client.transformRequest(`/${file}`)
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  /** Where an import leads, from the root; null when nowhere. */
  const leadsTo = async (specifier: string, importer: string) => {
    const resolved = await server.vite.environments.client.pluginContainer.resolveId(specifier, join(root, importer))
    return resolved === null || resolved.meta?.['vite:alias']?.noResolved === true ? null : relative(root, resolved.id)
  }
  const each = async (importer: string, imports: Record<string, string | null>) => {
    const found = await Promise.all(Object.keys(imports).map(async (specifier) => [specifier, await leadsTo(specifier, importer)]))
    expect(Object.fromEntries(found)).toEqual(imports)
  }

  test("is the direction's where it has one, by whichever name", () =>
    each('explore/bold/src/Poll.svelte', {
      './Badge.svelte': 'explore/bold/src/Badge.svelte',
      '$lib/Badge.svelte': 'explore/bold/src/lib/Badge.svelte',
      '/src/lib/Badge.svelte': 'explore/bold/src/lib/Badge.svelte',
      './icons': 'explore/bold/src/icons/index.ts',
      '/src/icons': 'explore/bold/src/icons/index.ts',
      '#data/options.ts': 'explore/bold/src/data/options.ts',
      '@ui/Button.svelte': 'explore/bold/src/ui/Button.svelte',
      'ui:Button': 'explore/bold/src/ui/Button.svelte',
      './logo.svg?raw': 'explore/bold/src/logo.svg?raw',
      '#data/options.ts?raw': 'explore/bold/src/data/options.ts?raw',
      '$lib/New.svelte': 'explore/bold/src/lib/New.svelte',
      './New.svelte': 'explore/bold/src/New.svelte',
      '/src/New.svelte': 'explore/bold/src/New.svelte',
      './own.js': 'explore/bold/src/own.ts',
      // As Svelte names the styles of a component there, or by hand
      '/explore/bold/src/Poll.svelte?svelte&type=style&lang.css': 'explore/bold/src/Poll.svelte?svelte&type=style&lang.css',
      '/explore/bold/src/New.svelte': 'explore/bold/src/New.svelte',
    }))

  test("is the project's where it has none", () =>
    each('explore/bold/src/Poll.svelte', {
      './Option.svelte': 'src/Option.svelte',
      '$lib/Option.svelte': 'src/lib/Option.svelte',
      '/src/lib/Option.svelte': 'src/lib/Option.svelte',
      './shapes': 'src/shapes/index.ts',
      '#data/people.ts': 'src/data/people.ts',
      '@ui/Card.svelte': 'src/ui/Card.svelte',
      'ui:Card': 'src/ui/Card.svelte',
      './mark.svg?raw': 'src/mark.svg?raw',
      './text.js': 'src/text.ts',
      // As written, where that leads out of the direction
      '../../../src/Badge.svelte': 'src/Badge.svelte',
    }))

  test('is nothing where neither has it, and a package is the same for both, unless only the direction has it', async () => {
    await each('explore/bold/src/Poll.svelte', { './Nope.svelte': null, '$lib/Nope.svelte': null, '/src/Nope.svelte': null, '#data/nope.ts': null, nope: null })
    expect(await leadsTo('svelte', 'explore/bold/src/Poll.svelte')).toBe(await leadsTo('svelte', 'src/Poll.svelte'))
    await each('explore/bold/src/Poll.svelte', { 'kit/style.css': 'node_modules/kit/style.css', 'new/style.css': 'explore/bold/node_modules/new/style.css' })
    // Also for a file that's new in the direction
    await each('explore/bold/packages/app/src/New.svelte', { 'theme/style.css': 'packages/app/node_modules/theme/style.css' })
  })

  test('its own file by the name it has once moved, as a tree that shows itself in its branches has it', () => each('explore/bold/src/lib/Badge.svelte', { '$lib/Badge.svelte': 'explore/bold/src/lib/Badge.svelte', './Badge.svelte': 'explore/bold/src/lib/Badge.svelte' }))

  test("a stories file that lends its stories to a direction imports as if it were there, and otherwise it, like any file of the project's, the project's", async () => {
    await each(asIfIn('bold', 'src/Poll.stories.ts'), { './Poll.svelte': 'explore/bold/src/Poll.svelte', './Option.svelte': 'src/Option.svelte', '$lib/Badge.svelte': 'explore/bold/src/lib/Badge.svelte', './own': 'explore/bold/src/own.ts' })
    await each('src/Poll.stories.ts', { './Poll.svelte': 'src/Poll.svelte', '$lib/Badge.svelte': 'src/lib/Badge.svelte', '$lib/New.svelte': null })
  })

  test("one in TypeScript is read as such in any direction, also in one whose name ends as a file's does, and by any plugin", async () => {
    for (const direction of ['bold', 'v1.2']) {
      const module = await server.vite.environments.client.transformRequest(asIfIn(direction, '/src/Poll.stories.ts'))
      expect(module?.code).toContain('export const AsDesigned = {}')
      expect(module?.code).toContain('the word')
    }
  })
})

describe('what styles in a direction name', () => {
  let root: string
  beforeAll(async () => {
    const both = ['src/own.css', 'src/_mixins.scss', 'src/lib/own.css', 'src/own.svg']
    const projects = ['src/app.css', 'src/theme/_index.scss', 'src/lib/tokens.css', 'src/icons/a b.svg', 'tailwind.config.js', 'src/(app)/é.css', 'src/(app)/dot.svg', "src/it's/dot.svg"]
    root = await makeProject(Object.fromEntries([...both, ...projects, ...both.map((file) => `explore/bold/${file}`)].map((file) => [file, ''])))
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  const placed = (text: string, path = 'src/Poll.svelte', lang?: string) => stylesInDirection(text, { direction: 'bold', path, root }, [{ find: '$lib', replacement: join(root, 'src/lib') }], lang)
  const written = (...args: Parameters<typeof placed>) => placed(...args).text

  test("is by where it is: the direction's file when it has one, else the project's", () => {
    const names = {
      "@reference './app.css';": "@reference '../../../src/app.css';",
      '@import "app.css" layer(base);': '@import "../../../src/app.css" layer(base);',
      // Where they name it, not where it's a value
      "@import 'app.css';\n[title='app.css'] { content: 'app.css' }": "@import '../../../src/app.css';\n[title='app.css'] { content: 'app.css' }",
      "a { content: './icons/a b.svg'; background: url('./icons/a b.svg'), url('./own.svg') }": "a { content: './icons/a b.svg'; background: url('../../../src/icons/a%20b.svg'), url('./own.svg') }",
      "@import './own.css';": "@import './own.css';",
      "@import '$lib/tokens.css';": "@import '../../../src/lib/tokens.css';",
      "@import '$lib/own.css';": "@import './lib/own.css';",
      "@import '/src/lib/own.css';": "@import './lib/own.css';",
      "@config '../tailwind.config.js';": "@config '../../../tailwind.config.js';",
      'a { background: url(./own.svg) }': 'a { background: url(./own.svg) }',
      'a { mask: url("icons/a%20b.svg#top") }': 'a { mask: url("../../../src/icons/a%20b.svg#top") }',
    }
    for (const [before, after] of Object.entries(names)) expect(written(before)).toBe(after)
    // A name the preprocessor completes stays without its extension, for what else it means: in a component's styles too
    for (const [path, lang] of [['src/poll.scss'], ['src/Poll.svelte', 'scss']] as const) {
      expect(written("@use './mixins';\n@use './theme' as t;", path, lang)).toBe("@use './mixins';\n@use '../../../src/theme' as t;")
    }
  })

  test("can be read where it's written, in folders with parentheses, quotes and accents", () => {
    const inApp = (text: string) => written(text, 'src/(app)/Poll.svelte')
    expect(inApp('a { background: url(./dot.svg) }')).toBe('a { background: url(../../../../src/%28app%29/dot.svg) }')
    expect(inApp("@import './é.css';")).toBe("@import '../../../../src/(app)/é.css';")
    // A stylesheet's name isn't an address, so it can't be written as one
    expect(inApp('@import url(./é.css) screen;')).toBe('@import url("../../../../src/(app)/é.css") screen;')
    expect(inApp('@import url( "./é.css" );')).toBe('@import url( "../../../../src/(app)/é.css" );')
    for (const quote of ['', "'", '"']) expect(written(`a { background: url(${quote}./dot.svg${quote}) }`, "src/it's/Poll.svelte")).toBe(`a { background: url(${quote}../../../../src/it%27s/dot.svg${quote}) }`)
  })

  test('comes with them, each by how they load it', () => {
    const { files } = placed("@reference './app.css';\n@import './own.css';\n@import './nope.css';\n@config '../tailwind.config.js';\na { background: url(./own.svg) }")
    expect(files.map(({ file, kind }) => [relative(root, file), kind])).toEqual([
      ['src/app.css', 'style'],
      ['explore/bold/src/own.css', 'style'],
      ['tailwind.config.js', 'script'],
      ['explore/bold/src/own.svg', 'file'],
    ])
  })

  test('stays as written where neither has it: a package, an address elsewhere, a file that is missing', () => {
    const text = `@import 'tailwindcss';\n@import './nope.css';\na { background: url(/logo.svg), url(#dots), url("data:image/svg+xml,own.svg"); content: 'app.css too' }\n`
    expect(written(text)).toBe(text)
  })
})

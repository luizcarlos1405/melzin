// What breaks the rules across files, in projects written here: no server and no disk. What each rule flags
// in one file is in its family's own tests, and how Vite resolves an import in rules-route.test.ts.

import { describe, expect, test } from 'bun:test'
import { posix, resolve } from 'node:path'
import { readSource } from '../src/analyzer/index.ts'
import { checkRules } from '../src/rules/follow.ts'
import type { RulesJson } from '../src/rules/types.ts'
import { view } from './rules-helpers.ts'

/** Melzin's package: its Svelte reads the components written here. */
const PACKAGE = resolve(import.meta.dir, '..')

/**
 * Checks a project: its files by path, where the views are the components whose names start with V.
 * `standIns`: its files for modules that aren't there. `only`: the views checked, as a check of some
 * stories has them, when not all.
 */
async function check(files: Record<string, string>, standIns: Record<string, string> = {}, only?: readonly string[]): Promise<RulesJson & { read: string[] }> {
  const read: string[] = []
  const views = Object.keys(files).filter((file) => /\/V\w*\.svelte$/.test(file))
  const checked = only ?? views
  const others = new Set(views.filter((file) => !checked.includes(file)))
  const rules = await checkRules(new Map(checked.map((file) => [file, [`${file}:Default`]])), {
    show: (file) => file,
    async read(file) {
      read.push(file)
      return readSource(file, files[file]!, PACKAGE)
    },
    async resolve(specifier, importer) {
      const file = standIns[specifier] ?? posix.join(posix.dirname(importer), specifier)
      if (file in files) return { file }
      return /^(\.|\$app\/|meteor\/|node:)/.test(specifier) ? 'nowhere' : 'elsewhere'
    },
  }, others)
  return { ...rules, read }
}

/** What's told of each file, as `line:column rule`. */
function told({ views, imported }: RulesJson): Record<string, string[]> {
  const files = [...views, ...imported].filter(({ problems }) => problems.length > 0)
  return Object.fromEntries(files.map(({ file, problems }) => [file, problems.map(({ line, column, rule }) => `${line}:${column} ${rule}`)]))
}

/** The files with problems that each view loads, with those in between: `nav.ts through menu.ts`. */
function loaded({ views }: RulesJson): Record<string, string[]> {
  return Object.fromEntries(views.map(({ file, imports }) => [file, imports.map((each) => [each.file, ...each.through].join(' through '))]))
}

const messages = ({ views, imported }: RulesJson) => [...views, ...imported].flatMap(({ problems }) => problems.map(({ message }) => message))

/** What's told of these views: their own problems, and those of the files they load, as `file through file: line:column rule message`. */
function toldOf({ views, imported }: RulesJson, of: readonly string[]): Record<string, string[]> {
  const said = new Map([...views, ...imported].map(({ file, problems }) => [file, problems.map(({ line, column, rule, message }) => `${line}:${column} ${rule} ${message}`)]))
  return Object.fromEntries(
    views
      .filter(({ file }) => of.includes(file))
      .map(({ file, imports }) => [file, [...(said.get(file) ?? []), ...imports.flatMap((each) => (said.get(each.file) ?? []).map((problem) => `${[each.file, ...each.through].join(' through ')}: ${problem}`))]]),
  )
}

const NAV = "import { goto } from '$app/navigation'\nexport const go = () => goto('/')"

describe("an import of one of the app's modules that isn't there", () => {
  test('is told once, in the file that has it, with the way each view takes there', async () => {
    const rules = await check({
      'src/VBack.svelte': view("import { go } from './nav.ts'"),
      'src/VMenu.svelte': view("import { open } from './menu.ts'"),
      'src/menu.ts': "import { go } from './nav.ts'\nexport const open = () => go()",
      'src/nav.ts': NAV,
    })
    expect(told(rules)).toEqual({ 'src/nav.ts': ['1:22 melzin/no-app-imports'] })
    expect(loaded(rules)).toEqual({ 'src/VBack.svelte': ['src/nav.ts'], 'src/VMenu.svelte': ['src/nav.ts through src/menu.ts'] })
  })

  test('has a fix for a module, one for a component, and one for a file that no view uses', async () => {
    const files = {
      'src/nav.ts': NAV,
      'src/width.ts': "import { browser } from '$app/environment'\nexport const width = () => (browser ? innerWidth : 0)",
      'src/Nav.svelte': view("import { goto } from '$app/navigation'"),
      'src/index.ts': "export { default as Nav } from './Nav.svelte'\nexport const size = 1",
    }
    const fixes = async (script: string) => messages(await check({ ...files, 'src/V.svelte': view(script) }))
    expect(await fixes("import { go } from './nav.ts'")).toEqual([
      "$app/navigation only exists inside a SvelteKit app, so this file can't load on the canvas. Move what needs it to a file the views don't import, or give the views what they take from this one as props.",
    ])
    expect(await fixes("import { width } from './width.ts'")).toEqual(["$app/environment only exists inside a SvelteKit app, so this file can't load on the canvas. Write typeof window !== 'undefined' instead of `browser`."])
    // As in a view
    expect(await fixes("import { Nav } from './index.ts'")).toEqual([expect.stringContaining('a view also runs outside it, on the canvas. Take links as props')])
    expect(await fixes("import { size } from './index.ts'")).toEqual([
      "$app/navigation only exists inside a SvelteKit app, so this file can't load on the canvas. No view uses this file, so leave it out of the file that exports it again, like an index.ts, and import it from its own path where it's used. For a type alone, write import type.",
    ])
  })

  test('in a file that the views checked load but only another view uses, has the fix for a module, not the one to leave it out', async () => {
    const files = {
      'src/lib/index.ts': "export { getUser } from './user.ts'\nexport { formatName } from './name.ts'",
      'src/lib/user.ts': "import { Meteor } from 'meteor/meteor'\nexport const getUser = () => Meteor.user()",
      'src/lib/name.ts': 'export const formatName = (name: string): string => name.trim()',
      'src/VName.svelte': view("import { formatName } from './lib/index.ts'"),
      'src/VProfile.svelte': view("import { getUser } from './lib/index.ts'"),
    }
    const leaveOut = expect.stringContaining('No view uses this file, so leave it out of the file that exports it again')
    const move = expect.stringContaining("Move what needs it to a file the views don't import")
    // The profile's view isn't checked, but it uses user.ts: leaving it out of index.ts would break it
    expect(messages(await check(files, {}, ['src/VName.svelte']))).toEqual([move])
    expect(messages(await check(files))).toEqual([move])
    // With no view that uses it, among those checked or not
    const { 'src/VProfile.svelte': _, ...unused } = files
    expect(messages(await check({ ...unused, 'src/VOther.svelte': view('') }, {}, ['src/VName.svelte']))).toEqual([leaveOut])
    expect(messages(await check(unused))).toEqual([leaveOut])
  })

  test('in a view that a view checked shows, is told as a check of every view tells it', async () => {
    const files = {
      // A view that shows another, which imports a server file
      'src/VParent.svelte': view("import VChild from './VChild.svelte'", '<VChild />'),
      'src/VChild.svelte': view("import { load } from './db.server.ts'\nconst polls = load"),
      'src/db.server.ts': "import { readFileSync } from 'node:fs'\nexport const load = (): string => readFileSync('polls.json', 'utf8')",
      // And one that shows a view that imports $app/navigation, which a file stands in for on the canvas
      'src/VShell.svelte': view("import VNav from './VNav.svelte'", '<VNav />'),
      'src/VNav.svelte': view("import { goto } from '$app/navigation'\nconst home = () => goto('/')"),
      'src/canvas/navigation.ts': 'export const goto = (href: string): void => { void href }',
    }
    const standIns = { '$app/navigation': 'src/canvas/navigation.ts' }
    const every = await check(files, standIns)
    // The child view is to blame, with what to do in a view, and not the server file
    expect(toldOf(every, ['src/VParent.svelte', 'src/VShell.svelte'])).toEqual({
      'src/VParent.svelte': [expect.stringMatching(/^src\/VChild\.svelte: 2:22 melzin\/no-app-imports \.\/db\.server\.ts is server code, and a view runs in the browser\./)],
      'src/VShell.svelte': [expect.stringMatching(/^src\/VNav\.svelte: 2:22 melzin\/no-app-imports \$app\/navigation only exists inside a SvelteKit app/)],
    })
    for (const checked of ['src/VParent.svelte', 'src/VShell.svelte']) {
      const some = await check(files, standIns, [checked])
      expect(toldOf(some, [checked])).toEqual(toldOf(every, [checked]))
      expect(some.imported).toEqual(every.imported.filter(({ file }) => some.views[0]!.imports.some((each) => each.file === file)))
    }
  })

  test('is fine where the project has a file for it on the canvas, but never in a view', async () => {
    const files = { 'src/canvas/navigation.ts': 'export const goto = () => {}', 'src/nav.ts': NAV }
    const standIns = { '$app/navigation': 'src/canvas/navigation.ts' }
    expect(told(await check({ ...files, 'src/V.svelte': view("import { go } from './nav.ts'") }, standIns))).toEqual({})
    expect(told(await check({ ...files, 'src/V.svelte': view("import { goto } from '$app/navigation'") }, standIns))).toEqual({ 'src/V.svelte': ['2:22 melzin/no-app-imports'] })
  })

  test("of Node's is fine unless it takes a name: Vite gives the browser an empty module", async () => {
    const files = { 'src/V.svelte': view("import './one.ts'\nimport './two.ts'"), 'src/one.ts': "import os from 'node:os'\nexport const cores = () => os.cpus()", 'src/two.ts': "import { cpus } from 'node:os'\nexport const cores = () => cpus()" }
    expect(told(await check(files))).toEqual({ 'src/two.ts': ['1:22 melzin/no-app-imports'] })
  })

  test("is told at the view when that's what it imports: the server's files aren't read", async () => {
    const rules = await check({ 'src/V.svelte': view("import { load } from './polls.server.ts'"), 'src/polls.server.ts': "import { readFile } from 'node:fs/promises'\nexport const load = () => readFile('polls.json')" })
    expect(told(rules)).toEqual({ 'src/V.svelte': ['2:22 melzin/no-app-imports'] })
    expect(rules.read).toEqual(['src/V.svelte'])
  })

  test("is found behind an import(), and not behind a type's import", async () => {
    const files = { 'src/nav.ts': `${NAV}\nexport interface Page {}` }
    expect(told(await check({ ...files, 'src/V.svelte': view("const open = () => import('./nav.ts')") }))).toEqual({ 'src/nav.ts': ['1:22 melzin/no-app-imports'] })
    expect(told(await check({ ...files, 'src/V.svelte': view("import type { Page } from './nav.ts'") }))).toEqual({})
  })
})

describe('an index.ts that exports other files again', () => {
  const index = "export { default as Row } from './Row.svelte'\nexport { default as Save } from './Save.svelte'\nexport * from './nav.ts'\nexport const WIDTH = 320"
  const files = { 'src/index.ts': index, 'src/Row.svelte': '<p>Row</p>', 'src/Save.svelte': view("const save = () => fetch('/rows')"), 'src/nav.ts': NAV }

  test('gives a view what it names. The other files only have to load', async () => {
    const rules = await check({ ...files, 'src/VRow.svelte': view("import { Row, WIDTH } from './index.ts'"), 'src/VSave.svelte': view("import { Save } from './index.ts'") })
    expect(told(rules)).toEqual({ 'src/Save.svelte': ['2:20 melzin/no-network'], 'src/nav.ts': ['1:22 melzin/no-app-imports'] })
    expect(loaded(rules)).toEqual({
      'src/VRow.svelte': ['src/nav.ts through src/index.ts'],
      'src/VSave.svelte': ['src/Save.svelte through src/index.ts', 'src/nav.ts through src/index.ts'],
    })
  })

  test('can be exported again by a file that it exports', async () => {
    const circle = { 'src/index.ts': "export * as menu from './menu.ts'", 'src/menu.ts': "export * as ui from './index.ts'\nexport * from './nav.ts'", 'src/nav.ts': NAV }
    expect(Object.keys(told(await check({ ...circle, 'src/V.svelte': view("import * as ui from './index.ts'") })))).toEqual(['src/nav.ts'])
  })

  test.each(["import * as ui from './index.ts'", "import { ui } from './ui.ts'", "const load = () => import('./ui.ts')"])('gives it all of them with %s', async (script) => {
    const rules = await check({ ...files, 'src/ui.ts': "export * as ui from './index.ts'", 'src/V.svelte': view(script) })
    expect(Object.keys(told(rules))).toEqual(['src/Save.svelte', 'src/nav.ts'])
  })
})

describe('an import of a function that calls the network', () => {
  const API = `export const label = (votes: number) => votes + ' votes'
export const vote = (id: string) => fetch('/votes/' + id)
export const load = () => fetch('/polls')`

  test("is told at the import, with where the call is. A helper in the same module isn't", async () => {
    expect(told(await check({ 'src/V.svelte': view("import { label } from './api.ts'"), 'src/api.ts': API }))).toEqual({})
    const rules = await check({ 'src/V.svelte': view("import { label, load, vote as cast } from './api.ts'"), 'src/api.ts': API })
    expect(told(rules)).toEqual({ 'src/V.svelte': ['2:43 melzin/no-network'] })
    expect(messages(rules)).toEqual([
      'load and vote, from ./api.ts, reach the network (fetch() at src/api.ts:3), which a view leaves to its host. Take the data as props, and send changes out through a callback, like onsave({ name }).',
    ])
  })

  test.each([
    ['exports it by another name', "import { cast } from './again.ts'", "export { vote as cast } from './api.ts'"],
    ['exports all of its module', "import { vote } from './again.ts'", "export * from './text.ts'\nexport * from './api.ts'"],
    ['imports it and exports it by default', "import cast from './again.ts'", "import { vote } from './api.ts'\nexport default vote"],
    ['calls it', "import { cast } from './again.ts'", "import { vote } from './api.ts'\nexport const cast = () => vote('a')"],
    ['passes it on', "import { castAll } from './again.ts'", "import { vote } from './api.ts'\nexport const castAll = (ids: string[]) => ids.map(vote)"],
  ])('is found through a module that %s', async (_name, script, again) => {
    const rules = await check({ 'src/V.svelte': view(script), 'src/again.ts': again, 'src/text.ts': 'export const plural = () => {}', 'src/api.ts': API })
    expect(messages(rules)).toEqual([expect.stringContaining('(fetch() at src/api.ts:2)')])
  })

  test.each([
    ["the module's own function, before one of the same name in an export *", "import { vote } from './again.ts'", "export * from './api.ts'\nexport const vote = () => {}"],
    ["a default export, which an export * doesn't pass on", "import vote from './again.ts'", "export * from './default.ts'"],
    ["a package's function", "import axios from 'axios'\nimport { post } from './again.ts'", "export { post } from 'axios'"],
    ["an object's methods", "import { polls } from './again.ts'", "import { vote } from './api.ts'\nexport const polls = { vote }"],
    ['one of two functions that call each other, and nothing else', "import { open } from './again.ts'", "import { close } from './close.ts'\nexport const open = () => close()"],
  ])('is not %s', async (_name, script, again) => {
    expect(told(await check({ 'src/V.svelte': view(script), 'src/again.ts': again, 'src/api.ts': API, 'src/default.ts': `${API}\nexport default vote`, 'src/close.ts': "import { open } from './again.ts'\nexport const close = () => open()" }))).toEqual({})
  })
})

describe('a component that a view shows', () => {
  test("only has to run on the canvas, at any depth. It isn't a view, so the other rules don't apply", async () => {
    const rules = await check({
      'src/V.svelte': view("import List from './List.svelte'"),
      'src/List.svelte': view("import Row from './Row.svelte'\nconst today = Date.now()"),
      'src/Row.svelte': view("import { load } from './api.ts'\nconst width = localStorage.getItem('width')\nconst save = () => fetch('/rows')"),
      'src/api.ts': "export const load = () => fetch('/rows')",
    })
    expect(told(rules)).toEqual({ 'src/Row.svelte': ['2:22 melzin/no-network', '4:20 melzin/no-network'] })
    expect(loaded(rules)).toEqual({ 'src/V.svelte': ['src/Row.svelte through src/List.svelte'] })
  })

  test("that's a view too is told in full as a view, and to the other view as any component", async () => {
    const rules = await check({ 'src/V.svelte': view("import Row from './VRow.svelte'"), 'src/VRow.svelte': view("const today = Date.now()\nconst save = () => fetch('/rows')") })
    const each = (files: RulesJson['imported']) => files.map(({ file, problems }) => [file, problems.map(({ rule }) => rule)])
    expect(each(rules.views)).toEqual([
      ['src/V.svelte', []],
      ['src/VRow.svelte', ['melzin/no-clock', 'melzin/no-network']],
    ])
    expect(each(rules.imported)).toEqual([['src/VRow.svelte', ['melzin/no-network']]])
  })
})

test("a comment silences a problem in the file it's in", async () => {
  const silenced = (rule: string) => `// eslint-disable-next-line melzin/${rule} -- only the app calls it\n`
  const files = { 'src/V.svelte': view(`import { go } from './nav.ts'\n${silenced('no-network')}import { vote } from './api.ts'`), 'src/nav.ts': NAV, 'src/api.ts': "export const vote = () => fetch('/votes')" }
  expect(told(await check(files))).toEqual({ 'src/nav.ts': ['1:22 melzin/no-app-imports'] })
  const { views, imported } = await check({ ...files, 'src/nav.ts': `${silenced('no-app-imports')}${NAV}` })
  expect({ views, imported }).toEqual({ views: [{ file: 'src/V.svelte', stories: ['src/V.svelte:Default'], problems: [], imports: [] }], imported: [] })
})

test("files that don't parse are left to the stories that show them", async () => {
  expect(told(await check({ 'src/V.svelte': view("import './broken.ts'\nimport './app.css'"), 'src/VBroken.svelte': '<p>{</p>', 'src/broken.ts': 'import { from', 'src/app.css': 'p {}' }))).toEqual({})
})

test('a rule that fails on a file says which', async () => {
  const project = { show: (file: string) => file, read: async () => JSON.parse('{'), resolve: async () => 'nowhere' as const }
  await expect(checkRules(new Map([['src/V.svelte', []]]), project)).rejects.toThrow(/ \(in src\/V\.svelte\)$/)
})

describe('hundreds of files that import each other are each read once', () => {
  const names = Array.from({ length: 300 }, (_, index) => `C${index}`)
  const component = (name: string) => view(`import { ${names.filter((each) => each !== name).slice(0, 5).join(', ')} } from './index.ts'`)

  test.each([
    ['by name', names.map((name) => `export { default as ${name} } from './${name}.svelte'`), '.svelte', component],
    ['all at once', names.map((name) => `export * from './${name}.ts'`), '.ts', (name: string) => `export * from './index.ts'\nexport const ${name} = () => fetch('/${name}')`],
  ])('through an index.ts that exports them %s', async (_name, index, extension, source) => {
    const files = { 'src/index.ts': index.join('\n'), ...Object.fromEntries(names.map((name) => [`src/${name}${extension}`, source(name)])) }
    const rules = await check({ 'src/V.svelte': view("import { C299 } from './index.ts'\nimport { go } from './nav.ts'"), 'src/nav.ts': NAV, ...files })
    expect(rules.read.length).toBe(Object.keys(files).length + 2)
    expect(told(rules)).toEqual({ 'src/nav.ts': ['1:22 melzin/no-app-imports'], ...(extension === '.ts' ? { 'src/V.svelte': ['2:22 melzin/no-network'] } : {}) })
  })
})

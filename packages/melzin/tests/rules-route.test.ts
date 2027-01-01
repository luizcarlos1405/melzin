// GET /__melzin/rules.json, on projects whose views break the rules: Vite resolves what they import, as it
// does for the frames, and no browser is needed. POSTed stories narrow it to their views, and
// GET /__melzin/views.json says the views alone. What counts across files is in rules-follow.test.ts.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdir, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { RULES_PATH, VIEWS_PATH } from '../src/routes/paths.ts'
import type { ViewsJson } from '../src/routes/views.ts'
import type { RulesJson } from '../src/rules/types.ts'
import type { MelzinServer } from '../src/server.ts'
import { HOOK_TIMEOUT, makeProject, serve } from './helpers.ts'
import { view } from './rules-helpers.ts'

async function rulesOf(server: MelzinServer): Promise<RulesJson> {
  return (await (await fetch(new URL(RULES_PATH, server.url))).json()) as RulesJson
}

const viewIn = (rules: RulesJson, name: string) => rules.views.find(({ file }) => file === `src/${name}.svelte`)

describe('what it answers', () => {
  let server: MelzinServer
  let rules: RulesJson
  beforeAll(async () => {
    server = await serve('isolation')
    rules = await rulesOf(server)
  }, HOOK_TIMEOUT)
  afterAll(() => server?.close())

  test('each view, with its stories and what breaks the rules in it', () => {
    expect(viewIn(rules, 'Fine')).toEqual({ file: 'src/Fine.svelte', stories: ['src/Fine.stories.ts:Default'], problems: [], imports: [] })
    // Its Math.random() is silenced
    expect(viewIn(rules, 'Vote')?.problems).toEqual([
      {
        level: 'error',
        kind: 'rule',
        rule: 'melzin/no-network',
        line: 2,
        column: 31,
        message: 'vote, from ./api.ts, reaches the network (fetch() at src/api.ts:2), which a view leaves to its host. Take the data as props, and send changes out through a callback, like onsave({ name }).',
      },
    ])
  })

  test('once, the file that breaks them for two views, with the way each takes there', () => {
    expect(rules.imported).toEqual([
      {
        file: 'src/nav.ts',
        problems: [
          {
            level: 'error',
            kind: 'rule',
            rule: 'melzin/no-app-imports',
            line: 1,
            column: 22,
            message: "$app/navigation only exists inside a SvelteKit app, so this file can't load on the canvas. Move what needs it to a file the views don't import, or give the views what they take from this one as props.",
          },
        ],
      },
    ])
    expect(viewIn(rules, 'Back')).toMatchObject({ problems: [], imports: [{ file: 'src/nav.ts', through: [] }] })
    expect(viewIn(rules, 'Menu')).toMatchObject({ problems: [], imports: [{ file: 'src/nav.ts', through: ['src/menu.ts'] }] })
  })

  test('POSTed stories: the same, in their views alone, and what those import', async () => {
    const ask = (body: unknown) => fetch(new URL(RULES_PATH, server.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const byFile = (a: { file: string }, b: { file: string }) => (a.file < b.file ? -1 : 1)
    const some = (await (await ask({ stories: ['src/Menu.stories.ts:Default', 'src/Fine.stories.ts:Default'] })).json()) as RulesJson
    expect(some.views.sort(byFile)).toEqual([viewIn(rules, 'Fine')!, viewIn(rules, 'Menu')!])
    expect(some.imported).toEqual(rules.imported)
    expect(await (await ask({ stories: ['src/Fine.stories.ts:Default'] })).json()).toEqual({ views: [viewIn(rules, 'Fine')], imported: [] })
    expect(await (await ask({ stories: [] })).json()).toEqual({ views: [], imported: [] })
    for (const body of [{}, { stories: 'src/Fine.stories.ts:Default' }, { stories: [1] }]) {
      const answer = await ask(body)
      expect(answer.status).toBe(400)
      expect(await answer.json()).toEqual({ error: expect.stringContaining('say whose views to check') })
    }
  })

  test('views.json: each view and its stories', async () => {
    const { views } = (await (await fetch(new URL(VIEWS_PATH, server.url))).json()) as ViewsJson
    expect(views).toEqual(rules.views.map(({ file, stories }) => ({ file, stories })).sort((a, b) => (a.file < b.file ? -1 : 1)))
    expect(views.map(({ file }) => file)).toEqual(['src/Back.svelte', 'src/Fine.svelte', 'src/Menu.svelte', 'src/Old.svelte', 'src/Vote.svelte'])
  })
})

test('views.json: the view of each stories file, through the modules that export it again', async () => {
  const files = ['src/cards/Card', 'src/cards/Tile', 'src/forms/Form']
  const nameOf = (file: string) => file.slice(file.lastIndexOf('/') + 1)
  const root = await makeProject({
    'src/cards/index.js': "export { default as Card } from './Card.svelte'\nexport { default as Tile } from './Tile.svelte'\n",
    'src/forms/index.js': "export { default as Form } from './Form.svelte'\n",
    ...Object.fromEntries(files.map((file) => [`${file}.svelte`, `<b>${nameOf(file)}</b>\n`])),
    ...Object.fromEntries(files.map((file) => [`${file}.stories.js`, `import { ${nameOf(file)} } from '.'\nexport default { component: ${nameOf(file)} }\nexport const Default = {}\n`])),
  })
  const server = await serve('', { root })
  try {
    const { views } = (await (await fetch(new URL(VIEWS_PATH, server.url))).json()) as ViewsJson
    expect(views).toEqual(files.map((file) => ({ file: `${file}.svelte`, stories: [`${file}.stories.js:Default`] })))
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})

describe("POSTed stories, whose views load a file that can't load", () => {
  // index.ts exports the user again, which needs Meteor; the name's view takes only the name, and the profile's the user
  let root: string
  let server: MelzinServer
  const messagesFor = async (stories: string[]) => {
    const response = await fetch(new URL(RULES_PATH, server.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stories }) })
    const { imported } = (await response.json()) as RulesJson
    return imported.flatMap(({ file, problems }) => problems.map(({ message }) => `${file}: ${message}`))
  }
  beforeAll(async () => {
    root = await makeProject({
      'melzin.config.js': "export default { views: ['src/Name.svelte', 'src/Profile.svelte', 'src/Plain.svelte'] }\n",
      'src/lib/index.ts': "export { getUser } from './user.ts'\nexport { formatName } from './name.ts'\n",
      'src/lib/user.ts': "import { Meteor } from 'meteor/meteor'\n\nexport const getUser = () => Meteor.user()\n",
      'src/lib/name.ts': 'export const formatName = (name: string): string => name.trim()\n',
      'src/Name.svelte': view("import { formatName } from './lib/index.ts'", "<p>{formatName(' Ana ')}</p>"),
      'src/Profile.svelte': view("import { getUser } from './lib/index.ts'", '<p>{String(getUser())}</p>'),
      'src/Plain.svelte': '<p>Plain</p>\n',
    })
    server = await serve('', { root })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test("say to move what needs it when a view that isn't checked uses it, as a check of every view does", async () => {
    const move = "src/lib/user.ts: meteor/meteor only exists inside a Meteor app, so this file can't load on the canvas. Move what needs it to a file the views don't import, or give the views what they take from this one as props."
    expect(await messagesFor(['src/Name.svelte:AsDesigned'])).toEqual([move])
    expect(await messagesFor(['src/Name.svelte:AsDesigned', 'src/Plain.svelte:AsDesigned'])).toEqual([move])
    const { imported } = await rulesOf(server)
    expect(imported.flatMap(({ file, problems }) => problems.map(({ message }) => `${file}: ${message}`))).toEqual([move])
  })
})

describe('POSTed stories, whose views show views that import what a view must not', () => {
  // The parent shows a child that imports a server file; the shell, a menu that imports $app/navigation, a file on the canvas
  let root: string
  let server: MelzinServer
  const ask = async (stories: string[]) => {
    const response = await fetch(new URL(RULES_PATH, server.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stories }) })
    return (await response.json()) as RulesJson
  }
  beforeAll(async () => {
    root = await makeProject({
      'melzin.config.js': "export default { views: ['src/Parent.svelte', 'src/Child.svelte', 'src/Shell.svelte', 'src/Nav.svelte'], alias: { $app: 'src/canvas' } }\n",
      'src/db.server.ts': "import { readFileSync } from 'node:fs'\n\nexport const load = (): string => readFileSync('polls.json', 'utf8')\n",
      'src/Child.svelte': view("import { load } from './db.server.ts'\nconst polls = load", '<p>{String(polls).length}</p>'),
      'src/Parent.svelte': view("import Child from './Child.svelte'", '<section><Child /></section>'),
      'src/canvas/navigation.ts': 'export const goto = (href: string): void => {\n  void href\n}\n',
      'src/Nav.svelte': view("import { goto } from '$app/navigation'", "<button onclick={() => goto('/')}>Home</button>"),
      'src/Shell.svelte': view("import Nav from './Nav.svelte'", '<header><Nav /></header>'),
    })
    server = await serve('', { root })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('find in their views, and in what those load, what a check of every view finds there', async () => {
    const every = await rulesOf(server)
    expect(every.imported.map(({ file, problems }) => `${file}: ${problems.map(({ rule }) => rule).join(', ')}`)).toEqual(['src/Child.svelte: melzin/no-app-imports', 'src/Nav.svelte: melzin/no-app-imports'])
    for (const name of ['Parent', 'Shell']) {
      const some = await ask([`src/${name}.svelte:AsDesigned`])
      expect(some.views).toEqual([viewIn(every, name)!])
      expect(some.imported).toEqual(every.imported.filter(({ file }) => some.views[0]!.imports.some((each) => each.file === file)))
      expect(some.imported).toHaveLength(1)
    }
  })
})

describe('an import leads where it does in the frames', () => {
  const VOTE = "export const vote = () => fetch('/votes')\n"
  const story = (name: string) => `import ${name} from './${name}.svelte'\nexport default { component: ${name} }\nexport const Default = {}\n`
  const views = {
    Alias: "import { vote } from '$lib/votes'",
    TsconfigPath: "import { vote } from '~/votes'",
    MeteorPath: "import { vote } from '/imports/votes'",
    Linked: "import { vote } from '@acme/votes'",
    Installed: "import { vote } from 'votes'",
    Needs: "import './navigation.ts'\nimport './state.ts'\nimport './user.ts'\nimport './disk.ts'",
    Text: "import source from './state.ts?raw'",
  }
  let workspace: string
  let server: MelzinServer
  let rules: RulesJson
  beforeAll(async () => {
    workspace = await makeProject({
      'node_modules/votes/package.json': '{ "name": "votes", "type": "module", "exports": "./index.js" }',
      'node_modules/votes/index.js': VOTE,
      'node_modules/clock/package.json': '{ "name": "clock", "type": "module", "exports": "./Clock.svelte" }',
      'node_modules/clock/Clock.svelte': view('const now = Date.now()'),
      'packages/votes/package.json': '{ "name": "@acme/votes", "type": "module", "exports": "./index.ts" }',
      'packages/votes/index.ts': VOTE,
      'app/package.json': '{ "name": "app", "type": "module" }',
      'app/.meteor/release': 'METEOR@3.4\n',
      'app/tsconfig.json': '{ "include": ["src/**/*.ts", "src/**/*.svelte"], "compilerOptions": { "paths": { "~/*": ["./src/shared/*"] } } }',
      // The canvas has its own $app/navigation, and nothing for $app/state
      'app/melzin.config.js': "export default { alias: { $lib: 'src/lib', $app: 'src/canvas' }, vite: { resolve: { tsconfigPaths: true }, optimizeDeps: { exclude: ['clock'] } } }",
      'app/src/canvas/navigation.ts': 'export const goto = () => {}\n',
      'app/src/lib/votes.ts': VOTE,
      'app/src/Clock.stories.ts': story('Clock').replace('./Clock.svelte', 'clock'),
      'app/src/shared/votes.ts': VOTE,
      'app/imports/votes.ts': VOTE,
      'app/src/navigation.ts': "import { goto } from '$app/navigation'\nexport const go = () => goto()\n",
      'app/src/state.ts': "import { page } from '$app/state'\nexport const path = () => page.url.pathname\n",
      'app/src/user.ts': "import { Meteor } from 'meteor/meteor'\nexport const user = () => Meteor.user()\n",
      'app/src/disk.ts': "import { readFile } from 'node:fs/promises'\nexport const load = () => readFile('polls.json')\n",
      ...Object.fromEntries(Object.entries(views).flatMap(([name, script]) => [[`app/src/${name}.svelte`, view(script)], [`app/src/${name}.stories.ts`, story(name)]])),
    })
    await mkdir(join(workspace, 'node_modules/@acme'))
    await symlink(join(workspace, 'packages/votes'), join(workspace, 'node_modules/@acme/votes'))
    server = await serve('', { root: join(workspace, 'app') })
    // As once a frame has loaded: Vite has the installed package bundled in its cache folder, which isn't in node_modules here
    await server.vite.transformRequest('/src/Installed.svelte')
    const bundled = await server.vite.environments.client.pluginContainer.resolveId('votes', join(workspace, 'app/src/Installed.svelte'))
    await server.vite.transformRequest(bundled!.id)
    rules = await rulesOf(server)
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (workspace !== undefined) await rm(workspace, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test.each([
    ["with the config's alias", 'Alias', 'src/lib/votes.ts'],
    ["with tsconfig's paths", 'TsconfigPath', 'src/shared/votes.ts'],
    ["with Meteor's /imports", 'MeteorPath', 'imports/votes.ts'],
  ])('%s', (_name, name, file) => {
    expect(viewIn(rules, name)?.problems.map(({ message }) => message)).toEqual([expect.stringContaining(`(fetch() at ${file}:1)`)])
  })

  test("to a package of the same workspace, which is the project's to fix, and not into an installed one", () => {
    expect(viewIn(rules, 'Linked')?.problems.map(({ message }) => message)).toEqual([expect.stringContaining(`(fetch() at ${workspace}/packages/votes/index.ts:1)`)])
    expect(viewIn(rules, 'Installed')?.problems).toEqual([])
  })

  test("from a story, to a view that's the project's: not to an installed package's component", () => {
    expect(rules.views.map(({ file }) => file)).toEqual(Object.keys(views).sort().map((name) => `src/${name}.svelte`))
  })

  test("to what the project has in place of the app's modules, and nowhere without it", () => {
    expect(viewIn(rules, 'Needs')?.imports.map(({ file }) => file)).toEqual(['src/state.ts', 'src/user.ts', 'src/disk.ts'])
    expect(rules.imported.map(({ file, problems }) => [file, problems.map(({ message }) => message.split(',')[0])])).toEqual([
      ['src/disk.ts', ["node:fs/promises is Node's"]],
      ['src/state.ts', ['$app/state only exists inside a SvelteKit app']],
      ['src/user.ts', ['meteor/meteor only exists inside a Meteor app']],
    ])
  })

  test("not into a file that's imported as text", () => {
    expect(viewIn(rules, 'Text')).toMatchObject({ problems: [], imports: [] })
  })
})

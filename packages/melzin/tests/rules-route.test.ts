// GET /__melzin/rules.json, on projects whose views break the rules: Vite resolves what they import, as it
// does for the frames, and no browser is needed. What counts across files is in rules-follow.test.ts.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdir, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { RULES_PATH } from '../src/routes/paths.ts'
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

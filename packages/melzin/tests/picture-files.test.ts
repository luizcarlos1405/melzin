// The files that a design's picture is of without its page asking for them (picture-files.ts): those in its styles,
// however they're compiled, and those outside the root. Each picture is sent to the server as the canvas sends one it
// made, once the server has compiled what the page would load, and the server says whether it's still as the files
// are. The project is an app at apps/web, with the package packages/ui beside it.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { statSync } from 'node:fs'
import { appendFile, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import tailwindForPostcss from '@tailwindcss/postcss'
import tailwindForVite from '@tailwindcss/vite'
import type { Plugin } from 'vite'
import { designKey } from '../src/canvas/core/pictures.ts'
import type { Board } from '../src/canvas/core/types.ts'
import { BOARD_PATH, PICTURES_PATH } from '../src/canvas/paths.ts'
import type { MelzinConfig } from '../src/config.ts'
import { asIfIn } from '../src/direction-imports.ts'
import { FRAME_MODULE } from '../src/frame-modules.ts'
import { pictureFiles } from '../src/picture-files.ts'
import type { MelzinServer } from '../src/server.ts'
import { STAMP } from '../src/stamp.ts'
import { HOOK_TIMEOUT, TEST_TIMEOUT, makeProject, serve } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

/** As an image, it loads no file that it names. */
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="5" height="10"><style>@import "./other.css";</style></svg>\n'
const STYLED = (styles: string, lang = '') => `<h1>Styled</h1>\n\n<style${lang}>\n  ${styles}\n  h1 { margin: 0 }\n</style>\n`

/** The app and the package: the app's files, by their paths from its folder, and the package's. Gives the folder of both. */
async function makeMonorepo(files: Record<string, string>): Promise<string> {
  const mono = await makeProject({
    'package.json': '{ "name": "mono", "private": true, "type": "module", "workspaces": ["apps/*", "packages/*"] }\n',
    'apps/web/package.json': '{ "name": "web", "private": true, "type": "module" }\n',
    ...Object.fromEntries(Object.entries(files).map(([path, content]) => [`apps/web/${path}`, content])),
    'packages/ui/package.json': '{ "name": "ui", "private": true, "type": "module" }\n',
    'packages/ui/theme.css': ':root { --accent: blue }\n',
    'packages/ui/button.css': 'h1 { color: red }\n',
    'packages/ui/Button.svelte': STYLED("@import './button.css';"),
  })
  await symlink(join(mono, 'packages/ui'), join(mono, 'node_modules/ui'))
  for (const name of ['tailwindcss', '@sveltejs/vite-plugin-svelte']) {
    await mkdir(dirname(join(mono, 'node_modules', name)), { recursive: true })
    await symlink(await realpath(join(import.meta.dir, '..', 'node_modules', name)), join(mono, 'node_modules', name))
  }
  return mono
}

/** What the pictures are asked for in. */
const ASK = { scheme: 'dark', scale: 0.25, scrollbars: 'overlay' }

/** Sends a picture of the design of a view, whose page loaded these addresses, as the canvas does. Gives the design's key and the server's answer. */
async function send(server: MelzinServer, view: string, urls: string[]): Promise<{ design: string; status: number }> {
  const { designs } = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
  const design = designKey(designs.find((each) => each.ref === `${view}:AsDesigned`)!)
  const picture = { design, ...ASK, height: 100, files: urls.map((url) => new URL(url, server.url).href), since: Date.now() + 1000, type: 'image/png', image: 'iVBORw0KGgo=' }
  const { status } = await fetch(new URL(PICTURES_PATH, server.url), { method: 'POST', body: JSON.stringify(picture) })
  return { design, status }
}

/**
 * Keeps a picture of the design of a view, whose page loads these addresses, the last of which answers with `status`.
 * Gives what says whether it's still as the files are.
 */
async function keep(server: MelzinServer, view: string, urls: string[], status = 200): Promise<() => Promise<boolean | undefined>> {
  // One after another, as a page asks for a component and then for its styles
  for (const url of urls) expect([url, (await fetch(new URL(url, server.url))).status]).toEqual([url, url === urls.at(-1) ? status : 200])
  const { design, status: answer } = await send(server, view, urls)
  expect(answer).toBe(204)
  return async () => {
    const asked = new URLSearchParams({ ...ASK, scale: String(ASK.scale) })
    const { pictures } = (await (await fetch(new URL(`${PICTURES_PATH}?${asked}`, server.url))).json()) as { pictures: Record<string, { fresh: boolean }> }
    return pictures[design]?.fresh
  }
}

/** The files that decide what a page has at a path of the project's, or of one of its directions. */
const filesOf = (server: MelzinServer, root: string, path: string, direction?: string) => pictureFiles({ config: server.config, realRoot: root }, () => server.vite).of(path, direction)

/** Saves a file, by its path from a folder, with something more in it that changes nothing. */
async function save(folder: string, file: string): Promise<void> {
  await mkdir(dirname(join(folder, file)), { recursive: true })
  await appendFile(join(folder, file), /\.s?css$/.test(file) ? '/* more */\n' : '<!-- more -->\n')
}

/** What a page loads of a component: itself, and then its styles. */
const component = (address: string) => [address, `${address}?svelte&type=style&lang.css`]

/** Tailwind, reading the app's files for the classes in them, and the package's. */
const TAILWIND = "@import 'tailwindcss' source('..');\n@source '../../../packages/ui';\n"
/** How the stylesheets are compiled: what the app's starts with, and its Vite config. */
const SETUPS: Record<string, { start: string; vite: (root: string) => NonNullable<MelzinConfig['vite']> }> = {
  'in plain CSS': { start: '', vite: () => ({}) },
  'with Tailwind, by its Vite plugin': { start: TAILWIND, vite: () => ({ plugins: [tailwindForVite()] }) },
  'with Tailwind, by its PostCSS plugin': { start: TAILWIND, vite: (base) => ({ css: { postcss: { plugins: [tailwindForPostcss({ base })] } } }) },
}

for (const [how, { start, vite }] of Object.entries(SETUPS)) {
  describe(`a picture kept, ${how}`, () => {
    let mono: string
    let root: string
    let server: MelzinServer
    beforeAll(async () => {
      mono = await makeMonorepo({
        'melzin.preview.js': "import './src/app.css'\n",
        'src/app.css': `${start}@import 'ui/theme.css';\n@import './tokens.css';\nbody { background: url('./tile.svg'), url('${'long'.repeat(100)}') }\n`,
        'src/tokens.css': "@import './deep/colors.css';\n:root { --paper: white }\n",
        'src/deep/colors.css': ':root { --ink: black }\n',
        'src/tile.svg': SVG,
        'src/list.css': 'h1 { color: red }\n',
        'src/Card.svelte': STYLED("@import './list.css';"),
        'explore/bold/src/app.css': `${start}@import './tokens.css';\n`,
        'explore/bold/src/Card.svelte': STYLED("@import './list.css';"),
      })
      root = join(mono, 'apps/web')
      server = await serve('.', { root, config: { views: ['src/*.svelte'], themes: false, vite: vite(root) } })
    }, HOOK_TIMEOUT)
    afterAll(async () => {
      await server?.close()
      if (mono !== undefined) await rm(mono, { recursive: true, force: true })
    }, HOOK_TIMEOUT)

    test('is out of date once a file changes that its styles are made of, and no other', async () => {
      for (const file of ['src/tokens.css', 'src/deep/colors.css', 'src/tile.svg', 'src/list.css', '../../packages/ui/theme.css']) {
        const isFresh = await keep(server, 'src/Card.svelte', ['/src/app.css', ...component('/src/Card.svelte')])
        for (const other of ['src/Other.svelte', 'src/other.css', 'src/other.svg', 'notes.txt', 'explore/bold/src/app.css', '../../packages/ui/Button.svelte']) await save(root, other)
        expect([file, await isFresh()]).toEqual([file, true])
        await save(root, file)
        expect([file, await isFresh()]).toEqual([file, false])
      }
      // Nor does a name count that leads to no file, as a package's doesn't by its path, or to a folder
      const files = () => filesOf(server, root, 'src/app.css')
      expect(files().filter((file) => !statSync(join(root, file), { throwIfNoEntry: false })?.isFile())).toEqual([])
      // One that's gone since the page loaded it does
      await rm(join(root, 'src/app.css'))
      expect(files()).toContain('src/app.css')
    })

    test("of a direction, once the project's file that its styles found changes, or the direction has its own", async () => {
      for (const file of ['src/tokens.css', 'explore/bold/src/tokens.css', 'explore/bold/src/tokens.css', 'src/list.css', 'explore/bold/src/list.css']) {
        const isFresh = await keep(server, 'explore/bold/src/Card.svelte', ['/explore/bold/src/app.css', ...component('/explore/bold/src/Card.svelte')])
        for (const other of ['src/app.css', 'src/other.css', 'explore/calm/src/tokens.css']) await save(root, other)
        expect([file, await isFresh()]).toEqual([file, true])
        await save(root, file)
        expect([file, await isFresh()]).toEqual([file, false])
      }
      // Nor does the stylesheet that these read for its time count, which is new as any file comes to the direction
      const files = filesOf(server, root, 'explore/bold/src/app.css', 'bold')
      expect(files).toContain('explore/bold/src/tokens.css')
      expect(files.filter((file) => file.endsWith(STAMP))).toEqual([])
    })
  })
}

describe("a picture kept of a design whose page failed, for want of a file that isn't there yet", () => {
  const importing = (name: string) => `<script>\n  import '${name}'\n</script>\n\n<h1>Waits</h1>\n`
  const LENT = "import Lent from './Lent.svelte'\nexport default { component: Lent }\nexport const AsDesigned = {}\n"
  let root: string
  let server: MelzinServer
  beforeAll(async () => {
    root = await makeProject({
      'src/Part.svelte': importing('./late/Part.svelte'),
      'src/Two.svelte': `<script>\n  import './late/one.js'\n  import './late/two.js'\n</script>\n\n<h1>Waits</h1>\n`,
      'src/Aliased.svelte': importing('$lib/late.js'),
      'src/Package.svelte': importing('not-a-package'),
      'src/Module.svelte': importing('./module.js'),
      'src/module.js': "import './late/module.js?raw'\n",
      'src/asked.js': "import './late/asked.js'\n",
      'src/Ending.svelte': importing('./late/ending'),
      'src/Typed.svelte': importing('./late/typed.js'),
      'src/Folder.svelte': importing('./parts'),
      'src/parts/Option.svelte': '<b>Option</b>\n',
      'src/Root.svelte': importing('/src/late/root.js'),
      'src/Styled.svelte': STYLED("@import './late/styled.css';"),
      'src/Sheet.svelte': importing('./sheet.css'),
      'src/sheet.css': "@import './deep/sheet.css';\n",
      'src/deep/sheet.css': "@import '../late/sheet';\n",
      'src/Own.svelte': importing('./Badge.svelte'),
      'src/Badge.svelte': '<b>Badge</b>\n',
      'src/Lent.svelte': '<b>Lent</b>\n',
      'src/Lent.stories.js': LENT,
      'explore/bold/src/Lent.svelte': '<script>\n  let { title } = $props()\n</script>\n\n<b>{title}</b>\n',
      'explore/bold/src/Part.svelte': importing('./late/Bold.svelte'),
      'explore/bold/src/Styled.svelte': STYLED("@import './late/bold.css';"),
      'explore/bold/src/Own.svelte': importing('./Badge.svelte'),
    })
    server = await serve('.', { root, config: { stories: ['src/*.stories.js'], views: ['src/*.svelte'], themes: false, alias: { $lib: 'src/lib' } } })
    // Vite looks for packages in the stories files there as it starts, and what they import is noted then too
    await writeFile(join(root, 'src/Lent.stories.js'), `import './late/lent.js'\n${LENT}`)
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  const WAITS: [view: string, addresses: string[], late: string][] = [
    ['src/Part.svelte', ['/src/Part.svelte'], 'src/late/Part.svelte'],
    ['src/Two.svelte', ['/src/Two.svelte'], 'src/late/one.js'],
    ['src/Two.svelte', ['/src/Two.svelte'], 'src/late/two.js'],
    ['src/Module.svelte', ['/src/Module.svelte', '/src/module.js'], 'src/late/module.js'],
    ['src/Ending.svelte', ['/src/Ending.svelte'], 'src/late/ending.ts'],
    ['src/Typed.svelte', ['/src/Typed.svelte'], 'src/late/typed.ts'],
    ['src/Folder.svelte', ['/src/Folder.svelte'], 'src/parts/index.js'],
    ['src/Root.svelte', ['/src/Root.svelte'], 'src/late/root.js'],
    ['src/Aliased.svelte', ['/src/Aliased.svelte'], 'src/lib/late.js'],
    ['src/Styled.svelte', component('/src/Styled.svelte'), 'src/late/styled.css'],
    ['src/Sheet.svelte', ['/src/Sheet.svelte', '/src/sheet.css'], 'src/late/sheet.css'],
    // In a direction, one that comes to the project will do
    ['explore/bold/src/Part.svelte', ['/explore/bold/src/Part.svelte'], 'src/late/Bold.svelte'],
    ['explore/bold/src/Styled.svelte', component('/explore/bold/src/Styled.svelte'), 'explore/bold/src/late/bold.css'],
    ['explore/bold/src/Lent.svelte', [asIfIn('bold', '/src/Lent.stories.js')], 'src/late/lent.js'],
    ['explore/bold/src/Part.svelte', ['/explore/bold/src/asked.js'], 'src/late/asked.js'],
  ]
  test('is out of date once it comes, and no other', async () => {
    for (const [view, addresses, late] of WAITS) {
      const isFresh = await keep(server, view, addresses, 500)
      for (const other of ['src/parts/Other.svelte', 'src/late/other.js', 'src/late/other.css']) await save(root, other)
      expect([view, await isFresh()]).toEqual([view, true])
      await mkdir(dirname(join(root, late)), { recursive: true })
      await writeFile(join(root, late), late.endsWith('.svelte') ? '<b>Late</b>\n' : late.endsWith('.css') ? 'b { margin: 0 }\n' : 'export {}\n')
      expect([view, await isFresh()]).toEqual([view, false])
    }
  })

  test("waits for no other, where its page has what it imports, a direction's from the project too, or for a package's", async () => {
    for (const [view, other, status] of [
      ['src/Own.svelte', 'src/Badge.svelte.js', 200],
      ['explore/bold/src/Own.svelte', 'explore/bold/src/Badge.svelte.js', 200],
      ['src/Package.svelte', 'src/not-a-package.js', 500],
    ] as const) {
      const isFresh = await keep(server, view, [`/${view}`], status)
      await save(root, other)
      expect([view, await isFresh()]).toEqual([view, true])
    }
  })
})

test('a picture kept is out of date once the file comes that has its story show otherwise: a preview file, or the first stories file', async () => {
  const BADGE = '<b>Badge</b>\n'
  const root = await makeProject({ 'src/Badge.svelte': BADGE, 'explore/bold/src/Badge.svelte': BADGE, 'pages/home.html': '<!doctype html>\n<title>Home</title>\n' })
  const server = await serve('.', { root, config: { views: ['src/*.svelte', 'pages/*.html'], themes: false } })
  // One that hasn't asked for its story's file says that there's no such story, as it had gone, and its picture isn't kept
  expect((await send(server, 'src/Badge.svelte', [`${FRAME_MODULE}?file=src/Badge.svelte`])).status).toBe(404)
  const isFresh = await Promise.all([
    keep(server, 'src/Badge.svelte', ['/src/Badge.svelte']),
    keep(server, 'explore/bold/src/Badge.svelte', ['/explore/bold/src/Badge.svelte']),
    keep(server, 'pages/home.html', ['/pages/home.html']),
  ])
  const areFresh = () => Promise.all(isFresh.map((each) => each()))
  await writeFile(join(root, 'src/Other.stories.js'), '')
  expect(await areFresh()).toEqual([true, true, true])
  await writeFile(join(root, 'melzin.preview.js'), 'export default {}\n')
  expect(await areFresh()).toEqual([false, false, true]) // a page has its own styles
  await rm(join(root, 'melzin.preview.js'))
  expect(await areFresh()).toEqual([true, true, true])
  // The current version's own design is no more then, as its story has another address
  await writeFile(join(root, 'src/Badge.stories.js'), "import Badge from './Badge.svelte'\nexport default { component: Badge }\nexport const AsDesigned = {}\n")
  expect((await areFresh()).slice(1)).toEqual([false, true])
  await server.close()
  await rm(root, { recursive: true, force: true })
})

test("an app's plugin may look for a file that isn't there before the server has started", async () => {
  const root = await makeProject({ 'src/main.js': 'export const main = 1\n' })
  let found: unknown
  const optional: Plugin = {
    name: 'optional',
    async configureServer({ environments }) {
      found = await environments.client.pluginContainer.resolveId('./optional.js', join(root, 'src/main.js'))
    },
  }
  const server = await serve('.', { root, config: { vite: { plugins: [optional] } } })
  await server.close()
  await rm(root, { recursive: true, force: true })
  expect(found).toBeNull()
})

describe('a picture kept, in a project opened through a link, where the Svelte plugin compiles the styles', () => {
  let mono: string
  let root: string
  let server: MelzinServer
  beforeAll(async () => {
    mono = await makeMonorepo({
      // As SvelteKit's projects have it, and a Sass that needs no package: what it compiles to is of no matter here
      'svelte.config.js': `import { vitePreprocess } from '@sveltejs/vite-plugin-svelte'
const sass = { style: ({ attributes }) => (attributes.lang === 'scss' ? { code: 'h1 { margin: 0 }', attributes: {} } : undefined) }
export default { preprocess: [sass, vitePreprocess()] }
`,
      'src/Card.svelte': STYLED("@import './list.css';"),
      'src/list.css': 'h1 { color: red }\n',
      'src/Sassy.svelte': STYLED("@use './vars' as *;", ' lang="scss"'),
      'src/_vars.scss': '$ink: black;\n',
      'src/Waits.svelte': STYLED("@import './late.css';"),
    })
    root = join(mono, 'web')
    await symlink(join(mono, 'apps/web'), root)
    server = await serve('.', { root, config: { views: ['src/*.svelte'], themes: false } })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (mono !== undefined) await rm(mono, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('is out of date once a file changes that the styles of a component name', async () => {
    for (const [view, file] of [['src/Card.svelte', 'src/list.css'], ['src/Sassy.svelte', 'src/_vars.scss']] as const) {
      const isFresh = await keep(server, view, component(`/${view}`))
      await save(root, 'src/other.css')
      expect([file, await isFresh()]).toEqual([file, true])
      await save(root, file)
      expect([file, await isFresh()]).toEqual([file, false])
    }
  })

  test("once a stylesheet comes that wasn't there, for want of which the component wasn't compiled", async () => {
    const isFresh = await keep(server, 'src/Waits.svelte', ['/src/Waits.svelte'], 500)
    await save(root, 'src/other.css')
    expect(await isFresh()).toBe(true)
    await save(root, 'src/late.css')
    expect(await isFresh()).toBe(false)
  })

  test("once a component of the package's changes, or what's in its styles", async () => {
    for (const file of ['packages/ui/Button.svelte', 'packages/ui/button.css']) {
      const isFresh = await keep(server, 'src/Card.svelte', component(`/@fs${mono}/packages/ui/Button.svelte`))
      await save(mono, 'packages/ui/Other.svelte')
      expect([file, await isFresh()]).toEqual([file, true])
      await save(mono, file)
      expect([file, await isFresh()]).toEqual([file, false])
    }
    // Vite's own client is of no design, nor what that imports
    const client = await (await fetch(new URL('/@vite/client', server.url))).text()
    const imported = [...client.matchAll(/^import "\/([^"]+)"/gm)].map(([, path]) => path!)
    expect(imported).toEqual([expect.stringContaining('/env.mjs')])
    for (const path of ['@vite/client', ...imported]) expect([path, filesOf(server, join(mono, 'apps/web'), path)]).toEqual([path, []])
  })
})

// What stylesheets import (style-imports.ts): a file that comes, or is mended, after one looked for it, in a real browser
// and compiled in each way that a project may compile its styles; then what Vite finds for them, in a direction and elsewhere.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import type { Browser } from 'playwright-core'
import { resolveConfig, type HotPayload, type Plugin, type ResolvedConfig } from 'vite'
import { startServer } from '../src/server.ts'
import { styleImports, type StyleImports } from '../src/style-imports.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, STYLE_SETUPS, TEST_TIMEOUT, eventually, launchBrowser, linkPackages, makeProject, openFrame, readFrame, serve, styleOf } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

/** A view with these styles of its own. */
const VIEW = (styles: string) => `<p>Text</p>\n\n<style>\n  ${styles}\n</style>\n`
/** One whose script imports view.css. */
const SCRIPTED = "<script>\n  import './view.css'\n</script>\n\n<p class=\"wide\">Text</p>\n"
interface Waiting {
  files: Record<string, string>
  /** What those of them that were otherwise said while the view showed, before it came to wait: nothing, when one wasn't there. */
  before?: Record<string, string | undefined>
  /** The file that comes, and what it says, when it isn't a late.css with a rule. */
  late?: [name: string, says: (px: number) => string]
  /** Whether only Tailwind reads what names it. */
  isTailwind?: true
}
const LATE = (px: number) => `p { letter-spacing: ${px}px }\n`
const LATE_UTILITY = (px: number) => `@utility wide {\n  letter-spacing: ${px}px;\n}\n`
const LATE_PLUGIN = (px: number) => `export default ({ addUtilities }) => addUtilities({ '.wide': { 'letter-spacing': '${px}px' } })\n`
const UTILITIES = "@import 'tailwindcss/utilities.css';\n"
/**
 * Views that wait for a file: one's own styles import it, or come to as it's saved, also when it's there and has a
 * mistake, one has it in a stylesheet that its script imports, and one's refer to it. And those that Tailwind compiled
 * before they came to name it, or before it got a mistake.
 */
const WAITING: Record<string, Waiting> = {
  own: { files: { 'View.svelte': VIEW("@import './late.css'; p { margin: 0 }") } },
  saved: { files: { 'View.svelte': VIEW("@import './late.css'; p { margin: 0 }") }, before: { 'View.svelte': VIEW('p { margin: 9px }') } },
  mended: {
    files: { 'late.css': 'p { color: red\n}}}\n', 'View.svelte': VIEW("@import './late.css'; p { margin: 0 }") },
    before: { 'late.css': undefined, 'View.svelte': VIEW('p { margin: 9px }') },
  },
  script: { files: { 'View.svelte': SCRIPTED, 'view.css': "@import './late.css';\np { margin: 0 }\n" } },
  referring: { files: { 'View.svelte': VIEW("@reference './late.css'; p { margin: 0; @apply wide; }") }, late: ['late.css', LATE_UTILITY], isTailwind: true },
  'referring-since': {
    files: { 'View.svelte': VIEW("@reference './late.css'; p { margin: 0; @apply wide; }") },
    before: { 'View.svelte': VIEW("@reference 'tailwindcss/utilities.css'; p { @apply m-[9px]; }") },
    late: ['late.css', LATE_UTILITY],
    isTailwind: true,
  },
  stylesheet: { files: { 'View.svelte': SCRIPTED, 'view.css': `${UTILITIES}@import './late.css';\np { margin: 0 }\n` }, before: { 'view.css': `${UTILITIES}p { margin: 9px }\n` }, isTailwind: true },
  plugin: { files: { 'View.svelte': SCRIPTED, 'view.css': `${UTILITIES}@plugin './late.js';\np { margin: 0 }\n` }, before: { 'view.css': `${UTILITIES}p { margin: 9px }\n` }, late: ['late.js', LATE_PLUGIN], isTailwind: true },
  mistaken: {
    files: { 'View.svelte': SCRIPTED, 'view.css': `${UTILITIES}@plugin './late.js';\np { margin: 0 }\n`, 'late.js': 'export default (\n' },
    before: { 'late.js': LATE_PLUGIN(9) },
    late: ['late.js', LATE_PLUGIN],
    isTailwind: true,
  },
  part: {
    files: { 'View.svelte': SCRIPTED, 'view.css': `${UTILITIES}@plugin './own.js';\np { margin: 0 }\n`, 'late.js': 'export default (\n', 'own.js': "export { default } from './late.js'\n" },
    before: { 'late.js': undefined, 'own.js': LATE_PLUGIN(9) },
    late: ['late.js', LATE_PLUGIN],
    isTailwind: true,
  },
}
const STORIES = "import View from './View.svelte'\nexport default { component: View }\nexport const AsDesigned = {}\n"

describe.skipIf(BROWSER_PATH === undefined)('a file written or mended after the styles that name it shows in the frame open, and its saves do too', () => {
  let browser: Browser
  beforeAll(async () => {
    browser = await launchBrowser()
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
  }, HOOK_TIMEOUT)

  for (const [how, { files, packages, missesSaves }] of Object.entries(STYLE_SETUPS)) {
    test(`compiled ${how}`, async () => {
      // Its PostCSS plugin looks for what a stylesheet refers to by itself, and says for four seconds that it isn't there
      const waiting = Object.entries(WAITING).filter(([, { isTailwind }]) => isTailwind !== true || packages.includes('@tailwindcss/vite'))
      const root = await makeProject({
        ...files,
        ...Object.fromEntries(waiting.flatMap(([name, { files, before }]) => Object.entries({ ...files, ...before, 'View.stories.js': STORIES }).flatMap(([file, text]) => (text === undefined ? [] : [[`src/${name}/${file}`, text]])))),
      })
      await linkPackages(root, packages)
      const server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
      try {
        for (const [name, { files, before, late: [lateFile, says] = ['late.css', LATE] }] of waiting) {
          const page = await browser.newPage()
          const opened = await openFrame(page, server, `src/${name}/View.stories.js`, 'AsDesigned')
          expect([name, opened.status]).toEqual([name, before === undefined ? 'error' : 'ready'])
          const errors = () => page.locator('vite-error-overlay').count()
          for (const file of Object.keys(before ?? {})) await writeFile(join(root, 'src', name, file), files[file]!)
          if (before !== undefined) await eventually(async () => expect([name, await errors()]).toEqual([name, 1]), 5000)
          // Tailwind looks for classes in a file that's new, a moment after it came
          if (Object.values(before ?? {}).includes(undefined)) await Bun.sleep(600)
          for (const px of ['own', 'saved', 'mended'].includes(name) && missesSaves === true ? [1] : [1, 2, 3]) {
            await writeFile(join(root, 'src', name, lateFile), says(px))
            const shown = async () => [name, (await readFrame(page)).status, await errors(), await styleOf(page, 'p', 'letter-spacing'), await styleOf(page, 'p', 'margin-top')]
            await eventually(async () => expect(await shown()).toEqual([name, 'ready', 0, `${px}px`, '0px']), 5000)
          }
          await page.close()
        }
      } finally {
        await server.close()
        await rm(root, { recursive: true, force: true })
      }
    })
  }
})

test("the frames that wait for a file are told, and no others, and no page loads again for a component that nothing imports any more", async () => {
  const view = (name: string, text: string) => ({ [`src/${name}.svelte`]: text, [`src/${name}.stories.js`]: STORIES.replaceAll('View', name) })
  const root = await makeProject({
    ...view('View', SCRIPTED),
    'src/view.css': WAITING.script!.files['view.css']!,
    // One that loads another only once it's asked to
    ...view('Other', "<button onclick={() => import('./Later.svelte')}>Other</button>\n"),
    'src/Later.svelte': '<p>Later</p>\n',
    ...view('Slow', '<p>Slow</p>\n'),
    ...view('Said', "<script>\n  import said from './own.words'\n</script>\n\n<p>{said}</p>\n"),
    'src/own.words': 'Not yet: ?',
    'src/Old.svelte': '<p>Old</p>\n',
    // Loads a kind of module by itself, unless it has a mistake. The plugins of an app's config come before Melzin's
    'vite.config.js': `import { readFileSync } from 'node:fs'
      const load = (id) => {
        if (!id.endsWith('.words')) return undefined
        const text = readFileSync(id, 'utf8')
        if (text.includes('?')) throw new Error("it's a question")
        return 'export default ' + JSON.stringify(text)
      }
      export default { plugins: [{ name: 'words', enforce: 'pre', load }] }
    `,
  })
  const slow: Plugin = { name: 'slow', transform: (_code, id) => (id.endsWith('Slow.svelte') ? new Promise((done) => setTimeout(done, 2000)) : undefined) }
  const server = await serve('.', { root, config: { viteConfig: true, vite: { plugins: [slow] } } })
  try {
    const { client } = server.vite.environments
    // As a page would ask for them
    const ask = (address: string) => client.transformRequest(address).catch(() => null)
    const frame = (view: string) => `/@melzin/frame.js?file=src%2F${view}.stories.js`
    for (const view of ['View', 'Other', 'Said']) for (const address of [frame(view), `/src/${view}.stories.js`, `/src/${view}.svelte`]) await ask(address)
    for (const address of ['/src/view.css', '/src/own.words', '/src/Old.svelte']) await ask(address)
    for (const module of client.moduleGraph.getModulesByFile(join(root, 'src/Old.svelte'))!) client.moduleGraph.invalidateModule(module)
    await client.waitForRequestsIdle()

    const sent: HotPayload[] = []
    client.hot.send = ((payload: HotPayload) => void sent.push(payload)) as typeof client.hot.send
    const told = () => new Set(sent.flatMap((payload) => (payload.type === 'update' ? payload.updates.map(({ path }) => path) : [])))
    // No page has asked for the first
    await writeFile(join(root, 'src/Later.svelte'), '<p>Later on</p>\n')
    await Bun.sleep(300)
    await writeFile(join(root, 'src/own.words'), 'Now')
    await eventually(async () => expect(told()).toEqual(new Set([frame('Said')])))
    await ask('/src/own.words')
    sent.length = 0
    await writeFile(join(root, 'src/late.css'), LATE(1))
    await eventually(async () => expect(told()).toEqual(new Set([frame('View')])))
    expect(sent.map(({ type }) => type)).not.toContain('full-reload')

    // Nor do the frames of a view that's still compiling hear of a stylesheet that it doesn't use
    await ask('/src/view.css')
    for (const address of [frame('Slow'), '/src/Slow.stories.js']) await ask(address)
    sent.length = 0
    await writeFile(join(root, 'src/late.css'), LATE(2))
    await eventually(async () => expect(told()).toEqual(new Set(['/src/view.css'])))
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})

describe("a mistake in styles that Tailwind's Vite plugin compiles", () => {
  test("is told each time that they're asked for, until it's mended", async () => {
    const RIGHT = { 'app.css': "@import 'tailwindcss/theme.css' theme(reference);\n@import './part.css';\nh1 { @apply text-lg }\n", 'part.css': 'h2 { @apply text-sm }\n' }
    /** By what's wrong: the file, and what it says then. */
    const WRONG: Record<string, [file: keyof typeof RIGHT, says: string]> = {
      'a class that is none': ['app.css', RIGHT['app.css'].replace('text-lg', 'text-lgg')],
      'a rule left open': ['app.css', RIGHT['app.css'].replace('}', '')],
      "a plugin that isn't there": ['app.css', `@plugin './nope.js';\n${RIGHT['app.css']}`],
      'a class that is none, in what it imports': ['part.css', 'h2 { @apply text-smm }\n'],
      'a rule left open, in what it imports': ['part.css', 'h2 { @apply text-sm\n'],
    }
    const { files, packages } = STYLE_SETUPS["by Tailwind's Vite plugin"]!
    const root = await makeProject({ ...files, ...Object.fromEntries(Object.entries(RIGHT).map(([file, text]) => [`src/${file}`, text])) })
    await linkPackages(root, packages)
    const server = await serve('.', { root })
    try {
      // As each page does, and a check
      const ask = () => server.vite.environments.client.transformRequest('/src/app.css').then(() => 'compiled', () => 'failed')
      expect(await ask()).toBe('compiled')
      for (const [what, [file, text]] of Object.entries(WRONG)) {
        await writeFile(join(root, 'src', file), text)
        await eventually(async () => expect([what, await ask()]).toEqual([what, 'failed']))
        expect([what, await ask(), await ask()]).toEqual([what, 'failed', 'failed'])
        await writeFile(join(root, 'src', file), RIGHT[file])
        await eventually(async () => expect([what, await ask()]).toEqual([what, 'compiled']))
      }
    } finally {
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  })

  test('has it given another id for them, and let go of what it made of them by the one before', async () => {
    const asked: [styles: string, id: string][] = []
    const handler = async (styles: string, id: string) => {
      asked.push([styles, id])
      if (styles !== 'right') throw new Error('not right')
    }
    const tailwind: Plugin = { name: '@tailwindcss/vite:generate:serve', transform: { handler } }
    await resolveConfig({ configFile: false, logLevel: 'silent', plugins: [styleImports([]).plugin, tailwind] }, 'serve')
    const { transform } = tailwind as { transform: { handler: typeof handler } }
    const given = async (id: string, ...styles: string[]) => {
      asked.length = 0
      for (const text of styles) expect(await transform.handler(text, id).then(() => 'right', () => 'wrong')).toBe(text)
      return asked
    }
    expect(await given('/app.css', 'right', 'wrong', 'wrong', 'wrong', 'right', 'right', 'wrong', 'right')).toEqual([
      ['right', '/app.css'],
      ['wrong', '/app.css'],
      ['wrong', '/app.css?failed=1'],
      ['wrong', '/app.css?failed=1'],
      ['right', '/app.css?failed=1'],
      ['', '/app.css'],
      ['right', '/app.css?failed=1'],
      ['wrong', '/app.css?failed=1'],
      ['right', '/app.css?failed=2'],
      ['', '/app.css?failed=1'],
    ])
    expect(await given('/View.svelte?svelte&type=style&lang.css', 'wrong', 'right')).toEqual([
      ['wrong', '/View.svelte?svelte&type=style&lang.css'],
      ['right', '/View.svelte?failed=1&svelte&type=style&lang.css'],
      ['', '/View.svelte?svelte&type=style&lang.css'],
    ])
  })
})

describe('what stylesheets import', () => {
  let root: string
  let config: ResolvedConfig
  let imports: StyleImports
  beforeAll(async () => {
    const both = ['src/own.css', 'src/lib/own.css', 'src/_colors.scss']
    const files = [...both, 'src/tokens.css', 'src/lib/tokens.css', 'src/_mixins.scss', ...[...both, 'src/new.css'].map((file) => `explore/bold/${file}`)]
    root = await makeProject({
      ...Object.fromEntries(files.map((file) => [file.replace('src/', 'packages/app/src/'), ''])),
      // A package that only the app has, in a monorepo with Melzin at its root
      'packages/app/node_modules/theme/package.json': '{ "name": "theme", "version": "1.0.0", "style": "index.css" }\n',
      'packages/app/node_modules/theme/index.css': '',
    })
    imports = styleImports([root])
    config = await resolveConfig({ root, configFile: false, logLevel: 'silent', resolve: { alias: { $lib: join(root, 'packages/app/src/lib') } }, plugins: [imports.plugin] }, 'serve')
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  /** As Vite looks for what CSS names, and Sass. */
  const CSS = { extensions: ['.css'], mainFields: ['style'], conditions: ['style'], tryIndex: false, preferRelative: true }
  const SASS = { extensions: ['.scss', '.css'], mainFields: ['sass', 'style'], conditions: ['sass', 'style'], tryIndex: true, tryPrefix: '_', preferRelative: true }
  /** Where each of the names in a stylesheet leads, by its path from the app's folder or the direction's: null when nowhere. */
  const leadsTo = async (names: string[], importer: string, options: object, aliasOnly = false) => {
    const resolve = config.createResolver(options)
    const found = await Promise.all(names.map((name) => resolve(name, join(root, importer), aliasOnly)))
    return Object.fromEntries(names.map((name, index) => [name, found[index] === undefined ? null : relative(root, found[index]).replace('packages/app/', '')]))
  }
  const [APP, BOLD] = ['packages/app/src', 'explore/bold/packages/app/src']

  test("is the direction's file where it has one, else the project's, and a package that its place has", async () => {
    const names = ['./own.css', './tokens.css', './new.css', 'own.css', 'tokens.css', 'new.css', '$lib/own.css', '$lib/tokens.css', '/packages/app/src/own.css', 'theme', './nope.css', 'nope.css']
    expect(await leadsTo(names, `${BOLD}/*`, CSS)).toEqual({
      './own.css': 'explore/bold/src/own.css',
      './tokens.css': 'src/tokens.css',
      './new.css': 'explore/bold/src/new.css',
      'own.css': 'explore/bold/src/own.css',
      'tokens.css': 'src/tokens.css',
      'new.css': 'explore/bold/src/new.css',
      '$lib/own.css': 'explore/bold/src/lib/own.css',
      '$lib/tokens.css': 'src/lib/tokens.css',
      '/packages/app/src/own.css': 'explore/bold/src/own.css',
      theme: 'node_modules/theme/index.css',
      './nope.css': null,
      'nope.css': null,
    })
    expect(await leadsTo(['./colors', 'colors', './mixins', 'mixins'], `${BOLD}/poll.scss`, SASS)).toEqual({
      './colors': 'explore/bold/src/_colors.scss',
      colors: 'explore/bold/src/_colors.scss',
      './mixins': 'src/_mixins.scss',
      mixins: 'src/_mixins.scss',
    })
    // Sass gives each of them by its whole path first, from the stylesheet that has it: one of the project's has the project's
    const whole = (names: string[], folder: string) => names.map((name) => join(root, folder, name))
    expect(Object.values(await leadsTo([APP, BOLD].flatMap((folder) => whole(['colors', 'mixins'], folder)), `${BOLD}/poll.scss`, SASS))).toEqual(['src/_colors.scss', 'src/_mixins.scss', 'explore/bold/src/_colors.scss', null])
    // By the aliases alone, as Tailwind looks before it looks for a file
    expect(await leadsTo(['./own.css', '$lib/own.css', '$lib/tokens.css'], `${BOLD}/*`, CSS, true)).toEqual({ './own.css': null, '$lib/own.css': 'explore/bold/src/lib/own.css', '$lib/tokens.css': 'src/lib/tokens.css' })
  })

  test("is the project's for a stylesheet of the project's", async () => {
    expect(await leadsTo(['./own.css', './tokens.css', './new.css', '$lib/own.css', 'theme'], `${APP}/*`, CSS)).toEqual({ './own.css': 'src/own.css', './tokens.css': 'src/tokens.css', './new.css': null, '$lib/own.css': 'src/lib/own.css', theme: 'node_modules/theme/index.css' })
  })

  test('is looked for again once a file comes that it can be, when there was none, and told once', async () => {
    const told = imports.plugin.watchChange as unknown as (file: string, change: { event: 'create' | 'update' }) => void
    const other = join(root, APP, 'another.css')
    // The last two can lead to a file of any name, and are looked for again whatever comes
    for (const [name, options, file, isAnywhere = false] of [
      ['./late.css', CSS, 'late.css'],
      ['./soft', SASS, '_soft.scss'],
      [join(root, APP, 'theme'), SASS, 'theme/_index.scss'],
      ['./theme/..', SASS, '_index.scss', true],
      ['tone.css', CSS, 'tone.css', true],
    ] as const) {
      const resolve = config.createResolver(options)
      const found = () => resolve(name, join(root, APP, '*'))
      const late = join(root, APP, file)
      expect([name, await found(), await imports.foundMissed(late)]).toEqual([name, undefined, false])
      await mkdir(dirname(late), { recursive: true })
      await writeFile(late, '')
      told(late, { event: 'create' })
      expect([name, await imports.foundMissed(other)]).toEqual([name, isAnywhere])
      expect([name, await imports.foundMissed(late), await imports.foundMissed(late)]).toEqual([name, !isAnywhere, false])
      expect(await found()).toBe(late)
    }
  })
})

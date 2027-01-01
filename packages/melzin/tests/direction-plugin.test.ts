// What a direction's files name, written by where it is before anything reads it (direction-plugin.ts): the styles of its
// stylesheets and of its components, and the addresses in its scripts. Then in a real browser, compiled in each way that a project may compile them: what
// its frames show as the files that the styles name come to the direction, are saved and go.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, rmSync, statSync } from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { parseSync, type EnvironmentModuleGraph, type ResolvedConfig } from 'vite'
import { asIfIn } from '../src/direction-imports.ts'
import { directionPlugin } from '../src/direction-plugin.ts'
import { startServer } from '../src/server.ts'
import { STAMP } from '../src/stamp.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, STYLE_SETUPS, TEST_TIMEOUT, eventually, launchBrowser, linkPackages, makeProject, openFrame, readFrame, styleOf } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

describe("the styles of a direction's file", () => {
  let root: string
  beforeAll(async () => {
    root = await makeProject({ 'src/list.css': '', 'src/dot.svg': '', 'src/_mixins.scss': '', 'explore/bold/src/own.css': '' })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  const pluginOf = () => {
    const directions = directionPlugin([root])
    const config = { cacheDir: join(root, 'node_modules/.cache/melzin'), resolve: { alias: [] } } as unknown as ResolvedConfig
    ;(directions.plugin.configResolved as (config: ResolvedConfig) => void)(config)
    return directions
  }
  /** What the plugin makes of a file's text, and the files it has Vite watch for it. */
  const placed = (file: string, text: string, { plugin } = pluginOf()) => {
    const watched: string[] = []
    const { handler } = plugin.transform as unknown as { handler(this: unknown, code: string, id: string): { code: string } | undefined }
    const code = handler.call({ addWatchFile: (path: string) => void watched.push(relative(root, path)) }, text, join(root, file))?.code ?? text
    return { code: code.replaceAll(STAMPED, '<stamp>'), watched }
  }
  const STAMPED = `@import "../../../node_modules/.cache/melzin/${STAMP}";`

  test("name the project's files where the direction has none, and import the stylesheet that tells Tailwind of a change, on the same lines", () => {
    const text = "@import './list.css';\n@import './own.css';\na { background: url(./dot.svg) }\n"
    const styles = "@import '../../../src/list.css';\n@import './own.css';\na { background: url(../../../src/dot.svg) }\n"
    expect(placed('explore/bold/src/app.css', text)).toEqual({ code: `<stamp>${styles}`, watched: ['src/list.css', 'explore/bold/src/own.css'] })
    expect(placed('explore/bold/src/app.css', `@charset "utf-8";\n${text}`).code).toBe(`@charset "utf-8";<stamp>\n${styles}`)
    // Not in a language that Tailwind doesn't compile, nor where they name nothing, nor a stylesheet taken as its text
    expect(placed('explore/bold/src/app.scss', text).code).toBe(styles)
    for (const [file, same] of [['explore/bold/src/app.css', 'a { color: red }\n'], ['explore/bold/src/app.css?raw', text], ['src/app.css', text]] as const) expect(placed(file, same)).toEqual({ code: same, watched: [] })
  })

  test('have Tailwind look for classes in the project too, where a stylesheet says where', () => {
    const text = "@import 'tailwindcss' source('../src');\n@source './ui/**/*.{js,svelte}';\n@source not \"./old\";\n@source inline('p-4');\n"
    const placedText = `@import 'tailwindcss' source("../../../src");\n@source './ui/**/*.{js,svelte}';\n@source not "./old";\n@source inline('p-4');\n`
    expect(placed('explore/bold/src/app.css', text).code).toBe(`${placedText}@source '../src';@source "../../../src/ui/**/*.{js,svelte}";@source not "../../../src/old";`)
    // What a comment says isn't so, and the last rule may have no ; after it
    const adding = (styles: string) => placed('explore/bold/src/app.css', styles).code.replace(styles, '')
    expect(adding("/* @source './old'; */\n@source './ui' /* for now */\n")).toBe(';@source "../../../src/ui";')
    for (const end of ['; /* for now */\n', ';\n@theme { --gap: 1px }\n/* @source */']) expect([end, adding(`@source './ui/*'${end}`)]).toEqual([end, '@source "../../../src/ui/*";'])
    // Nor in a component's own styles, which are in no stylesheet, nor in a language that Tailwind doesn't compile
    for (const [file, same] of [['explore/bold/src/app.css', "@import 'tailwindcss' source(none);\n"], ['explore/bold/src/app.scss', text], ['explore/bold/src/Poll.svelte', `<style>${text}</style>\n`], ['src/app.css', text]] as const) expect(placed(file, same).code).toBe(same)
  })

  test("of a component are written in it, for its preprocessor: not its page's, nor what only looks like some", () => {
    const naming = "a { background: url(./dot.svg) }"
    const others = `<svelte:head><style>${naming}</style></svelte:head>\n<!-- <style>${naming}</style> -->\n<script>\n  const text = "<style>${naming}</style>"\n</script>\n<p>url(./dot.svg)</p>\n`
    const own = 'a { background: url(../../../src/dot.svg) }'
    expect(placed('explore/bold/src/Poll.svelte', `${others}<style>${naming}</style>\n`)).toEqual({ code: `${others}<style><stamp>${own}</style>\n`, watched: [] })
    expect(placed('explore/bold/src/Poll.svelte', `<style lang="scss">@use './mixins';${naming}</style>\n`).code).toBe(`<style lang="scss">@use '../../../src/mixins';${own}</style>\n`)
    expect(placed('explore/bold/src/Poll.svelte', others).code).toBe(others)
    // Its own list keeps the files it names (outdatedBy), as Vite wouldn't tell of their saves
    expect(placed('explore/bold/src/Poll.svelte', "<style>@import './list.css';</style>\n")).toEqual({ code: "<style><stamp>@import '../../../src/list.css';</style>\n", watched: [] })
    // What's left of them once compiled imports that stylesheet too, as a preprocessor may have put it in, but once
    const compiled = 'explore/bold/src/Poll.svelte?svelte&type=style&lang.css'
    for (const before of ['', STAMPED]) expect(placed(compiled, `${before}${own}`).code).toBe(`<stamp>${own}`)
  })

  test("of a component have its own modules compiled again as a file they name gives way to another, and not one that Tailwind's compile made of its file", () => {
    const directions = pluginOf()
    placed('explore/bold/src/Poll.svelte', "<style>@import './list.css';</style>\n", directions)
    const [component, styles, read] = [{ id: 'component' }, { id: 'styles' }, { id: null }]
    const files = new Map([[join(root, 'explore/bold/src/Poll.svelte'), new Set([component, styles, read])]])
    const graph = { fileToModulesMap: files, getModulesByFile: (file: string) => files.get(file) } as unknown as EnvironmentModuleGraph
    expect(directions.outdatedBy({ type: 'create', file: join(root, 'explore/bold/src/list.css') }, graph) as unknown[]).toEqual([component, styles])
    expect(directions.outdatedBy({ type: 'create', file: join(root, 'explore/bold/src/other.css') }, graph)).toEqual([])
  })

  test('are compiled again by Tailwind, which goes by the time of that stylesheet, as a file comes to a direction or goes', () => {
    const told = pluginOf().plugin.watchChange as unknown as (file: string, change: { event: 'create' | 'update' | 'delete' }) => void
    const stamp = join(root, 'node_modules/.cache/melzin', STAMP)
    rmSync(stamp, { force: true })
    told(join(root, 'explore/bold/src/new.css'), { event: 'create' })
    expect(existsSync(stamp)).toBe(false) // while no styles import it

    placed('explore/bold/src/app.css', "@import './list.css';\n")
    /** Whether a change gives the stylesheet another time, in whole seconds, as some disks keep them. */
    const isLater = (...change: Parameters<typeof told>) => {
      const seconds = () => Math.floor(statSync(stamp).mtimeMs / 1000)
      const before = seconds()
      told(...change)
      return seconds() > before
    }
    expect(isLater(join(root, 'explore/bold/src/new.css'), { event: 'create' })).toBe(true)
    expect(isLater(join(root, 'explore/bold/src/new.css'), { event: 'delete' })).toBe(true)
    expect(isLater(join(root, 'explore/bold/src/new.css'), { event: 'update' })).toBe(false)
    expect(isLater(join(root, 'src/new.css'), { event: 'create' })).toBe(false)
  })
})

describe("the addresses in a direction's scripts", () => {
  let root: string
  beforeAll(async () => {
    const both = ['src/own.svg', 'src/lib/own.svg', 'src/own.js']
    const projects = ['src/dot.svg', 'src/lib/dot.svg', 'src/work.js', 'src/a dot.svg']
    root = await makeProject(Object.fromEntries([...both, ...projects, ...both.map((file) => `explore/bold/${file}`)].map((file) => [file, ''])))
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  /** What the plugin makes of a script, and the files it has Vite watch for it. */
  const placed = (file: string, script: string) => {
    const { plugin, addresses } = directionPlugin([root])
    const config = { cacheDir: join(root, 'node_modules/.cache/melzin'), resolve: { alias: [{ find: '$lib', replacement: join(root, 'src/lib') }] } } as unknown as ResolvedConfig
    ;(plugin.configResolved as (config: ResolvedConfig) => void)(config)
    const watched: string[] = []
    const { handler } = addresses.transform as unknown as { handler(this: unknown, code: string, id: string): { code: string } | undefined }
    const context = {
      addWatchFile: (path: string) => void watched.push(relative(root, path)),
      parse: (code: string) => {
        const { program, errors } = parseSync('script.js', code)
        if (errors.length > 0) throw new Error(errors[0]!.message)
        return program
      },
    }
    return { code: handler.call(context, script, join(root, file))?.code ?? script, watched }
  }
  const POLL = 'explore/bold/src/Poll.svelte'
  const at = (address: string) => `new URL(${address}, import.meta.url)`

  test("lead to the direction's file when it has one, else to the project's, and Vite watches it", () => {
    const cases: Record<string, [address: string, file: string]> = {
      [`'./dot.svg'`]: ['"../../../src/dot.svg"', 'src/dot.svg'],
      [`'./own.svg'`]: [`'./own.svg'`, 'explore/bold/src/own.svg'],
      ['`./dot.svg`']: ['"../../../src/dot.svg"', 'src/dot.svg'],
      [`'dot.svg?x=1#top'`]: ['"../../../src/dot.svg?x=1#top"', 'src/dot.svg'],
      [`'./a%20dot.svg'`]: ['"../../../src/a dot.svg"', 'src/a dot.svg'],
      [`'$lib/dot.svg'`]: ['"../../../src/lib/dot.svg"', 'src/lib/dot.svg'],
      [`'$lib/own.svg'`]: ['"./lib/own.svg"', 'explore/bold/src/lib/own.svg'],
    }
    for (const [before, [after, file]] of Object.entries(cases)) expect([before, placed(POLL, `const a = ${at(before)}\n`)]).toEqual([before, { code: `const a = ${at(after)}\n`, watched: [file] }])
    // A worker's too, and each of several in the code, with letters before them that take more bytes than one
    expect(placed(POLL, `const a = ['é 🎉', ${at(`'./dot.svg'`)}, new Worker(${at(`'./work.js'`)}, { type: 'module' })]\n`)).toEqual({
      code: `const a = ['é 🎉', ${at('"../../../src/dot.svg"')}, new Worker(${at('"../../../src/work.js"')}, { type: 'module' })]\n`,
      watched: ['src/work.js', 'src/dot.svg'],
    })
  })

  test("also in a project's file that loads as if it were in the direction, and in no other of the project's", () => {
    const script = `export const a = [${at(`'./own.svg'`)}, ${at(`'./dot.svg'`)}]\n`
    expect(placed(asIfIn('bold', 'src/Poll.stories.js'), script)).toEqual({ code: script.replace(`'./own.svg'`, '"../explore/bold/src/own.svg"'), watched: ['src/dot.svg', 'explore/bold/src/own.svg'] })
    expect(placed('src/Poll.stories.js', script)).toEqual({ code: script, watched: [] })
  })

  test("stay as written where neither has the file, for one from the root or elsewhere, and for what isn't one", () => {
    const others = [at(`'./nope.svg'`), at(`'./lib/'`), at(`'/src/dot.svg'`), at(`'https://example.com/dot.svg'`), at('`./${name}.svg`'), at('name'), `new URL('./dot.svg', 'https://example.com')`, `"${at(`'./dot.svg'`)}"`, `/* ${at(`'./dot.svg'`)} */ import.meta.url`]
    for (const each of others) expect(placed(POLL, `const a = ${each}\n`)).toEqual({ code: `const a = ${each}\n`, watched: [] })
    // Vite says what's wrong with a script that can't be read
    expect(placed(POLL, `const a = = ${at(`'./dot.svg'`)}\n`).watched).toEqual([])
  })
})

const SVG = (size: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"></svg>\n`
/** The files that an app.css and a component's styles name, each saying a number, and the element and the style that show it. */
const NAMED: Record<string, { says: (number: number) => string; shows: [selector: string, property: string] }> = {
  'src/tokens.css': { says: (number) => `h1 { padding-top: ${number}px }\n`, shows: ['h1', 'padding-top'] },
  'src/mark.svg': { says: SVG, shows: ['h1', 'background-image'] },
  // By a stylesheet that the app.css imports, which the direction has too
  'src/deep.css': { says: (number) => `h1 { padding-left: ${number}px }\n`, shows: ['h1', 'padding-left'] },
  'src/list.css': { says: (number) => `p { letter-spacing: ${number}px }\n`, shows: ['p', 'letter-spacing'] },
  'src/dot.svg': { says: SVG, shows: ['p', 'background-image'] },
  // By a stylesheet that the component's styles import, which the direction has too
  'src/row.css': { says: (number) => `p { margin-left: ${number}px }\n`, shows: ['p', 'margin-left'] },
  // For Tailwind alone
  'src/utilities.css': { says: (number) => `@utility tall {\n  min-height: ${number}px;\n}\n`, shows: ['i', 'min-height'] },
  // By a stylesheet that the view's script imports, which the direction has too
  'src/sizes.css': { says: (number) => `@utility wide {\n  min-width: ${number}px;\n}\n`, shows: ['i', 'min-width'] },
}

describe.skipIf(BROWSER_PATH === undefined)("the styles in a direction's frames follow each file that they name, as it comes to the direction, is saved and goes", () => {
  let browser: Browser
  beforeAll(async () => {
    browser = await launchBrowser()
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
  }, HOOK_TIMEOUT)

  for (const [how, { files, packages, missesSaves }] of Object.entries(STYLE_SETUPS)) {
    test(`compiled ${how}`, async () => {
      const isTailwind = packages.includes('tailwindcss')
      const isLeftOut = (file: string) => {
        if (file === 'src/utilities.css' || file === 'src/sizes.css') return !isTailwind
        return (file === 'src/list.css' || file === 'src/row.css') && missesSaves === true
      }
      const named = Object.keys(NAMED).filter((file) => !isLeftOut(file))
      const rules = [
        named.includes('src/list.css') ? "@import './list.css';\n  @import './rows.css';" : '',
        isTailwind ? "@reference './utilities.css';\n  i { display: block; @apply tall; }" : '',
        'p { background-image: url(./dot.svg) }',
      ]
      const view = `<script>\n  import './view.css'\n</script>\n\n<h1>Poll</h1>\n<p>Text</p>\n<i>Tall</i>\n\n<style>\n  ${rules.join('\n  ')}\n</style>\n`
      const styles = `${isTailwind ? "@import 'tailwindcss';\n" : ''}@import './tokens.css';\n@import './imports.css';\nh1 { background-image: url(./mark.svg) }\n`
      const root = await makeProject({
        ...files,
        'melzin.preview.js': "import './src/app.css'\nexport default {}\n",
        'src/Poll.stories.js': "import Poll from './Poll.svelte'\nexport default { component: Poll }\nexport const AsDesigned = {}\n",
        ...Object.fromEntries(['src/', 'explore/bold/src/'].flatMap((folder) => [[`${folder}Poll.svelte`, view], [`${folder}app.css`, styles], [`${folder}imports.css`, "@import './deep.css';\n"], [`${folder}rows.css`, "@import './row.css';\n"], [`${folder}view.css`, isTailwind ? "@reference './sizes.css';\ni { @apply wide; }\n" : '']])),
        ...Object.fromEntries(named.map((file) => [file, NAMED[file]!.says(1)])),
      })
      await linkPackages(root, packages)
      const server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
      const warnings: string[] = []
      server.vite.config.logger.warn = (message) => void warnings.push(message)
      try {
        const page = await browser.newPage()
        /** What each file says, as a page shows it. */
        const shown = async (page: Page) =>
          Object.fromEntries(await Promise.all(named.map(async (file) => [file, Number(/(?<=^|width=')\d+/.exec((await styleOf(page, ...NAMED[file]!.shows)) ?? '')?.[0])])))
        const says = Object.fromEntries(named.map((file) => [file, 1]))
        /** Has the direction's file say a number, or go, which leaves the project's 1, and sees it in the frame open. */
        const change = async (file: string, number?: number) => {
          const own = join(root, 'explore/bold', file)
          await (number === undefined ? rm(own) : writeFile(own, NAMED[file]!.says(number)))
          says[file] = number ?? 1
          await eventually(async () => expect(await shown(page)).toEqual(says))
        }
        /** And in one opened anew. */
        const expectAnew = async () => {
          const anew = await browser.newPage()
          await openFrame(anew, server, 'explore/bold/src/Poll.svelte', 'AsDesigned')
          expect(await shown(anew)).toEqual(says)
          await anew.close()
        }

        expect((await openFrame(page, server, 'explore/bold/src/Poll.svelte', 'AsDesigned')).status).toBe('ready')
        expect(await shown(page)).toEqual(says)
        // One file at a time: the change of one can have the styles compiled again that missed another's
        for (const file of named) {
          await change(file, 2)
          await change(file, 3)
          await expectAnew()
          // From the second save on, in place
          await page.evaluate(() => Object.assign(window, { marker: true }))
          await change(file, 4)
          expect([file, await page.evaluate(() => 'marker' in window)]).toEqual([file, true])
        }
        await expectAnew()
        // The view itself too, a save of which has Tailwind compile the project's stylesheets again
        await page.evaluate(() => Object.assign(window, { marker: true }))
        await writeFile(join(root, 'explore/bold/src/Poll.svelte'), view.replace('<h1>Poll', '<h1 class="p-4">Vote'))
        await eventually(async () => expect((await readFrame(page)).text).toStartWith('Vote'))
        expect(await page.evaluate(() => 'marker' in window)).toBe(true)
        for (const file of named) await change(file)
        await expectAnew()
        for (const file of named) await change(file, 5)
        await expectAnew()
        await page.close()
        expect(warnings).toEqual([]) // on the terminal
      } finally {
        await server.close()
        await rm(root, { recursive: true, force: true })
      }
    })
  }
})

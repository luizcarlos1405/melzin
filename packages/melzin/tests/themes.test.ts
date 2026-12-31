// The themes stories show in, found in the CSS the preview file loads as htmlboard finds them in a
// page's stylesheets, and read through Vite as the frames get that CSS.

import { afterAll, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startServer } from '../src/server.ts'
import { inOrder, themesInCss } from '../src/themes.ts'
import { eventually, serve } from './helpers.ts'

describe('themesInCss', () => {
  test("finds the values its rules give the attribute, and light and dark when it follows the system's mode", () => {
    const css = `
      :root { --paper: white }
      [data-theme="dark"] { --paper: black }
      html[data-theme='sepia'] .card, [data-theme=ocean] { color: teal }
      /* [data-theme="commented"] */
      [data-mode="dim"] { opacity: 0.9 }`
    expect(themesInCss(css, 'data-theme')).toEqual({ values: ['dark', 'sepia', 'ocean'], scheme: false })
    expect(themesInCss(css, 'data-mode')).toEqual({ values: ['dim'], scheme: false })
    expect(themesInCss('@media (prefers-color-scheme: dark) { :root { --paper: black } }', 'data-theme')).toEqual({ values: [], scheme: true })
    expect(themesInCss(':root { color: light-dark(black, white) }', 'data-theme').scheme).toBe(true)
    expect(themesInCss(':root { color-scheme: light dark }', 'data-theme').scheme).toBe(true)
    expect(themesInCss(':root { color-scheme: dark }', 'data-theme').scheme).toBe(false)
  })

  test('for themes in a class, the classes of html and :root', () => {
    expect(themesInCss('html.dark { } :root.high-contrast.large { } .dark .card { } body.sepia { }', 'class')).toEqual({ values: ['dark', 'high-contrast', 'large'], scheme: false })
  })
})

describe('inOrder', () => {
  test('light and dark first, then the others as found; light and dark come together', () => {
    expect(inOrder(['ocean', 'dark', 'sepia', 'light'])).toEqual(['light', 'dark', 'ocean', 'sepia'])
    expect(inOrder(['dark'])).toEqual(['light', 'dark'])
    expect(inOrder(['ocean', 'ocean'])).toEqual(['ocean'])
    expect(inOrder([], true)).toEqual(['light', 'dark'])
    expect(inOrder([])).toEqual([])
  })
})

describe('the server', () => {
  const roots: string[] = []
  afterAll(async () => {
    for (const root of roots) await rm(root, { recursive: true, force: true })
  })

  /** A project with a story, its preview file importing `css`, and `config`. */
  async function project(css: string, config: string): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), 'melzin-themes-'))
    roots.push(root)
    await mkdir(join(root, 'src', 'styles'), { recursive: true })
    await mkdir(join(root, 'node_modules'))
    await symlink(await realpath(join(import.meta.dir, '..', 'node_modules', 'svelte')), join(root, 'node_modules', 'svelte'))
    await writeFile(join(root, 'package.json'), '{ "name": "themed", "private": true, "type": "module" }\n')
    await writeFile(join(root, 'src', 'Note.svelte'), '<p class="note">Note</p>\n')
    await writeFile(join(root, 'src', 'Note.stories.js'), "import Note from './Note.svelte'\nexport default { component: Note }\nexport const Typical = {}\n")
    // The CSS through a module of the project's, and an @import
    await writeFile(join(root, 'src', 'styles', 'index.js'), "import './app.css'\n")
    await writeFile(join(root, 'src', 'styles', 'app.css'), "@import './themes.css';\nbody { margin: 0 }\n")
    await writeFile(join(root, 'src', 'styles', 'themes.css'), css)
    await writeFile(join(root, 'melzin.preview.js'), "import './src/styles/index.js'\nexport default {}\n")
    await writeFile(join(root, 'melzin.config.js'), `export default ${config}\n`)
    return root
  }

  test("finds the fixture app's light and dark in the CSS its preview file loads", async () => {
    const server = await serve('app')
    try {
      expect(server.themes()).toEqual({ attribute: 'data-theme', values: ['light', 'dark'], from: 'css', sources: ['src/app.css'] })
    } finally {
      await server.close()
    }
  })

  test('follows the CSS through the modules and @imports of the project, and puts a class theme in the frame', async () => {
    const root = await project('html.dark { --paper: black }\nhtml.sepia { --paper: wheat }\n', "{ themes: { attribute: 'class' } }")
    const server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, '.cache'), browser: null })
    try {
      expect(server.themes()).toMatchObject({ attribute: 'class', values: ['light', 'dark', 'sepia'], from: 'css' })
      const board = await (await fetch(new URL('/__melzin/board.json', server.url))).json()
      expect(board.themes).toEqual(['light', 'dark', 'sepia'])
      const sepia = board.designs.find((design: { theme?: string }) => design.theme === 'sepia')
      expect(sepia.scheme).toBeUndefined() // the system's
      const html = await (await fetch(new URL(sepia.url, server.url))).text()
      expect(html).toContain('<html lang="en" class="sepia" data-melzin-status="loading">')
    } finally {
      await server.close()
    }
  })

  test('finds those of a component that the preview file loads in its own styles, as they are saved', async () => {
    const root = await project('', '{}')
    const frame = (dark: string) => `<script>\n  let { children } = $props()\n</script>\n\n<main>{@render children()}</main>\n${dark}`
    const styles = (theme: string) => `\n<style>\n  :global(:root) { --paper: white }\n  :global([data-theme='${theme}']) { --paper: black }\n</style>\n`
    await writeFile(join(root, 'src', 'Page.svelte'), frame(styles('dark')))
    await writeFile(join(root, 'melzin.preview.js'), "import Page from './src/Page.svelte'\nexport default { decorators: [() => ({ Component: Page })] }\n")
    const server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, '.cache'), browser: null })
    try {
      expect(server.themes()).toMatchObject({ values: ['light', 'dark'], sources: ['src/Page.svelte'] })
      const catalog = await (await fetch(new URL('/__melzin/catalog.json', server.url))).json()
      expect(catalog.stylesheets).toMatchObject([{ file: 'src/Page.svelte', variables: [{ where: ':root', value: 'white' }, { where: "[data-theme='dark']", value: 'black' }] }])
      await writeFile(join(root, 'src', 'Page.svelte'), frame(styles('sepia')))
      await eventually(async () => expect(server.themes().values).toEqual(['sepia']))
      await writeFile(join(root, 'src', 'Page.svelte'), frame(''))
      await eventually(async () => expect(server.themes().values).toEqual([]))
    } finally {
      await server.close()
    }
  })

  test('the config can name the themes, or turn them off', async () => {
    const named = await serve('app', { config: { themes: ['dark', 'high-contrast'] } })
    try {
      expect(named.themes()).toEqual({ attribute: 'data-theme', values: ['dark', 'high-contrast'], from: 'config', sources: [] })
    } finally {
      await named.close()
    }
    const off = await serve('app', { config: { themes: false } })
    try {
      expect(off.themes().values).toEqual([])
      const board = await (await fetch(new URL('/__melzin/board.json', off.url))).json()
      expect(board.designs.every((design: { theme?: string; url: string }) => design.theme === undefined && !design.url.includes('theme='))).toBe(true)
    } finally {
      await off.close()
    }
  })
})

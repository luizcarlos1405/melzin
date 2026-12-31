import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { DEFAULT_SIZES, loadConfig, resolveConfig, type MelzinConfig } from '../src/config.ts'
import { MelzinError } from '../src/errors.ts'
import { DEFAULT_STORIES, IGNORED } from '../src/stories.ts'

const fixtures = join(import.meta.dir, 'fixtures')
const app = join(fixtures, 'app')
const meteor = join(fixtures, 'meteor')
const configured = join(fixtures, 'configured')

function configError(config: unknown, root = app): string {
  try {
    resolveConfig(root, config as MelzinConfig, join(root, 'melzin.config.ts'))
  } catch (error) {
    expect(error).toBeInstanceOf(MelzinError)
    return (error as Error).message
  }
  throw new Error('expected a MelzinError')
}

describe('resolveConfig', () => {
  test('with no config, finds stories everywhere, the default preview file and public/', () => {
    const config = resolveConfig(app, {})
    expect(config).toMatchObject({
      root: app,
      stories: DEFAULT_STORIES,
      ignore: IGNORED,
      views: [],
      viewsIgnore: IGNORED,
      preview: join(app, 'melzin.preview.ts'),
      previewIsDefault: true,
      alias: [],
      publicDir: join(app, 'public'),
      viteConfig: false,
      meteor: false,
    })
  })

  test('a Meteor app gets its /imports alias and public/ with no config', () => {
    const config = resolveConfig(meteor, {})
    expect(config.meteor).toBe(true)
    expect(config.alias).toEqual([{ find: /^\/imports\//, replacement: `${join(meteor, 'imports')}/` }])
    expect(config.publicDir).toBe(join(meteor, 'public'))
  })

  test('takes globs, ! globs, aliases, a preview file and a public folder from the root', () => {
    const config = resolveConfig(configured, {
      stories: ['./stories/**/*.stories.js', '!stories/drafts/**'],
      preview: 'setup/preview.js',
      alias: { '@ui': 'lib/ui' },
      publicDir: 'static',
      viteConfig: true,
    })
    expect(config.stories).toEqual(['stories/**/*.stories.js'])
    expect(config.ignore).toEqual([...IGNORED, 'stories/drafts/**'])
    expect(config.preview).toBe(join(configured, 'setup/preview.js'))
    expect(config.previewIsDefault).toBe(false)
    expect(config.alias).toEqual([{ find: '@ui', replacement: join(configured, 'lib/ui') }])
    expect(config.publicDir).toBe(join(configured, 'static'))
    expect(config.viteConfig).toBe(true)
    expect(resolveConfig(configured, { stories: 'x/*.stories.ts', publicDir: false }).publicDir).toBe(false)
  })

  test('views need no stories file only once the config names them, with ! globs of their own', () => {
    expect(resolveConfig(app, { views: './src/**/*.svelte' })).toMatchObject({ views: ['src/**/*.svelte'], viewsIgnore: IGNORED, stories: DEFAULT_STORIES, ignore: IGNORED })
    expect(resolveConfig(app, { views: ['src/**/*.svelte', 'pages/**/*.html', '!src/drafts/**'] })).toMatchObject({ views: ['src/**/*.svelte', 'pages/**/*.html'], viewsIgnore: [...IGNORED, 'src/drafts/**'] })
    // Those in directions show without being named, so there can be only some to leave out
    expect(resolveConfig(app, { views: '!explore/**' })).toMatchObject({ views: [], viewsIgnore: [...IGNORED, 'explore/**'] })
  })

  test('takes folders of HTML designs inside the root, once each', () => {
    expect(resolveConfig(configured, {}).html).toEqual([])
    expect(resolveConfig(configured, { html: ['static', './static/'] }).html).toEqual([join(configured, 'static')])
  })

  test("stories show at Melzin's sizes, with the config's merged over them in order: false drops one", () => {
    expect(resolveConfig(app, {}).sizes).toEqual([...DEFAULT_SIZES])
    expect(resolveConfig(app, { sizes: { desktop: { width: 1440, height: 900 }, watch: { width: 200, height: 240 }, tablet: false } }).sizes).toEqual([
      { name: 'mobile', width: 390, height: 844 },
      { name: 'desktop', width: 1440, height: 900 },
      { name: 'watch', width: 200, height: 240 },
    ])
  })

  test('themes are found in the CSS by default; the config can name them, their attribute, or turn them off', () => {
    expect(resolveConfig(app, {}).themes).toEqual({ attribute: 'data-theme' })
    expect(resolveConfig(app, { themes: ['light', 'dark', 'light'] }).themes).toEqual({ attribute: 'data-theme', values: ['light', 'dark'] })
    expect(resolveConfig(app, { themes: { attribute: 'class' } }).themes).toEqual({ attribute: 'class' })
    expect(resolveConfig(app, { themes: { attribute: 'data-mode', values: ['dim'] } }).themes).toEqual({ attribute: 'data-mode', values: ['dim'] })
    expect(resolveConfig(app, { themes: false }).themes).toBeNull()
  })

  test('names the option that is wrong, and how to write it', () => {
    expect(configError({ storys: [] })).toBe('melzin.config.ts: there\'s no option "storys". Melzin\'s options are stories, views, preview, html, sizes, themes, alias, publicDir, viteConfig, vite.')
    expect(configError({ stories: [] })).toBe('melzin.config.ts: "stories" has no globs: add one that finds files, like "src/**/*.stories.ts"')
    expect(configError({ stories: ['!a/**'] })).toBe('melzin.config.ts: "stories" has only ! globs, which leave files out: add one that finds them, like "src/**/*.stories.ts"')
    expect(configError({ stories: [42] })).toContain('"stories" must be a glob or a list of globs')
    expect(configError({ views: [] })).toBe('melzin.config.ts: "views" has no globs: add one that finds files, like "src/**/*.svelte"')
    expect(configError({ views: true })).toBe('melzin.config.ts: "views" must be a glob or a list of globs, like "src/**/*.svelte"')
    expect(configError({ preview: 'nope.ts' })).toBe("melzin.config.ts: the preview file nope.ts doesn't exist")
    expect(configError({ alias: ['src'] })).toContain('"alias" must be an object')
    expect(configError({ alias: { $lib: 1 } })).toContain('the alias "$lib" must be a path')
    expect(configError({ publicDir: 'nope' })).toContain("the folder nope in \"publicDir\" doesn't exist")
    expect(configError({ viteConfig: 'nope.config.ts' })).toContain("the Vite config nope.config.ts doesn't exist")
    expect(configError({ viteConfig: 1 })).toContain('"viteConfig" must be true, false')
    expect(configError({ vite: 'x' })).toContain('"vite" must be Vite config')
    expect(configError({ html: 'nope' })).toBe('melzin.config.ts: the folder nope in "html" doesn\'t exist')
    expect(configError({ html: '../meteor' })).toContain('is outside the project')
    expect(configError({ html: [1] })).toContain('"html" must be a folder of HTML designs')
    expect(configError({ sizes: [] })).toContain('"sizes" must be an object of sizes by name')
    expect(configError({ sizes: { 'big phone': { width: 400, height: 900 } } })).toContain('the size "big phone" needs a name of letters, digits, - and _ only')
    expect(configError({ sizes: { phone: { width: 360 } } })).toContain('the size "phone" must be { width, height } in whole CSS px')
    expect(configError({ sizes: { phone: { width: 360.5, height: 740 } } })).toContain('the size "phone" must be { width, height }')
    expect(configError({ sizes: { mobile: false, tablet: false, desktop: false } })).toContain('"sizes" drops every size')
    expect(configError({ themes: 'dark' })).toContain('"themes" must be a list of themes, like ["light", "dark"]')
    expect(configError({ themes: ['high contrast'] })).toContain('A theme is a name without spaces')
    expect(configError({ themes: { attribute: 'data mode' } })).toContain('the attribute in "themes" must be the name of an attribute on <html>')
    expect(configError({ themes: { atribute: 'class' } })).toContain('It has no option "atribute"')
    expect(configError([])).toContain('its default export must be an object')
  })
})

describe('loadConfig', () => {
  test('loads melzin.config.js from the root, functions included', async () => {
    const { config, file } = await loadConfig(configured)
    expect(file).toBe(join(configured, 'melzin.config.js'))
    expect(config.stories).toEqual(['stories/**/*.stories.js', '!stories/drafts/**'])
    expect(config.vite).toEqual({ define: { __BUILD_LABEL__: '"from melzin.config.js"' } })
  })

  test('no file is no config, and false reads none', async () => {
    expect(await loadConfig(app)).toEqual({ config: {} })
    expect(await loadConfig(configured, false)).toEqual({ config: {} })
  })

  test('a named file has to exist', async () => {
    await expect(loadConfig(app, 'missing.config.ts')).rejects.toThrow("the config file missing.config.ts doesn't exist")
  })
})

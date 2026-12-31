// melzin.config.ts: what Melzin can't infer about a project. Everything has a default, and a Meteor
// app (one with a .meteor/ folder) needs no config at all: its `/imports/…` alias and public/ work.

import { existsSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { loadConfigFromFile, normalizePath, type Alias, type InlineConfig, type UserConfig } from 'vite'
import { MelzinError } from './errors.ts'
import { CONFIG_FILES } from './package.ts'
import { DEFAULT_STORIES, IGNORED } from './stories.ts'

export interface MelzinConfig {
  /**
   * Where the story files are: globs from the project's root, and `!`-prefixed globs to leave some
   * out. Default: every `.stories.ts` and `.stories.js` file, outside dependencies and build output.
   */
  stories?: string | string[]
  /**
   * Views that need no stories file: globs from the project's root of `.svelte` files and HTML pages,
   * and `!`-prefixed globs to leave some out. A `.svelte` file among them that takes no props shows on
   * the canvas as its `AsDesigned` story until a stories file names it, and so does each HTML page among
   * them, so a stage-1 design needs no stories file. Default: none, so only files with stories count,
   * and the directions of the views those show, in `explore/`.
   */
  views?: string | string[]
  /**
   * The preview file, like Storybook's `preview.ts`: it imports the app's global styles and fonts,
   * and its default export sets what every story gets. Default: melzin.preview.ts or .js at the root.
   */
  preview?: string
  /**
   * Folders of HTML designs, from the project's root, shown on the canvas beside the stories the way
   * htmlboard shows them: every HTML file is a design, and each folder a section.
   */
  html?: string | string[]
  /**
   * The sizes stories show at, by name, in CSS px. These are merged over Melzin's: mobile (390 × 844),
   * tablet (768 × 1024) and desktop (1280 × 800). `false` drops one.
   */
  sizes?: Record<string, { width: number; height: number } | false>
  /**
   * The themes stories show in. By default they're found in the CSS the preview file loads: the
   * values of its `[data-theme="…"]` rules, and light and dark when it follows the system's mode. A
   * list names them; `{ attribute, values }` names the attribute on <html> that holds the theme
   * (`"class"` for a class), and without `values` finds them in the CSS. `false`: no themes, so each
   * story shows once at each size, in its own look.
   */
  themes?: string[] | { attribute?: string; values?: string[] } | false
  /** Import aliases, like `{ '$lib': 'src/lib' }`, with paths from the project's root. */
  alias?: Record<string, string>
  /** The folder served at `/`, for files like `/logo.svg`. Default: public. `false` serves none. */
  publicDir?: string | false
  /**
   * Loads the app's own Vite config under Melzin's: `true` finds vite.config.* at the root, a path
   * names one. Off by default, since a SvelteKit or Meteor config brings plugins that need their
   * framework.
   */
  viteConfig?: boolean | string
  /**
   * More Vite config, merged over Melzin's, or a function that gets Melzin's Vite config and returns
   * the one to use. For plugins the stories need, like Tailwind's.
   */
  vite?: UserConfig | ((config: InlineConfig) => InlineConfig | void | Promise<InlineConfig | void>)
}

/** The config with every default filled in and every path absolute. */
export interface ResolvedConfig {
  root: string
  /** The file the config came from, if any. */
  configFile?: string
  /** Globs for story files. */
  stories: string[]
  /** Globs never searched: dependencies, build output, and the config's `!` globs. */
  ignore: string[]
  /** Globs for views that need no stories file. None: only files with stories count, and the directions of their views. */
  views: string[]
  /** Globs never searched for those: dependencies, build output, and the `!` globs of `views`. */
  viewsIgnore: string[]
  preview?: string
  /** True when the preview file is the default one, so one created later is picked up. */
  previewIsDefault: boolean
  /** The folders of HTML designs, absolute. */
  html: string[]
  /** The sizes stories show at, in order. */
  sizes: NamedSize[]
  /** How stories get their themes, or null for none. */
  themes: ThemeConfig | null
  alias: Alias[]
  publicDir: string | false
  /** The app's Vite config to load: a path, `true` to find it, or `false`. */
  viteConfig: string | boolean
  vite?: MelzinConfig['vite']
  /** True for a Meteor app. */
  meteor: boolean
}

/** A size stories show at: its name, and its width and height in CSS px. */
export interface NamedSize {
  name: string
  width: number
  height: number
}

/** How stories get their themes: the attribute on <html> that holds one, and the themes, or undefined to find them in the CSS. */
export interface ThemeConfig {
  /** An attribute's name, like `data-theme`, or `class` for a class. */
  attribute: string
  values?: string[]
}

/** htmlboard's sizes, which stories show at unless the config says otherwise. */
export const DEFAULT_SIZES: readonly NamedSize[] = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1280, height: 800 },
]
/** The attribute on <html> that holds a story's theme, unless the config names another. */
export const THEME_ATTRIBUTE = 'data-theme'

export const PREVIEW_FILES = ['melzin.preview.ts', 'melzin.preview.js']
const OPTIONS = ['stories', 'views', 'preview', 'html', 'sizes', 'themes', 'alias', 'publicDir', 'viteConfig', 'vite'] as const
/** A size's name: it's part of each of its designs' ids. */
const SIZE_NAME = /^[\w-]+$/
/** An attribute's name, as HTML allows it in a tag. */
const ATTRIBUTE_NAME = /^[a-zA-Z_:][-\w:.]*$/

/** Loads melzin.config.* from the root, or `configFile`. No file means no config; `false` reads none. */
export async function loadConfig(root: string, configFile?: string | false): Promise<{ config: MelzinConfig; file?: string }> {
  if (configFile === false) return { config: {} }
  const file = configFile !== undefined ? resolve(root, configFile) : CONFIG_FILES.map((name) => join(root, name)).find((path) => existsSync(path))
  if (file === undefined) return { config: {} }
  if (!existsSync(file)) throw new MelzinError(`the config file ${configFile} doesn't exist`)
  let loaded: Awaited<ReturnType<typeof loadConfigFromFile>>
  try {
    loaded = await loadConfigFromFile({ command: 'serve', mode: 'development' }, file, root, 'silent')
  } catch (error) {
    throw new MelzinError(`${display(root, file)} couldn't load: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (loaded === null) throw new MelzinError(`${display(root, file)} couldn't load`)
  return { config: loaded.config as MelzinConfig, file }
}

/** Checks the config and fills in its defaults. Throws a MelzinError that names the option. */
export function resolveConfig(root: string, config: MelzinConfig, configFile?: string): ResolvedConfig {
  const where = configFile === undefined ? 'The config' : display(root, configFile)
  const fail: (message: string) => never = (message) => {
    throw new MelzinError(`${where}: ${message}`)
  }
  if (config === null || typeof config !== 'object' || Array.isArray(config)) fail('its default export must be an object of options')
  for (const key of Object.keys(config)) {
    if (!(OPTIONS as readonly string[]).includes(key)) fail(`there's no option "${key}". Melzin's options are ${OPTIONS.join(', ')}.`)
  }

  const stories = globsOf(config.stories ?? DEFAULT_STORIES, 'stories', 'src/**/*.stories.ts', fail)
  const views = config.views === undefined ? { found: [], excluded: [] } : globsOf(config.views, 'views', 'src/**/*.svelte', fail)

  let preview: string | undefined
  let previewIsDefault = false
  if (config.preview !== undefined) {
    if (typeof config.preview !== 'string' || config.preview.trim() === '') fail('"preview" must be the path of the preview file, like "src/melzin.preview.ts"')
    preview = resolve(root, config.preview)
    if (!isFile(preview)) fail(`the preview file ${config.preview} doesn't exist`)
  } else {
    previewIsDefault = true
    preview = PREVIEW_FILES.map((name) => join(root, name)).find(isFile)
  }

  const html: string[] = []
  if (config.html !== undefined) {
    const folders = typeof config.html === 'string' ? [config.html] : config.html
    if (!Array.isArray(folders) || folders.some((folder) => typeof folder !== 'string' || folder.trim() === '')) fail('"html" must be a folder of HTML designs, or a list of them, like "design"')
    for (const folder of folders) {
      const path = resolve(root, folder)
      const from = relative(root, path)
      if (from === '..' || from.startsWith(`..${sep}`) || isAbsolute(from)) fail(`the folder ${folder} in "html" is outside the project, where Melzin's server can't serve it`)
      if (!isDirectory(path)) fail(`the folder ${folder} in "html" doesn't exist`)
      if (!html.includes(path)) html.push(path)
    }
  }

  const sizes = resolveSizes(config.sizes, fail)
  const themes = resolveThemes(config.themes, fail)

  const alias: Alias[] = []
  if (config.alias !== undefined) {
    if (config.alias === null || typeof config.alias !== 'object' || Array.isArray(config.alias)) fail('"alias" must be an object, like { "$lib": "src/lib" }')
    for (const [find, path] of Object.entries(config.alias)) {
      if (typeof path !== 'string' || path.trim() === '') fail(`the alias "${find}" must be a path, like "src/lib"`)
      alias.push({ find, replacement: normalizePath(resolve(root, path)) })
    }
  }
  const meteor = isDirectory(join(root, '.meteor'))
  // Meteor resolves `/imports/…` from the app's root. Vite would too, but saying so keeps it working
  // whatever Vite's root is.
  if (meteor) alias.push({ find: /^\/imports\//, replacement: `${normalizePath(join(root, 'imports'))}/` })

  let publicDir: string | false = join(root, 'public')
  if (config.publicDir !== undefined) {
    if (config.publicDir === false) publicDir = false
    else if (typeof config.publicDir !== 'string' || config.publicDir.trim() === '') fail('"publicDir" must be a folder, like "static", or false')
    else {
      publicDir = resolve(root, config.publicDir)
      if (!isDirectory(publicDir)) fail(`the folder ${config.publicDir} in "publicDir" doesn't exist`)
    }
  }

  let viteConfig: string | boolean = false
  if (config.viteConfig !== undefined) {
    if (typeof config.viteConfig === 'boolean') viteConfig = config.viteConfig
    else if (typeof config.viteConfig === 'string' && config.viteConfig.trim() !== '') {
      viteConfig = resolve(root, config.viteConfig)
      if (!isFile(viteConfig)) fail(`the Vite config ${config.viteConfig} doesn't exist`)
    } else fail('"viteConfig" must be true, false, or the path of a Vite config')
  }
  if (config.vite !== undefined && (config.vite === null || (typeof config.vite !== 'object' && typeof config.vite !== 'function') || Array.isArray(config.vite))) {
    fail('"vite" must be Vite config, or a function that takes Melzin\'s Vite config and returns the one to use')
  }

  const resolved: ResolvedConfig = {
    root,
    stories: stories.found,
    ignore: [...IGNORED, ...stories.excluded],
    views: views.found,
    viewsIgnore: [...IGNORED, ...views.excluded],
    previewIsDefault,
    html,
    sizes,
    themes,
    alias,
    publicDir,
    viteConfig,
    meteor,
  }
  if (configFile !== undefined) resolved.configFile = configFile
  if (preview !== undefined) resolved.preview = preview
  if (config.vite !== undefined) resolved.vite = config.vite
  return resolved
}

/** An option's globs from the root: those that find files, and the `!` ones that leave some out, without their `!`. */
function globsOf(globs: unknown, option: string, example: string, fail: (message: string) => never): { found: string[]; excluded: string[] } {
  const list = typeof globs === 'string' ? [globs] : globs
  if (!Array.isArray(list) || list.some((glob) => typeof glob !== 'string' || glob.trim() === '')) fail(`"${option}" must be a glob or a list of globs, like "${example}"`)
  const clean = (glob: string) => glob.trim().replace(/^\.\//, '')
  const found = (list as string[]).filter((glob) => !glob.startsWith('!')).map(clean)
  const excluded = (list as string[]).filter((glob) => glob.startsWith('!')).map((glob) => clean(glob.slice(1)))
  if (list.length === 0) fail(`"${option}" has no globs: add one that finds files, like "${example}"`)
  // Views in directions show whatever `views` names, so it can have only those that leave some out
  if (found.length === 0 && option !== 'views') fail(`"${option}" has only ! globs, which leave files out: add one that finds them, like "${example}"`)
  return { found, excluded }
}

/** Melzin's sizes, with the config's merged over them in its order: a new one goes last, `false` drops one. */
function resolveSizes(config: MelzinConfig['sizes'], fail: (message: string) => never): NamedSize[] {
  if (config === undefined) return [...DEFAULT_SIZES]
  if (config === null || typeof config !== 'object' || Array.isArray(config)) fail('"sizes" must be an object of sizes by name, like { phone: { width: 360, height: 740 } }')
  const sizes = new Map(DEFAULT_SIZES.map((size) => [size.name, size]))
  for (const [name, size] of Object.entries(config)) {
    if (!SIZE_NAME.test(name)) fail(`the size "${name}" needs a name of letters, digits, - and _ only`)
    if (size === false) {
      sizes.delete(name)
      continue
    }
    const { width, height } = (size ?? {}) as Partial<NamedSize>
    if (size === null || typeof size !== 'object' || ![width, height].every((value) => Number.isInteger(value) && value! > 0 && value! <= 10_000)) {
      fail(`the size "${name}" must be { width, height } in whole CSS px, like { width: 360, height: 740 }, or false to drop it`)
    }
    sizes.set(name, { name, width: width!, height: height! })
  }
  if (sizes.size === 0) fail('"sizes" drops every size: keep one, so stories have a width to show at')
  return [...sizes.values()]
}

/** How stories get their themes: data-theme found in the CSS by default; null for none. */
function resolveThemes(config: MelzinConfig['themes'], fail: (message: string) => never): ThemeConfig | null {
  if (config === undefined) return { attribute: THEME_ATTRIBUTE }
  if (config === false) return null
  const usage = '"themes" must be a list of themes, like ["light", "dark"], { attribute: "class" } for themes in a class on <html>, or false'
  const values = (list: unknown): string[] => {
    if (!Array.isArray(list) || list.some((value) => typeof value !== 'string' || !/^\S+$/.test(value))) fail(`${usage}. A theme is a name without spaces.`)
    return [...new Set(list as string[])]
  }
  if (Array.isArray(config)) return { attribute: THEME_ATTRIBUTE, values: values(config) }
  if (config === null || typeof config !== 'object') fail(usage)
  for (const key of Object.keys(config)) if (key !== 'attribute' && key !== 'values') fail(`${usage}. It has no option "${key}".`)
  const attribute = config.attribute ?? THEME_ATTRIBUTE
  if (typeof attribute !== 'string' || !ATTRIBUTE_NAME.test(attribute)) fail('the attribute in "themes" must be the name of an attribute on <html>, like "data-mode", or "class"')
  return config.values === undefined ? { attribute } : { attribute, values: values(config.values) }
}

/** A path for messages: from the root when it's inside, absolute otherwise. */
export function display(root: string, path: string): string {
  const from = relative(root, path)
  return from === '' || from.startsWith(`..${sep}`) || from === '..' || isAbsolute(from) ? path : from.split(sep).join('/')
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

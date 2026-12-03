// melzin.config.ts: what Melzin can't infer about a project. Everything has a default, and a Meteor
// app (one with a .meteor/ folder) needs no config at all: its `/imports/…` alias and public/ work.

import { existsSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { loadConfigFromFile, normalizePath, type Alias, type InlineConfig, type UserConfig } from 'vite'
import { MelzinError } from './errors.ts'
import { DEFAULT_STORIES, IGNORED } from './stories.ts'

export interface MelzinConfig {
  /**
   * Where the story files are: globs from the project's root, and `!`-prefixed globs to leave some
   * out. Default: every `.stories.ts` and `.stories.js` file, outside dependencies and build output.
   */
  stories?: string | string[]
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
  preview?: string
  /** True when the preview file is the default one, so one created later is picked up. */
  previewIsDefault: boolean
  /** The folders of HTML designs, absolute. */
  html: string[]
  alias: Alias[]
  publicDir: string | false
  /** The app's Vite config to load: a path, `true` to find it, or `false`. */
  viteConfig: string | boolean
  vite?: MelzinConfig['vite']
  /** True for a Meteor app. */
  meteor: boolean
}

export const CONFIG_FILES = ['melzin.config.ts', 'melzin.config.mts', 'melzin.config.js', 'melzin.config.mjs']
export const PREVIEW_FILES = ['melzin.preview.ts', 'melzin.preview.js']
const OPTIONS = ['stories', 'preview', 'html', 'alias', 'publicDir', 'viteConfig', 'vite'] as const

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

  const globs = config.stories ?? DEFAULT_STORIES
  const list = typeof globs === 'string' ? [globs] : globs
  if (!Array.isArray(list) || list.some((glob) => typeof glob !== 'string' || glob.trim() === '')) fail('"stories" must be a glob or a list of globs, like "src/**/*.stories.ts"')
  const clean = (glob: string) => glob.trim().replace(/^\.\//, '')
  const stories = list.filter((glob) => !glob.startsWith('!')).map(clean)
  const excluded = list.filter((glob) => glob.startsWith('!')).map((glob) => clean(glob.slice(1)))
  if (stories.length === 0) fail('"stories" has only ! globs, which leave files out: add one that finds them, like "src/**/*.stories.ts"')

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
    stories,
    ignore: [...IGNORED, ...excluded],
    previewIsDefault,
    html,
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

// What the command, its commands and the server share about Melzin itself: where its package is, its
// version, and its defaults. It imports nothing but Node, so a command that needs no Vite, like
// `melzin state`, doesn't load it.

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The melzin package's folder, whether this runs from src/ or dist/. */
export const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const VERSION: string = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')).version
/** The port the server listens on, or the next free one after it. */
export const DEFAULT_PORT = 4321
/** The config's files, looked for at the project's root in this order. */
export const CONFIG_FILES = ['melzin.config.ts', 'melzin.config.mts', 'melzin.config.js', 'melzin.config.mjs']
/** The folders never searched for stories and views, by name: dependencies and build output. One whose name starts with a dot is searched only when a glob names it. */
export const UNSEARCHED = ['node_modules', 'dist', 'build', 'coverage', 'storybook-static']

/** Whether a folder is a project's root, for a command and for ESLint, which aren't told it: it has a config or a package.json. */
export function isProjectRoot(folder: string): boolean {
  return [...CONFIG_FILES, 'package.json'].some((name) => existsSync(join(folder, name)))
}

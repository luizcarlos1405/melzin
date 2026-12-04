// The catalog: what a project's views share, for the AI agent that writes them. GET
// /__melzin/catalog.json answers with it, and `melzin catalog` prints it as a few lines of text, or as
// this JSON. Paths are from the project's root.

import type { Stage, ViewInfo } from '../analyzer/types.ts'

export interface Catalog {
  /** Melzin's version. */
  version: string
  /** The project's name: its package.json's, or its folder's. */
  project: string
  /** The project's root, absolute: the other paths are from it. */
  root: string
  /** How many stories the project has. */
  stories: number
  /** The sizes stories show at, in order. */
  sizes: { name: string; width: number; height: number }[]
  /** The themes stories show in, and where they come from: found in the preview's CSS, named by the config, or off. */
  themes: { attribute: string; values: string[]; from: 'css' | 'config' | 'off'; sources: string[]; problem?: string }
  /** The preview file, or null when there's none. */
  preview: string | null
  /** The global styles: the stylesheets the preview file loads, in the order it loads them. */
  stylesheets: Stylesheet[]
  /** The components the stories show, by file. */
  views: CatalogView[]
  icons: Icons
  /** What's wrong in the story files and the preview file, and what kept a story file's view out. */
  problems: { file: string; message: string }[]
}

export interface Stylesheet {
  file: string
  /** Its custom properties, each with where it's declared: `:root`, `[data-theme="dark"]`, `@media (…) :root`, `@theme`. */
  variables: { where: string; name: string; value: string }[]
  classes: string[]
  keyframes: string[]
  /** The families its @font-face rules declare. */
  fonts: string[]
  /** What it @imports, as written: `tailwindcss`, `./tokens.css`. */
  imports: string[]
  /** The package it's in, when it's under node_modules: it's named, not read. */
  package?: string
  /** Why it couldn't be read. */
  problem?: string
}

export interface CatalogView {
  file: string
  /** Its stage, read from its file; none when it couldn't be read. */
  stage?: Stage
  stageName?: string
  /** Its stories, as `file:Export`. */
  stories: string[]
  /** What the analyzer read in its file. */
  info?: ViewInfo
  /** Why its file couldn't be read. */
  problem?: string
}

export interface Icons {
  /** The icon packages the views import from, with the icons each view uses. */
  sets: { package: string; icons: { name: string; views: string[] }[] }[]
  /** The files in the project's own icons folders that the views import from: all of them, with the views that use each. */
  local: { file: string; views: string[] }[]
  /** The views that draw <svg> in their markup. */
  inline: string[]
}

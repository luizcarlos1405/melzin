// Where `melzin shot` saves a PNG when it isn't told: in Melzin's cache in the project, a folder only
// the project's own people write in, named after the story, the selector, the size and the theme. A
// new shot of the same replaces it.

import { join } from 'node:path'
import { cacheFolder } from '../cache.ts'
import { slug } from './text.ts'

export interface ShotName {
  /** The story's id, or the HTML design's file. */
  name: string
  selector?: string | undefined
  size?: string | undefined
  theme?: string | undefined
}

/** The shots' folder in a project: <root>/node_modules/.cache/melzin/shots, by Melzin's other caches. */
export function shotsFolder(root: string): string {
  return join(cacheFolder(root), 'shots')
}

/** <story id or HTML file>[--<selector>].<size>[.<theme>].png */
export function shotName({ name, selector, size, theme }: ShotName): string {
  const parts = [
    fileName(name.replace(/\.html?$/i, '')) || 'design',
    selector === undefined ? '' : `--${slug(selector) || 'element'}`,
    size === undefined ? '' : `.${slug(size)}`,
    theme === undefined ? '' : `.${slug(theme)}`,
  ]
  return `${parts.join('')}.png`
}

/** A name for a file that keeps a story id's dashes: 'src-poll--as-designed' as it is, 'designs/Home' as 'designs-home'. */
function fileName(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '')
}

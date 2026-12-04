// Where `melzin shot` saves a PNG when it isn't told: in the system's temporary files, in a folder of
// the user's and one for the project, named after the story, the selector, the size and the theme. A
// new shot of the same replaces it, and two projects' shots of the same story don't meet. Pure: the
// command passes the temporary folder and the user's name.

import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { slug } from './text.ts'

export interface ShotPlace {
  /** The system's temporary folder. */
  tmp: string
  user: string
  /** The project's name: its root folder's. */
  project: string
  /** The project's root: absolute, a real path. */
  root: string
  /** The story's id, or the HTML design's file. */
  name: string
  selector?: string | undefined
  size?: string | undefined
  theme?: string | undefined
}

/** <tmp>/melzin-shots-<user>/<project>-<6 hex of the root's hash>/<story id or HTML file>[--<selector>].<size>[.<theme>].png */
export function shotPath({ tmp, user, project, root, name, selector, size, theme }: ShotPlace): string {
  const hash = createHash('sha1').update(root).digest('hex').slice(0, 6)
  const parts = [
    fileName(name.replace(/\.html?$/i, '')) || 'design',
    selector === undefined ? '' : `--${slug(selector) || 'element'}`,
    size === undefined ? '' : `.${slug(size)}`,
    theme === undefined ? '' : `.${slug(theme)}`,
  ]
  return join(tmp, `melzin-shots-${slug(user) || 'user'}`, `${slug(project) || 'project'}-${hash}`, `${parts.join('')}.png`)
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

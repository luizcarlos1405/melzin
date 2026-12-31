// Where `melzin shot` saves a PNG when it isn't told: in Melzin's cache in the project, a folder only
// the project's own people write in, named after the story, the selector, the size and the theme. A
// new shot of the same replaces it.

import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { cacheFolder } from '../cache.ts'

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

/** The longest a part of a name can be: a file's name has 255 bytes at most. */
const MOST = 80

/** <story id or HTML file>[--<selector>].<size>[.<theme>].png */
export function shotName({ name, selector, size, theme }: ShotName): string {
  const parts = [
    partOf(name.replace(/\.html?$/i, '')) || 'design',
    selector === undefined ? '' : `--${partOf(selector) || 'element'}`,
    size === undefined ? '' : `.${partOf(size)}`,
    theme === undefined ? '' : `.${partOf(theme)}`,
  ]
  return `${parts.join('')}.png`
}

/**
 * The names of the shots of one call, in order, a file for each. Two can come out the same, like those of
 * designs/a-b.html and designs/a/b.html: the second gets -2, the next -3, and so on.
 */
export function shotNames(shots: readonly ShotName[]): string[] {
  const taken = new Set<string>()
  return shots.map((shot) => {
    const name = shotName(shot)
    let own = name
    for (let n = 2; taken.has(own); n++) own = name.replace('.', `-${n}.`)
    taken.add(own)
    return own
  })
}

/**
 * Text as part of a file's name: lowercase letters, digits and dashes, a story id's own among them.
 * 'src-poll--as-designed' stays as it is, and 'designs/Home' is 'designs-home'. One that's too long, or
 * written in another alphabet, loses some of itself, so it ends in a few characters of its hash, which
 * tell two such stories' shots apart.
 */
function partOf(text: string): string {
  const plain = text
    .normalize('NFKD')
    .replace(/[\u{300}-\u{36f}]/gu, '')
    .toLowerCase()
  const safe = plain.replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '')
  if (safe.length <= MOST && !/[\u{80}-\u{10ffff}]/u.test(plain)) return safe
  const hash = createHash('sha1').update(text).digest('hex').slice(0, 8)
  return [safe.slice(0, MOST - hash.length - 1).replace(/-+$/, ''), hash].filter((part) => part !== '').join('-')
}

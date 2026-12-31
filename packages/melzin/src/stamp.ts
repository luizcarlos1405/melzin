// A stylesheet with no styles in it, whose time has Tailwind compile again the styles that import it.
//
// Tailwind compiles styles again only once a file that it read has another time than then, whatever they say now, and one
// that comes to a direction, in place of the project's that it read, is one it never read. So the styles that such a file
// can change import this one too, from Vite's cache, and it gets a new time as the file comes or goes.

import { existsSync, mkdirSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { normalizePath } from 'vite'

/** Its name, in Vite's cache. */
export const STAMP = 'melzin-stamp.css'
/** What it says, as Vite warns of one with nothing in it each time that styles importing it are compiled. It's in theirs then, whatever compiles them. */
const STAMP_TEXT = '/* Melzin has the styles that import this compiled again by giving it another time. */\n'

/** The languages of styles that Tailwind compiles. */
export const TAILWIND_LANGS: ReadonlySet<string> = new Set(['css', 'pcss', 'postcss'])

export interface Stamp {
  /** Styles in a file, absolute, that import it too, unless they do. It takes no line of its own. */
  importedBy(styles: string, file: string): string
  /** Gives it a new time. */
  renew(): void
}

/** What styles may have before their @imports, comments too: a @charset, and the order of their layers, which can't stand between two of them. */
const BEFORE_IMPORTS = /^(?:\s*(?:\/\*[^]*?\*\/|@charset\s+"[^"]*";|@layer\b[^;{}]*;))*/

/** `cacheDir`: Vite's. */
export function stampIn(cacheDir: string): Stamp {
  const path = join(cacheDir, STAMP)
  return {
    importedBy(styles, file) {
      if (!existsSync(path)) {
        mkdirSync(cacheDir, { recursive: true })
        writeFileSync(path, STAMP_TEXT)
      }
      const rule = `@import ${JSON.stringify(normalizePath(relative(dirname(file), path)))};`
      const [before] = BEFORE_IMPORTS.exec(styles)!
      return styles.startsWith(rule, before.length) ? styles : before + rule + styles.slice(before.length)
    },
    renew() {
      const before = statSync(path, { throwIfNoEntry: false })?.mtimeMs
      if (before === undefined) return // no styles import it yet
      const time = new Date(Math.max(Date.now(), before + 1000)) // another one, also on a disk that keeps whole seconds
      utimesSync(path, time, time)
    },
  }
}

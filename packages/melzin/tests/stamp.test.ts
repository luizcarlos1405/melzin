// The stylesheet whose time has Tailwind compile again the styles that import it (stamp.ts): where they import it, and
// the times it gets.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, statSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { STAMP, stampIn, type Stamp } from '../src/stamp.ts'
import { HOOK_TIMEOUT, makeProject } from './helpers.ts'

describe('the stylesheet whose time Tailwind goes by', () => {
  let root: string
  let stamp: Stamp
  beforeAll(async () => {
    root = await makeProject({})
    stamp = stampIn(join(root, 'node_modules/.cache/melzin'))
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('gets another time, in whole seconds as some disks keep them, once some styles import it', () => {
    const path = join(root, 'node_modules/.cache/melzin', STAMP)
    stamp.renew()
    expect(existsSync(path)).toBe(false)
    stamp.importedBy('', join(root, 'app.css'))
    const seconds = () => Math.floor(statSync(path).mtimeMs / 1000)
    for (let times = 0; times < 2; times++) {
      const before = seconds()
      stamp.renew()
      expect(seconds()).toBeGreaterThan(before)
    }
  })

  test('is imported before the others, on the same line, after what may stand before them, and once', () => {
    const rule = `@import "../node_modules/.cache/melzin/${STAMP}";`
    const styles: [before: string, rest: string][] = [
      ['', "@import './a.css';\na { color: red }\n"],
      ['@charset "utf-8";', "\n@import './a.css';\n"],
      // Between two others, the order of the layers has the browser leave out those after it
      ['@layer reset, base;', "\n@import './a.css' layer(reset);\n"],
      ['\n  /* Ours; not { theirs } */\n@charset "utf-8";\n@layer reset;\n@layer base, more;', " @import './a.css';\n"],
      // A layer's own rules come after them
      ['', '@layer base { a { color: red } }\n'],
      ['@layer reset;', '\n@layer base { a { color: red } }\n'],
    ]
    for (const [before, rest] of styles) {
      const imported = stamp.importedBy(before + rest, join(root, 'src/app.css'))
      expect(imported).toBe(before + rule + rest)
      expect(stamp.importedBy(imported, join(root, 'src/app.css'))).toBe(imported)
    }
  })
})

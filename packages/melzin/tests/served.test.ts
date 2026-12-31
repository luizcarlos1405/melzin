// The files that decide what's served at an address (served.ts), which a design's picture is out of date by.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { designKey } from '../src/canvas/core/pictures.ts'
import type { Board } from '../src/canvas/core/types.ts'
import { BOARD_PATH, PICTURES_PATH } from '../src/canvas/paths.ts'
import { filesBehind } from '../src/served.ts'
import type { MelzinServer } from '../src/server.ts'
import { HOOK_TIMEOUT, TEST_TIMEOUT, makeProject, serve } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const PAGE = 'pages/landing.html'
const PROJECT = {
  'melzin.config.js': "export default { views: ['pages/**/*.html'], themes: false, sizes: { tablet: false, desktop: false } }\n",
  'public/site.css': 'body { margin: 0 }\n',
  'public/both.css': '',
  'both.css': '',
  [PAGE]: '<!doctype html>\n<title>Landing</title>\n<link rel="stylesheet" href="/site.css">\n<h1>The landing</h1>\n',
}

let root: string
let server: MelzinServer
beforeAll(async () => {
  root = await makeProject(PROJECT)
  server = await serve('.', { root })
}, HOOK_TIMEOUT)
afterAll(async () => {
  await server?.close()
  if (root !== undefined) await rm(root, { recursive: true, force: true })
}, HOOK_TIMEOUT)

test('the files behind an address are the one there, and that of the public folder, which Vite serves from the root', () => {
  const behind = (path: string, publicDir: string | false = join(root, 'public')) => filesBehind(path, { root, publicDir })
  expect(behind(PAGE)).toEqual([PAGE])
  expect(behind('site.css')).toEqual(['site.css', 'public/site.css'])
  // Vite serves the public folder's of the two
  expect(behind('both.css')).toEqual(['both.css', 'public/both.css'])
  // One that isn't there yet can come to either
  expect(behind('nope.css')).toEqual(['nope.css', 'public/nope.css'])
  expect(behind('site.css', false)).toEqual(['site.css'])
  expect(behind('site.css', '/elsewhere/public')).toEqual(['site.css'])
})

describe('the pictures kept', () => {
  const ASK = { scheme: 'dark', scale: 0.25, scrollbars: 'overlay' }
  /** Keeps a picture of a file's design, whose page loaded these addresses, as the browser that made it says. Gives what says whether it's still as the files are. */
  const keep = async (file: string, urls: string[]) => {
    const { designs } = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
    const design = designKey(designs.find((each) => each.ref === `${file}:AsDesigned`)!)
    const picture = { design, ...ASK, height: 100, files: urls.map((url) => new URL(url, server.url).href), since: Date.now() + 1000, type: 'image/png', image: 'iVBORw0KGgo=' }
    expect((await fetch(new URL(PICTURES_PATH, server.url), { method: 'POST', body: JSON.stringify(picture) })).status).toBe(204)
    return async () => {
      const asked = new URLSearchParams({ scheme: ASK.scheme, scale: String(ASK.scale), scrollbars: ASK.scrollbars })
      const { pictures } = (await (await fetch(new URL(`${PICTURES_PATH}?${asked}`, server.url))).json()) as { pictures: Record<string, { fresh: boolean }> }
      return pictures[design]?.fresh
    }
  }

  test('are out of date once a file of the public folder that the page loaded by its address changes, or comes', async () => {
    let isFresh = await keep(PAGE, ['/site.css', '/late.css'])
    expect(await isFresh()).toBe(true)
    await writeFile(join(root, 'public/other.css'), 'p { margin: 0 }\n')
    expect(await isFresh()).toBe(true)
    await writeFile(join(root, 'public/site.css'), 'body { margin: 1px }\n')
    expect(await isFresh()).toBe(false)
    isFresh = await keep(PAGE, ['/site.css', '/late.css'])
    expect(await isFresh()).toBe(true)
    await writeFile(join(root, 'public/late.css'), 'p { color: red }\n')
    expect(await isFresh()).toBe(false)
  })
})

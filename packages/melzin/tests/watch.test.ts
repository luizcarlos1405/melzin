// What the server notices while it runs: story files added and changed, and a preview file created.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import type { MelzinServer } from '../src/server.ts'
import { startServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, launchBrowser, openFrame, styleOf } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

/** Retries `check` until it passes, for what the file watcher does in its own time. */
async function eventually<T>(check: () => Promise<T>, timeout = 10_000): Promise<T> {
  const until = Date.now() + timeout
  for (;;) {
    try {
      return await check()
    } catch (error) {
      if (Date.now() > until) throw error
      await Bun.sleep(100)
    }
  }
}

describe.skipIf(BROWSER_PATH === undefined)('while it runs', () => {
  let root: string
  let server: MelzinServer
  let browser: Browser
  let page: Page

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'melzin-watch-'))
    await mkdir(join(root, 'src'), { recursive: true })
    await mkdir(join(root, 'node_modules'))
    await symlink(await realpath(join(import.meta.dir, '..', 'node_modules', 'svelte')), join(root, 'node_modules', 'svelte'))
    await writeFile(join(root, 'package.json'), '{ "name": "watched", "private": true, "type": "module" }\n')
    await writeFile(join(root, 'src', 'Note.svelte'), '<script>let { text } = $props()</script>\n<p class="note">{text}</p>\n')
    await writeFile(join(root, 'src', 'Note.stories.js'), "import Note from './Note.svelte'\nexport default { component: Note, args: { text: 'First' } }\nexport const Typical = {}\n")
    await writeFile(join(root, 'src', 'app.css'), 'body { background: rgb(1, 2, 3); }\n')
    server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, '.cache') })
    browser = await launchBrowser()
    page = await browser.newPage()
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  const listed = async () => {
    const index = await (await fetch(new URL('/__melzin/index.json', server.url))).json()
    return index.stories.map((story: { file: string; story: string }) => `${story.file}#${story.story}`)
  }

  test('a story file added while it runs gets frames', async () => {
    await writeFile(join(root, 'src', 'Second.stories.js'), "import Note from './Note.svelte'\nexport default { component: Note }\nexport const Hello = { args: { text: 'Second' } }\n")
    await eventually(async () => expect(await listed()).toContain('src/Second.stories.js#Hello'))
    const frame = await openFrame(page, server, 'src/Second.stories.js', 'Hello')
    expect([frame.status, frame.text]).toEqual(['ready', 'Second'])
  })

  test('a story file changed while it runs lists its new stories', async () => {
    await writeFile(join(root, 'src', 'Note.stories.js'), "import Note from './Note.svelte'\nexport default { component: Note, args: { text: 'First' } }\nexport const Typical = {}\nexport const Long = { args: { text: 'A much longer note' } }\n")
    await eventually(async () => expect(await listed()).toContain('src/Note.stories.js#Long'))
    expect((await openFrame(page, server, 'src/Note.stories.js', 'Long')).text).toBe('A much longer note')
  })

  test('a preview file created while it runs reloads the frames with its styles', async () => {
    await openFrame(page, server, 'src/Note.stories.js', 'Typical')
    expect(await styleOf(page, 'body', 'background-color')).toBe('rgba(0, 0, 0, 0)')
    await writeFile(join(root, 'melzin.preview.js'), "import './src/app.css'\n")
    await eventually(async () => expect(await styleOf(page, 'body', 'background-color')).toBe('rgb(1, 2, 3)'))
    expect(server.config.preview).toBeUndefined() // the config is as it started; the server follows the file
    expect((await (await fetch(new URL('/__melzin/index.json', server.url))).json()).preview).toBe('melzin.preview.js')
  })
})

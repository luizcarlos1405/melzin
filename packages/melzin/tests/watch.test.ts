// What the server notices while it runs: story files added and changed, a preview file created, files
// written again too soon for Vite's watcher to tell of it, and files added that a stylesheet compiled
// by Tailwind scans for the classes it builds, in the root or in a folder outside it. reloads.test.ts
// has the pages Vite loads again as it optimizes packages.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import type { MelzinServer } from '../src/server.ts'
import { frameUrl, startServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, eventually, launchBrowser, makeProject, openFrame, readFrame, serve, styleOf } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

/** Longer than the server waits for a burst of files added to end (300 ms), and the stylesheet it sends then takes: a second update would have come. */
const AFTER_BURST_MS = 1000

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

/** The stories a server lists, as `file#Story`. */
async function storiesOf(server: MelzinServer): Promise<string[]> {
  const index = await (await fetch(new URL('/__melzin/index.json', server.url))).json()
  return index.stories.map((story: { file: string; story: string }) => `${story.file}#${story.story}`)
}

/** Resolves once Vite's watcher has told of a change to a file, and all that listens to it has heard: to when, as performance.now() says. */
function changeOf(server: MelzinServer, path: string): Promise<number> {
  return new Promise((resolve) => {
    const listen = (changed: string) => {
      if (changed !== path) return
      server.vite.watcher.off('change', listen)
      resolve(performance.now())
    }
    server.vite.watcher.on('change', listen)
  })
}

/** A stories file whose only story has this name, showing a component. */
const STORIES = (component: string, story: string) => `import View from './${component}.svelte'\nexport default { component: View }\nexport const ${story} = {}\n`
/** A preview file that loads the stylesheet, and lays its stories out this way. */
const PREVIEW = (layout: string) => `import './src/app.css'\nexport default { parameters: { layout: '${layout}' } }\n`

describe('a file written again too soon for the watcher to tell of it', () => {
  /** How long after the server heard of a file it's written again, in ms: Vite's watcher tells of no other change to it for 50. */
  const GAPS = [5, 15, 30, 45]
  const DROPS_MS = 50

  let root: string
  let server: MelzinServer

  beforeAll(async () => {
    root = await makeProject({
      'melzin.config.js': "export default { views: ['src/**/*.svelte'] }\n",
      'melzin.preview.js': PREVIEW('padded'),
      'src/app.css': 'body { background: rgb(1, 2, 3) }\n',
      'src/Note.svelte': '<p>Note</p>\n',
      'src/Note.stories.js': STORIES('Note', 'Typical'),
      'src/Alone.svelte': '<script>let { text } = $props()</script>\n<p>{text}</p>\n',
    })
    server = await serve('.', { root })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  /**
   * Writes a file, and writes it again `gap` ms after the server heard of the first. Once more when a busy
   * machine took longer over it than the watcher tells of nothing, as it tells of the second write then.
   */
  const writeTwice = async (file: string, first: string, then: string, gap: number) => {
    const path = join(root, file)
    for (let tries = 0; tries < 20; tries++) {
      await Bun.sleep(100) // the watcher tells of the first write
      const heard = changeOf(server, path)
      await writeFile(path, first)
      const since = await heard
      await Bun.sleep(gap)
      await writeFile(path, then)
      if (performance.now() - since < DROPS_MS) return
    }
    throw new Error(`the machine is too busy to write ${file} again within ${DROPS_MS} ms`)
  }

  test('a stories file lists the stories of its last write', async () => {
    for (const gap of GAPS) {
      await writeTwice('src/Note.stories.js', '', STORIES('Note', `After${gap}`), gap)
      await eventually(async () => expect(await storiesOf(server)).toEqual([`src/Note.stories.js#After${gap}`]))
    }
    expect(server.problems()).toEqual([])
  })

  test('a view with no stories file shows by its last write', async () => {
    for (const gap of GAPS) {
      await writeTwice('src/Alone.svelte', '<script>let { text } = $props()</script>\n', '<p>Alone</p>\n', gap)
      await eventually(async () => expect(await storiesOf(server)).toContain('src/Alone.svelte#AsDesigned'))
      await writeTwice('src/Alone.svelte', '', '<script>let { text } = $props()</script>\n<p>{text}</p>\n', gap)
      await eventually(async () => expect(await storiesOf(server)).not.toContain('src/Alone.svelte#AsDesigned'))
    }
  })

  test("so do the preview file's layout and the themes in its stylesheet", async () => {
    for (const [index, gap] of GAPS.entries()) {
      const isFullscreen = index % 2 === 0
      await writeTwice('melzin.preview.js', '', PREVIEW(isFullscreen ? 'fullscreen' : 'padded'), gap)
      await eventually(async () => {
        const board = await (await fetch(new URL('/__melzin/board.json', server.url))).json()
        expect(board.designs[0].startHeight === undefined).toBe(isFullscreen) // as tall as its size
      })
      await writeTwice('src/app.css', '', `[data-theme='after-${gap}'] { color: red }\n`, gap)
      await eventually(async () => expect(server.themes().values).toEqual([`after-${gap}`]))
    }
  })

  test('a server closed before it looked at a file again tells of nothing more', async () => {
    const closed = await serve('.', { root })
    const path = join(root, 'src', 'Note.svelte')
    const heard: string[] = []
    closed.vite.watcher.emit('change', path)
    await writeFile(path, '<p>Note again</p>\n')
    await closed.close()
    closed.vite.watcher.on('change', (file) => heard.push(file))
    await Bun.sleep(200)
    expect(heard).toEqual([])
  })

  describe.skipIf(BROWSER_PATH === undefined)('in a frame open', () => {
    let browser: Browser
    let page: Page
    beforeAll(async () => {
      browser = await launchBrowser()
      page = await browser.newPage()
      await writeFile(join(root, 'src', 'Note.stories.js'), STORIES('Note', 'Typical'))
      await eventually(async () => expect(await storiesOf(server)).toContain('src/Note.stories.js#Typical'))
      // The server looks at that write again a moment later, and may have the page load again as it's read
      await eventually(() => openFrame(page, server, 'src/Note.stories.js', 'Typical'))
    }, HOOK_TIMEOUT)
    afterAll(async () => {
      await browser?.close()
    }, HOOK_TIMEOUT)

    test('the component shows as last written, emptied before that or half-written', async () => {
      for (const gap of GAPS) {
        for (const [how, first] of [['emptied', ''], ['half-written', '<p class="note']] as const) {
          await writeTwice('src/Note.svelte', first, `<p class="note">${how}, then whole ${gap} ms later</p>\n`, gap)
          await eventually(async () => expect(await readFrame(page)).toMatchObject({ status: 'ready', text: `${how}, then whole ${gap} ms later` }))
        }
      }
    })

    test('the stylesheet applies as last written', async () => {
      for (const gap of GAPS) {
        await writeTwice('src/app.css', '', `body { background: rgb(0, 0, ${gap}) }\n`, gap)
        await eventually(async () => expect(await styleOf(page, 'body', 'background-color')).toBe(`rgb(0, 0, ${gap})`))
      }
    })
  })
})

test('a change to the preview file is taken in where the config names it too', async () => {
  const layout = (name: string) => `export default { parameters: { layout: '${name}' } }\n`
  const root = await makeProject({ 'src/Note.svelte': '<p>Note</p>\n', 'src/Note.stories.js': STORIES('Note', 'Typical'), 'setup/preview.js': layout('padded') })
  const server = await serve('.', { root, config: { preview: 'setup/preview.js' } })
  const isFullscreen = async () => (await (await fetch(new URL('/__melzin/board.json', server.url))).json()).designs[0].startHeight === undefined // as tall as its size
  try {
    expect(await isFullscreen()).toBe(false)
    await writeFile(join(root, 'setup', 'preview.js'), layout('fullscreen'))
    await eventually(async () => expect(await isFullscreen()).toBe(true))
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('a change that fails to be taken in is logged, and the next ones are taken in', async () => {
  const root = await makeProject({ 'src/Note.svelte': '<p>Note</p>\n', 'src/Note.stories.js': STORIES('Note', 'Typical') })
  const server = await serve('.', { root })
  try {
    const { logger } = server.vite.config
    const errors: string[] = []
    logger.warn = () => {
      throw new Error('no one to warn')
    }
    logger.error = (message) => void errors.push(message)
    await writeFile(join(root, 'src', 'Note.stories.js'), '// no stories, which it warns of\n')
    await eventually(async () => expect(errors).toEqual(['Error: no one to warn']))
    await writeFile(join(root, 'src', 'Second.stories.js'), STORIES('Note', 'Second'))
    await eventually(async () => expect(await storiesOf(server)).toEqual(['src/Second.stories.js#Second']))
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})

describe('a change that takes the server longer than the next one of the same file', () => {
  /** What the project's Vite plugin holds back until the test lets it go: the component Slow, and a stylesheet that says it's slow. */
  let hold: { reached: Promise<void>; reach(): void; released: Promise<void>; release(): void }
  const holding = () => {
    const [reached, released] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
    return { reached: reached.promise, reach: reached.resolve, released: released.promise, release: released.resolve }
  }
  const slow = {
    name: 'slow',
    enforce: 'pre' as const,
    async resolveId(id: string) {
      if (id !== './Slow.svelte') return
      hold.reach()
      await hold.released
    },
    async transform(code: string) {
      if (!code.startsWith('/* slow */')) return
      hold.reach()
      await hold.released
    },
  }

  let root: string
  let server: MelzinServer
  beforeAll(async () => {
    root = await makeProject({
      'melzin.preview.js': PREVIEW('padded'),
      'src/app.css': "[data-theme='first'] { color: red }\n",
      'src/Slow.svelte': '<p>Slow</p>\n',
      'src/Quick.svelte': '<p>Quick</p>\n',
      'src/View.stories.js': STORIES('Quick', 'Typical'),
    })
    server = await serve('.', { root, config: { views: ['src/**/*.svelte'], vite: { plugins: [slow] } } })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  /** Writes a file whose change is held back, then writes it again, and lets the first go once the server has had time to take in the second. */
  const writeOverHeld = async (file: string, held: string, then: string) => {
    hold = holding()
    await writeFile(join(root, file), held)
    await hold.reached
    await Bun.sleep(100) // the watcher tells of the second write
    const heard = changeOf(server, join(root, file))
    await writeFile(join(root, file), then)
    await heard
    await Bun.sleep(200)
    hold.release()
    await Bun.sleep(200)
  }

  test('leaves a story file with the component it shows now, not the one before', async () => {
    await writeOverHeld('src/View.stories.js', STORIES('Slow', 'Typical'), STORIES('Quick', 'Typical'))
    // The component that no story file shows is its own story
    await eventually(async () => expect(await storiesOf(server)).toEqual(['src/Slow.svelte#AsDesigned', 'src/View.stories.js#Typical']))
  })

  test('holds back no other file, nor the page of a story in one', async () => {
    hold = holding()
    await writeFile(join(root, 'src', 'View.stories.js'), STORIES('Slow', 'Typical'))
    await hold.reached
    try {
      await writeFile(join(root, 'src', 'Other.stories.js'), STORIES('Quick', 'Typical'))
      await eventually(async () => expect(await storiesOf(server)).toContain('src/Other.stories.js#Typical'))
      const page = await fetch(new URL(frameUrl('src/Other.stories.js', 'Typical'), server.url), { signal: AbortSignal.timeout(5000) })
      expect(page.status).toBe(200)
      // Its own page waits for it to be read
      const held = fetch(new URL(frameUrl('src/View.stories.js', 'Typical'), server.url))
      expect(await Promise.race([held, Bun.sleep(200)])).toBeUndefined()
      hold.release()
      expect((await held).status).toBe(200)
    } finally {
      hold.release()
    }
  })

  test('leaves the themes the stylesheet has now, not those before', async () => {
    await writeOverHeld('src/app.css', "/* slow */ [data-theme='before'] { color: red }\n", "[data-theme='now'] { color: red }\n")
    await eventually(async () => expect(server.themes().values).toEqual(['now']))
  })
})

/** A component with these classes, and its story. */
const TAILWIND_VIEW = (name: string, classes: string) => ({
  [`src/${name}.svelte`]: `<script>let { text } = $props()</script>\n<p class="${classes}">{text}</p>\n`,
  [`src/${name}.stories.js`]: `import ${name} from './${name}.svelte'\nexport default { component: ${name}, args: { text: '${name}' } }\nexport const Typical = {}\n`,
})

/** A project whose preview loads Tailwind's stylesheet, with a story, compiled one way or another. */
const tailwindProject = async (files: Record<string, string>, packages: string[]) => {
  const root = await makeProject({
    'melzin.preview.js': "import './client/main.css'\nexport default {}\n",
    'client/main.css': "@import 'tailwindcss';\n",
    ...TAILWIND_VIEW('Note', 'text-red-600'),
    ...files,
  })
  await linkPackages(root, ['tailwindcss', ...packages])
  return root
}

/** Tailwind compiled by its PostCSS plugin, as in the issue, and by its Vite plugin, in Melzin's config or the app's own Vite config. */
const TAILWIND_SETUPS: Record<string, { files: Record<string, string>; packages: string[] }> = {
  'through PostCSS': {
    // It scans the files under its `base`, the current folder unless it's given
    files: { 'postcss.config.js': "import tailwind from '@tailwindcss/postcss'\nexport default { plugins: [tailwind({ base: import.meta.dirname })] }\n" },
    packages: ['@tailwindcss/postcss'],
  },
  "through its Vite plugin, in Melzin's config": {
    files: { 'melzin.config.js': "import tailwind from '@tailwindcss/vite'\nexport default { vite: { plugins: [tailwind()] } }\n" },
    packages: ['@tailwindcss/vite'],
  },
  "through its Vite plugin, in the app's Vite config": {
    files: {
      'vite.config.js': "import { svelte } from '@sveltejs/vite-plugin-svelte'\nimport tailwind from '@tailwindcss/vite'\nexport default { plugins: [svelte(), tailwind()] }\n",
      'melzin.config.js': 'export default { viteConfig: true }\n',
    },
    packages: ['@tailwindcss/vite', '@sveltejs/vite-plugin-svelte'],
  },
}

for (const [how, setup] of Object.entries(TAILWIND_SETUPS)) {
  describe.skipIf(BROWSER_PATH === undefined)(`while it runs, with Tailwind ${how}`, () => {
    let root: string
    let server: MelzinServer
    let browser: Browser
    /** The frame of a story there was when the server started. */
    let page: Page

    beforeAll(async () => {
      root = await tailwindProject(setup.files, setup.packages)
      server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
      browser = await launchBrowser()
      page = await browser.newPage()
      await openFrame(page, server, 'src/Note.stories.js', 'Typical')
      await watchFrame(page)
    }, HOOK_TIMEOUT)
    afterAll(async () => {
      await browser?.close()
      await server?.close()
      if (root !== undefined) await rm(root, { recursive: true, force: true })
    }, HOOK_TIMEOUT)

    test("a class only a file added uses is built, and the frames open get it in place, without loading again or rendering their story again", async () => {
      expect(await styleOf(page, 'p', 'color')).toBe('oklch(0.577 0.245 27.325)') // Tailwind's red-600
      await writeAll(root, TAILWIND_VIEW('Tall', 'min-h-[372px]'))
      const added = await browser.newPage()
      await eventually(async () => {
        await openFrame(added, server, 'src/Tall.stories.js', 'Typical')
        expect(await styleOf(added, 'p', 'min-height')).toBe('372px')
      })
      await added.close()
      await eventually(async () => expect(await classStyle(page, 'min-h-[372px]', 'min-height')).toBe('372px'))
      expect(await frameSince(page)).toEqual({ loadedAgain: false, statuses: [] })
    })

    test('files added together compile the stylesheet once, and the frames get it once', async () => {
      const before = await stylesheetUpdates(page)
      await writeAll(root, { ...TAILWIND_VIEW('Wide', 'min-w-[251px]'), ...TAILWIND_VIEW('Narrow', 'max-w-[37px]'), ...TAILWIND_VIEW('Lined', 'underline') })
      await eventually(async () => expect(await classStyle(page, 'underline', 'text-decoration-line')).toBe('underline'))
      expect([await classStyle(page, 'min-w-[251px]', 'min-width'), await classStyle(page, 'max-w-[37px]', 'max-width')]).toEqual(['251px', '37px'])
      await Bun.sleep(AFTER_BURST_MS)
      expect(await stylesheetUpdates(page)).toBe(before + 1)
    })

    test('files added one by one, closer together than a burst lasts, compile the stylesheet once, after the last', async () => {
      const before = await stylesheetUpdates(page)
      for (const height of [61, 62, 63, 64]) {
        await writeFile(join(root, 'src', `Step${height}.svelte`), `<p class="min-h-[${height}px]">Step</p>\n`)
        await Bun.sleep(50)
      }
      await eventually(async () => expect(await classStyle(page, 'min-h-[64px]', 'min-height')).toBe('64px'))
      expect(await classStyle(page, 'min-h-[61px]', 'min-height')).toBe('61px')
      await Bun.sleep(AFTER_BURST_MS)
      expect(await stylesheetUpdates(page)).toBe(before + 1)
    })

    test("a stylesheet added, and files of kinds Tailwind doesn't scan, compile nothing", async () => {
      const before = await stylesheetUpdates(page)
      await writeAll(root, { 'src/extra.css': '.extra { color: red }\n', 'src/notes.txt': 'min-h-[401px]\n', 'src/.Note.svelte.swp': 'min-h-[402px]\n' })
      await Bun.sleep(AFTER_BURST_MS)
      expect(await stylesheetUpdates(page)).toBe(before)
      // One that counts, after them: a single update, so they made none on their way
      await writeAll(root, TAILWIND_VIEW('Short', 'max-h-[19px]'))
      await eventually(async () => expect(await classStyle(page, 'max-h-[19px]', 'max-height')).toBe('19px'))
      await Bun.sleep(AFTER_BURST_MS)
      expect(await stylesheetUpdates(page)).toBe(before + 1)
    })

    test("files of kinds Tailwind doesn't scan, added on and on, don't hold back the classes of a file added before them", async () => {
      await writeFile(join(root, 'src', 'Held.svelte'), '<p class="min-h-[87px]">Held</p>\n')
      let streaming = true
      const stream = (async () => {
        for (let file = 0; streaming && file < 50; file++) {
          await writeFile(join(root, 'src', `log-${file}.txt`), '')
          await Bun.sleep(100)
        }
      })()
      try {
        await eventually(async () => expect(await classStyle(page, 'min-h-[87px]', 'min-height')).toBe('87px'), 2500)
      } finally {
        streaming = false
        await stream
      }
    })

    test('a file of a kind Tailwind scans but no file had when the stylesheet compiled counts, as a first TypeScript file', async () => {
      await writeFile(join(root, 'src', 'sizes.ts'), "export const tall = 'min-h-[211px]'\n")
      await eventually(async () => expect(await classStyle(page, 'min-h-[211px]', 'min-height')).toBe('211px'))
    })

    test('a file added in a folder new at the top of the project counts, as Tailwind scans the whole project', async () => {
      await addFolder(join(root, 'explore'), { 'bold/Note.svelte': '<p class="min-h-[97px]">Bold</p>\n' })
      await eventually(async () => expect(await classStyle(page, 'min-h-[97px]', 'min-height')).toBe('97px'))
    })

    test('a file added that makes the stylesheet follow the system mode shows the stories in light and dark', async () => {
      expect(server.themes().values).toEqual([])
      await writeAll(root, TAILWIND_VIEW('Shaded', 'dark:bg-black'))
      await eventually(async () => expect(server.themes().values).toEqual(['light', 'dark']))
      expect(await frameSince(page)).toEqual({ loadedAgain: false, statuses: [] })
    })
  })
}

describe.skipIf(BROWSER_PATH === undefined)('while it runs, with a plugin that sends a stylesheet scanning the project again itself', () => {
  let root: string
  let server: MelzinServer
  let browser: Browser
  let page: Page

  beforeAll(async () => {
    // As a Tailwind plugin that knows of files added would: it sends the stylesheet when one is, here
    // in src/sent only
    const sends = `{ name: 'sends-again', hotUpdate({ type, file, modules }) { if (type === 'create' && file.includes('/src/sent/')) return [...modules, ...this.environment.moduleGraph.getModulesByFile(import.meta.dirname + '/client/main.css')] } }`
    root = await tailwindProject(
      {
        ...TAILWIND_SETUPS['through PostCSS']!.files,
        'vite.config.js': `import { svelte } from '@sveltejs/vite-plugin-svelte'\nexport default { plugins: [svelte(), ${sends}] }\n`,
        'melzin.config.js': 'export default { viteConfig: true }\n',
      },
      ['@tailwindcss/postcss', '@sveltejs/vite-plugin-svelte'],
    )
    await mkdir(join(root, 'src', 'sent'))
    server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    browser = await launchBrowser()
    page = await browser.newPage()
    await openFrame(page, server, 'src/Note.stories.js', 'Typical')
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test("a file added gets the frames the stylesheet once, the plugin's", async () => {
    const before = await stylesheetUpdates(page)
    await writeFile(join(root, 'src', 'sent', 'Tall.svelte'), '<p class="min-h-[372px]">Tall</p>\n') // one file: the plugin sends it for each
    await eventually(async () => expect(await classStyle(page, 'min-h-[372px]', 'min-height')).toBe('372px'))
    await Bun.sleep(AFTER_BURST_MS)
    expect(await stylesheetUpdates(page)).toBe(before + 1)
  })

  test('a file added after the plugin sent the stylesheet, while files are still being added, gets its classes built', async () => {
    const before = await stylesheetUpdates(page)
    await writeFile(join(root, 'src', 'sent', 'First.svelte'), '<p class="min-h-[41px]">First</p>\n')
    // Files the stylesheet scans, with no class of their own, keep the burst going, until the frame
    // has the stylesheet the plugin sent, compiled before the next file was added
    for (let filler = 0; (await stylesheetUpdates(page)) === before; filler++) {
      await writeFile(join(root, 'src', `Filler${filler}.svelte`), '<p>Filler</p>\n')
      await Bun.sleep(20)
    }
    await writeFile(join(root, 'src', 'Second.svelte'), '<p class="min-h-[43px]">Second</p>\n')
    await eventually(async () => expect(await classStyle(page, 'min-h-[43px]', 'min-height')).toBe('43px'))
    expect(await classStyle(page, 'min-h-[41px]', 'min-height')).toBe('41px')
  })
})

/** Tailwind compiled by its PostCSS plugin and by its Vite plugin, in an app at apps/web, scanning the package packages/ui beside it as `@source` says. */
const OUTSIDE_SETUPS: Record<string, { files: Record<string, string>; packages: string[] }> = {
  'through PostCSS': {
    files: { 'apps/web/postcss.config.js': "import tailwind from '@tailwindcss/postcss'\nexport default { plugins: [tailwind({ base: import.meta.dirname })] }\n" },
    packages: ['@tailwindcss/postcss'],
  },
  "through its Vite plugin, in Melzin's config": {
    files: { 'apps/web/melzin.config.js': "import tailwind from '@tailwindcss/vite'\nexport default { vite: { plugins: [tailwind()] } }\n" },
    packages: ['@tailwindcss/vite'],
  },
}

for (const [how, setup] of Object.entries(OUTSIDE_SETUPS)) {
  describe.skipIf(BROWSER_PATH === undefined)(`while it runs, with Tailwind ${how} scanning a folder outside the root`, () => {
    /** The monorepo; the root is its apps/web. */
    let mono: string
    let server: MelzinServer
    let browser: Browser
    let page: Page

    beforeAll(async () => {
      mono = await makeProject({
        'package.json': '{ "name": "mono", "private": true, "type": "module", "workspaces": ["apps/*", "packages/*"] }\n',
        'apps/web/package.json': '{ "name": "web", "private": true, "type": "module" }\n',
        'apps/web/melzin.preview.js': "import './client/main.css'\nexport default {}\n",
        'apps/web/client/main.css': "@import 'tailwindcss';\n@import '../../../packages/theme/theme.css';\n@source '../../../packages/ui';\n",
        'packages/theme/theme.css': '.themed { min-height: 11px }\n',
        ...Object.fromEntries(Object.entries(TAILWIND_VIEW('Note', 'text-red-600')).map(([path, content]) => [`apps/web/${path}`, content])),
        'packages/ui/package.json': '{ "name": "ui", "private": true, "type": "module" }\n',
        'packages/ui/Button.svelte': '<button class="min-w-[83px]">Button</button>\n',
        ...setup.files,
      })
      await linkPackages(mono, ['tailwindcss', ...setup.packages])
      const root = join(mono, 'apps', 'web')
      server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
      browser = await launchBrowser()
      page = await browser.newPage()
      await openFrame(page, server, 'src/Note.stories.js', 'Typical')
    }, HOOK_TIMEOUT)
    afterAll(async () => {
      await browser?.close()
      await server?.close()
      if (mono !== undefined) await rm(mono, { recursive: true, force: true })
    }, HOOK_TIMEOUT)

    test('a class only a file added there uses is built, in the folder or in a folder new in it', async () => {
      expect(await classStyle(page, 'min-w-[83px]', 'min-width')).toBe('83px') // from the file there at the start
      await writeFile(join(mono, 'packages', 'ui', 'Tall.svelte'), '<p class="min-h-[372px]">Tall</p>\n')
      await eventually(async () => expect(await classStyle(page, 'min-h-[372px]', 'min-height')).toBe('372px'))
      await addFolder(join(mono, 'packages', 'ui', 'forms'), { 'Field.svelte': '<p class="min-h-[373px]">Field</p>\n' })
      await eventually(async () => expect(await classStyle(page, 'min-h-[373px]', 'min-height')).toBe('373px'))
    })

    test('a file that Vite gives its watcher before the watcher finds it counts too, as when a compile for the themes reads it first', async () => {
      const path = join(mono, 'packages', 'ui', 'Read.svelte')
      writeFileSync(path, '<p class="min-h-[374px]">Read</p>\n')
      server.vite.watcher.add(path) // as Vite does with each file outside the root that a compile read
      await eventually(async () => expect(await classStyle(page, 'min-h-[374px]', 'min-height')).toBe('374px'))
    })

    test('a save of a file it reads elsewhere outside the root still reaches the frames, as Vite has it, also of one it reads since', async () => {
      const theme = (file: string) => join(mono, 'packages', 'theme', file)
      expect(await classStyle(page, 'themed', 'min-height')).toBe('11px')
      await writeFile(theme('more.css'), '.more { min-height: 21px }\n')
      await writeFile(theme('theme.css'), "@import './more.css';\n.themed { min-height: 12px }\n")
      await eventually(async () => expect(await classStyle(page, 'themed', 'min-height')).toBe('12px'))
      expect(await classStyle(page, 'more', 'min-height')).toBe('21px')
      await writeFile(theme('more.css'), '.more { min-height: 22px }\n')
      await eventually(async () => expect(await classStyle(page, 'more', 'min-height')).toBe('22px'))
    })
  })
}

/** Marks a frame, and keeps what its status says from now on: see frameSince. */
async function watchFrame(page: Page): Promise<void> {
  await page.evaluate(() => {
    const statuses: string[] = []
    Object.assign(window, { marker: true, statuses })
    new MutationObserver(() => statuses.push(document.documentElement.dataset.melzinStatus ?? '')).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-melzin-status'],
    })
  })
}

/** Whether a frame watched (watchFrame) loaded again since, and what its status has said: none, if it didn't render its story again. */
function frameSince(page: Page): Promise<{ loadedAgain: boolean; statuses: string[] }> {
  return page.evaluate(() => ({ loadedAgain: !('marker' in window), statuses: (window as unknown as { statuses?: string[] }).statuses ?? [] }))
}

/** How many times a frame has fetched the preview's stylesheet again, as Vite's hot updates have it. */
function stylesheetUpdates(page: Page): Promise<number> {
  return page.evaluate(() => performance.getEntriesByType('resource').filter((entry) => entry.name.includes('/client/main.css?t=')).length)
}

/** Links packages of Melzin's own node_modules into a project's. */
async function linkPackages(root: string, names: string[]): Promise<void> {
  for (const name of names) {
    await mkdir(dirname(join(root, 'node_modules', name)), { recursive: true })
    await symlink(await realpath(join(import.meta.dir, '..', 'node_modules', name)), join(root, 'node_modules', name))
  }
}

/** Writes files, by their paths from the root, at once. */
async function writeAll(root: string, files: Record<string, string>): Promise<void> {
  await Promise.all(Object.entries(files).map(([path, content]) => writeFile(join(root, path), content)))
}

/**
 * Adds a folder with its files, by their paths from it, all at once. On a busy machine Bun's fs.watch
 * misses about one in thirty of the files written in a folder just made, and nothing that listens
 * there hears of them.
 */
async function addFolder(path: string, files: Record<string, string>): Promise<void> {
  const made = await mkdtemp(join(tmpdir(), 'melzin-folder-'))
  for (const [file, content] of Object.entries(files)) {
    await mkdir(dirname(join(made, file)), { recursive: true })
    await writeFile(join(made, file), content)
  }
  await rename(made, path)
}

/** A style an element with these classes gets in a page, as the browser computes it. */
function classStyle(page: Page, classes: string, property: string): Promise<string> {
  return page.evaluate(
    ([classes, property]) => {
      const element = document.createElement('div')
      element.className = classes!
      document.body.append(element)
      const value = getComputedStyle(element).getPropertyValue(property!)
      element.remove()
      return value
    },
    [classes, property],
  )
}

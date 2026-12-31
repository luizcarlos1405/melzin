// The pages the commands use, used again when Vite loads the pages open again meanwhile
// (routes/reloads.ts): against a pool of pages that does what each test says, then on Melzin's
// server, with checks running as story files are added that import packages no story imported.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import type { Design } from '../src/canvas/core/types.ts'
import { NoBrowser, type OpenOptions, type OpenPage, type Pages } from '../src/canvas/server/pages.ts'
import type { CheckReport } from '../src/commands/check-report.ts'
import { MOST_LOADS, throughReloads } from '../src/routes/reloads.ts'
import type { MelzinServer } from '../src/server.ts'
import { startServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, chromium, eventually, launchBrowser, makeProject, openFrame, readFrame, runCli } from './helpers.ts'

setDefaultTimeout(60_000)

/** A design, as the pool sees it: nothing of it is read here. */
const DESIGN = { id: 'src-note--typical:mobile:light' } as Design

/** When Vite loads the pages open again during a use, if it does: as the use waits for a tab, as its page loads, or as it's used. */
type Reload = 'waiting' | 'loading' | 'used'

/**
 * Pages whose uses go as `uses` says, one each, in turn: when Vite loads the pages open again, and the
 * error the use ends with. `used()` says how many uses there have been, and `happened` what happened,
 * in order. A reload comes in the middle of its step, a few ms from either end, so it's clearly after
 * the page began to load, or before.
 */
function poolOf(uses: { reload?: Reload; fails?: Error }[]) {
  let reloadedAt = -Infinity
  let used = 0
  const happened: string[] = []
  const step = async (reload: Reload | undefined, now: Reload) => {
    await Bun.sleep(3)
    if (reload === now) reloadedAt = performance.now()
    await Bun.sleep(3)
  }
  const pages: Pages = {
    tabs: 3,
    browser: async () => 'Chromium 1',
    close: async () => void happened.push('closed'),
    async use<T>(_design: Design, _options: OpenOptions, use: (page: OpenPage) => Promise<T>): Promise<T> {
      const { reload, fails } = uses[used++] ?? {}
      happened.push(`use ${used}`)
      await step(reload, 'waiting')
      const loading = performance.now()
      await step(reload, 'loading')
      if (fails !== undefined && reload !== 'used') throw fails
      const result = await use({ facts: { ms: performance.now() - loading } } as OpenPage)
      await step(reload, 'used')
      if (fails !== undefined) throw fails
      return result
    },
  }
  const server = { reloadedAt: () => reloadedAt, optimized: async () => void happened.push('optimized') }
  return { pages: throughReloads(pages, server), happened, used: () => used }
}

describe('throughReloads', () => {
  test('a page Vite loads nothing again for is used once', async () => {
    const { pages, happened, used } = poolOf([{}])
    expect(await pages.use(DESIGN, {}, async () => used())).toBe(1)
    expect(happened).toEqual(['use 1'])
  })

  test('a page Vite loaded again while it loaded, or while it was used, is used again once Vite is done, and what that use found is the answer', async () => {
    for (const reload of ['loading', 'used'] as const) {
      const { pages, happened, used } = poolOf([{ reload }, {}])
      expect(await pages.use(DESIGN, {}, async () => used())).toBe(2)
      expect(happened).toEqual(['use 1', 'optimized', 'use 2'])
    }
  })

  test('a page that began to load after Vite loaded the pages again, as it waited for a tab, is used once', async () => {
    const { pages, happened, used } = poolOf([{ reload: 'waiting' }, {}])
    expect(await pages.use(DESIGN, {}, async () => used())).toBe(1)
    expect(happened).toEqual(['use 1'])
  })

  test('a use that ended with an error as Vite loaded the pages again is used again, and so is a page that never loaded, after a reload since it was asked for', async () => {
    for (const reload of ['used', 'waiting'] as const) {
      const { pages, happened, used } = poolOf([{ reload, fails: new Error('Execution context was destroyed') }, {}])
      expect(await pages.use(DESIGN, {}, async () => used())).toBe(2)
      expect(happened).toEqual(['use 1', 'optimized', 'use 2'])
    }
  })

  test('an error with no reload is the answer', async () => {
    const { pages, happened } = poolOf([{ fails: new Error('the page took too long') }, {}])
    await expect(pages.use(DESIGN, {}, async () => 0)).rejects.toThrow('the page took too long')
    expect(happened).toEqual(['use 1'])
  })

  test(`a page Vite loads again at every use is used ${MOST_LOADS} times, and the last use is the answer`, async () => {
    const reloading = poolOf(Array.from({ length: MOST_LOADS + 1 }, () => ({ reload: 'loading' as const })))
    expect(await reloading.pages.use(DESIGN, {}, async () => reloading.used())).toBe(MOST_LOADS)
    expect(reloading.happened).toEqual(['use 1', 'optimized', 'use 2', 'optimized', 'use 3'])
    const failing = poolOf(Array.from({ length: MOST_LOADS + 1 }, (_, use) => ({ reload: 'used' as const, fails: new Error(`use ${use + 1} failed`) })))
    await expect(failing.pages.use(DESIGN, {}, async () => 0)).rejects.toThrow(`use ${MOST_LOADS} failed`)
  })

  test("a use the asker stopped, or that found no browser, isn't used again", async () => {
    const stop = new AbortController()
    stop.abort()
    const stopped = poolOf([{ reload: 'used', fails: new Error('stopped') }, {}])
    await expect(stopped.pages.use(DESIGN, { signal: stop.signal }, async () => 0)).rejects.toThrow('stopped')
    expect(stopped.happened).toEqual(['use 1'])
    const browserless = poolOf([{ reload: 'waiting', fails: new NoBrowser('no Chrome') }, {}])
    await expect(browserless.pages.use(DESIGN, {}, async () => 0)).rejects.toThrow('no Chrome')
    expect(browserless.happened).toEqual(['use 1'])
  })

  test("the rest is the pool's own", async () => {
    const { pages, happened } = poolOf([])
    expect([pages.tabs, await pages.browser()]).toEqual([3, 'Chromium 1'])
    await pages.close()
    expect(happened).toEqual(['closed'])
  })
})

/** A package in a project's own node_modules, whose module is this code. */
const PACKAGE = (name: string, code: string) => ({
  [`node_modules/${name}/package.json`]: `{ "name": "${name}", "type": "module", "exports": "./index.js" }\n`,
  [`node_modules/${name}/index.js`]: code,
})

/** A package that imports the package `common`, as `alpha` does: optimizing it changes alpha's bundle. */
const SHARING = (name: string) => PACKAGE(name, `import { common } from 'common'\nexport const text = '${name} ' + common\n`)

/** A story file whose stories show the text a package exports. */
const PACKAGE_STORY = (name: string) =>
  `import Note from './Note.svelte'\nimport { text } from '${name}'\nexport default { component: Note, args: { text } }\nexport const Typical = {}\nexport const Twice = { args: { text: text + ' ' + text } }\n`

/** A story file whose story plays for a while. */
const SLOW_STORY = "import Note from './Note.svelte'\nexport default { component: Note, args: { text: 'slow' } }\nexport const Typical = { play: () => new Promise((resolve) => setTimeout(resolve, 1500)) }\n"

/** What the one in a direction imports as well, each the project's until the direction has its own. */
const PARTS = ['one.js', 'two.js', 'three.js', 'four.js', 'five.js']

/** The story files there are when the server starts, each importing alpha: enough frames that a check runs a few seconds. */
const STORY_FILES = Array.from({ length: 6 }, (_, file) => `src/Story${file}.stories.js`)

/** What frameSince says of a frame that neither loaded again nor rendered its story again. */
const UNTOUCHED = { loadedAgain: false, statuses: [] }

describe.skipIf(BROWSER_PATH === undefined)('while it runs, with stories that import packages, and checks running', () => {
  let root: string
  let server: MelzinServer
  let browser: Browser
  /** The frame of a story there was when the server started. */
  let page: Page

  beforeAll(async () => {
    root = await makeProject({
      'melzin.config.js': 'export default { sizes: { tablet: false } }\n',
      'src/Note.svelte': '<script>\n  /** @type {{ text: string }} */\n  let { text } = $props()\n</script>\n<p>{text}</p>\n',
      ...Object.fromEntries(STORY_FILES.map((file) => [file, PACKAGE_STORY('alpha')])),
      // A story that plays for a while before it's ready, so its page takes as long to settle, and the same in a direction
      'src/Slow.stories.js': SLOW_STORY,
      'explore/bold/src/Slow.stories.js': PARTS.map((part) => `import './${part}'\n`).join('') + SLOW_STORY,
      ...Object.fromEntries(PARTS.map((part) => [`src/${part}`, 'export {}\n'])),
      ...PACKAGE('common', "export const common = 'common'\n"),
      ...SHARING('alpha'),
      ...SHARING('beta'),
      ...SHARING('delta'),
      ...PACKAGE('gamma', "export const text = 'gamma'\n"),
    })
    server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: chromium() })
    browser = await launchBrowser()
    page = await browser.newPage()
    expect((await openFrame(page, server, 'src/Story0.stories.js', 'Typical')).text).toBe('alpha common')
    await watchFrame(page)
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  /** The packages Vite has optimized, as it serves them now. */
  const optimized = () => Object.keys(server.vite.environments.client.depsOptimizer?.metadata.optimized ?? {})

  /** `melzin check` of these story files, on this server: what it found wrong, by story and by file. */
  const check = async (files = STORY_FILES) => {
    const { code, out, err } = await runCli(['check', ...files, '--port', new URL(server.url).port, '--json'], { cwd: root })
    const report = JSON.parse(out) as CheckReport
    const said = (problem: { kind: string; message?: string }) => problem.message ?? problem.kind
    const problems = [...report.stories, ...report.files].flatMap((found) => found.problems.map((problem) => `${'story' in found ? found.story : found.file}: ${said(problem)}`))
    return { code, err, problems }
  }

  test("a story added that imports a package sharing nothing with those optimized gets its frame, and the frames open don't load again", async () => {
    // As Vite 8 does: a Vite that loads the frames open again for such a package fails here
    await writeFile(join(root, 'src', 'Gamma.stories.js'), PACKAGE_STORY('gamma'))
    await eventually(async () => expect(server.index.get('src/Gamma.stories.js')).toBeDefined())
    const added = await browser.newPage()
    expect((await openFrame(added, server, 'src/Gamma.stories.js', 'Typical')).text).toBe('gamma')
    await watchFrame(added)
    await eventually(async () => expect(optimized()).toContain('gamma'))
    await Bun.sleep(300) // a reload would have come
    expect([await frameSince(page), await frameSince(added)]).toEqual([UNTOUCHED, UNTOUCHED])
    await added.close()
  })

  test("a check of other stories while a story file is saved that imports a package sharing one with those optimized finds nothing wrong, and the frames open don't load again", async () => {
    const running = check()
    await Bun.sleep(1000)
    await writeFile(join(root, 'src', 'Beta.stories.js'), PACKAGE_STORY('beta'))
    expect(await running).toEqual({ code: 0, err: '', problems: [] })
    // Vite optimizes beta when a page first imports it, not as the file is saved
    await Bun.sleep(1000)
    expect(await frameSince(page)).toEqual(UNTOUCHED)
  })

  test('a check of other stories while a story added is opened, whose package shares one with those optimized, finds nothing wrong, though Vite loads the pages open again', async () => {
    let ended = Infinity
    const running = check().finally(() => (ended = performance.now()))
    await Bun.sleep(1000)
    await writeFile(join(root, 'src', 'Delta.stories.js'), PACKAGE_STORY('delta'))
    await eventually(async () => expect(server.index.get('src/Delta.stories.js')).toBeDefined())
    // As the canvas would: its frame imports delta, which Vite optimizes, and alpha's bundle changes with it
    const added = await browser.newPage()
    await added.goto(new URL(`/__melzin/frame?file=${encodeURIComponent('src/Delta.stories.js')}&story=Typical`, server.url).href)
    await eventually(async () => expect((await frameSince(page)).loadedAgain).toBe(true))
    const reloaded = performance.now()
    expect(await running).toEqual({ code: 0, err: '', problems: [] })
    // Or the check didn't run into it
    expect(ended).toBeGreaterThan(reloaded)
    // The frames open then show their stories again
    for (const [frame, text] of [[page, 'alpha common'], [added, 'delta common']] as const) {
      await eventually(async () => expect(await readFrame(frame)).toMatchObject({ status: 'ready', text }))
    }
    await added.close()
  })

  /**
   * Runs a command on a story that plays for a while, and has its page load again meanwhile, each time a while after
   * it asked for its story file. One that does so more than three times as it settles (MOST_AGAIN in
   * canvas/server/pages.ts) is taken as it is, still playing.
   */
  const asItReloads = async <T>(file: string, reloads: (() => unknown)[], command: () => Promise<T>): Promise<T> => {
    const graph = server.vite.environments.client.moduleGraph
    const story = join(root, file)
    const asked = async () => {
      for (const until = Date.now() + 20_000; !graph.getModuleById(story)?.transformResult; await Bun.sleep(10)) {
        if (Date.now() > until) throw new Error('no page asked for the story file')
      }
    }
    const before = graph.getModuleById(story)
    if (before !== undefined) graph.invalidateModule(before)
    const running = command()
    for (const reload of reloads) {
      await asked()
      await Bun.sleep(300)
      await reload()
    }
    return running
  }

  test('a check whose page Vite loads again and again as it settles uses it again, and finds nothing wrong', async () => {
    const reload = () => {
      server.vite.environments.client.moduleGraph.invalidateAll()
      server.vite.environments.client.hot.send({ type: 'full-reload', path: '*' })
    }
    const file = 'src/Slow.stories.js'
    expect(await asItReloads(file, [reload, reload, reload, reload, reload], () => check([file]))).toEqual({ code: 0, err: '', problems: [] })
  })

  test("so does a command whose page loads again each time a file of its direction takes the place of the project's", async () => {
    const file = 'explore/bold/src/Slow.stories.js'
    const comes = PARTS.map((part) => () => writeFile(join(root, 'explore', 'bold', 'src', part), 'export {}\n'))
    // Not a check, which looks again by itself at a story that it found wrong
    const inspect = () => runCli(['inspect', file, 'p', '--port', new URL(server.url).port], { cwd: root })
    expect(await asItReloads(file, comes, inspect)).toEqual({ code: 0, err: '', out: expect.stringContaining('"slow"') })
  })
})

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

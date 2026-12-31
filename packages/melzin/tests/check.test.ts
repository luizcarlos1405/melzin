// `melzin check` on a fixture with broken stories (tests/fixtures/checks): a story that throws while
// rendering, one whose component doesn't compile, a play function that fails, a console.error in the
// dark theme, a missing image, and a story file with no default export, beside a story with nothing
// wrong and an HTML design. Through the real bin on a Melzin started out of sight, as CI runs it, and
// in this process on a running Melzin found with --port. Then on views that break the isolation rules:
// the fixture tests/fixtures/isolation, as CI would check it, and a project of its own.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CheckLine } from '../src/routes/check.ts'
import type { CheckReport } from '../src/commands/check-report.ts'
import { CHECK_PATH, RULES_PATH, VIEWS_PATH } from '../src/routes/paths.ts'
import { startServer, type MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, FIXTURES, HOOK_TIMEOUT, TEST_TIMEOUT, chromium, makeProject, runCli } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const FIXTURE = join(FIXTURES, 'checks')
const BIN = join(import.meta.dir, '..', 'bin', 'melzin.js')
/** The bin runs on Node, as an installed melzin does, or on Bun without it. */
const RUNTIME = Bun.which('node') ?? process.execPath
/** A cold Melzin optimizes Vite's dependencies first: CI's first check is the slowest. */
const BIN_TIMEOUT = 120_000

/** `melzin check` as CI runs it: the real bin, on a Melzin started out of sight. */
const checkWithBin = (cwd: string) => spawnSync(RUNTIME, [BIN, 'check'], { cwd, encoding: 'utf8', timeout: BIN_TIMEOUT, env: { ...process.env, MELZIN_BROWSER: BROWSER_PATH } })

/** The stories with problems, each with its problem, as the report prints them. */
const BROKEN = [
  "src/Broken.stories.ts:MissingProps\n  error  threw while rendering: TypeError: Cannot read properties of undefined (reading 'length') (in src/List.svelte)",
  "src/Typo.stories.ts:Default\n  error  didn't load: src/Typo.svelte:6:1: Unexpected block closing tag\n         https://svelte.dev/e/block_unexpected_close",
  'src/Noisy.stories.ts:Default\n  error  [dark] console.error: No icon for Pizza in the dark theme',
  'src/Picture.stories.ts:MissingImage\n  error  missing file: /missing.png (image)',
  'src/NoDefault.stories.ts\n  error  it has no default export: export default { component: YourComponent }',
]

describe.skipIf(BROWSER_PATH === undefined)('melzin check', () => {
  test(
    'fails on broken stories, naming each story and the cause, through the bin on a Melzin started out of sight',
    () => {
      const child = checkWithBin(FIXTURE)
      // Nothing of its own on stderr: no error, and no progress, as stderr isn't a terminal
      expect(child.status).toBe(1)
      expect(child.stderr).not.toMatch(/melzin|checking/)
      const out = child.stdout
      expect(out).toStartWith('Checked 8 stories (32 frames: mobile, desktop · light, dark) and 1 HTML design, in headless')
      expect(out).toContain('on a Melzin started for the check: 1 file and 6 stories with problems')
      for (const story of BROKEN) expect(out).toContain(`\n\n${story}\n`)
      expect(out).toMatch(/\n\nsrc\/Vote\.stories\.ts:FailingPlay\n {2}error {2}play failed: .*"Unvote".* \(in src\/Vote\.stories\.ts\)\n/)
      // What's fine isn't listed
      expect(out).not.toContain('src/Fine.stories.ts')
      expect(out).not.toContain('Vote.stories.ts:Voted')
      expect(out).not.toContain('designs/home.html')
    },
    BIN_TIMEOUT + 10_000,
  )

  test("says it can't check without a browser to drive", async () => {
    const { code, out, err } = await runCli(['check', 'src/Fine.stories.ts'], { cwd: FIXTURE, env: { MELZIN_BROWSER: 'none' } })
    expect({ code, out }).toEqual({ code: 2, out: '' })
    expect(err).toStartWith('melzin check: needs Chrome, Chromium or Edge: ')
  })

  describe('on a running Melzin', () => {
    let server: MelzinServer
    let cacheDir: string
    let port: string
    const check = (...args: string[]) => runCli(['check', ...args, '--port', port], { cwd: FIXTURE })
    const json = async (...args: string[]) => {
      const { code, out, err } = await check(...args, '--json')
      expect(err).toBe('')
      return { code, report: JSON.parse(out) as CheckReport }
    }

    beforeAll(async () => {
      cacheDir = await mkdtemp(join(tmpdir(), 'melzin-check-'))
      server = await startServer({ root: FIXTURE, port: 0, logLevel: 'silent', cacheDir, browser: chromium(), tabs: 3 })
      port = new URL(server.url).port
    }, HOOK_TIMEOUT)
    afterAll(async () => {
      await server?.close()
      if (cacheDir !== undefined) await rm(cacheDir, { recursive: true, force: true })
    }, HOOK_TIMEOUT)

    test('--json: the report, with every story and HTML design checked', async () => {
      const { code, report } = await json()
      expect(code).toBe(1)
      expect(report.summary).toMatchObject({ stories: 8, designs: 1, frames: 32, failing: 6, files: 1 })
      // Found where it answered: on 127.0.0.1 or ::1
      expect(report.server).toEqual({ url: expect.stringMatching(new RegExp(`^http://\\S+:${port}/$`)), own: false })
      expect(report.browser).toMatch(/^Chromium \d+$/)
      expect(report.root).toBe(server.config.root)
      const typo = report.stories.find((story) => story.story === 'src/Typo.stories.ts:Default')!
      expect(typo.frames.map((frame) => frame.status)).toEqual(['error', 'error', 'error', 'error'])
      expect(typo.problems).toEqual([
        expect.objectContaining({ level: 'error', kind: 'module', file: 'src/Typo.svelte', line: 6, column: 1, message: 'Unexpected block closing tag\nhttps://svelte.dev/e/block_unexpected_close' }),
      ])
      expect(typo.problems[0]!.at).toHaveLength(4)
      const play = report.stories.find((story) => story.story === 'src/Vote.stories.ts:FailingPlay')!
      expect(play.problems).toEqual([expect.objectContaining({ kind: 'story', while: 'playing', source: 'src/Vote.stories.ts' })])
      expect(report.stories.find((story) => story.story === 'src/Fine.stories.ts:Default')!.problems).toEqual([])
      expect(report.designs).toEqual([{ file: 'designs/home.html', design: 'home', name: 'Home', status: null, ms: expect.any(Number), problems: [] }])
    })

    test('a story, a file, a folder or an HTML design narrows it', async () => {
      const fine = await check('src/Fine.stories.ts')
      expect(fine.code).toBe(0)
      expect(fine.out.replace(/\s+/g, ' ')).toMatch(new RegExp(`^Checked 1 story \\(4 frames: mobile, desktop · light, dark\\), in headless Chromium \\d+, on the Melzin at http://\\S+:${port}/: no problems found\\.$`))
      expect((await json('src/Broken.stories.ts:MissingProps')).report.summary).toMatchObject({ stories: 1, frames: 4, failing: 1, files: 0 })
      expect((await json('src')).report.summary).toMatchObject({ stories: 8, designs: 0, files: 1 })
      expect((await json('designs/home')).report.summary).toMatchObject({ stories: 0, designs: 1, failing: 0 })
    })

    test('--size and --theme narrow it to those frames', async () => {
      const { code, out } = await check('src/Noisy.stories.ts', '--size', 'mobile', '--theme', 'dark')
      expect(code).toBe(1)
      // In every frame checked: no bracket
      expect(out).toContain('(1 frame: mobile · dark)')
      expect(out).toContain('\n  error  console.error: No icon for Pizza in the dark theme')
      expect((await check('src/Noisy.stories.ts', '--theme', 'light')).code).toBe(0)
    })

    test("a name it doesn't know, a size it doesn't know: it can't check as asked", async () => {
      expect(await check('src/Fne.stories.ts')).toEqual({ code: 2, out: '', err: "melzin check: there's no story file, view or folder src/Fne.stories.ts. Did you mean src/Fine.stories.ts?" })
      expect(await check('--size', 'tablet')).toEqual({ code: 2, out: '', err: 'melzin check: there\'s no size "tablet": the sizes are mobile and desktop' })
      expect((await check('--size', 'tablet', '--size', 'mobile')).err).toStartWith('melzin check: there\'s no size "tablet"')
      expect((await check('--theme', 'sepia', '--theme', 'dark')).err).toStartWith('melzin check: there\'s no theme "sepia"')
    })

    test("on a terminal, it says how far it's got on stderr", async () => {
      const { code, err } = await runCli(['check', 'src/Fine.stories.ts', '--port', port], { cwd: FIXTURE, tty: true })
      expect(code).toBe(0)
      expect(err).toStartWith('checking 0/4 frames\n')
      expect(err).toEndWith('checking 4/4 frames')
    })

    test('the route answers a line for each design as it is done, between a start and an end', async () => {
      const ask = (body: unknown) => fetch(new URL(CHECK_PATH, server.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      expect((await ask({})).status).toBe(400)
      const unknown = await ask({ designs: ['nope'] })
      expect(unknown.status).toBe(404)
      expect(await unknown.json()).toMatchObject({ unknown: ['nope'] })

      const answer = await ask({ designs: ['src-fine--default:mobile:light', 'src-picture--missing-image:desktop:dark'] })
      expect(answer.headers.get('content-type')).toStartWith('application/x-ndjson')
      const lines = (await answer.text())
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as CheckLine)
      // In as many tabs as the server was told
      expect(lines[0]).toMatchObject({ type: 'start', designs: 2, tabs: 3 })
      expect(lines.at(-1)).toMatchObject({ type: 'end' })
      expect(lines.slice(1, -1).sort((a, b) => ((a as { id: string }).id < (b as { id: string }).id ? -1 : 1))).toEqual([
        { type: 'design', id: 'src-fine--default:mobile:light', status: 'ready', ms: expect.any(Number), problems: [] },
        {
          type: 'design',
          id: 'src-picture--missing-image:desktop:dark',
          status: 'ready',
          ms: expect.any(Number),
          problems: [{ level: 'error', kind: 'missing', path: '/missing.png', type: 'image' }],
        },
      ])
    })
  })
})

test.skipIf(BROWSER_PATH === undefined)(
  'melzin check on views that break the isolation rules: the files first, and the stories that one of them keeps from loading',
  () => {
    const child = checkWithBin(join(FIXTURES, 'isolation'))
    expect(child.status).toBe(1)
    const [headline, ...problems] = child.stdout.trimEnd().split('\n\n')
    expect(headline!.replace(/\s+/g, ' ')).toMatch(/^Checked 5 stories .*: 3 files and 2 stories with problems\.$/)
    expect(problems).toEqual([
      "src/nav.ts (imported by src/Back.svelte and 1 more view)\n  error  1:22: $app/navigation only exists inside a SvelteKit app, so this file can't load on the canvas. Move what needs it to a file the views don't import, or give the views what they take from this one as props. (melzin/no-app-imports)",
      "src/Old.svelte\n  error  2:14: export let is Svelte 4's. Take the props from $props(): let { count = $bindable(0) }: { count?: number } = $props(). Change all of this file's Svelte 4 syntax in one edit, since some of it doesn't work beside Svelte 5's. (melzin/no-svelte-4)\n  error  5:23, 6:23 and 7:23: on:click is Svelte 4's. Write onclick={…}. (melzin/no-svelte-4)",
      'src/Vote.svelte\n  error  2:31: vote, from ./api.ts, reaches the network (fetch() at src/api.ts:2), which a view leaves to its host. Take the data as props, and send changes out through a callback, like onsave({ name }). (melzin/no-network)',
      "src/Back.stories.ts:Default\n  error  didn't load, because of src/nav.ts:1 above",
      "src/Menu.stories.ts:Default\n  error  didn't load, because of src/nav.ts:1 above",
    ])
  },
  BIN_TIMEOUT + 10_000,
)

test.skipIf(BROWSER_PATH === undefined)(
  'melzin check passes a view that fits itself to its box, whose browser says that a ResizeObserver has more to tell in the next frame',
  async () => {
    // It gets taller as it hears how tall it is: the browser says so as an error, which nothing threw
    const fits = "new ResizeObserver(() => { box.style.height = '60px' }).observe(box); window.addEventListener('error', ({ message }) => { box.dataset.said = message })"
    const root = await makeProject({
      'melzin.config.js': "export default { sizes: { tablet: false, desktop: false }, views: ['src/*.svelte', 'pages/*.html'] }\n",
      'src/Fits.svelte': `<script lang="ts">\n  let box: HTMLElement\n  $effect(() => { ${fits} })\n</script>\n\n<p bind:this={box}>Lunch</p>\n`,
      'pages/fits.html': `<!doctype html>\n<p id="box">Lunch</p>\n<script>const box = document.getElementById('box'); ${fits}</script>\n`,
    })
    const server = await startServer({ root, port: 0, logLevel: 'silent', browser: chromium() })
    try {
      const { code, out } = await runCli(['check', '--json', '--port', new URL(server.url).port], { cwd: root })
      const { stories } = JSON.parse(out) as CheckReport
      expect(stories.map(({ story, frames, problems }) => [story, frames[0]!.status, problems])).toEqual([
        ['pages/fits.html:AsDesigned', 'ready', []],
        ['src/Fits.svelte:AsDesigned', 'ready', []],
      ])
      expect(code).toBe(0)
      const said = await runCli(['inspect', 'src/Fits.svelte', '[data-said^="ResizeObserver loop"]', '--port', new URL(server.url).port], { cwd: root })
      expect(said.code).toBe(0)
    } finally {
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  },
)

describe.skipIf(BROWSER_PATH === undefined)('melzin check on a running Melzin, with a view that breaks an isolation rule', () => {
  let root: string
  let server: MelzinServer
  const check = (...args: string[]) => runCli(['check', ...args, '--port', new URL(server.url).port], { cwd: root })

  beforeAll(async () => {
    const stories = (view: string) => `import ${view} from '../src/ui/${view}.svelte'\nexport default { component: ${view} }\nexport const Default = {}\n`
    root = await makeProject({
      'melzin.config.js': 'export default { sizes: { tablet: false, desktop: false } }\n',
      'src/ui/Card.svelte': '<article>Pizza</article>\n',
      'src/ui/Title.svelte': '<h1>Which pizza?</h1>\n',
      'src/ui/Today.svelte': '<script lang="ts">\n  const now = Date.now()\n</script>\n\n<p>{now}</p>\n',
      'stories/Title.stories.ts': stories('Title'),
      'stories/Today.stories.ts': stories('Today'),
    })
    server = await startServer({ root, port: 0, logLevel: 'silent', browser: chromium() })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('says where, what and what to write instead, and fails though every story renders', async () => {
    const { code, out, err } = await check()
    expect({ code, err }).toEqual({ code: 1, err: '' })
    expect(out.replace(/\s+/g, ' ')).toMatch(/^Checked 2 stories \(2 frames: mobile\), .*: 1 file with problems\. /)
    expect(out).toMatch(/\n\nsrc\/ui\/Today\.svelte\n {2}error {2}2:15: Date\.now\(\) .* \(melzin\/no-clock\)$/)
  })

  test('what is named checks the rules of its views alone, with their stories in another folder too', async () => {
    const found = async (name: string) => {
      const { code, out } = await check(name, '--json')
      const { stories, files } = JSON.parse(out) as CheckReport
      return { code, stories: stories.map((story) => story.story), files: files.map((file) => file.file) }
    }
    const today = { code: 1, stories: ['stories/Today.stories.ts:Default'], files: ['src/ui/Today.svelte'] }
    for (const name of ['stories/Today.stories.ts:Default', 'stories/Today.stories.ts', 'src/ui/Today.svelte']) expect(await found(name)).toEqual(today)
    expect(await found('src/ui/Title.svelte')).toEqual({ code: 0, stories: ['stories/Title.stories.ts:Default'], files: [] })
    expect(await found('src/ui')).toEqual({ code: 1, stories: ['stories/Title.stories.ts:Default', ...today.stories], files: today.files })
    expect(await check('src/ui/Card.svelte')).toEqual({ code: 2, out: '', err: `melzin check: src/ui/Card.svelte has no stories. Write some in src/ui/Card.stories.ts, or, if it takes no props, name it in the config's "views"` })
  })

  test('asks for the rules in the views of the stories it checks alone, and for the views only to know one by its file', async () => {
    // The same Melzin, through a proxy that notes what it's asked
    const asked: { path: string; body: string }[] = []
    const proxy = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      async fetch(request) {
        const { pathname } = new URL(request.url)
        const body = await request.text()
        asked.push({ path: pathname, body })
        return fetch(new URL(pathname, server.url), { method: request.method, headers: request.headers, ...(body === '' ? {} : { body }) })
      },
    })
    const checkThere = (...args: string[]) => runCli(['check', ...args, '--port', String(proxy.port)], { cwd: root })
    const rulesAsked = () => asked.filter(({ path }) => path === RULES_PATH).map(({ body }) => JSON.parse(body) as unknown)
    const viewsAsked = () => asked.some(({ path }) => path === VIEWS_PATH)
    try {
      expect((await checkThere('stories/Title.stories.ts')).code).toBe(0)
      expect(rulesAsked()).toEqual([{ stories: ['stories/Title.stories.ts:Default'] }])
      expect(viewsAsked()).toBe(true)
      asked.length = 0
      expect((await checkThere()).code).toBe(1)
      expect(rulesAsked()).toEqual([{ stories: ['stories/Title.stories.ts:Default', 'stories/Today.stories.ts:Default'] }])
      expect(viewsAsked()).toBe(false)
    } finally {
      await proxy.stop(true)
    }
  })

  test('on a Melzin that takes rules.json with GET alone and has no views.json, as 0.4.0 does, finds the same as on this one', async () => {
    // The same Melzin, answering as 0.4.0 does
    const proxy = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch(request) {
        const { pathname } = new URL(request.url)
        if (pathname === RULES_PATH && request.method !== 'GET') return Response.json({ error: `${RULES_PATH} takes GET and HEAD` }, { status: 405, headers: { Allow: 'GET, HEAD' } })
        if (pathname === VIEWS_PATH) return new Response('Not Found', { status: 404 })
        return fetch(new URL(pathname, server.url), request)
      },
    })
    const checkOn = async (port: string, args: string[]) => {
      const { code, out, err } = await runCli(['check', ...args, '--port', port], { cwd: root })
      return { code, out: out.replace(/http:\/\/[^/\s]+\//g, '…/').replace(/\s+/g, ' '), err }
    }
    try {
      // Every story, a story file, and a view, which only the views or the rules say
      for (const args of [[], ['stories/Title.stories.ts'], ['src/ui/Today.svelte']]) {
        const older = await checkOn(String(proxy.port), args)
        expect(older).toEqual(await checkOn(new URL(server.url).port, args))
        expect(older.code).not.toBe(2)
      }
    } finally {
      await proxy.stop(true)
    }
  })

  test("checks the stories when the rules can't be had, says why, and doesn't pass", async () => {
    // The same Melzin, but for what it answers when asked for the rules and the views
    let rules = () => Response.json({ error: 'boom' }, { status: 500 })
    const proxy = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch(request) {
        const { pathname } = new URL(request.url)
        return pathname === RULES_PATH || pathname === VIEWS_PATH ? rules() : fetch(new URL(pathname, server.url), request)
      },
    })
    const checkThere = async (...args: string[]) => {
      const { code, out, err } = await runCli(['check', ...args, '--port', String(proxy.port)], { cwd: root })
      return { code, out: out.replace(/\s+/g, ' '), err }
    }
    try {
      const failed = await checkThere()
      expect(failed).toEqual({ code: 2, out: expect.stringMatching(/^Checked 2 stories .*: no problems found\. The isolation rules weren't checked, because Melzin itself failed: boom$/), err: '' })
      // A view's name isn't known then
      expect(await checkThere('src/ui/Today.svelte')).toEqual({
        code: 2,
        out: '',
        err: "melzin check: couldn't read the views (Melzin itself failed: boom), and there's no story file or folder src/ui/Today.svelte",
      })
      // One that started before it had the rules doesn't know their address
      rules = () => new Response('Not Found', { status: 404 })
      const older = await checkThere('stories/Title.stories.ts')
      expect(older).toEqual({ code: 2, out: expect.stringMatching(/because the Melzin at http:\/\/127\.0\.0\.1:\d+\/ is older than this command: restart it$/), err: '' })
    } finally {
      await proxy.stop(true)
    }
  })
})

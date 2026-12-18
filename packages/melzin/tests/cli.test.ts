// The `melzin` command: its arguments, and the built command running under Node and under Bun.

import { afterAll, describe, expect, test } from 'bun:test'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { banner } from '../src/banner.ts'
import { HELP, main, type Output } from '../src/cli.ts'
import { VERSION } from '../src/server.ts'
import { FIXTURES, serve } from './helpers.ts'

const BIN = join(import.meta.dir, '..', 'bin', 'melzin.js')

async function run(argv: string[]) {
  const out: string[] = []
  const err: string[] = []
  const output: Output = { out: (text) => void out.push(text), err: (text) => void err.push(text) }
  const code = await main(argv, output, async () => {})
  return { code, out: out.join('\n'), err: err.join('\n') }
}

describe('arguments', () => {
  test('--help and --version', async () => {
    expect(await run(['--help'])).toEqual({ code: 0, out: HELP, err: '' })
    expect(await run(['-v'])).toEqual({ code: 0, out: VERSION, err: '' })
  })

  test('unknown commands and unknown options are mistakes', async () => {
    const commands = "The commands are check, shot, inspect, state, catalog and skills (melzin --help)."
    expect(await run(['nope'])).toEqual({ code: 2, out: '', err: `melzin: there's no command 'nope'. ${commands}` })
    expect(await run(['--port', '4400', 'nope'])).toEqual({ code: 2, out: '', err: `melzin: there's no command 'nope'. ${commands}` })
    expect((await run(['--port', '4400', 'check'])).err).toBe('melzin: the command goes first: melzin check [arguments] [options] (melzin check --help)')
    const option = await run(['--watch'])
    expect(option.code).toBe(2)
    expect(option.err).toStartWith("melzin: Unknown option '--watch'")
    expect((await run(['--port', 'eighty'])).err).toBe("melzin: --port must be a port number, like 4321, and 'eighty' isn't one")
  })
})

/** The built command, started in `cwd`, until it prints where it listens or exits. */
function start(runtime: string, args: string[], cwd: string) {
  const child = spawn(runtime, [BIN, ...args], { cwd, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1' } })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (chunk) => (stdout += chunk))
  child.stderr.on('data', (chunk) => (stderr += chunk))
  // Once what it printed is all read, too
  const exited = new Promise<number | null>((resolve) => child.on('close', (code) => resolve(code)))
  const listening = new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no URL after 30s\n${stdout}\n${stderr}`)), 30_000)
    child.stdout.on('data', () => {
      const url = /http:\/\/\S+\//.exec(stdout)?.[0]
      if (url !== undefined) {
        clearTimeout(timer)
        resolve(url)
      }
    })
    void exited.then((code) => {
      clearTimeout(timer)
      reject(new Error(`exited with ${code}\n${stdout}\n${stderr}`))
    })
  })
  return { child, listening, exited, output: () => ({ stdout, stderr }) }
}

function nodeVersion(path: string | null): number[] | undefined {
  if (path === null) return undefined
  const version = spawnSync(path, ['--version'], { encoding: 'utf8' }).stdout.trim()
  return version.replace(/^v/, '').split('.').map(Number)
}
const node = Bun.which('node')
const nodeAtLeast22 = (() => {
  const [major = 0, minor = 0] = nodeVersion(node) ?? []
  return major > 22 || (major === 22 && minor >= 12)
})()
if (!nodeAtLeast22 && process.env.CI) throw new Error('The CLI tests need Node 22.12 or later on the PATH.')

describe.each([
  ['Node', nodeAtLeast22 ? node : null],
  ['Bun', process.execPath],
])('the built command under %s', (_, runtime) => {
  test.skipIf(runtime === null)('serves the Meteor fixture with no config, warns of nothing, and stops on Ctrl+C', async () => {
    const server = start(runtime!, ['--port', '0'], join(FIXTURES, 'meteor'))
    try {
      await checkServer(server)
    } finally {
      server.child.kill('SIGINT')
    }
    expect(await server.exited).toBe(0)
    // Vite warns on stderr of what its HTML parser finds wrong in a frame's page, each time it serves
    // one. The scripts Melzin writes into the page are its functions' text: as written on Node, while
    // Bun escapes what isn't ASCII in it.
    expect(server.output().stderr).toBe('')
  }, 60_000)
})

/** What the command serves for the Meteor fixture: its banner, its index, a frame and a component. */
async function checkServer(server: ReturnType<typeof start>): Promise<void> {
  const url = await server.listening
  const { stdout } = server.output()
  expect(stdout).toStartWith(`Melzin ${VERSION}, with Svelte 5.`)
  expect(stdout).toContain('  3 stories in 1 file\n  preview file: melzin.preview.ts\n  a Meteor app: /imports/… and public/ work as in the app')

  const index = await (await fetch(new URL('/__melzin/index.json', url))).json()
  expect(index.stories.map((story: { id: string }) => story.id)).toEqual(['imports-ui-membercard--as-designed', 'imports-ui-membercard--following', 'imports-ui-membercard--long-name'])
  const frame = await fetch(new URL(index.stories[0].url, url))
  expect(frame.status).toBe(200)
  expect(await frame.text()).toContain('<script type="module" src="/@melzin/frame.js?file=imports%2Fui%2FMemberCard.stories.ts"></script>')
  const component = await (await fetch(new URL('/imports/ui/MemberCard.svelte', url))).text()
  expect(component).toContain('function MemberCard($$anchor, $$props)') // compiled by the project's Svelte 5
}

describe('what it says when it starts', () => {
  test('the sizes, and the themes with where it found them', async () => {
    const server = await serve('app')
    try {
      expect(banner(server)).toContain('  sizes: mobile, tablet, desktop\n  themes: light, dark, found in src/app.css\n')
    } finally {
      await server.close()
    }
  }, 60_000)

  test('counts the HTML designs of the html folders', async () => {
    const server = await serve('html')
    try {
      expect(banner(server)).toContain('  0 stories in 0 files\n  8 HTML designs in design/\n')
    } finally {
      await server.close()
    }
  }, 60_000)

  test('counts the views with no stories file, and the pages of an html folder among them once', async () => {
    const server = await serve('views')
    try {
      const said = banner(server)
      expect(said).toContain('  1 story in 1 file\n  5 views with no stories file, each as its own AsDesigned\n  1 HTML design in board/\n')
      expect(said).toContain('  themes: light, dark, as the config says\n')
      expect(said).toContain("\nProblems:\n  pages/piece.html: it isn't a whole page")
    } finally {
      await server.close()
    }
  }, 60_000)
})

describe('when it cannot start', () => {
  const roots: string[] = []
  afterAll(async () => {
    for (const root of roots) await rm(root, { recursive: true, force: true })
  })

  async function failure(cwd: string, args: string[] = []) {
    const child = spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: 'utf8', timeout: 30_000 })
    return { code: child.status, stderr: child.stderr.trim() }
  }

  test('says so in a line when the project has no Svelte', async () => {
    const root = await mkdtemp(join(tmpdir(), 'melzin-cli-'))
    roots.push(root)
    expect(await failure(root)).toEqual({ code: 1, stderr: `melzin: there's no Svelte in ${root}. Melzin renders stories with the project's own Svelte 5: npm install --save-dev svelte` })
  }, 60_000)

  test('says which config option is wrong', async () => {
    const root = await mkdtemp(join(tmpdir(), 'melzin-cli-'))
    roots.push(root)
    await writeFile(join(root, 'bad.config.js'), 'export default { storys: ["**/*.stories.ts"] }\n')
    const result = await failure(root, ['--config', 'bad.config.js'])
    expect(result.code).toBe(1)
    expect(result.stderr).toBe(`melzin: bad.config.js: there's no option "storys". Melzin's options are stories, views, preview, html, sizes, themes, alias, publicDir, viteConfig, vite.`)
    expect(await failure(root, ['--config', 'missing.config.js'])).toEqual({ code: 1, stderr: "melzin: the config file missing.config.js doesn't exist" })
  }, 60_000)
})

// The `melzin` command as it's installed: the committed bin, executable in git, which runs the built
// CLI on Node and on Bun, says so when it isn't built, and is what the workspace's install links. Its
// stdout carries the command's result alone, whatever the project's code prints in a Melzin the
// command starts for itself.

import { describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { realpathSync, statSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Catalog } from '../src/catalog/types.ts'
import type { CheckReport } from '../src/commands/check-report.ts'
import { COMMANDS, HELP } from '../src/cli.ts'
import { VERSION } from '../src/package.ts'
import { BROWSER_PATH, makeProject } from './helpers.ts'

const PACKAGE = join(import.meta.dir, '..')
const BIN = join(PACKAGE, 'bin', 'melzin.js')
const NODE = Bun.which('node')
/** Node, when it's installed, and Bun. */
const RUNTIMES = [...(NODE === null ? [] : [['Node', NODE] as const]), ['Bun', process.execPath] as const]

function run(runtime: string, args: string[]) {
  const child = spawnSync(runtime, args, { cwd: PACKAGE, encoding: 'utf8', timeout: 30_000, env: { ...process.env, NO_COLOR: '1' } })
  return { code: child.status, out: child.stdout, err: child.stderr }
}

const git = spawnSync('git', ['ls-files', '--stage', 'bin/melzin.js'], { cwd: PACKAGE, encoding: 'utf8' })

describe('the bin', () => {
  test.skipIf(git.status !== 0 || git.stdout === '')('is committed executable, so an install links it before the first build', async () => {
    expect(git.stdout).toStartWith('100755 ')
    expect(statSync(BIN).mode & 0o111).not.toBe(0)
    expect(await readFile(BIN, 'utf8')).toStartWith('#!/usr/bin/env node\n')
  })

  test.each(RUNTIMES)("says when melzin isn't built, on %s", async (_name, runtime) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'melzin-bin-')))
    try {
      await mkdir(join(root, 'bin'))
      await copyFile(BIN, join(root, 'bin', 'melzin.js'))
      await writeFile(join(root, 'package.json'), '{ "type": "module" }\n')
      expect(run(runtime, [join(root, 'bin', 'melzin.js'), '--help'])).toEqual({ code: 1, out: '', err: `melzin isn't built: run "bun run build" in ${root}\n` })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  // A child's stdout is a socket, which takes far more at once than a pipe: the shell puts a pipe in
  // between, as `melzin catalog --json | cat` does
  test.skipIf(process.platform === 'win32').each(RUNTIMES)(
    'writes all it has to say through a pipe, past the 64 KB a pipe takes at once, on %s',
    async (_name, runtime) => {
      const piped = (command: string, args: string[], cwd: string) =>
        spawnSync('sh', ['-c', `"$@" ${command} | cat`, 'sh', runtime, BIN, ...args], { cwd, encoding: 'utf8', timeout: 60_000 }).stdout
      // A catalog of 1500 variables on stdout, from a Melzin started out of sight
      const variables = Array.from({ length: 1500 }, (_, index) => `  --tone-${index}: #${index.toString(16).padStart(6, '0')};`)
      const root = await makeProject({ 'melzin.preview.ts': "import './src/app.css'\n", 'src/app.css': `:root {\n${variables.join('\n')}\n}\n` })
      try {
        const catalog = piped('2>/dev/null', ['catalog', '--json'], root)
        expect(catalog.length).toBeGreaterThan(64 * 1024)
        expect((JSON.parse(catalog) as Catalog).stylesheets[0]?.variables).toHaveLength(1500)
      } finally {
        await rm(root, { recursive: true, force: true })
      }
      // And an error of 70 KB on stderr
      const name = 'x'.repeat(70 * 1024)
      expect(piped('2>&1 >/dev/null', [name], PACKAGE)).toBe(`melzin: there's no command '${name}'. The commands are check, shot, inspect, state, catalog and skills (melzin --help).\n`)
    },
    60_000,
  )

  // daisyUI prints its banner on stdout as Tailwind loads it, which is when a frame asks for its stylesheet
  test.skipIf(BROWSER_PATH === undefined).each(RUNTIMES)(
    "keeps stdout for the report when the project's Vite plugin prints there, on %s",
    async (_name, runtime) => {
      const plugin = [
        'const banner = {',
        "  name: 'banner',",
        "  configResolved() { console.log('banner: console.log') },",
        '  transform(code, id) {',
        "    if (!/app\\.css($|\\?)/.test(id)) return",
        "    process.stdout.write('banner: process.stdout.write\\n')",
        "    console.info('banner: console.info')",
        '  },',
        '}',
        "export default { views: ['src/*.svelte'], vite: { plugins: [banner] } }",
        '',
      ].join('\n')
      const root = await makeProject({
        'melzin.config.js': plugin,
        'melzin.preview.js': "import './src/app.css'\n",
        'src/app.css': 'p { color: teal; }\n',
        'src/Hello.svelte': '<p>Hello</p>\n',
      })
      try {
        const child = spawnSync(runtime, [BIN, 'check', '--json'], { cwd: root, encoding: 'utf8', timeout: 120_000, env: { ...process.env, MELZIN_BROWSER: BROWSER_PATH } })
        expect(child.stderr).toContain('banner: console.log\n')
        expect(child.stderr).toContain('banner: process.stdout.write\n')
        expect(child.stderr).toContain('banner: console.info\n')
        expect(child.status).toBe(0)
        const report = JSON.parse(child.stdout) as CheckReport
        expect(report.stories.map((story) => story.story)).toEqual(['src/Hello.svelte:AsDesigned'])
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test.each(RUNTIMES)('runs the built CLI, and each command, on %s', (_name, runtime) => {
    expect(run(runtime, [BIN, '--version'])).toEqual({ code: 0, out: `${VERSION}\n`, err: '' })
    const help = run(runtime, [BIN, '--help'])
    expect(help).toEqual({ code: 0, out: `${HELP}\n`, err: '' })
    for (const name of Object.keys(COMMANDS)) expect(help.out).toContain(`\n  ${name.padEnd(10)}${COMMANDS[name]!.summary.split(' ').slice(0, 3).join(' ')}`)
    expect(run(runtime, [BIN, 'nope'])).toEqual({
      code: 2,
      out: '',
      err: "melzin: there's no command 'nope'. The commands are check, shot, inspect, state, catalog and skills (melzin --help).\n",
    })
    for (const name of Object.keys(COMMANDS)) {
      const command = run(runtime, [BIN, name, '--help'])
      expect(command).toMatchObject({ code: 0, err: '' })
      expect(command.out).toStartWith(`Usage: melzin ${name}`)
    }
  })

  // The examples are in the workspace, and their install links melzin's bin: a link missing fails,
  // as that's what this is here to catch
  const linked = join(PACKAGE, '..', '..', 'examples', 'poll', 'node_modules', '.bin', 'melzin')
  test.skipIf(NODE === null)("is what the workspace's install links", () => {
    expect(realpathSync(linked)).toBe(realpathSync(BIN))
    const child = spawnSync(linked, ['--version'], { encoding: 'utf8', timeout: 30_000 })
    expect({ code: child.status, out: child.stdout, err: child.stderr }).toEqual({ code: 0, out: `${VERSION}\n`, err: '' })
  })
})

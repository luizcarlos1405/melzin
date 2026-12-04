// The `melzin` command as it's installed: the committed bin, executable in git, which runs the built
// CLI on Node and on Bun, says so when it isn't built, and is what the workspace's install links.

import { describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { existsSync, realpathSync, statSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { COMMANDS, HELP } from '../src/cli.ts'
import { VERSION } from '../src/package.ts'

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

  test.each(RUNTIMES)('runs the built CLI, and each command, on %s', (_name, runtime) => {
    expect(run(runtime, [BIN, '--version'])).toEqual({ code: 0, out: `${VERSION}\n`, err: '' })
    const help = run(runtime, [BIN, '--help'])
    expect(help).toEqual({ code: 0, out: `${HELP}\n`, err: '' })
    for (const name of Object.keys(COMMANDS)) expect(help.out).toContain(`\n  ${name.padEnd(10)}${COMMANDS[name]!.summary.split(' ').slice(0, 3).join(' ')}`)
    expect(run(runtime, [BIN, 'nope'])).toEqual({
      code: 2,
      out: '',
      err: "melzin: there's no command 'nope'. The commands are check, shot, inspect, state and catalog (melzin --help).\n",
    })
    for (const name of Object.keys(COMMANDS)) {
      const command = run(runtime, [BIN, name, '--help'])
      expect(command).toMatchObject({ code: 0, err: '' })
      expect(command.out).toStartWith(`Usage: melzin ${name}`)
    }
  })

  // The examples are in the workspace, and their install links melzin's bin
  const linked = join(PACKAGE, '..', '..', 'examples', 'poll', 'node_modules', '.bin', 'melzin')
  test.skipIf(!existsSync(linked) || NODE === null)("is what the workspace's install links", () => {
    expect(realpathSync(linked)).toBe(realpathSync(BIN))
    const child = spawnSync(linked, ['--version'], { encoding: 'utf8', timeout: 30_000 })
    expect({ code: child.status, out: child.stdout, err: child.stderr }).toEqual({ code: 0, out: `${VERSION}\n`, err: '' })
  })
})

#!/usr/bin/env bun
// Packs the melzin package as npm would publish it, installs the tarball into fresh projects with
// npm, pnpm and Bun, and starts `melzin` in each: under Node for npm and pnpm, under Bun for Bun.
// Each project is a copy of the Meteor fixture, and one of its stories has to render in a browser
// (when there's none, the frame's modules have to load instead). Never publishes.
//
// Usage: bun scripts/check-packed-install.ts [work folder]

import { spawn, spawnSync, type SpawnSyncOptions } from 'node:child_process'
import { cp, mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { BROWSER_PATH, launchBrowser } from '../packages/melzin/tests/helpers.ts'

const repo = resolve(import.meta.dir, '..')
const fixture = join(repo, 'packages/melzin/tests/fixtures/meteor')
const work = process.argv[2] ? resolve(process.argv[2]) : await mkdtemp(join(tmpdir(), 'melzin-pack-'))
await rm(work, { recursive: true, force: true })
await mkdir(join(work, 'pack'), { recursive: true })

function run(command: string[], options: SpawnSyncOptions = {}): string {
  const result = spawnSync(command[0]!, command.slice(1), { encoding: 'utf8', ...options })
  if (result.status !== 0) {
    throw new Error(`${command.join(' ')} exited with ${result.status}\n${result.stdout}\n${result.stderr}`)
  }
  return String(result.stdout)
}

run(['bun', 'pm', 'pack', '--quiet', '--destination', join(work, 'pack')], { cwd: join(repo, 'packages/melzin') })
const tarball = join(work, 'pack', (await readdir(join(work, 'pack'))).find((name) => name.endsWith('.tgz'))!)
const packed = run(['tar', 'xzOf', tarball, 'package/package.json'])
if (packed.includes('workspace:')) throw new Error(`the packed package.json still has a workspace: range:\n${packed}`)
const files = run(['tar', 'tzf', tarball])
for (const needed of ['package/dist/bin.js', 'package/dist/index.d.ts', 'package/dist/define-config.js', 'package/dist/client/frame.js', 'package/dist/client/Frame.svelte', 'package/dist/client/Layer.svelte', 'package/README.md']) {
  if (!files.split('\n').includes(needed)) throw new Error(`the tarball has no ${needed}`)
}
console.log(`packed ${tarball}`)

const managers = [
  { name: 'npm', runtime: 'Node', install: ['npm', 'install', '--save-dev', '--no-audit', '--no-fund'], start: ['npx', '--no-install', 'melzin'] },
  { name: 'pnpm', runtime: 'Node', install: ['pnpm', 'add', '--save-dev'], start: ['pnpm', 'exec', 'melzin'] },
  { name: 'bun', runtime: 'Bun', install: ['bun', 'add', '--dev'], start: ['bun', 'x', '--bun', 'melzin'] },
]

const browser = BROWSER_PATH === undefined ? undefined : await launchBrowser()
if (browser === undefined) console.log('no browser: checking that the frame modules load, not that they render')
let failed = false
for (const manager of managers) {
  const project = join(work, manager.name)
  await cp(fixture, project, { recursive: true, filter: (source) => !source.includes('node_modules') })
  try {
    run([...manager.install, tarball, 'svelte@^5.46.4'], { cwd: project })
    const installed = await readFile(join(project, 'node_modules/melzin/package.json'), 'utf8')
    if (installed.includes('workspace:')) throw new Error('the installed package.json has a workspace: range')
    await check(manager.start, project)
    console.log(`${manager.name}: installs, and renders a story under ${manager.runtime}`)
  } catch (error) {
    failed = true
    console.error(`${manager.name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}
await browser?.close()
if (failed) process.exit(1)
console.log('packed install ok')

/** Starts melzin in the project, renders one of its stories, and stops it with Ctrl+C. */
async function check(start: string[], project: string): Promise<void> {
  const child = spawn(start[0]!, [...start.slice(1), '--port', '0'], { cwd: project, stdio: ['pipe', 'pipe', 'pipe'] })
  let output = ''
  child.stdout.on('data', (chunk) => (output += chunk))
  child.stderr.on('data', (chunk) => (output += chunk))
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((done) => child.on('exit', (code, signal) => done({ code, signal })))
  try {
    const url = await new Promise<string>((done, fail) => {
      const timer = setTimeout(() => fail(new Error(`melzin didn't start in 60s:\n${output}`)), 60_000)
      child.stdout.on('data', () => {
        const found = /http:\/\/\S+\//.exec(output)?.[0]
        if (found !== undefined) {
          clearTimeout(timer)
          done(found)
        }
      })
      void exited.then(({ code }) => fail(new Error(`melzin exited with ${code}:\n${output}`)))
    })
    const index = await (await fetch(new URL('/__melzin/index.json', url))).json()
    const story = index.stories.find((entry: { story: string }) => entry.story === 'AsDesigned')
    if (story === undefined) throw new Error(`the index has no AsDesigned story: ${JSON.stringify(index)}`)
    const frameUrl = new URL(story.url, url).href
    if (browser !== undefined) {
      const page = await browser.newPage()
      try {
        await page.goto(frameUrl)
        await page.waitForFunction(() => ['ready', 'error'].includes(document.documentElement.getAttribute('data-melzin-status') ?? ''), null, { timeout: 30_000 })
        const result = await page.evaluate(() => ({
          status: window.__melzin.status,
          error: window.__melzin.error,
          text: document.getElementById('melzin-root')?.innerText.replace(/\s+/g, ' ').trim(),
          background: getComputedStyle(document.body).backgroundColor,
        }))
        const expected = { status: 'ready', error: undefined, text: 'AS Ana Souza Follow', background: 'rgb(28, 16, 7)' }
        if (JSON.stringify(result) !== JSON.stringify(expected)) throw new Error(`the frame shows ${JSON.stringify(result)}, not ${JSON.stringify(expected)}`)
      } finally {
        await page.close()
      }
    } else {
      for (const path of [story.url, '/@melzin/frame.js?file=imports%2Fui%2FMemberCard.stories.ts', '/imports/ui/MemberCard.stories.ts', '/imports/ui/MemberCard.svelte']) {
        const response = await fetch(new URL(path, url))
        if (!response.ok) throw new Error(`GET ${path}: HTTP ${response.status}`)
      }
    }
  } finally {
    child.kill('SIGINT')
    // melzin exits with 0. A runner in between, like `pnpm exec`, can die of the signal itself.
    const { code, signal } = await exited
    if (code !== 0 && signal !== 'SIGINT') throw new Error(`melzin exited with ${code} after Ctrl+C:\n${output}`)
  }
}

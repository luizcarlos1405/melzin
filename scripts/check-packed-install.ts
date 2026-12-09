#!/usr/bin/env bun
// Packs the melzin package as npm would publish it, installs the tarball into fresh projects with
// npm, pnpm and Bun, and starts `melzin` in each: under Node for npm and pnpm, under Bun for Bun.
// Each project is a copy of the Meteor fixture. Its views have to pass the isolation rules, and one of
// its stories has to render in a browser (when there's none, the frame's modules have to load instead).
// Then Ctrl+C has to stop it. A command has to load too, `melzin check --help`, and so does the plugin
// for ESLint, with no ESLint there, and `melzin skills install` has to install the agent's skill. Every
// step has a time limit, and says what it's doing, so CI shows where it stopped. Never publishes.
//
// Usage: bun scripts/check-packed-install.ts [work folder]

import { spawn, spawnSync, type ChildProcess, type SpawnSyncOptions } from 'node:child_process'
import { cp, mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { RULES } from '../packages/melzin/src/analyzer/types.ts'
import type { RulesJson } from '../packages/melzin/src/rules/types.ts'
import { BROWSER_PATH, launchBrowser } from '../packages/melzin/tests/helpers.ts'

const INSTALL_MS = 5 * 60_000
const START_MS = 60_000
const STOP_MS = 15_000
/** Prints the names of the rules in the plugin for ESLint, under Node or Bun. */
const PRINT_RULES = "import('melzin/eslint').then(({ default: melzin }) => console.log(Object.keys(melzin.rules).join()))"

const repo = resolve(import.meta.dir, '..')
const fixture = join(repo, 'packages/melzin/tests/fixtures/meteor')
const work = process.argv[2] ? resolve(process.argv[2]) : await mkdtemp(join(tmpdir(), 'melzin-pack-'))
await rm(work, { recursive: true, force: true })
await mkdir(join(work, 'pack'), { recursive: true })

function run(command: string[], options: SpawnSyncOptions = {}): string {
  const result = spawnSync(command[0]!, command.slice(1), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: INSTALL_MS, ...options })
  if (result.error !== undefined) throw new Error(`${command.join(' ')}: ${result.error.message}\n${result.stdout}\n${result.stderr}`)
  if (result.status !== 0) throw new Error(`${command.join(' ')} exited with ${result.status ?? result.signal}\n${result.stdout}\n${result.stderr}`)
  return String(result.stdout)
}

run(['bun', 'pm', 'pack', '--quiet', '--destination', join(work, 'pack')], { cwd: join(repo, 'packages/melzin') })
const tarball = join(work, 'pack', (await readdir(join(work, 'pack'))).find((name) => name.endsWith('.tgz'))!)
const packed = run(['tar', 'xzOf', tarball, 'package/package.json'])
if (packed.includes('workspace:')) throw new Error(`the packed package.json still has a workspace: range:\n${packed}`)
// npm publish drops a command whose path starts with ./, with only a warning, and `bun pm pack` keeps it.
for (const [name, path] of Object.entries<string>(JSON.parse(packed).bin ?? {})) {
  if (path.startsWith('./')) throw new Error(`npm publish would drop the ${name} command: write its path in "bin" as ${path.slice(2)}`)
}
const files = run(['tar', 'tzf', tarball]).split('\n')
for (const needed of ['package/bin/melzin.js', 'package/client.d.ts', 'package/dist/cli.js', 'package/dist/index.d.ts', 'package/dist/define-config.js', 'package/dist/eslint.js', 'package/dist/client/frame.js', 'package/dist/client/Frame.svelte', 'package/dist/client/Layer.svelte', 'package/dist/canvas/client/canvas.js', 'package/dist/canvas/client/canvas.css', 'package/dist/canvas/client/inspector.js', 'package/skills/melzin/SKILL.md', 'package/skills/melzin/references/rules.md', 'package/README.md']) {
  if (!files.includes(needed)) throw new Error(`the tarball has no ${needed}`)
}
console.log(`packed ${tarball}`)

const managers = [
  { name: 'npm', runtime: 'Node', install: ['npm', 'install', '--save-dev', '--no-audit', '--no-fund'], start: ['npx', '--no-install', 'melzin'] },
  { name: 'pnpm', runtime: 'Node', install: ['pnpm', 'add', '--save-dev'], start: ['pnpm', 'exec', 'melzin'] },
  { name: 'bun', runtime: 'Bun', install: ['bun', 'add', '--dev'], start: ['bun', 'x', '--bun', 'melzin'] },
]

/** The skill as the package ships it, which `melzin skills install` has to copy as it is. */
const skill = await readFile(join(repo, 'packages/melzin/skills/melzin/SKILL.md'), 'utf8')

const browser = BROWSER_PATH === undefined ? undefined : await launchBrowser()
if (browser === undefined) console.log('no browser: checking that the frame modules load, not that they render')
let failed = false
for (const manager of managers) {
  const project = join(work, manager.name)
  const step = (text: string) => console.log(`${manager.name}: ${text}`)
  await cp(fixture, project, { recursive: true, filter: (source) => !source.includes('node_modules') })
  try {
    step('installing the tarball and svelte')
    run([...manager.install, tarball, 'svelte@^5.46.4'], { cwd: project })
    const installed = await readFile(join(project, 'node_modules/melzin/package.json'), 'utf8')
    if (installed.includes('workspace:')) throw new Error('the installed package.json has a workspace: range')
    step('running melzin check --help')
    const help = run([...manager.start, 'check', '--help'], { cwd: project, timeout: START_MS })
    if (!help.startsWith('Usage: melzin check')) throw new Error(`melzin check --help printed:\n${help}`)
    step('installing the skill')
    run([...manager.start, 'skills', 'install'], { cwd: project, timeout: START_MS })
    for (const folder of ['.claude/skills/melzin', '.agents/skills/melzin']) {
      if ((await readFile(join(project, folder, 'SKILL.md'), 'utf8')) !== skill) throw new Error(`${folder}/SKILL.md isn't the one the package ships`)
      if (!(await readdir(join(project, folder))).includes('.melzin-lock.json')) throw new Error(`${folder} has no .melzin-lock.json`)
    }
    step('loading the plugin for ESLint')
    const rules = run([manager.runtime.toLowerCase(), '--eval', PRINT_RULES], { cwd: project, timeout: START_MS }).trim()
    if (rules !== RULES.join()) throw new Error(`the rules in melzin/eslint are ${rules}, not ${RULES.join()}`)
    await check(manager.start, project, step)
    step(`installs, renders a story under ${manager.runtime}, stops on Ctrl+C, loads a command and the plugin for ESLint, and installs the skill`)
  } catch (error) {
    failed = true
    console.error(`${manager.name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}
await browser?.close()
if (failed) process.exit(1)
console.log('packed install ok')

/**
 * Starts melzin in the project, checks its views against the isolation rules, renders one of its
 * stories, and stops it with Ctrl+C. It starts in a process group of its own, and Ctrl+C goes to the
 * whole group, as a terminal sends it: through npx, pnpm or bunx and whatever shell they start, to
 * melzin itself.
 */
async function check(start: string[], project: string, step: (text: string) => void): Promise<void> {
  step(`starting ${start.join(' ')}`)
  const child = spawn(start[0]!, [...start.slice(1), '--port', '0'], { cwd: project, stdio: ['pipe', 'pipe', 'pipe'], detached: true })
  let output = ''
  child.stdout!.on('data', (chunk) => (output += chunk))
  child.stderr!.on('data', (chunk) => (output += chunk))
  const exited = new Promise<void>((done) => child.on('exit', () => done()))
  try {
    const url = await new Promise<string>((done, fail) => {
      const timer = setTimeout(() => fail(new Error(`melzin didn't start in ${START_MS / 1000}s:\n${output}`)), START_MS)
      child.stdout!.on('data', () => {
        const found = /http:\/\/\S+\//.exec(output)?.[0]
        if (found !== undefined) {
          clearTimeout(timer)
          done(found)
        }
      })
      void exited.then(() => {
        clearTimeout(timer)
        fail(new Error(`melzin exited with ${child.exitCode ?? child.signalCode}:\n${output}`))
      })
    })
    const read = async (path: string) => (await fetch(new URL(path, url), { signal: AbortSignal.timeout(START_MS) })).json()
    step(`listening at ${url}, checking the isolation rules`)
    const { views } = (await read('/__melzin/rules.json')) as RulesJson
    if (views.length === 0 || views.some((view) => view.problems.length > 0)) throw new Error(`the rules found ${JSON.stringify(views)}`)
    step('rendering a story')
    const index = await read('/__melzin/index.json')
    const story = index.stories.find((entry: { story: string }) => entry.story === 'AsDesigned')
    if (story === undefined) throw new Error(`the index has no AsDesigned story: ${JSON.stringify(index)}`)
    const frameUrl = new URL(story.url, url).href
    if (browser !== undefined) {
      const page = await browser.newPage()
      try {
        await page.goto(frameUrl, { timeout: START_MS })
        await page.waitForFunction(() => ['ready', 'error'].includes(document.documentElement.getAttribute('data-melzin-status') ?? ''), null, { timeout: START_MS })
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
        const response = await fetch(new URL(path, url), { signal: AbortSignal.timeout(START_MS) })
        if (!response.ok) throw new Error(`GET ${path}: HTTP ${response.status}`)
      }
    }
  } finally {
    step('stopping it with Ctrl+C')
    await stop(child, exited, () => output)
  }
}

/** Ctrl+C to the child's process group; then every process in it has to be gone within STOP_MS. */
async function stop(child: ChildProcess, exited: Promise<void>, output: () => string): Promise<void> {
  const group = -child.pid!
  const signal = (name: NodeJS.Signals) => {
    try {
      process.kill(group, name)
    } catch {
      // the group is gone already
    }
  }
  const groupAlive = () => {
    try {
      process.kill(group, 0)
      return true
    } catch {
      return false
    }
  }
  signal('SIGINT')
  const until = Date.now() + STOP_MS
  await Promise.race([exited, Bun.sleep(STOP_MS)])
  while (groupAlive() && Date.now() < until) await Bun.sleep(100)
  if (groupAlive()) {
    signal('SIGKILL')
    throw new Error(`melzin was still running ${STOP_MS / 1000}s after Ctrl+C:\n${output()}`)
  }
}

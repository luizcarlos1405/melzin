// The Melzin a command works with: the one running for the project, or one started out of sight for
// the command. A command asks the ports `melzin` lands on (4321 and the 19 after it, or --port), on
// 127.0.0.1 and ::1, for /__melzin/health.json, and uses the server whose root holds the cwd (the
// deepest), with the config asked for, of its own version. When none runs, check, shot, inspect and
// catalog start one in this process, on 127.0.0.1 and a free port, silent, and stop it after, so an
// agent or CI never has to start anything. While it runs, what the project's code prints on stdout
// goes to stderr (stdout.ts). state never starts one, and asks every one running for the project, as
// the canvas used last can be any one's.

import { existsSync, realpathSync } from 'node:fs'
import { dirname, join, posix, resolve, win32 } from 'node:path'
import { BOARD_PATH } from '../canvas/paths.ts'
import { findBrowser } from '../canvas/server/browser.ts'
import type { Board } from '../canvas/core/types.ts'
import { MelzinError } from '../errors.ts'
import { INDEX_JSON_PATH } from '../html.ts'
import { CONFIG_FILES, DEFAULT_PORT, VERSION } from '../package.ts'
import type { Health } from '../routes/health.ts'
import { HEALTH_PATH } from '../routes/paths.ts'
import { knownOf, type IndexJson, type Known } from './addresses.ts'
import { getJson } from './http.ts'
import { stdoutToStderr } from './stdout.ts'
import { CommandError, type CommandContext } from './types.ts'

export { CommandError, type Health }

/** The ports a running Melzin can be on: DEFAULT_PORT and the 19 after it, where it lands when they're taken. */
const PORTS = 20
/** Vite's localhost is one or the other, depending on the system. */
const HOSTS = ['127.0.0.1', '[::1]']
/** How long a port has to answer; a closed one refuses at once. */
const HEALTH_MS = 1000
const NONE_RUNNING = 'no Melzin is running for this project: start it with melzin'

export interface Want {
  /** Where the command runs: absolute, a real path. */
  cwd: string
  /** The config file asked for: absolute, a real path. */
  config?: string
  version: string
}

/** A Melzin that answered: where, and which. */
export interface Answer {
  url: string
  health: Health
}

export type Choice = { found: Answer[] } | { mismatch: Answer } | { none: true }

/**
 * The servers for the project, of those that answered, in their order: those whose root holds the
 * cwd, the deepest root, with the config asked for, of the same version, each once (one can answer on
 * 127.0.0.1 and ::1). A server of another version for the project is a mismatch. On Windows, paths
 * are compared without their letter case, as its files are found.
 */
export function chooseServers(answers: readonly Answer[], want: Want, platform: NodeJS.Platform = process.platform): Choice {
  const paths = platform === 'win32' ? win32 : posix
  const holds = (root: string) => {
    const from = paths.relative(root, want.cwd) // without case on Windows
    return from === '' || (from !== '..' && !from.startsWith(`..${paths.sep}`) && !paths.isAbsolute(from))
  }
  const isConfig = (config: string | null) => config !== null && paths.relative(config, want.config!) === ''
  const candidates = answers.filter(({ health }) => holds(health.root) && (want.config === undefined || isConfig(health.config)))
  if (candidates.length === 0) return { none: true }
  const deepest = Math.max(...candidates.map(({ health }) => health.root.length))
  const atDeepest = candidates.filter(({ health }) => health.root.length === deepest)
  const same = atDeepest.filter(({ health }) => health.melzin === want.version)
  if (same.length === 0) return { mismatch: atDeepest[0]! }
  // A server is its process and its port, whichever address it answered on
  const server = ({ url, health }: Answer) => `${health.pid}:${new URL(url).port}`
  return { found: same.filter((answer, index) => same.findIndex((other) => server(other) === server(answer)) === index) }
}

export interface UsedServer {
  /** Where it listens: like http://127.0.0.1:4321/ */
  url: string
  /** The project's root: absolute, a real path. */
  root: string
  /** Started for this command, out of sight. */
  own: boolean
}

/** The nearest folder from cwd up with a melzin.config.{ts,mts,js,mjs} or a package.json; else cwd. A real path. */
export function projectRoot(cwd: string): string {
  const start = realPath(cwd)
  for (let folder = start; ; folder = dirname(folder)) {
    if ([...CONFIG_FILES, 'package.json'].some((name) => existsSync(join(folder, name)))) return folder
    if (dirname(folder) === folder) return start
  }
}

/** The Melzins that answer on the ports, all asked at once, and those for the project. */
export async function findServers(want: Want & { port?: number; signal: AbortSignal }): Promise<Choice> {
  const ports = want.port === undefined ? Array.from({ length: PORTS }, (_, index) => DEFAULT_PORT + index) : [want.port]
  const urls = ports.flatMap((port) => HOSTS.map((host) => `http://${host}:${port}/`))
  const answers = await Promise.all(urls.map((url) => askHealth(url, want.signal)))
  want.signal.throwIfAborted()
  return chooseServers(
    answers.filter((answer) => answer !== null),
    want,
  )
}

/**
 * Runs `use` with the Melzin running for the project (the first found), or with one started out of
 * sight when `start` is set, and closes it after (on abort too). It throws a CommandError (exit 2)
 * when it can't: a Melzin of another version runs for the project; --port was given and nothing
 * answers there for it; none runs and `start` isn't set; or the one it started couldn't start.
 * `browser`: the one started gets a browser to drive (found, as MELZIN_BROWSER says), or none.
 */
export async function withServer<T>(
  context: CommandContext,
  options: { config?: string; port?: number; start: boolean; browser: boolean },
  use: (server: UsedServer) => Promise<T>,
): Promise<T> {
  const want = wantOf(context, options.config)
  const [running] = await runningFor(want, options.port, context.signal)
  if (running !== undefined) return use(running)
  if (!options.start) throw new CommandError(NONE_RUNNING, 2)

  const { cwd, config } = want
  const root = projectRoot(cwd)
  const { startServer } = await import('../server.ts')
  // The project's code runs in this process now, from its config on, and what it prints on stdout
  // would land before the command's result
  const stdoutBack = stdoutToStderr()
  try {
    let server: Awaited<ReturnType<typeof startServer>>
    try {
      server = await startServer({
        root,
        ...(config === undefined ? {} : { configFile: config }),
        port: 0,
        host: '127.0.0.1',
        logLevel: 'silent',
        browser: options.browser ? findBrowser({ env: context.env }) : null,
      })
    } catch (error) {
      throw new CommandError(error instanceof MelzinError ? error.message : `Melzin couldn't start: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`, 2)
    }
    try {
      context.signal.throwIfAborted()
      return await use({ url: server.url, root: realPath(server.config.root), own: true })
    } finally {
      await server.close()
    }
  } finally {
    stdoutBack()
  }
}

/**
 * Every Melzin running for the project, each once, in the order found; a CommandError (exit 2) when
 * none runs, or as withServer says.
 */
export async function runningServers(context: CommandContext, options: { port?: number }): Promise<UsedServer[]> {
  const running = await runningFor(wantOf(context), options.port, context.signal)
  if (running.length === 0) throw new CommandError(NONE_RUNNING, 2)
  return running
}

/** What the server knows: its stories (index.json) and designs (board.json). */
export async function readKnown(server: UsedServer, signal: AbortSignal): Promise<Known> {
  const [index, board] = await Promise.all([
    getJson<IndexJson>(new URL(INDEX_JSON_PATH, server.url), signal),
    getJson<Board>(new URL(BOARD_PATH, server.url), signal),
  ])
  for (const answer of [index, board]) {
    if (answer.status !== 200) throw new CommandError(`${server.url} answered ${answer.status} when asked for what it shows`, 2)
  }
  return knownOf(server.root, index.body, board.body)
}

/** What a command asks for: the cwd, and the config file named, as real paths. */
function wantOf(context: CommandContext, config?: string): Want {
  const cwd = realPath(context.cwd)
  return { cwd, version: VERSION, ...(config === undefined ? {} : { config: realPath(resolve(cwd, config)) }) }
}

/**
 * The Melzins running for the project, none when none runs; a CommandError (exit 2) when one of
 * another version runs for it, or nothing answers for it on the port asked for.
 */
async function runningFor(want: Want, port: number | undefined, signal: AbortSignal): Promise<UsedServer[]> {
  const choice = await findServers({ ...want, ...(port === undefined ? {} : { port }), signal })
  if ('found' in choice) return choice.found.map(({ url, health }) => ({ url, root: health.root, own: false }))
  if ('mismatch' in choice) {
    const { url, health } = choice.mismatch
    throw new CommandError(`the Melzin running for this project at ${url} is ${health.melzin}, and this is ${VERSION}: restart it`, 2)
  }
  if (port !== undefined) throw new CommandError(`nothing answers as Melzin for this project on port ${port}`, 2)
  return []
}

async function askHealth(url: string, signal: AbortSignal): Promise<Answer | null> {
  try {
    const response = await fetch(new URL(HEALTH_PATH, url), { signal: AbortSignal.any([signal, AbortSignal.timeout(HEALTH_MS)]) })
    if (!response.ok) return null
    const health = (await response.json()) as Partial<Health> | null
    if (typeof health?.melzin !== 'string' || typeof health.root !== 'string' || typeof health.pid !== 'number') return null
    return { url, health: { melzin: health.melzin, root: health.root, config: typeof health.config === 'string' ? health.config : null, pid: health.pid } }
  } catch {
    return null // closed, not Melzin, or too slow
  }
}

/**
 * The path with its links followed, when it exists; else as it is, absolute. It's spelled as the
 * server spells its root, so on Windows its letter case is as typed, which chooseServer ignores there.
 * (realpathSync.native would spell a mapped drive as \\server\share, and the server's root wouldn't.)
 */
function realPath(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return resolve(path)
  }
}

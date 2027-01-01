// The Melzin a command works with: the one running for the project, or one started out of sight for
// the command. A command asks the ports `melzin` lands on (4321 and the 19 after it, or --port), on
// 127.0.0.1 and ::1, for /__melzin/health.json, and uses the server whose root holds the cwd (the
// deepest), with the config asked for, of its own version. When none runs, check, shot, inspect and
// catalog start one in this process, on 127.0.0.1 and a free port, silent, and stop it after, so an
// agent or CI never has to start anything. While it runs, what the project's code prints on stdout
// goes to stderr (stdout.ts).
//
// Those four never use a server above the project they would start one for: it shows another project's
// files, like the checkout's for a git worktree inside it. They say so on stderr, as it may be the one
// that was meant: in a package's folder, that of the config at the monorepo's root. state never starts
// one, and asks every one whose root holds the cwd, as the canvas used last can be any one's, the
// checkout's too.

import { existsSync, realpathSync } from 'node:fs'
import { dirname, posix, resolve, win32 } from 'node:path'
import { BOARD_PATH } from '../canvas/paths.ts'
import { findBrowser } from '../canvas/server/browser.ts'
import type { Board } from '../canvas/core/types.ts'
import { MelzinError } from '../errors.ts'
import { INDEX_JSON_PATH } from '../html.ts'
import { DEFAULT_PORT, isProjectRoot, VERSION } from '../package.ts'
import type { Health } from '../routes/health.ts'
import { HEALTH_PATH, VIEWS_PATH } from '../routes/paths.ts'
import type { ViewsJson } from '../routes/views.ts'
import { knownOf, pathsNamed, type IndexJson, type Known } from './addresses.ts'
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
  /** The project the cwd is in (projectRoot), for a command that works with its files: no server above it will do. */
  project?: string
}

/** A Melzin that answered: where, and which. */
export interface Answer {
  url: string
  health: Health
}

/** `above`: one that runs for a folder above the project, whose files aren't the project's. */
export type Choice = { found: Answer[] } | { mismatch: Answer } | { none: true; above?: Answer }

/**
 * The servers whose root holds the cwd, of those that answered, in their order: with the config asked
 * for, of the same version, each once (one can answer on 127.0.0.1 and ::1). For a project, those at
 * the deepest root, and none above it. When they're all of another version, it's a mismatch. On
 * Windows, paths are compared without their letter case, as its files are found.
 */
export function chooseServers(answers: readonly Answer[], want: Want, platform: NodeJS.Platform = process.platform): Choice {
  const paths = platform === 'win32' ? win32 : posix
  const holds = (root: string) => {
    const from = paths.relative(root, want.cwd) // without case on Windows
    return from === '' || (from !== '..' && !from.startsWith(`..${paths.sep}`) && !paths.isAbsolute(from))
  }
  const isConfig = (config: string | null) => config !== null && paths.relative(config, want.config!) === ''
  // Both hold the cwd, so the shorter path is the one above
  const isAbove = (root: string) => want.project !== undefined && root.length < want.project.length
  const holding = answers.filter(({ health }) => holds(health.root))
  const candidates = holding.filter(({ health }) => !isAbove(health.root) && (want.config === undefined || isConfig(health.config)))
  if (candidates.length === 0) {
    const above = holding.find(({ health }) => isAbove(health.root))
    return above === undefined ? { none: true } : { none: true, above }
  }
  const deepest = Math.max(...candidates.map(({ health }) => health.root.length))
  const atDeepest = candidates.filter(({ health }) => health.root.length === deepest)
  const same = (want.project === undefined ? candidates : atDeepest).filter(({ health }) => health.melzin === want.version)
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
    if (isProjectRoot(folder)) return folder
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
  const root = projectRoot(want.cwd)
  const { found: [running], above } = await runningFor({ ...want, project: root }, options.port, context.signal)
  if (running !== undefined) return use(running)
  if (!options.start) throw new CommandError(NONE_RUNNING, 2)
  if (above !== undefined) context.err(`melzin: note: the Melzin at ${above.url} runs for ${above.root}, and this project is ${root}, so one starts for it`)

  const { config } = want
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
 * Every Melzin running for the project, or for a folder above it, each once, in the order found; a
 * CommandError (exit 2) when none runs, or as withServer says.
 */
export async function runningServers(context: CommandContext, options: { port?: number }): Promise<UsedServer[]> {
  const { found } = await runningFor(wantOf(context), options.port, context.signal)
  if (found.length === 0) throw new CommandError(NONE_RUNNING, 2)
  return found
}

/** What the server knows: its stories (index.json), its designs (board.json) and, when it can say them, its views (views.json). */
export async function readKnown(server: UsedServer, signal: AbortSignal): Promise<Known> {
  const [index, board, views] = await Promise.all([
    getJson<IndexJson>(new URL(INDEX_JSON_PATH, server.url), signal),
    getJson<Board>(new URL(BOARD_PATH, server.url), signal),
    getJson<ViewsJson>(new URL(VIEWS_PATH, server.url), signal),
  ])
  for (const answer of [index, board]) {
    if (answer.status !== 200) throw new CommandError(`${server.url} answered ${answer.status} when asked for what it shows`, 2)
  }
  return { ...knownOf(server.root, index.body, board.body), ...(views.status === 200 ? { views: views.body.views } : {}) }
}

/** Which of the paths that these args can name are on disk (Known.onDisk). */
export function onDisk(args: readonly string[], root: string, cwd: string): string[] {
  return pathsNamed(args, root, cwd).filter((path) => existsSync(resolve(root, path)))
}

/** What a command asks for: the cwd, and the config file named, as real paths. */
function wantOf(context: CommandContext, config?: string): Want {
  const cwd = realPath(context.cwd)
  return { cwd, version: VERSION, ...(config === undefined ? {} : { config: realPath(resolve(cwd, config)) }) }
}

/**
 * The Melzins running for what's wanted, or, when none runs, one above the project if there is one; a
 * CommandError (exit 2) when one of another version runs for it, or nothing answers for it on the port
 * asked for.
 */
async function runningFor(want: Want, port: number | undefined, signal: AbortSignal): Promise<{ found: UsedServer[]; above?: UsedServer }> {
  const choice = await findServers({ ...want, ...(port === undefined ? {} : { port }), signal })
  const used = ({ url, health }: Answer): UsedServer => ({ url, root: health.root, own: false })
  if ('found' in choice) return { found: choice.found.map(used) }
  if ('mismatch' in choice) {
    const { url, health } = choice.mismatch
    throw new CommandError(`the Melzin running for this project at ${url} is ${health.melzin}, and this is ${VERSION}: restart it`, 2)
  }
  if (port !== undefined) {
    const why = choice.above === undefined ? `nothing answers as Melzin for this project on port ${port}` : `the Melzin on port ${port} runs for ${choice.above.health.root}, and this project is ${want.project}`
    throw new CommandError(why, 2)
  }
  return { found: [], ...(choice.above === undefined ? {} : { above: used(choice.above) }) }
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

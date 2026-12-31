// `melzin`: starts Melzin's own Vite server, with the canvas and a frame for every story, and keeps
// it running until it's stopped. `melzin <command>` runs one of the commands, for an AI agent or CI
// to see and check the stories, or to install the agent's skill. Each command is a module of its
// own, loaded only when it runs, so `melzin` never loads them, and a command that needs no server of
// its own never loads Vite. The output is short and plain, for a person or an agent to read.

import { parseArgs } from 'node:util'
import { toStdout } from './commands/stdout.ts'
import { list, wrap } from './commands/text.ts'
import { EXIT, type Command, type CommandContext } from './commands/types.ts'
import { MelzinError } from './errors.ts'
import { DEFAULT_PORT, VERSION } from './package.ts'
import type { MelzinServer } from './server.ts'

/** The commands, in the order the help lists them: what each does, and its module. */
export const COMMANDS: Readonly<Record<string, { summary: string; load(): Promise<{ command: Command }> }>> = {
  check: {
    summary: "renders every story out of sight and says what's wrong: script errors, missing files, broken layout, broken isolation rules",
    load: () => import('./commands/check.ts'),
  },
  shot: { summary: 'saves a PNG of a story, or of one element in it', load: () => import('./commands/shot.ts') },
  inspect: { summary: "prints a story's elements: their selectors, boxes, text and styles", load: () => import('./commands/inspect.ts') },
  state: { summary: 'says what the canvas shows: the story selected and the element picked in it', load: () => import('./commands/state.ts') },
  catalog: { summary: 'lists what the views share: the global styles, the views with their props, the icons', load: () => import('./commands/catalog.ts') },
  skills: { summary: "installs Melzin's skill for AI agents, in .claude/skills and .agents/skills", load: () => import('./commands/skills.ts') },
}

export const HELP = `Usage: melzin [options]
       melzin <command> [arguments] [options]

Starts Melzin's own Vite server, whose canvas shows every story of the project in a frame of its
own, rendered with the project's Svelte and its preview file. Run it from the project's root.

To try another design, write it in explore/<direction>/, at the path of the one it stands in for:
explore/bold/src/Poll.svelte shows beside src/Poll.svelte, in the same stories.

Options:
  --port <n>       the port to listen on (default ${DEFAULT_PORT}, or the next free one)
  --host <host>    the address to listen on (default localhost; 0.0.0.0 for every one)
  --config <file>  the config file (default melzin.config.ts, .mts, .js or .mjs at the root)
  -v, --version    print Melzin's version
  -h, --help       print this help

Commands, for an AI agent or CI to see and check the stories, and to install the agent's skill
(melzin <command> --help says more):
${Object.entries(COMMANDS)
  .map(([name, { summary }]) => wrap(`  ${name.padEnd(10)}${summary}`, 100, ' '.repeat(12)))
  .join('\n')}`

export interface Output {
  out: (text: string) => void
  err: (text: string) => void
}

/**
 * stdout and stderr, written as streams, so that `flush` can tell when they're out. The result goes
 * to stdout even while what a command's own Melzin prints there goes to stderr (commands/stdout.ts).
 */
const CONSOLE: Output = { out: (text) => toStdout(`${text}\n`), err: (text) => void process.stderr.write(`${text}\n`) }

/**
 * Resolves once stdout and stderr have written all they were given, for the bin to exit then:
 * process.exit drops what a pipe hasn't taken yet, past its first 64 KB. Ending a stream waits for
 * that, in Node and in Bun. (Bun's console.log writes apart from process.stdout, and nothing waits
 * for it, so CONSOLE doesn't use it.)
 */
export async function flush(): Promise<void> {
  await Promise.all(
    [process.stdout, process.stderr].map(
      (stream) =>
        new Promise<void>((resolve) => {
          if (stream.destroyed) return resolve() // closed: what's left can't go out anyway
          stream.once('error', () => resolve())
          stream.end(() => resolve())
        }),
    ),
  )
}

/**
 * Runs `melzin` with these arguments and resolves to its exit code. With no command, it serves: 0
 * once the server stops, 1 when it can't start, 2 for arguments it doesn't take. With one, the
 * command's code. `stop` resolves when the server or the command should stop; by default, on SIGINT
 * or SIGTERM, and a second one ends a command that takes too long to stop.
 */
export async function main(argv: string[], output: Output = CONSOLE, stop?: () => Promise<void>): Promise<number> {
  const first = argv[0]
  if (first !== undefined && !first.startsWith('-')) {
    const controller = new AbortController()
    const context = { ...output, cwd: process.cwd(), env: process.env, signal: controller.signal, tty: process.stderr.isTTY === true }
    if (stop !== undefined) {
      void stop().then(() => controller.abort())
      return runCommand(argv, context)
    }
    const interrupt = () => (controller.signal.aborted ? process.exit(EXIT.interrupted) : controller.abort())
    process.on('SIGINT', interrupt)
    process.on('SIGTERM', interrupt)
    try {
      return await runCommand(argv, context)
    } finally {
      process.off('SIGINT', interrupt)
      process.off('SIGTERM', interrupt)
    }
  }
  let parsed: ReturnType<typeof parse>
  try {
    parsed = parse(argv)
  } catch (error) {
    output.err(`melzin: ${error instanceof Error ? error.message : String(error)}\n\n${HELP}`)
    return 2
  }
  const { values, positionals } = parsed
  if (values.help) {
    output.out(HELP)
    return 0
  }
  if (values.version) {
    output.out(VERSION)
    return 0
  }
  if (positionals.length > 0) {
    const name = positionals[0]!
    output.err(Object.hasOwn(COMMANDS, name) ? `melzin: the command goes first: melzin ${name} [arguments] [options] (melzin ${name} --help)` : noCommand(name))
    return 2
  }
  let port: number | undefined
  if (values.port !== undefined) {
    port = Number(values.port)
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      output.err(`melzin: --port must be a port number, like ${DEFAULT_PORT}, and '${values.port}' isn't one`)
      return 2
    }
  }

  let server: MelzinServer
  try {
    const { startServer } = await import('./server.ts')
    server = await startServer({
      ...(port === undefined ? {} : { port }),
      ...(values.host === undefined ? {} : { host: values.host }),
      ...(values.config === undefined ? {} : { configFile: values.config }),
    })
  } catch (error) {
    if (error instanceof MelzinError) output.err(`melzin: ${error.message}`)
    else output.err(`melzin: couldn't start: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
    return 1
  }
  const { banner } = await import('./banner.ts')
  output.out(banner(server))
  await (stop ?? signal)()
  await server.close()
  return 0
}

/** Runs `melzin <command> …`, argv[0] naming the command, in a context: resolves to its exit code. */
export async function runCommand(argv: string[], context: CommandContext): Promise<number> {
  const [name = '', ...rest] = argv
  const entry = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined
  if (entry === undefined) {
    context.err(noCommand(name))
    return EXIT.failed
  }
  const { command } = await entry.load()
  return command.run(rest, context)
}

function noCommand(name: string): string {
  return `melzin: there's no command '${name}'. The commands are ${list(Object.keys(COMMANDS))} (melzin --help).`
}

function parse(argv: string[]) {
  return parseArgs({
    args: argv,
    options: {
      port: { type: 'string' },
      host: { type: 'string' },
      config: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
    allowPositionals: true,
    strict: true,
  })
}

function signal(): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      process.off('SIGINT', done)
      process.off('SIGTERM', done)
      resolve()
    }
    process.on('SIGINT', done)
    process.on('SIGTERM', done)
  })
}

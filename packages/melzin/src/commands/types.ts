// What every command is and gets: `melzin <command>` runs one, for an AI agent or CI. A command
// writes its result on stdout, as text or as JSON with --json, and its errors as text on stderr, and
// resolves to its exit code, which is ESLint's.

/** 0: nothing to fix, or done as asked. 1: problems found, or not as asked. 2: it couldn't run. 130: interrupted. */
export const EXIT = { ok: 0, problems: 1, failed: 2, interrupted: 130 } as const

export interface CommandContext {
  /** stdout: the result, text or JSON. */
  out(text: string): void
  /** stderr: errors, and progress when it's a terminal. */
  err(text: string): void
  /** Where names of files and folders are read from. Tests pass a fixture's folder; nothing calls chdir. */
  cwd: string
  env: Readonly<Record<string, string | undefined>>
  /** Aborted on SIGINT or SIGTERM, or by a test. */
  signal: AbortSignal
  /** stderr is a terminal. */
  tty: boolean
}

export interface Command {
  name: string
  summary: string
  help: string
  /** Resolves to the exit code. Never calls process.exit. */
  run(argv: string[], context: CommandContext): Promise<number>
}

/** Why a command can't do what it was asked, in a line for stderr, with its exit code: 1 or 2. */
export class CommandError extends Error {
  override name = 'CommandError'
  readonly exit: 1 | 2

  constructor(message: string, exit: 1 | 2) {
    super(message)
    this.exit = exit
  }
}

/** A mistake in the arguments: exit 2, and the message points to the command's --help. */
export class UsageError extends CommandError {
  override name = 'UsageError'

  constructor(message: string) {
    super(message, 2)
  }
}

/**
 * Runs a command's work and resolves to its exit code: the one the work returns, or the one for what
 * it throws, with the message on stderr as `melzin <command>: <message>`. A UsageError adds
 * `(melzin <command> --help)`, a CommandError has its own code, an abort is 130, and anything else
 * is 2 with its stack.
 */
export async function exitCode(name: string, context: CommandContext, work: () => Promise<number>): Promise<number> {
  try {
    const code = await work()
    return context.signal.aborted ? EXIT.interrupted : code
  } catch (error) {
    if (context.signal.aborted) return EXIT.interrupted
    if (error instanceof UsageError) {
      context.err(`melzin ${name}: ${error.message} (melzin ${name} --help)`)
      return error.exit
    }
    if (error instanceof CommandError) {
      context.err(`melzin ${name}: ${error.message}`)
      return error.exit
    }
    context.err(`melzin ${name}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
    return EXIT.failed
  }
}

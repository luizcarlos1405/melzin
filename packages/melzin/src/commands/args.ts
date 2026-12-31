// A command's arguments, read strictly with Node's parseArgs: an option it doesn't take, or one
// without its value, is a usage error (exit 2) that points to the command's --help.

import { parseArgs, type ParseArgsOptionsConfig } from 'node:util'
import { DEFAULT_PORT } from '../package.ts'
import { UsageError } from './types.ts'

export { UsageError }

/** The options most commands take; each command spreads the ones it does. */
export const SHARED = {
  port: { type: 'string' },
  config: { type: 'string' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} as const

/** The arguments as `options` reads them, and the positionals; a UsageError for any it can't read. */
export function parseCommand<const T extends ParseArgsOptionsConfig>(argv: string[], options: T) {
  try {
    return parseArgs({ args: argv, options, allowPositionals: true, strict: true })
  } catch (error) {
    // Node's and Bun's messages go on to say how to pass a positional that starts with a dash
    const message = error instanceof Error ? error.message : String(error)
    throw new UsageError(message.split(/\.\s/)[0]!.replace(/\.$/, ''))
  }
}

/** --port's value: a port number, or undefined when it isn't given. */
export function portOption(value: string | undefined): number | undefined {
  if (value === undefined) return undefined
  const port = Number(value)
  if (value.trim() === '' || !Number.isInteger(port) || port < 1 || port > 65535) throw new UsageError(`--port must be a port number, like ${DEFAULT_PORT}, and '${value}' isn't one`)
  return port
}

/** A list option's names: "mobile, desktop" is ['mobile', 'desktop']; undefined when it isn't given. */
export function listOption(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined
  return [...new Set(value.split(',').map((name) => name.trim()).filter((name) => name !== ''))]
}

/**
 * --size's or --theme's names, for a command that takes several, from each time it's given; a usage
 * error when it names none.
 */
export function namesOption(values: readonly string[] | undefined, option: string, example: string): string[] | undefined {
  const names = listOption(values?.join(','))
  if (names !== undefined && names.length === 0) throw new UsageError(`${option} takes names, like ${option} ${example}`)
  return names
}

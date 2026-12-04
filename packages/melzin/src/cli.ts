// `melzin`: starts Melzin's own Vite server, with the canvas and a frame for every story, and keeps
// it running until it's stopped. Its output is short and plain, for a person or an agent to read.

import { parseArgs } from 'node:util'
import { display } from './config.ts'
import { MelzinError } from './errors.ts'
import { DEFAULT_PORT, startServer, VERSION, type MelzinServer, type Themes } from './server.ts'
import { htmlDesigns } from './sources/html.ts'

export const HELP = `Usage: melzin [options]

Starts Melzin's own Vite server, whose canvas shows every story of the project in a frame of its
own, rendered with the project's Svelte and its preview file. Run it from the project's root.

Options:
  --port <n>       the port to listen on (default ${DEFAULT_PORT}, or the next free one)
  --host <host>    the address to listen on (default localhost; 0.0.0.0 for every one)
  --config <file>  the config file (default melzin.config.ts, .mts, .js or .mjs at the root)
  -v, --version    print Melzin's version
  -h, --help       print this help`

export interface Output {
  out: (text: string) => void
  err: (text: string) => void
}

const CONSOLE: Output = { out: (text) => console.log(text), err: (text) => console.error(text) }

/**
 * Runs `melzin` with these arguments and resolves to its exit code: 0 once the server stops, 1 when
 * it can't start, 2 for arguments it doesn't take. `stop` resolves when the server should stop; by
 * default, on SIGINT or SIGTERM.
 */
export async function main(argv: string[], output: Output = CONSOLE, stop: () => Promise<void> = signal): Promise<number> {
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
    output.err(`melzin: there's no command '${positionals[0]}'. melzin takes only options for now.\n\n${HELP}`)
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
  output.out(banner(server))
  await stop()
  await server.close()
  return 0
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

/** What the server says when it starts: where it is, what it found, and what's wrong. */
export function banner(server: MelzinServer): string {
  const { config, index } = server
  const files = index.files()
  const stories = files.reduce((total, file) => total + file.stories.length, 0)
  const lines = [
    `Melzin ${VERSION}, with Svelte ${server.svelteVersion}`,
    `  ${stories} ${stories === 1 ? 'story' : 'stories'} in ${files.length} ${files.length === 1 ? 'file' : 'files'}`,
  ]
  const html = config.html.length === 0 ? undefined : htmlDesigns(config.root, config.html)
  if (html !== undefined) {
    const folders = config.html.map((folder) => `${display(config.root, folder)}/`).join(', ')
    lines.push(`  ${html.designs.length} HTML ${html.designs.length === 1 ? 'design' : 'designs'} in ${folders}`)
  }
  lines.push(
    config.preview === undefined
      ? '  no preview file, so frames get no global styles: import them in melzin.preview.ts'
      : `  preview file: ${display(config.root, config.preview)}`,
  )
  if (config.configFile !== undefined) lines.push(`  config: ${display(config.root, config.configFile)}`)
  if (config.meteor) lines.push('  a Meteor app: /imports/… and public/ work as in the app')
  if (config.viteConfig !== false) lines.push(`  with the app's Vite config${typeof config.viteConfig === 'string' ? `: ${display(config.root, config.viteConfig)}` : ''}`)
  if (stories > 0) lines.push(`  sizes: ${config.sizes.map((size) => size.name).join(', ')}`, `  themes: ${themesLine(server.themes())}`)
  const problems = [...server.problems().map((problem) => `${problem.file}: ${problem.message}`), ...(html?.problems ?? [])]
  if (problems.length > 0) {
    lines.push('', 'Problems:')
    for (const problem of problems) lines.push(`  ${problem}`)
  }
  lines.push('', `  ${server.url}`)
  return lines.join('\n')
}

/** The banner's word on the themes: which, and where they come from. */
function themesLine(themes: Themes): string {
  if (themes.from === 'off') return 'none, as the config says'
  if (themes.values.length === 0) return 'none found in the CSS the preview file loads'
  const values = themes.values.join(', ')
  if (themes.from === 'config') return `${values}, as the config says`
  return themes.sources.length === 0 ? values : `${values}, found in ${themes.sources.join(', ')}`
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

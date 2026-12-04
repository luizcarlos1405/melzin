// `melzin state`: says what the canvas shows in the browser, the story selected and the element
// picked in it, for an AI agent to know what "this" is. Not built yet: anything but --help says so,
// and exits with 2.

import { parseCommand, SHARED } from './args.ts'
import { EXIT, exitCode, type Command } from './types.ts'

const HELP = `Usage: melzin state [options]

Prints what the canvas shows in the browser: the story selected, with its size and theme; the
element picked in it (a click inside the selected design picks the element under the pointer); the
search; and the sizes, themes and files hidden. It's for an AI agent to know what the person means
by "this" or "the selected one". With several tabs open, it reads the one used last.

Exits with 2 when no Melzin is running for the project, or no canvas is open in a browser.

Options:
      --port <n>  the running Melzin's port (default: found on 4321 to 4340)
      --json      as JSON
  -h, --help      print this help`

const OPTIONS = {
  port: SHARED.port,
  json: SHARED.json,
  help: SHARED.help,
} as const

export const command: Command = {
  name: 'state',
  summary: 'says what the canvas shows: the story selected and the element picked in it',
  help: HELP,
  run: (argv, context) =>
    exitCode('state', context, async () => {
      const { values } = parseCommand(argv, OPTIONS)
      if (values.help) {
        context.out(HELP)
        return EXIT.ok
      }
      context.err('melzin state: not built yet')
      return EXIT.failed
    }),
}

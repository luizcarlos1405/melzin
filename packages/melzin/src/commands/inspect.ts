// `melzin inspect`: prints a story's elements as text, with their selectors, boxes, text and styles,
// for an AI agent to read. Not built yet: anything but --help says so, and exits with 2.

import { parseCommand, SHARED } from './args.ts'
import { EXIT, exitCode, type Command } from './types.ts'

const HELP = `Usage: melzin inspect <story> [selector] [options]

Prints a story's elements as text, one row each, for an AI agent to read sizes, positions and gaps
as numbers, and the structure without reading the files. Each row has the selector that finds the
element (for shot -s), its box (x,y width×height, in CSS px), a bit of its text, the computed
styles asked for, and what melzin check finds wrong with it (text cut off or spilling out, content
past the frame's edge, low contrast).

With a selector, it prints that element and what's in it, 3 levels deep. Without one, it prints the
story's outline: its landmarks, headings, lists, tables, forms and buttons. At most 60 rows, then
how many more.

Exits with 1 when it can't inspect as asked (no such story, no element matches), 2 when it can't
reach Melzin or a browser.

Options:
  -s, --selector <css>  that element and what's in it (or give it after the story)
      --styles <names>  computed styles to give for each element: --styles font-size,gap,color
      --depth <n>       levels below the element (default 3)
      --size <name>     at this size (default: the story's first)
      --theme <name>    in this theme (default: the first)
      --port <n>        the running Melzin's port (default: found on 4321 to 4340)
      --config <file>   the config, for a Melzin started for the inspection
      --json            the rows as JSON
  -h, --help            print this help`

const OPTIONS = {
  ...SHARED,
  selector: { type: 'string', short: 's' },
  styles: { type: 'string' },
  depth: { type: 'string' },
  size: { type: 'string' },
  theme: { type: 'string' },
} as const

export const command: Command = {
  name: 'inspect',
  summary: "prints a story's elements: their selectors, boxes, text and styles",
  help: HELP,
  run: (argv, context) =>
    exitCode('inspect', context, async () => {
      const { values } = parseCommand(argv, OPTIONS)
      if (values.help) {
        context.out(HELP)
        return EXIT.ok
      }
      context.err('melzin inspect: not built yet')
      return EXIT.failed
    }),
}

// `melzin shot`: saves a PNG of a story, or of one element in it, for an AI agent to look at. Not
// built yet: anything but --help says so, and exits with 2.

import { parseCommand, SHARED } from './args.ts'
import { EXIT, exitCode, type Command } from './types.ts'

const HELP = `Usage: melzin shot <story> [-s <selector>] [options]

Saves a PNG of a story, or of one element in it, and prints where, with its size: for an AI agent to
look at the design. The story renders afresh out of sight in headless Chrome, from the files as they
are now. Without -o, the PNG goes in a folder of the system's temporary files, and a new shot of the
same story replaces it.

The image is the frame's size: the size's width, and as tall as the story (the size's height for a
fullscreen story). An agent pays for an image by its area, so a part (-s) or a smaller image (--max)
costs less.

A story is its file and export: src/Poll.stories.ts:AsDesigned. Its id works too, and so does a
design's id from the canvas's address, which names the size and theme. An HTML design is its file.

Exits with 1 when it can't take the shot as asked (no such story, no element matches), 2 when it
can't reach Melzin or a browser.

Options:
  -s, --selector <css>  only this element: the first one the selector matches
      --size <name>     at this size (default: the story's first, like mobile)
      --theme <name>    in this theme (default: the first)
      --max <px>        the image's longest side at most this many px (like --max 1000)
      --scale <n>       image px per CSS px (default 1; 2 for a sharper look at a detail)
  -o, --output <file>   where to save the PNG
      --port <n>        the running Melzin's port (default: found on 4321 to 4340)
      --config <file>   the config, for a Melzin started for the shot
      --json            where it went and its size, as JSON
  -h, --help            print this help`

const OPTIONS = {
  ...SHARED,
  selector: { type: 'string', short: 's' },
  size: { type: 'string' },
  theme: { type: 'string' },
  max: { type: 'string' },
  scale: { type: 'string' },
  output: { type: 'string', short: 'o' },
} as const

export const command: Command = {
  name: 'shot',
  summary: 'saves a PNG of a story, or of one element in it',
  help: HELP,
  run: (argv, context) =>
    exitCode('shot', context, async () => {
      const { values } = parseCommand(argv, OPTIONS)
      if (values.help) {
        context.out(HELP)
        return EXIT.ok
      }
      context.err('melzin shot: not built yet')
      return EXIT.failed
    }),
}

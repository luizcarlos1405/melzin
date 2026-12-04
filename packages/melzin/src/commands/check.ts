// `melzin check`: renders every story out of sight, at each size and in each theme, and says what's
// wrong, for an AI agent or CI. Not built yet: anything but --help says so, and exits with 2.

import { parseCommand, SHARED } from './args.ts'
import { EXIT, exitCode, type Command } from './types.ts'

const HELP = `Usage: melzin check [stories, files or folders…] [options]

Renders each story at each size and in each theme, out of sight in headless Chrome, and says what's
wrong, in a few lines of text: a story that doesn't load (with Vite's reason: the file, line and
error), throws while rendering or fails its play function; script errors and console.error; files
that aren't there; fonts that didn't load; content cut at the frame's edge, text cut off or spilling
out of its box. Notes, which don't fail the check, say when content goes on below a fullscreen
story's frame and when text is too close in color to its background (WCAG AA). It doesn't
type-check: svelte-check does that.

A story is its file and export: src/Poll.stories.ts:AsDesigned (or its id, as the canvas's address
shows it). A story file or a folder checks the stories in it. With none, it checks every story and
every HTML design.

It runs on the Melzin running for the project, or starts one out of sight for the check and stops
it after. MELZIN_BROWSER names the browser: Chrome, Chromium or Edge.

Exits with 1 when it finds problems, 2 when it can't check.

Options:
      --size <names>   only at these sizes: --size mobile,desktop
      --theme <names>  only in these themes: --theme dark
      --quiet          leave the notes out
      --port <n>       the running Melzin's port (default: found on 4321 to 4340)
      --config <file>  the config, for a Melzin started for the check
      --json           the report as JSON
  -h, --help           print this help`

const OPTIONS = {
  ...SHARED,
  size: { type: 'string' },
  theme: { type: 'string' },
  quiet: { type: 'boolean' },
} as const

export const command: Command = {
  name: 'check',
  summary: "renders every story out of sight and says what's wrong: script errors, missing files, broken layout",
  help: HELP,
  run: (argv, context) =>
    exitCode('check', context, async () => {
      const { values } = parseCommand(argv, OPTIONS)
      if (values.help) {
        context.out(HELP)
        return EXIT.ok
      }
      context.err('melzin check: not built yet')
      return EXIT.failed
    }),
}

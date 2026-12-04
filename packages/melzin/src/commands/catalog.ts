// `melzin catalog`: prints what the project's views share, the global styles, the views with their
// props and the icons, for the AI agent that writes views. Not built yet: anything but --help says
// so, and exits with 2.

import { parseCommand, SHARED } from './args.ts'
import { EXIT, exitCode, type Command } from './types.ts'

const HELP = `Usage: melzin catalog [options]

Prints what the project's views share and how to use them, read from the files:
  - the sizes and themes stories show at;
  - the stylesheets the preview file loads, with their variables, classes, @keyframes and fonts;
  - each view the stories show, with its stage, its props, callbacks and snippets (their types and
    docs), and its stories;
  - the icons the views use.
A few lines instead of every file, for the AI agent that writes views.

It reads the files through the Melzin running for the project, since Vite resolves the imports as
the frames do, or starts one out of sight. It opens no browser.

Options:
      --port <n>       the running Melzin's port (default: found on 4321 to 4340)
      --config <file>  the config, for a Melzin started for the catalog
      --json           as JSON
  -h, --help           print this help`

const OPTIONS = {
  ...SHARED,
} as const

export const command: Command = {
  name: 'catalog',
  summary: 'lists what the views share: the global styles, the views with their props, the icons',
  help: HELP,
  run: (argv, context) =>
    exitCode('catalog', context, async () => {
      const { values } = parseCommand(argv, OPTIONS)
      if (values.help) {
        context.out(HELP)
        return EXIT.ok
      }
      context.err('melzin catalog: not built yet')
      return EXIT.failed
    }),
}

// `melzin catalog`: prints what the project's views share, the global styles, the views with their
// props and the icons, for the AI agent that writes views. The Melzin running for the project builds
// it (routes/catalog.ts), since its Vite resolves the imports as the frames do, or one started out of
// sight, with no browser. The text is catalog/format.ts'; --json prints the catalog as it is.

import { formatCatalog } from '../catalog/format.ts'
import type { Catalog } from '../catalog/types.ts'
import { CATALOG_PATH } from '../routes/paths.ts'
import { parseCommand, portOption, SHARED, UsageError } from './args.ts'
import { getJson } from './http.ts'
import { withServer } from './project.ts'
import { CommandError, EXIT, exitCode, type Command } from './types.ts'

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
      const { values, positionals } = parseCommand(argv, OPTIONS)
      if (values.help) {
        context.out(HELP)
        return EXIT.ok
      }
      if (positionals.length > 0) throw new UsageError(`it takes no stories or files, and was given ${positionals.join(' ')}`)
      const port = portOption(values.port)
      const options = { start: true, browser: false, ...(port === undefined ? {} : { port }), ...(values.config === undefined ? {} : { config: values.config }) }
      const catalog = await withServer(context, options, async (server) => {
        const answer = await getJson<Catalog & { error?: unknown }>(new URL(CATALOG_PATH, server.url), context.signal)
        if (answer.status !== 200) {
          const error = typeof answer.body.error === 'string' ? answer.body.error : `${server.url} answered ${answer.status}`
          throw new CommandError(`the catalog couldn't be made: ${error}`, 2)
        }
        return answer.body
      })
      context.out(values.json ? JSON.stringify(catalog, null, 2) : formatCatalog(catalog).trimEnd())
      return EXIT.ok
    }),
}

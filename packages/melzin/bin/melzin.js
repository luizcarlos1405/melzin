#!/usr/bin/env node
// melzin's command. It's committed rather than built, so that a workspace's first install links it
// before the first build, and a build, which deletes dist/, never takes away its link or its mode.

import { existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const cli = new URL('../dist/cli.js', import.meta.url)
if (!existsSync(cli)) {
  console.error(`melzin isn't built: run "bun run build" in ${dirname(dirname(fileURLToPath(import.meta.url)))}`)
  process.exit(1)
}
const { main, flush } = await import(cli.href)
const code = await main(process.argv.slice(2))
// process.exit drops what a pipe hasn't taken yet
await flush()
process.exit(code)

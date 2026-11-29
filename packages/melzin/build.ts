// Builds what tsc doesn't (see tsconfig.build.json): the frame runtime, bundled for the browser with
// Testing Library, which loads only for stories with `play`, and the runtime's Svelte components,
// which the project's own Svelte compiles when a frame loads.

import { cp } from 'node:fs/promises'

const result = await Bun.build({
  entrypoints: ['src/client/frame.ts'],
  outdir: 'dist/client',
  target: 'browser',
  format: 'esm',
  splitting: true,
  naming: { entry: '[name].js', chunk: '[name]-[hash].js' },
})
if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}
for (const name of ['Frame.svelte', 'Layer.svelte']) await cp(`src/client/${name}`, `dist/client/${name}`)

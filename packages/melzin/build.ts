// Builds what tsc doesn't (see tsconfig.build.json): the frame runtime, bundled for the browser with
// Testing Library, which loads only for stories with `play`, and the runtime's Svelte components,
// which the project's own Svelte compiles when a frame loads; the canvas's client and the page that
// makes pictures out of sight, each bundled with the core, and the canvas's stylesheet; and the
// inspector, the script the commands add to a design's page to measure it, as one script (IIFE)
// that the server injects as it is.

import { cp } from 'node:fs/promises'

async function bundle(options: Parameters<typeof Bun.build>[0]): Promise<void> {
  const result = await Bun.build(options)
  if (!result.success) {
    for (const log of result.logs) console.error(log)
    process.exit(1)
  }
}

await bundle({
  entrypoints: ['src/client/frame.ts'],
  outdir: 'dist/client',
  target: 'browser',
  format: 'esm',
  splitting: true,
  naming: { entry: '[name].js', chunk: '[name]-[hash].js' },
})
for (const name of ['Frame.svelte', 'Layer.svelte']) await cp(`src/client/${name}`, `dist/client/${name}`)

await bundle({
  entrypoints: ['src/canvas/client/canvas.ts', 'src/canvas/client/maker.ts'],
  outdir: 'dist/canvas/client',
  target: 'browser',
  format: 'esm',
  naming: { entry: '[name].js' },
})
await cp('src/canvas/client/canvas.css', 'dist/canvas/client/canvas.css')

await bundle({
  entrypoints: ['src/canvas/client/inspector.ts'],
  outdir: 'dist/canvas/client',
  target: 'browser',
  format: 'iife',
  naming: { entry: '[name].js' },
})

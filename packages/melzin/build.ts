// Builds what tsc doesn't (see tsconfig.build.json): the frame runtime, bundled for the browser with
// Testing Library, which loads only for stories with `play`, and the runtime's Svelte components,
// which the project's own Svelte compiles when a frame loads; the canvas's client, the page a design
// opens on by itself and the page that makes pictures out of sight, each bundled with the core, and
// the stylesheet they share; and the inspector, the script the commands add to a design's page to
// measure it, as one script (IIFE) that the server injects as it is.
//
// The canvas's controls are Svelte views (src/canvas/ui, decision 17), compiled here into the
// canvas's script with the Svelte Melzin is built with, never the project's.

import type { BunPlugin } from 'bun'
import { cp } from 'node:fs/promises'
import { compile, compileModule } from 'svelte/compiler'

async function bundle(options: Parameters<typeof Bun.build>[0]): Promise<void> {
  const result = await Bun.build(options)
  if (!result.success) {
    for (const log of result.logs) console.error(log)
    process.exit(1)
  }
}

/**
 * Compiles the canvas's views, and the module that mounts them (a .svelte.ts module, for its runes),
 * for the browser: in runes mode, with no development checks or hot reload, and each view's own
 * styles, if it has any, put in the page by its script, so that the canvas's stylesheet is the only
 * file beside it.
 */
const svelte: BunPlugin = {
  name: 'melzin-svelte',
  setup(build) {
    const typescript = new Bun.Transpiler({ loader: 'ts' })
    // Svelte's runtime asks esm-env whether it runs in development, to make its checks then. Bun
    // answers yes unless NODE_ENV says production, and its "development" condition comes first in
    // esm-env's exports, so adding "production" to the conditions doesn't change the answer. The
    // canvas's Svelte is never in development: a project's frames have their own.
    build.onResolve({ filter: /^esm-env$/ }, () => ({ path: 'esm-env', namespace: 'melzin-esm-env' }))
    build.onLoad({ filter: /^esm-env$/, namespace: 'melzin-esm-env' }, () => ({
      contents: 'export const BROWSER = true\nexport const DEV = false\nexport const NODE = false\n',
      loader: 'js',
    }))
    build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
      const { js } = compile(await Bun.file(path).text(), { filename: path, generate: 'client', runes: true, css: 'injected' })
      return { contents: js.code, loader: 'js' }
    })
    build.onLoad({ filter: /\.svelte\.ts$/ }, async ({ path }) => {
      const { js } = compileModule(typescript.transformSync(await Bun.file(path).text()), { filename: path, generate: 'client' })
      return { contents: js.code, loader: 'js' }
    })
  },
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
  entrypoints: ['src/canvas/client/canvas.ts', 'src/canvas/client/opened.ts', 'src/canvas/client/maker.ts'],
  outdir: 'dist/canvas/client',
  target: 'browser',
  format: 'esm',
  naming: { entry: '[name].js' },
  plugins: [svelte],
})
await cp('src/canvas/client/canvas.css', 'dist/canvas/client/canvas.css')

await bundle({
  entrypoints: ['src/canvas/client/inspector.ts'],
  outdir: 'dist/canvas/client',
  target: 'browser',
  format: 'iife',
  naming: { entry: '[name].js' },
})

// The chores app's backend, a thin shell around chores.ts (decision 12): it keeps the chores, answers
// the API with what the core decides, and serves the page. Bun's bundler builds the page, with its
// Svelte plugin, from the same component files that Melzin's own Vite server builds for the canvas.

import { join } from 'node:path'
import { SveltePlugin } from 'bun-plugin-svelte'
import { addChore, changeChore, readChange, readNewChore, STARTING_CHORES } from './chores.ts'
import type { ChoresData } from './src/contract.ts'

/** The page, built: index.html, and the script and stylesheet it names, by path. */
interface Page {
  html: Blob
  files: Map<string, Blob>
}

/** Builds the page in memory. The poll's server has the same build, and says why it isn't an HTML import. */
export async function buildPage(development: boolean): Promise<Page> {
  const result = await Bun.build({
    entrypoints: [join(import.meta.dir, 'index.html')],
    target: 'browser',
    publicPath: '/',
    // Whitespace in development too, or the page would keep spaces that production and the canvas don't.
    minify: development ? { whitespace: true } : true,
    sourcemap: development ? 'linked' : 'none',
    // Without it, a production build would run Svelte's development runtime.
    define: { 'process.env.NODE_ENV': JSON.stringify(development ? 'development' : 'production') },
    plugins: [SveltePlugin({ development })],
  })
  const files = new Map<string, Blob>(result.outputs.map((output) => [output.path.replace(/^\.\//, '/'), output]))
  const html = files.get('/index.html')
  if (html === undefined) throw new Error('Bun.build made no index.html')
  files.delete('/index.html')
  return { html, files }
}

export interface ChoresServerOptions {
  /** Defaults to 3000; 0 picks a free port. */
  port?: number
  /** Defaults to localhost, so only this machine reaches it. */
  hostname?: string
  /** Builds the page for development, and again on each load of it. Defaults to NODE_ENV !== 'production'. */
  development?: boolean
  /** What builds the page: buildPage, unless a test counts the builds with its own. */
  buildPage?: (development: boolean) => Promise<Page>
}

function json(body: ChoresData | { error: string }, status = 200): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** Builds the page, then starts the server, so a page that's broken fails before it listens. */
export async function createChoresServer(options: ChoresServerOptions = {}) {
  let chores = STARTING_CHORES
  const development = options.development ?? process.env.NODE_ENV !== 'production'
  const build = options.buildPage ?? buildPage
  let page = await build(development)

  return Bun.serve({
    port: options.port ?? 3000,
    hostname: options.hostname ?? 'localhost',
    development,
    routes: {
      '/': {
        GET: async () => {
          // In development, loading the page builds it again from the files as they are now.
          if (development) page = await build(development)
          return new Response(page.html, { headers: { 'Cache-Control': 'no-cache' } })
        },
      },
      '/api/chores': {
        GET: () => json({ chores }),
        POST: async (request) => {
          const read = readNewChore(request.headers.get('Content-Type'), await request.text())
          if (!read.ok) return json({ error: read.error }, read.status)
          chores = addChore(chores, read.asked, crypto.randomUUID())
          return json({ chores })
        },
      },
      '/api/chores/toggle': {
        POST: async (request) => {
          const body = await request.text()
          const read = readChange(chores, request.headers.get('Content-Type'), body)
          if (!read.ok) return json({ error: read.error }, read.status)
          chores = changeChore(chores, read.asked)
          return json({ chores })
        },
      },
    },
    // The page's files, whose names change with their content, so a browser can keep them for good.
    fetch: (request) => {
      const file = page.files.get(new URL(request.url).pathname)
      if (file === undefined || (request.method !== 'GET' && request.method !== 'HEAD')) return new Response('Not found', { status: 404 })
      return new Response(file, { headers: { 'Cache-Control': development ? 'no-cache' : 'public, max-age=31536000, immutable' } })
    },
  })
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3000)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`PORT must be a port number, like 3000, and ${JSON.stringify(process.env.PORT)} isn't one`)
    process.exit(1)
  }
  const server = await createChoresServer({ port })
  console.log(`Chores app on ${server.url}${server.development ? ' (development: reload the page to build it again)' : ''}`)
}

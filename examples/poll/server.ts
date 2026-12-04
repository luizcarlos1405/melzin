// The poll app's backend, a thin shell around poll.ts (decision 12): it keeps the counts, answers the
// API with what the core decides, and serves the page. Bun's bundler builds the page, with its Svelte
// plugin, from the same component files that Melzin's own Vite server builds for the canvas.

import { join } from 'node:path'
import { SveltePlugin } from 'bun-plugin-svelte'
import { countVote, definePoll, MEETUP_POLL, readVote, toPollData, type Counts, type PollDefinition } from './poll.ts'
import { formatRevision, REVISION_HEADER } from './src/revision.ts'

/** The page, built. */
export interface Page {
  /** index.html, which names its script and stylesheet by their hashed paths. */
  html: Blob
  /** The script and the stylesheet by path, like /chunk-6zcd9ebq.js, and in development the script's source map. */
  files: Map<string, Blob>
}

/**
 * Builds index.html, its script and its styles, in memory. The server calls Bun.build itself, rather
 * than serving an HTML import with bunfig.toml's [serve.static] plugins, because Bun reads bunfig.toml
 * from the current directory only: run from anywhere else, as `bun test` at the repository's root,
 * the page would be bundled without the plugin, and only the browser would notice.
 */
export async function buildPage(development: boolean): Promise<Page> {
  const mode = development ? 'development' : 'production'
  const result = await Bun.build({
    entrypoints: [join(import.meta.dir, 'index.html')],
    target: 'browser',
    publicPath: '/',
    // The plugin keeps Svelte's whitespace unless whitespace is minified, so development minifies it
    // too: the page then renders as it does in production, and on Melzin's canvas.
    minify: development ? { whitespace: true } : true,
    sourcemap: development ? 'linked' : 'none',
    // Both. Bun.build takes the `development` condition unless NODE_ENV is "production", here or in
    // its environment, so a production build made under `bun test` would ship Svelte's development
    // runtime; and without the `production` condition, esm-env checks NODE_ENV in the browser instead.
    define: { 'process.env.NODE_ENV': JSON.stringify(mode) },
    conditions: [mode],
    // `development` compiles the components with Svelte's development checks. A plugin keeps each
    // component's CSS only until its build reads it, so each build gets its own.
    plugins: [SveltePlugin({ development })],
  })
  const files = new Map<string, Blob>(result.outputs.map((output) => [output.path.replace(/^\.\//, '/'), output]))
  const html = files.get('/index.html')
  if (html === undefined) throw new Error('Bun.build made no index.html')
  files.delete('/index.html')
  return { html, files }
}

export interface PollServerOptions {
  /** Defaults to 3000; 0 picks a free port. */
  port?: number
  /** Defaults to localhost, so only this machine reaches it. */
  hostname?: string
  /** The question and options. Defaults to MEETUP_POLL. */
  poll?: PollDefinition
  /** The votes to start from. Defaults to none. */
  counts?: Counts
  /** Builds the page for development, and again on each load of it. Defaults to NODE_ENV !== 'production'. */
  development?: boolean
  /** What builds the page: buildPage, unless a test counts the builds with its own. */
  buildPage?: (development: boolean) => Promise<Page>
}

const NO_STORE = { 'Cache-Control': 'no-store' }

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { ...NO_STORE, ...headers } })
}

type Handler = (request: Request) => Response | Promise<Response>

/** A 405, with the methods the path takes. */
function notAllowed(allow: string): Response {
  return new Response(`Method not allowed: use ${allow}`, { status: 405, headers: { Allow: allow, ...NO_STORE } })
}

/** A path's handlers by method. Any other method is a 405, so a POST to the page neither serves it nor builds it. */
function methods(handlers: Record<string, Handler>): Handler {
  const allow = Object.keys(handlers).join(', ')
  return (request) => handlers[request.method]?.(request) ?? notAllowed(allow)
}

/** Checks the poll and builds the page, then starts the server, so a poll or a page that's broken fails before it listens. */
export async function createPollServer(options: PollServerOptions = {}) {
  const poll = definePoll(options.poll ?? MEETUP_POLL)
  let counts: Counts = options.counts ?? {}
  const development = options.development ?? process.env.NODE_ENV !== 'production'
  const build = options.buildPage ?? buildPage
  let page = await build(development)
  // Which counts an answer shows, for the page to order answers by: when this server started, then
  // the votes it has counted since.
  const started = Date.now()
  let counted = 0
  const answer = () => json(toPollData(poll, counts), 200, { [REVISION_HEADER]: formatRevision({ started, counted }) })

  const serve = (blob: Blob, cacheControl: string) => new Response(blob, { headers: { 'Content-Type': blob.type, 'Cache-Control': cacheControl } })
  const load = async () => {
    // In development, loading the page builds it again from the files as they are now.
    if (development) page = await build(development)
    return serve(page.html, 'no-cache')
  }
  const vote = async (request: Request) => {
    const read = readVote(poll, request.headers.get('Content-Type'), await request.text())
    if (!read.ok) return json({ error: read.error }, read.status)
    counts = countVote(counts, read.vote)
    counted += 1
    return answer()
  }

  return Bun.serve({
    port: options.port ?? 3000,
    hostname: options.hostname ?? 'localhost',
    development,
    // A HEAD gets what a GET would, and Bun sends it without the body.
    routes: {
      '/': methods({ GET: load, HEAD: load }),
      '/api/poll': methods({ GET: answer, HEAD: answer }),
      '/api/poll/votes': methods({ POST: vote }),
    },
    // The page's files, to GET and HEAD, whose names change with their content, so a browser can keep
    // them for good. Any other path is a 404.
    fetch: (request) => {
      const found = page.files.get(new URL(request.url).pathname)
      if (found === undefined) return new Response('Not found', { status: 404, headers: NO_STORE })
      if (request.method !== 'GET' && request.method !== 'HEAD') return notAllowed('GET, HEAD')
      return serve(found, development ? 'no-cache' : 'public, max-age=31536000, immutable')
    },
  })
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3000)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`PORT must be a port number, like 3000, and ${JSON.stringify(process.env.PORT)} isn't one`)
    process.exit(1)
  }
  const server = await createPollServer({ port })
  console.log(`Poll app on ${server.url}${server.development ? ' (development: reload the page to build it again)' : ''}`)
}

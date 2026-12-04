// The server's side of the commands: the health route, which says which Melzin answers, and the
// commands' routes, each with its own method, which answer only this machine.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rm } from 'node:fs/promises'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { VERSION } from '../src/package.ts'
import { sendJson } from '../src/routes/http.ts'
import { commandRoutes, fromThisMachine, type RoutesContext } from '../src/routes/index.ts'
import { CATALOG_PATH, CHECK_PATH, HEALTH_PATH, INSPECT_PATH, SHOT_PATH } from '../src/routes/paths.ts'
import { startServer, type MelzinServer } from '../src/server.ts'
import { HOOK_TIMEOUT, TEST_TIMEOUT, makeProject } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

describe("the commands' routes", () => {
  test('answer only this machine', () => {
    const from = (remoteAddress: string | undefined) => fromThisMachine({ socket: { remoteAddress } } as IncomingMessage)
    expect(['127.0.0.1', '127.1.2.3', '::1', '::ffff:127.0.0.1'].map(from)).toEqual([true, true, true, true])
    expect(['192.168.1.5', '::ffff:192.168.1.5', '10.0.0.1', 'fe80::1', undefined].map(from)).toEqual([false, false, false, false, false])
  })

  // Through an address of this machine on its network, when it has one
  const lan = Object.values(networkInterfaces())
    .flat()
    .find((each) => each?.family === 'IPv4' && !each.internal)?.address
  test.skipIf(lan === undefined)('and refuse the network', async () => {
    const routes = commandRoutes({ version: VERSION, root: '/app', configFile: () => undefined } as unknown as RoutesContext)
    const server = createServer((request, response) => {
      if (!routes.handle(request, response)) sendJson(response, 404, {})
    })
    await new Promise<void>((done) => server.listen(0, '0.0.0.0', done))
    const port = (server.address() as AddressInfo).port
    try {
      const local = await fetch(`http://127.0.0.1:${port}${HEALTH_PATH}`)
      expect(local.status).toBe(200)
      const network = await fetch(`http://${lan}:${port}${HEALTH_PATH}`)
      expect(network.status).toBe(403)
      expect(await network.json()).toEqual({ error: "Melzin's commands answer only requests from this machine" })
    } finally {
      await routes.close()
      await new Promise<void>((done) => server.close(() => done()))
    }
  })
})

describe('a Melzin for the commands', () => {
  const PROJECT = {
    'melzin.config.js': 'export default {}\n',
    'src/Note.svelte': '<script>let { text } = $props()</script>\n<p>{text}</p>\n',
    'src/Note.stories.js': "import Note from './Note.svelte'\nexport default { component: Note, args: { text: 'Hi' } }\nexport const Typical = {}\n",
  }
  let root: string
  let server: MelzinServer

  beforeAll(async () => {
    root = await makeProject(PROJECT)
    server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('says which Melzin it is', async () => {
    const answer = await fetch(new URL(HEALTH_PATH, server.url))
    expect(answer.status).toBe(200)
    expect(answer.headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(await answer.json()).toEqual({ melzin: VERSION, root, config: join(root, 'melzin.config.js'), pid: process.pid })
    const head = await fetch(new URL(HEALTH_PATH, server.url), { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')
  })

  test("answers the commands' routes, each with its own method", async () => {
    for (const path of [CHECK_PATH, SHOT_PATH, INSPECT_PATH]) {
      const wrong = await fetch(new URL(path, server.url))
      expect([wrong.status, wrong.headers.get('allow'), await wrong.json()]).toEqual([405, 'POST', { error: `${path} takes POST` }])
      // The route's own answer, whatever it is once built: no browser here, and nothing asked
      const answer = await fetch(new URL(path, server.url), { method: 'POST', body: '{}' })
      await answer.arrayBuffer()
      expect([404, 405]).not.toContain(answer.status)
    }
    const wrong = await fetch(new URL(CATALOG_PATH, server.url), { method: 'POST' })
    expect([wrong.status, wrong.headers.get('allow'), await wrong.json()]).toEqual([405, 'GET, HEAD', { error: `${CATALOG_PATH} takes GET and HEAD` }])
    const catalog = await fetch(new URL(CATALOG_PATH, server.url))
    await catalog.arrayBuffer()
    expect([404, 405]).not.toContain(catalog.status)
  })
})

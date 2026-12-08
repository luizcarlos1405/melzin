// The API and the page's files, from the real server on a free port. Each test gets a fresh server,
// with the production build, so the chores don't depend on the tests' order.

import { afterEach, beforeEach, expect, test } from 'bun:test'
import { STARTING_CHORES } from '../chores.ts'
import { createChoresServer } from '../server.ts'
import type { ChoresData } from '../src/contract.ts'

let server: Awaited<ReturnType<typeof createChoresServer>>

beforeEach(async () => {
  server = await createChoresServer({ port: 0, hostname: '127.0.0.1', development: false })
})

afterEach(async () => {
  await server.stop(true)
})

const get = (path: string) => fetch(new URL(path, server.url))
const post = (path: string, body: unknown, type = 'application/json') =>
  fetch(new URL(path, server.url), { method: 'POST', headers: { 'Content-Type': type }, body: JSON.stringify(body) })
const chores = async (response: Response) => ((await response.json()) as ChoresData).chores

test('GET /api/chores answers the chores, never cached', async () => {
  const response = await get('/api/chores')
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(await chores(response)).toEqual(STARTING_CHORES)
})

test('POST /api/chores/toggle takes what a row sends, once or twice, and answers all the chores', async () => {
  const ticked = STARTING_CHORES.map((chore) => (chore.id === 'bins' ? { ...chore, done: true } : chore))
  for (let time = 0; time < 2; time++) {
    const response = await post('/api/chores/toggle', { choreId: 'bins', done: true })
    expect(response.status).toBe(200)
    expect(await chores(response)).toEqual(ticked)
  }
  expect(await chores(await get('/api/chores'))).toEqual(ticked)
})

test('POST /api/chores takes what the form sends, and answers all the chores, the new ones with ids of their own', async () => {
  await post('/api/chores', { title: 'Mop the kitchen', priority: 'high' })
  const answer = await chores(await post('/api/chores', { title: 'Mop the kitchen', priority: 'high' }))
  expect(answer).toEqual([
    ...STARTING_CHORES,
    { id: expect.any(String), title: 'Mop the kitchen', done: false, priority: 'high' },
    { id: expect.any(String), title: 'Mop the kitchen', done: false, priority: 'high' },
  ])
  expect(new Set(answer.map((chore) => chore.id)).size).toBe(7)
  // And a new one can be ticked off.
  const { id } = answer[6]!
  expect((await chores(await post('/api/chores/toggle', { choreId: id, done: true })))[6]?.done).toBe(true)
})

test('a request it refuses says why, and changes nothing', async () => {
  const refused = [
    [await post('/api/chores/toggle', { choreId: 'nope', done: true }), 400, "choreId must be a chore's id"],
    [await post('/api/chores', { title: ' ', priority: 'low' }), 400, 'title must say what needs doing'],
    [await post('/api/chores', { title: 'Mop', priority: 'low' }, 'text/plain'), 415, 'send JSON with Content-Type: application/json'],
  ] as const
  for (const [response, status, error] of refused) {
    expect({ status: response.status, body: await response.json() }).toEqual({ status, body: { error } })
  }
  expect(await chores(await get('/api/chores'))).toEqual(STARTING_CHORES)
})

test("/ serves the built page, and its script and stylesheet are kept for good; the sources aren't served", async () => {
  const response = await get('/')
  expect(response.headers.get('content-type')).toContain('text/html')
  expect(response.headers.get('cache-control')).toBe('no-cache')
  const html = await response.text()
  const files = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map(([, path]) => path!)
  expect(files.map((path) => path.replace(/-[a-z0-9]+\./, '-hash.')).sort()).toEqual(['/chunk-hash.css', '/chunk-hash.js'])
  for (const path of files) {
    const file = await get(path)
    expect({ path, status: file.status, kept: file.headers.get('cache-control') }).toEqual({ path, status: 200, kept: 'public, max-age=31536000, immutable' })
    expect(file.headers.get('content-type')).toContain(path.endsWith('.js') ? 'javascript' : 'text/css')
  }
  for (const path of ['/index.html', '/server.ts', '/src/main.svelte.ts', '/nope']) expect({ path, status: (await get(path)).status }).toEqual({ path, status: 404 })
})

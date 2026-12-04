// The API and the page's files, from the real server on a free port. Each test gets a fresh server,
// with the production build, so the counts don't depend on the tests' order.

import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { networkInterfaces } from 'node:os'
import { MEETUP_POLL, toPollData, type PollDefinition } from '../poll.ts'
import { buildPage, createPollServer } from '../server.ts'
import type { PollData } from '../src/contract.ts'
import { readRevision } from '../src/revision.ts'

let server: Awaited<ReturnType<typeof createPollServer>>

beforeEach(async () => {
  server = await createPollServer({ port: 0, hostname: '127.0.0.1', development: false, counts: { pizza: 2, tacos: 1, sushi: 0 } })
})

afterEach(async () => {
  await server.stop(true)
})

const url = (path: string, on = server) => new URL(path, on.url).href

function vote(body: string, type: string | null = 'application/json', on = server): Promise<Response> {
  return fetch(url('/api/poll/votes', on), { method: 'POST', headers: type === null ? {} : { 'Content-Type': type }, body })
}

async function shown(on = server): Promise<PollData> {
  return (await (await fetch(url('/api/poll', on))).json()) as PollData
}

describe('poll API', () => {
  test('GET /api/poll answers what the view shows, never cached', async () => {
    const response = await fetch(url('/api/poll'))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual(toPollData(MEETUP_POLL, { pizza: 2, tacos: 1, sushi: 0 }))
  })

  test("POST /api/poll/votes takes the view's vote payload, counts it and answers what the view shows next", async () => {
    const response = await vote(JSON.stringify({ optionId: 'sushi' }))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const body = (await response.json()) as PollData
    expect(body.options.map((option) => [option.id, option.votes])).toEqual([
      ['pizza', '2'],
      ['tacos', '1'],
      ['sushi', '1'],
    ])
    expect(body.totalLabel).toBe('4 votes')
    expect(await shown()).toEqual(body)
  })

  test('each answer says which counts it shows: when the server started, then the votes it has counted', async () => {
    const revision = async (response: Promise<Response>) => readRevision((await response).headers.get('Poll-Revision'))
    const first = await revision(fetch(url('/api/poll')))
    if (first === undefined) throw new Error('GET /api/poll has no Poll-Revision header')
    expect(first.counted).toBe(0)
    expect(Math.abs(first.started - Date.now())).toBeLessThan(60_000)
    const counted = { started: first.started, counted: 1 }
    expect(await revision(vote('{"optionId":"pizza"}'))).toEqual(counted)
    expect(await revision(fetch(url('/api/poll')))).toEqual(counted)
    // A vote it refuses counts nothing, and its answer has no revision.
    expect(await revision(vote('{"optionId":"burgers"}'))).toBeUndefined()
    expect(await revision(fetch(url('/api/poll')))).toEqual(counted)
  })

  test('a bad option is a 400 with an error, and changes nothing', async () => {
    const before = await shown()
    for (const body of [
      JSON.stringify({ optionId: 'burgers' }),
      JSON.stringify({ optionId: '__proto__' }),
      JSON.stringify({ optionId: 'toString' }),
      JSON.stringify({ optionId: 1 }),
      JSON.stringify({ optionId: 'Pizza' }),
      JSON.stringify({ option: 'pizza' }),
      JSON.stringify({}),
      JSON.stringify(null),
      JSON.stringify(['pizza']),
      'not json',
      '',
    ]) {
      const response = await vote(body)
      expect({ body, status: response.status }).toEqual({ body, status: 400 })
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(((await response.json()) as { error: unknown }).error).toBeString()
    }
    expect(await shown()).toEqual(before)
  })

  test('the error names the options the poll has', async () => {
    expect(await (await vote(JSON.stringify({ optionId: 'burgers' }))).json()).toEqual({ error: 'optionId must be one of pizza, tacos, sushi' })
  })

  test('votes must be JSON: a cross-site form or a no-cors fetch would be text/plain or a form', async () => {
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', null]) {
      const response = await vote('{"optionId":"pizza"}', type)
      expect({ type, status: response.status }).toEqual({ type, status: 415 })
    }
    expect((await shown()).options[0]?.votes).toBe('2')
    expect((await vote('{"optionId":"pizza"}', 'application/json; charset=utf-8')).status).toBe(200)
  })

  test('only POST counts votes, and only at /api/poll/votes: another method is a 405 that says which it takes', async () => {
    for (const method of ['GET', 'HEAD', 'PUT', 'DELETE', 'PATCH']) {
      const response = await fetch(url('/api/poll/votes'), { method })
      expect({ method, status: response.status, allow: response.headers.get('allow') }).toEqual({ method, status: 405, allow: 'POST' })
    }
    for (const method of ['POST', 'PUT', 'DELETE']) {
      const response = await fetch(url('/api/poll'), { method, headers: { 'Content-Type': 'application/json' }, body: '{"optionId":"pizza"}' })
      expect({ method, status: response.status, allow: response.headers.get('allow') }).toEqual({ method, status: 405, allow: 'GET, HEAD' })
    }
    expect((await shown()).totalLabel).toBe('3 votes')
    const head = await fetch(url('/api/poll'), { method: 'HEAD' })
    expect({ status: head.status, type: head.headers.get('content-type'), body: await head.text() }).toEqual({ status: 200, type: 'application/json;charset=utf-8', body: '' })
  })

  test('another poll: its own options, in its order, whatever the starting counts name', async () => {
    const poll: PollDefinition = {
      question: 'Where to next?',
      options: [
        { id: 'beach', label: 'The beach', emoji: '🏖️' },
        { id: 'hills', label: 'The hills', emoji: '⛰️' },
      ],
    }
    const other = await createPollServer({ port: 0, hostname: '127.0.0.1', development: false, poll, counts: { hills: 3, pizza: 9 } })
    try {
      expect(await shown(other)).toEqual(toPollData(poll, { hills: 3 }))
      expect(((await (await vote('{"optionId":"beach"}', 'application/json', other)).json()) as PollData).totalLabel).toBe('4 votes')
      expect(await (await vote('{"optionId":"pizza"}', 'application/json', other)).json()).toEqual({ error: 'optionId must be one of beach, hills' })
    } finally {
      await other.stop(true)
    }
  })

  test('listens on localhost only, unless told where', async () => {
    const local = await createPollServer({ port: 0, development: false })
    try {
      expect(local.url.hostname).toBe('localhost')
      expect((await fetch(new URL('/api/poll', local.url))).status).toBe(200)
      // At another of this machine's addresses, as another machine would ask: nothing listens there.
      const address = Object.values(networkInterfaces())
        .flat()
        .find((info) => info?.family === 'IPv4' && !info.internal)?.address
      if (address !== undefined) {
        const reached = await fetch(`http://${address}:${local.port}/api/poll`).then(
          () => true,
          () => false,
        )
        expect({ address, reached }).toEqual({ address, reached: false })
      }
    } finally {
      await local.stop(true)
    }
  })

  test("a poll with two options that share an id doesn't start", async () => {
    const poll: PollDefinition = { question: 'Lunch?', options: [...MEETUP_POLL.options, { id: 'pizza', label: 'Pizza again', emoji: '🍕' }] }
    await expect(createPollServer({ port: 0, hostname: '127.0.0.1', development: false, poll })).rejects.toThrow('the id "pizza"')
  })
})

describe('the page', () => {
  test('/ serves the built page, which links its hashed script and stylesheet', async () => {
    const response = await fetch(url('/'))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(response.headers.get('cache-control')).toBe('no-cache')
    const html = await response.text()
    expect(html).toContain('<div id="header"></div>')
    expect(html).toContain('<div id="poll"></div>')
    expect(html).not.toContain('main.svelte.ts')
    expect(/<script type="module"[^>]* src="\/chunk-[a-z0-9]+\.js">/.test(html)).toBe(true)
    expect(/<link rel="stylesheet"[^>]* href="\/chunk-[a-z0-9]+\.css">/.test(html)).toBe(true)
  })

  test("the page's files are served with their types, and kept for good, since their names change with them", async () => {
    const html = await (await fetch(url('/'))).text()
    const script = /src="(\/chunk-[a-z0-9]+\.js)"/.exec(html)?.[1] ?? ''
    const styles = /href="(\/chunk-[a-z0-9]+\.css)"/.exec(html)?.[1] ?? ''
    const js = await fetch(url(script))
    expect(js.status).toBe(200)
    expect(js.headers.get('content-type')).toContain('javascript')
    expect(js.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    const css = await fetch(url(styles))
    expect(css.status).toBe(200)
    expect(css.headers.get('content-type')).toContain('text/css')
    expect(css.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    // app.css, and each view's own <style>, scoped to it.
    const text = await css.text()
    expect(text).toContain('--brand-600:')
    expect(text).toMatch(/\.poll\.svelte-[a-z0-9]+\s*\{/)
    expect(text).toMatch(/\.bar\.svelte-[a-z0-9]+\s*\{/)
  })

  test("anything else is a 404, whatever the method: the sources, the HTML by its name, and a file that isn't there", async () => {
    for (const path of ['/index.html', '/src/main.svelte.ts', '/src/Poll.svelte', '/src/app.css', '/server.ts', '/package.json', '/chunk-nothere.js', '/nope', '/favicon.ico']) {
      for (const method of ['GET', 'POST']) {
        expect({ path, method, status: (await fetch(url(path), { method })).status }).toEqual({ path, method, status: 404 })
      }
    }
  })

  test('the page and its files answer GET and HEAD only: another method is a 405, and builds nothing', async () => {
    let builds = 0
    const counting = (development: boolean) => {
      builds += 1
      return buildPage(development)
    }
    const dev = await createPollServer({ port: 0, hostname: '127.0.0.1', development: true, buildPage: counting })
    try {
      const html = await (await fetch(url('/', dev))).text()
      const script = /src="(\/chunk-[a-z0-9]+\.js)"/.exec(html)?.[1] ?? ''
      for (const path of ['/', script]) {
        const head = await fetch(url(path, dev), { method: 'HEAD' })
        expect({ path, status: head.status, body: await head.text() }).toEqual({ path, status: 200, body: '' })
        expect(head.headers.get('content-type')).toContain(path === '/' ? 'text/html' : 'javascript')
        for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']) {
          const response = await fetch(url(path, dev), { method })
          expect({ path, method, status: response.status, allow: response.headers.get('allow') }).toEqual({ path, method, status: 405, allow: 'GET, HEAD' })
        }
      }
      // Built when it started, then for the GET and the HEAD of the page: no other method built it.
      expect(builds).toBe(3)
    } finally {
      await dev.stop(true)
    }
  })

  test('development serves source maps, and a page built again from the same files has the same names', async () => {
    const dev = await createPollServer({ port: 0, hostname: '127.0.0.1', development: true })
    try {
      const html = await (await fetch(url('/', dev))).text()
      const script = /src="(\/chunk-[a-z0-9]+\.js)"/.exec(html)?.[1] ?? ''
      const js = await fetch(url(script, dev))
      expect(js.headers.get('cache-control')).toBe('no-cache')
      const map = /\/\/# sourceMappingURL=(\S+)\s*$/.exec(await js.text())?.[1]
      expect(map).toBe(`${script}.map`)
      expect((await fetch(url(`${script}.map`, dev))).status).toBe(200)
      expect(await (await fetch(url('/', dev))).text()).toBe(html)
    } finally {
      await dev.stop(true)
    }
  })

  test('development builds the page again for each load, and serves that build; production builds it once', async () => {
    for (const development of [true, false]) {
      // A builder that counts its builds, and names each in its page.
      let builds = 0
      const buildPage = async () => ({ html: new Blob([`build ${++builds}`], { type: 'text/html' }), files: new Map<string, Blob>() })
      const other = await createPollServer({ port: 0, hostname: '127.0.0.1', development, buildPage })
      try {
        const loads = [await (await fetch(url('/', other))).text(), await (await fetch(url('/', other))).text()]
        expect({ development, builds, loads }).toEqual(
          development ? { development, builds: 3, loads: ['build 2', 'build 3'] } : { development, builds: 1, loads: ['build 1', 'build 1'] },
        )
      } finally {
        await other.stop(true)
      }
    }
  })
})

// no-network in one file, written here: what it flags in a view, what it leaves alone and what it says, and
// what a module's functions reach. What that makes of the views that import them is in rules-follow.test.ts.

import { describe, expect, test } from 'bun:test'
import { readSource } from '../src/analyzer/index.ts'
import type { ImportedName } from '../src/analyzer/rules/script/network.ts'
import { broken, findings, view } from './rules-helpers.ts'

test.each([
  "fetch('/polls')",
  "window.fetch('/polls')",
  'const load = fetch',
  'const load = window.fetch.bind(window)',
  'const request = new XMLHttpRequest()',
  "const live = new WebSocket('/live')",
  "const live = new window.EventSource('/live')",
  "navigator.sendBeacon('/seen')",
  // A file made from an address of the app's, or with a request of its own
  "const report = async () => (await fetch('/report.pdf')).blob()",
  'const report = (id: string) => fetch(`/reports/${id}`).then((response) => response.blob())',
  "const report = async (href: string) => (await fetch(href, { method: 'POST' })).blob()",
  'const report = async (href: string) => (await fetch(href)).json()',
])('flags %s', async (script) => expect(await broken(view(script))).toEqual(['no-network']))

test.each([
  "import { fetch } from './polls.ts'\nfetch()",
  'const load = (fetch: () => void) => fetch()',
  'const api = { fetch: 1 }\nconst a = api.fetch',
  "const isBrowser = typeof fetch === 'function'",
  'let live: WebSocket | undefined',
  // They open no connection
  'const isOpen = (live: { readyState: number }) => live.readyState === WebSocket.OPEN',
  'const isLive = (value: unknown) => value instanceof WebSocket',
  // A data: URL the view has, as a file for a callback
  'const cropped = async (canvas: HTMLCanvasElement) => (await fetch(canvas.toDataURL())).blob()',
  'const cropped = (picture: { url: string }) => fetch(picture.url).then((response) => response.blob())',
  'const cropped = async (url: string) => { const response = await fetch(url); return response.blob() }',
])('leaves %s alone', async (script) => expect(await broken(view(script))).toEqual([]))

test('it looks in the markup too', async () => {
  expect(await broken(`<button onclick={() => fetch('/votes', { method: 'POST' })}>Vote</button>`)).toEqual(['no-network'])
})

test.each([
  ["fetch('/polls')", 'fetch()'],
  ["new WebSocket('/live')", 'new WebSocket()'],
  ["navigator.sendBeacon('/seen')", 'navigator.sendBeacon()'],
])('%s: the message has the fix', async (script, what) => {
  expect((await findings(view(script))).map((each) => each.message)).toEqual([`${what} reaches the network, which a view leaves to its host. Take the data as props, and send changes out through a callback, like onsave({ name }).`])
})

describe("a module's functions", () => {
  /** What each of its exports is: the call it makes, or the names it uses from other modules, or the one it exports again. */
  async function exportsOf(source: string): Promise<Record<string, string | string[]>> {
    const { byName, all } = (await readSource('src/module.ts', source, ''))!.exports!
    const from = ({ specifier, name }: ImportedName) => `${name} from ${specifier}`
    const exported = [...byName].map(([name, each]) => [name, 'calls' in each ? each.calls.what : 'uses' in each ? each.uses.map(from) : from(each)])
    return Object.fromEntries(all.length === 0 ? exported : [...exported, ['*', all]])
  }

  test('reach the network by themselves, or through others of the module, one by one', async () => {
    const source = `
const send = (path: string) => fetch(path, { method: 'POST' })
export const vote = (id: string) => send('/votes/' + id)
export const voteAll = (ids: string[]) => ids.map(vote)
export async function load(id: string): Promise<Response>
export async function load(id: string) { return fetch('/polls/' + id) }
export default () => new EventSource('/live')
export const label = (votes: number) => votes + ' votes'
export const LIMIT = 10`
    expect(await exportsOf(source)).toEqual({ vote: 'fetch()', voteAll: 'fetch()', load: 'fetch()', default: 'new EventSource()', label: [], LIMIT: [] })
  })

  test('use what they import from others, by the names it has there', async () => {
    const source = `
import send, { get as load } from './http.ts'
import { plural } from './text.ts'
const post = (path: string) => send(path)
export const vote = () => post('/votes')
export const polls = () => load('/polls')
export const label = (votes: number) => plural('vote', votes)
// Its own load, not the imported one
export const retry = (load: () => void) => load()`
    expect(await exportsOf(source)).toEqual({ vote: ['default from ./http.ts'], polls: ['get from ./http.ts'], label: ['plural from ./text.ts'], retry: [] })
  })

  test('can use each other', async () => {
    const source = `
import { send } from './http.ts'
export const open = (retry = true): void => (retry ? close() : send())
export const close = () => open(false)`
    expect(await exportsOf(source)).toEqual({ open: ['send from ./http.ts'], close: ['send from ./http.ts'] })
  })

  test("are followed, and a class's methods and an object's aren't", async () => {
    const source = `
export class Polls { load() { return fetch('/polls') } }
export const polls = { load: () => fetch('/polls') }`
    expect(await exportsOf(source)).toEqual({ Polls: [], polls: [] })
  })

  test("can be another module's, exported again", async () => {
    const source = `
import { load } from './polls.ts'
import close from './close.ts'
export { load as open, close as default }
export { default as vote } from './vote.ts'
export * as live from './live.ts'
export * from './more.ts'
export type { Poll } from './types.ts'`
    expect(await exportsOf(source)).toEqual({ open: 'load from ./polls.ts', default: 'default from ./close.ts', vote: 'default from ./vote.ts', live: '* from ./live.ts', '*': ['./more.ts'] })
  })
})

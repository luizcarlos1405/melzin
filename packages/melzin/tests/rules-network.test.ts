// no-network in a view written here: what it flags, what it leaves alone, and what it says.

import { expect, test } from 'bun:test'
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

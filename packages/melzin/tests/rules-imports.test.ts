// no-app-imports in one file, written here: what it flags in a view, what it leaves alone and what it says,
// and what a module loads. What counts in the files a view imports is in rules-follow.test.ts.

import { describe, expect, test } from 'bun:test'
import { readSource } from '../src/analyzer/index.ts'
import { broken, findings, view } from './rules-helpers.ts'

test.each([
  "import { Meteor } from 'meteor/meteor'",
  "import { goto } from '$app/navigation'",
  "import { PUBLIC_URL } from '$env/static/public'",
  "import fs from 'node:fs'",
  "import { readFile } from 'fs/promises'",
  "import { polls } from '$lib/server/polls'",
  "import { polls } from '../server'",
  "import { polls } from './polls.server.ts'",
  "import { vote } from './polls.remote'",
  "import { type Poll, polls } from '$lib/server/polls'",
  "const open = () => import('$app/navigation')",
])('flags %s', async (script) => expect(await broken(view(script))).toEqual(['no-app-imports']))

test.each([
  "import type { Poll } from '$lib/server/polls'",
  "import { type Poll, type Vote } from '$lib/server/polls'",
  "import { plural } from '$lib/text'",
  "import { observer } from './observer.ts'",
  // A component that shows a server, and packages with such names
  "import ServerCard from './server/ServerCard.svelte'",
  "import { start } from 'my-server'",
  "import { join } from 'path'",
  "import { error } from '@sveltejs/kit'",
  'const load = (name: string) => import(`./${name}.ts`)',
])('leaves %s alone', async (script) => expect(await broken(view(script))).toEqual([]))

test.each([
  ['meteor/meteor', 'only exists inside a Meteor app, and a view also runs outside it, on the canvas. Do this in the host: take its data as props, and send changes out through a callback.'],
  ['$app/navigation', "only exists inside a SvelteKit app, and a view also runs outside it, on the canvas. Take links as props and write <a href={href}>, or call a callback and let the host navigate. To do something after a navigation, take the page's path as a prop, and read it in an $effect."],
  ['$app/state', 'only exists inside a SvelteKit app, and a view also runs outside it, on the canvas. Take what the view shows of the page as props, like path: string.'],
  ['$app/paths', 'only exists inside a SvelteKit app, and a view also runs outside it, on the canvas. Take the whole link as a prop, like href: string, and let the host resolve it.'],
  ['$app/forms', "only exists inside a SvelteKit app, and a view also runs outside it, on the canvas. Send the form's values out through a callback, like onsubmit({ name }), and let the host submit them."],
  ['$app/environment', 'only exists inside a SvelteKit app, and a view also runs outside it, on the canvas. Code in $effect and in event handlers only runs in the browser, so it needs no `browser`. Take anything else as a prop.'],
  ['$app/server', 'only exists inside a SvelteKit app, and a view also runs outside it, on the canvas. Do this in the host: take its data as props, and send changes out through a callback.'],
  ['$env/static/public', 'only exists inside a SvelteKit app, and a view also runs outside it, on the canvas. Take the value as a prop.'],
  ['node:fs', "is Node's, and a view runs in the browser. Do this on the server, and take the result as a prop."],
  ['./polls.remote', "calls the server, and there's none on the canvas. Do this in the host: take its data as props, and send changes out through a callback."],
  ['$lib/server/polls', 'is server code, and a view runs in the browser. Load the data in the host, and take it as props. For a type alone, write import type.'],
])('%s: the message has the fix', async (specifier, message) => {
  const source = view(`import { a } from '${specifier}'`)
  const [found, ...others] = await findings(source)
  expect(found?.message).toBe(`${specifier} ${message}`)
  expect(source.slice(found?.start, found?.end)).toBe(`'${specifier}'`)
  expect(others).toEqual([])
})

describe('a module loads', () => {
  const loads = async (source: string) =>
    (await readSource('src/module.ts', source, ''))!.imports.map(({ specifier, names, isPassedOn }) => `${isPassedOn ? 'passes on' : 'uses'} ${names.join(', ')} from ${specifier}`)

  test('what its own code uses, and what it only exports again', async () => {
    const source = `
import vote, { label as text, type Poll } from './api.ts'
import * as ui from './ui.ts'
import './setup.ts'
import Row from './Row.svelte'
import List from './List.svelte'
export { Row }
export default List
export { close, default as open } from './polls.ts'
export * from './more.ts'
export const load = () => import('./late.ts')
export const shown = (poll: Poll) => ui.show(text(vote(poll)))`
    expect(await loads(source)).toEqual([
      'uses default, label from ./api.ts',
      'uses * from ./ui.ts',
      'uses * from ./setup.ts',
      'passes on default from ./Row.svelte',
      'passes on default from ./List.svelte',
      'passes on close, default from ./polls.ts',
      'passes on * from ./more.ts',
      'uses * from ./late.ts',
    ])
  })

  test('nothing for a type, marked as one or not: TypeScript drops its import', async () => {
    const source = `
import type { Poll } from './a.ts'
import { type Vote } from './b.ts'
import { Meteor } from 'meteor/meteor'
export type { Choice } from './c.ts'
export type * from './d.ts'
export const nameOf = (user: Meteor.User, poll: Poll, vote: Vote) => user.username ?? poll.name ?? vote.name`
    expect(await loads(source)).toEqual([])
    expect(await loads(`${source}\nexport const isServer = Meteor.isServer`)).toEqual(['uses Meteor from meteor/meteor'])
  })
})

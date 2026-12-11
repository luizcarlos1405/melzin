// Which files added can change what a stylesheet compiles to, from the files its last compile read:
// the rule the server follows to compile again the stylesheets that scan the project, as Tailwind's
// do (watch.test.ts tries it on a server).

import { describe, expect, test } from 'bun:test'
import { scanOf, scansFile as scansFileOf } from '../src/scans.ts'

/** Whether a file added counts for a stylesheet whose last compile read these files. */
const scansFile = (read: string[], file: string) => scansFileOf(scanOf(read), file)

/** What Tailwind reads when it scans the whole project: the root's files, and its folders'. */
const WHOLE_PROJECT = ['package.json', 'melzin.preview.ts', 'client/main.css', 'src/App.svelte', 'src/lib/Card.svelte', 'src/lib/Card.stories.ts', 'node_modules/tailwindcss/index.css']

describe('scanOf and scansFile', () => {
  test('a file Tailwind scans counts, in a folder the compile read, below one, or new at the top when it read the root', () => {
    expect(scansFile(WHOLE_PROJECT, 'src/lib/Tall.svelte')).toBe(true)
    expect(scansFile(WHOLE_PROJECT, 'src/lib/Tall.stories.ts')).toBe(true)
    expect(scansFile(WHOLE_PROJECT, 'src/lib/widgets/Tall.svelte')).toBe(true)
    expect(scansFile(WHOLE_PROJECT, 'explore/bold/src/lib/Card.svelte')).toBe(true)
    expect(scansFile(WHOLE_PROJECT, 'Tall.svelte')).toBe(true)
    expect(scansFile(WHOLE_PROJECT, 'data/sample.json')).toBe(true)
    // Whatever the case of its extension
    expect(scansFile(WHOLE_PROJECT, 'src/Wide.SVELTE')).toBe(true)
  })

  test('a kind no file had when the stylesheet compiled counts, as a first .ts file in a project in JavaScript', () => {
    const read = ['package.json', 'src/App.svelte', 'src/main.js']
    expect(scansFile(read, 'src/tokens.ts')).toBe(true)
    expect(scansFile(read, 'src/Page.vue')).toBe(true)
  })

  test("a kind Tailwind doesn't scan doesn't count, nor a file with no extension, as editors write beside the files they save", () => {
    for (const file of ['src/lib/photo.png', 'src/lib/.Card.svelte.swp', 'src/lib/4913', 'src/lib/notes.txt', 'src/lib/Card.svelte~']) expect(scansFile(WHOLE_PROJECT, file)).toBe(false)
  })

  test('a stylesheet added never counts: it changes nothing until a module imports it', () => {
    for (const file of ['src/lib/extra.css', 'src/lib/theme.scss', 'client/print.css']) expect(scansFile(WHOLE_PROJECT, file)).toBe(false)
  })

  test('a stylesheet that read only stylesheets, and the files its url()s name, scans nothing, so no file counts for it', () => {
    expect(scansFile(['src/app.css', 'src/reset.css', 'src/fonts/inter.woff2', 'src/bg.png', 'src/icon.svg'], 'src/Card.svelte')).toBe(false)
  })

  test('files in node_modules say nothing: Tailwind leaves them out', () => {
    expect(scansFile(['client/main.css', 'node_modules/tailwindcss/index.css', 'node_modules/ui/Button.svelte', 'node_modules/ui/package.json'], 'src/Card.svelte')).toBe(false)
  })

  test("when the compile scanned some folders only, a file in another folder at the top doesn't count", () => {
    // As Tailwind reads with `source('../src')`, or with source(none) and an @source
    const read = ['src/App.svelte', 'src/lib/Card.svelte', 'src/app.css']
    expect(scansFile(read, 'src/lib/widgets/Tall.svelte')).toBe(true)
    expect(scansFile(read, 'server/Report.svelte')).toBe(false)
    expect(scansFile(read, 'Tall.svelte')).toBe(false)
  })

  test('outside the root, a file in a folder the compile read files in counts, at any depth', () => {
    // As Tailwind reads with @source '../../packages/ui', in a monorepo
    const read = ['package.json', 'src/App.svelte', '../../packages/ui/package.json', '../../packages/ui/Button.svelte', '../../packages/ui/lib/Card.svelte']
    expect(scanOf(read).outside).toEqual(['../../packages/ui'])
    expect(scansFile(read, '../../packages/ui/Tall.svelte')).toBe(true)
    expect(scansFile(read, '../../packages/ui/new/Tall.svelte')).toBe(true)
    expect(scansFile(read, '../../packages/ui/notes.txt')).toBe(false)
    expect(scansFile(read, '../../packages/icons/Star.svelte')).toBe(false)
    expect(scansFile(read, '../../packages/ui-kit/Tall.svelte')).toBe(false)
    // The files of the root's own folders count as they did
    expect(scansFile(read, 'src/Tall.svelte')).toBe(true)
  })

  test('outside the root, a folder that holds the root and node_modules say nothing: the server watches neither', () => {
    const read = ['src/App.svelte', '../../package.json', '../package.json', '../../node_modules/ui/Button.svelte', '../../packages/ui/Button.svelte']
    expect(scanOf(read).outside).toEqual(['../../packages/ui'])
    expect(scansFile(read, '../../Tall.svelte')).toBe(false)
    expect(scansFile(read, '../Tall.svelte')).toBe(false)
    expect(scansFile(read, '../../apps/admin/Tall.svelte')).toBe(false)
  })
})

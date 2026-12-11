// The files as the rules read them (rules/reads.ts): each is parsed once while it stays as it was, and
// again once it changes, so the server's answers are never out of date.

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { rm, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sourceReads } from '../src/rules/reads.ts'
import { makeProject } from './helpers.ts'

let root: string
beforeAll(async () => {
  root = await makeProject({ 'src/Clock.svelte': '<p>Now</p>\n', 'src/time.ts': "export const zone = 'UTC'\n", 'src/clock.css': 'p { margin: 0; }\n' })
})
afterAll(async () => {
  if (root !== undefined) await rm(root, { recursive: true, force: true })
})

test('a file is read once while it stays as it was, and again once it changes or goes', async () => {
  const reads = sourceReads(root)
  const view = join(root, 'src/Clock.svelte')
  const first = await reads.read(view, 'src/Clock.svelte')
  expect(first).toMatchObject({ source: '<p>Now</p>\n', findings: [], imports: [] })
  expect(await reads.read(view, 'src/Clock.svelte')).toBe(first!)

  // Changed, to the same size too
  await writeFile(view, '<p>Wow</p>\n')
  expect(await reads.read(view, 'src/Clock.svelte')).toMatchObject({ source: '<p>Wow</p>\n' })
  await writeFile(view, '<script lang="ts">\n  const now = Date.now()\n</script>\n\n<p>{now}</p>\n')
  const changed = await reads.read(view, 'src/Clock.svelte')
  expect(changed?.findings.map((finding) => finding.rule)).toEqual(['no-clock'])
  // Named another way, it's read for that name
  expect(await reads.read(view, 'Clock.svelte')).not.toBe(changed!)

  const module = join(root, 'src/time.ts')
  expect(await reads.read(module, 'src/time.ts')).toMatchObject({ source: "export const zone = 'UTC'\n", exports: expect.any(Object) })
  await unlink(module)
  expect(await reads.read(module, 'src/time.ts')).toBeUndefined()
  // A file that isn't code is no source, and a folder is no file
  expect(await reads.read(join(root, 'src/clock.css'), 'src/clock.css')).toBeUndefined()
  expect(await reads.read(join(root, 'src'), 'src')).toBeUndefined()
})

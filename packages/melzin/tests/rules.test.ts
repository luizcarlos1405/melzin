// Each rule has a component that breaks it, and no other rule, and one that does the same well. They're
// files, so they read as a project's would. The edges of each rule are in its family's own tests.

import { expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { RULES } from '../src/analyzer/types.ts'
import { broken } from './rules-helpers.ts'

const fixture = (name: string) => readFile(join(import.meta.dir, 'fixtures', 'rules', name), 'utf8')

test.each(RULES)('melzin/%s', async (rule) => {
  expect(await broken(await fixture(`${rule}.fails.svelte`))).toEqual([rule])
  expect(await broken(await fixture(`${rule}.passes.svelte`))).toEqual([])
})

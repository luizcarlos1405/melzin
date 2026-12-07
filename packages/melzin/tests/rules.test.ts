// Each rule has a component that breaks it, and no other rule, and one that does the same well. They're
// files, so they read as a project's would. The edges of each rule are in its family's own tests.

import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { RULES } from '../src/analyzer/types.ts'
import { broken } from './rules-helpers.ts'

const path = (name: string) => join(import.meta.dir, 'fixtures', 'rules', name)
const fixture = (name: string) => readFile(path(name), 'utf8')

// Until every rule is built: those with fixtures
test.each(RULES.filter((rule) => existsSync(path(`${rule}.fails.svelte`))))('melzin/%s', async (rule) => {
  expect(await broken(await fixture(`${rule}.fails.svelte`))).toEqual([rule])
  expect(await broken(await fixture(`${rule}.passes.svelte`))).toEqual([])
})

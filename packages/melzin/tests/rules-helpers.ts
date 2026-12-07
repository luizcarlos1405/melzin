// What the rules' tests share: views written in the test, read with this package's Svelte.

import { resolve } from 'node:path'
import { readSource } from '../src/analyzer/index.ts'
import type { Finding } from '../src/analyzer/types.ts'

const PACKAGE = resolve(import.meta.dir, '..')

/** What breaks the rules in a view. */
export async function findings(source: string, file = 'src/View.svelte'): Promise<Finding[]> {
  const read = await readSource(file, source, PACKAGE)
  if (read === undefined) throw new Error(`it doesn't parse:\n${source}`)
  return read.findings
}

/** The rules a view breaks, each once, in the file's order. */
export async function broken(source: string): Promise<string[]> {
  return [...new Set((await findings(source)).map((each) => each.rule))]
}

/** A view with this TypeScript and this markup. */
export function view(script: string, markup = ''): string {
  return `<script lang="ts">\n${script}\n</script>\n${markup}`
}

// ESLint's comments, read without ESLint: what each silences in a view, by the lines of the findings it
// leaves. They're what ESLint and eslint-plugin-svelte leave of the same views.

import { expect, test } from 'bun:test'
import { withoutSilenced } from '../src/analyzer/rules/comments.ts'
import { placesIn } from '../src/analyzer/rules/text.ts'
import type { Finding } from '../src/analyzer/types.ts'

const NOW = '<p>{Date.now()}</p>'

/** What the rules would find in the views below. */
function findingsIn(source: string): Finding[] {
  const found = (rule: Finding['rule'], what: RegExp) => [...source.matchAll(what)].map(({ index }) => ({ rule, start: index, end: index, message: '' }))
  return [...found('no-clock', /Date\.now/g), ...found('no-random', /Math\.random/g), ...found('no-outer-styles', /:global/g)]
}

test.each<[string, number[], string[]]>([
  ['none', [1], [NOW]],
  ['on its own line', [3], ['<script lang="ts">', 'const a = Date.now() // eslint-disable-line melzin/no-clock -- why', 'const b = Date.now()', '</script>']],
  ['on the next line', [4], ['<script lang="ts">', '// eslint-disable-next-line melzin/no-clock', 'const a = Date.now()', 'const b = Date.now()', '</script>']],
  ['on the line after a comment of three', [6], ['<script lang="ts">', '/* eslint-disable-next-line', '   melzin/no-clock -- a reason', '   on two lines */', 'const a = Date.now()', 'const b = Date.now()', '</script>']],
  ['of two rules', [], ['<script lang="ts">', '// eslint-disable-next-line melzin/no-clock, melzin/no-random', 'const a = Date.now() + Math.random()', '</script>']],
  ['of every rule', [], ['<script lang="ts">', '// eslint-disable-next-line', 'const a = Date.now() + Math.random()', '</script>']],
  ['of another rule', [3], ['<script lang="ts">', '// eslint-disable-next-line melzin/no-random', 'const a = Date.now()', '</script>']],
  ['from there to the end of the file, markup included', [2], ['<script lang="ts">', 'const a = Date.now()', '/* eslint-disable melzin/no-clock */', 'const b = Date.now()', '</script>', NOW]],
  ['until it is enabled again', [5, 7], ['<script lang="ts">', '/* eslint-disable melzin/no-clock */', 'const a = Date.now()', '/* eslint-enable melzin/no-clock */', 'const b = Date.now()', '</script>', NOW]],
  ["with //, which can't turn a rule off for more than a line", [3], ['<script lang="ts">', '// eslint-disable melzin/no-clock', 'const a = Date.now()', '</script>']],
  ['in an expression', [5], ['<p>{', '  // eslint-disable-next-line melzin/no-clock', '  Date.now()', '}</p>', NOW]],
  ['in a tag', [5], ['<p', '  // eslint-disable-next-line melzin/no-clock', '  title={String(Date.now())}', '>x</p>', NOW]],
  ['in the markup, on the next line', [3], ['<!-- eslint-disable-next-line melzin/no-clock -- why -->', NOW, NOW]],
  ['in the markup, until it is enabled again', [1, 5], [NOW, '<!-- eslint-disable melzin/no-clock -->', NOW, '<!-- eslint-enable melzin/no-clock -->', NOW]],
  ['in the markup, which ends where a script starts', [3, 5], ['<!-- eslint-disable melzin/no-clock -->', '<script lang="ts">', 'const a = Date.now()', '</script>', NOW]],
  ['in a style, where ESLint reads none', [4], ['<ul></ul>', '<style>', '/* eslint-disable-next-line melzin/no-outer-styles */', ':global(.card:hover) ul { color: red }', '</style>']],
  ['in the markup before a style', [], ['<ul></ul>', '<!-- eslint-disable melzin/no-outer-styles -- why -->', '<style>', ':global(.card:hover) ul { color: red }', '</style>']],
])('a comment %s', (_name, left, lines) => {
  const source = lines.join('\n')
  const placeOf = placesIn(source)
  expect(withoutSilenced(source, findingsIn(source)).map((each) => placeOf(each.start).line)).toEqual(left)
})

// What a view keys its lists by, read from its {#each} blocks (src/analyzer/each-keys.ts), as the analyzer reads a
// file. frame-use.test.ts has a frame that says them, those of the views it uses too.

import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { readSource } from '../src/analyzer/index.ts'

const PACKAGE = join(import.meta.dir, '..')
const keys = async (markup: string, script = '') => (await readSource('src/View.svelte', `<script lang="ts">${script}</script>\n${markup}`, PACKAGE))!.keys
/** What a block of `rows` keys them by, with its item and key written like this. */
const by = async (as: string) => {
  const [key, ...others] = (await keys(`{#each rows as ${as}}<p></p>{/each}`)) ?? []
  expect([key?.list, others]).toEqual(['rows', []])
  return key?.by
}
/** What a list is called, written like this, in a view with this script. */
const named = async (list: string, script?: string) => (await keys(`{#each ${list} as row (row.id)}<p></p>{/each}`, script))?.map((key) => key.list)

describe('the keys of a view', () => {
  test('are the paths from an item to what its key reads', async () => {
    expect(await by('row (row.id)')).toEqual(['id'])
    expect(await by('row (row.item._id)')).toEqual(['item._id'])
    expect(await by('tag (tag)')).toEqual([''])
    expect(await by("row, index (row['optionId'])")).toEqual(['optionId'])
    // By the names the block gives what's in it
    expect(await by('{ item, value } (item._id)')).toEqual(['item._id'])
    expect(await by('{ id: key, name = "" } (key + name)')).toEqual(['id', 'name'])
    expect(await by('{ item: { _id }, ...rest } (`${_id}-${rest.day}`)')).toEqual(['item._id', 'day'])
    expect(await by("{ 'option-id': id } (id)")).toEqual(['option-id'])
  })

  test('are of what a function is given, and of what a method is called on', async () => {
    expect(await by('day (day.date.getTime())')).toEqual(['date'])
    expect(await by('row (keyOf(row.a, row.b))')).toEqual(['a', 'b'])
    expect(await by('row (row.id ?? row.name)')).toEqual(['id', 'name'])
    expect(await by('row (row[field])')).toEqual([''])
    expect(await by('row (places[row.id])')).toEqual(['id'])
    expect(await by('row (row!.id as string)')).toEqual(['id'])
  })

  test('say that nothing of an item is one, with none, or one from elsewhere', async () => {
    for (const as of ['row', 'row, index (index)', 'row (page.id)', '[name, value] (name)', '{ [field]: value } (value)']) expect(await by(as)).toEqual([])
    expect(await keys('<p>Lunch</p>')).toEqual([])
  })

  test('are each of a list by its name in the data, in part, in another order or with more to it too', async () => {
    for (const list of ['rows', 'poll.rows', "poll['rows']", '[...rows]', 'rows.slice(0, 3)', 'open ? rows : rows.slice(0, 3)', 'poll.rows ?? []', 'rows.filter((row) => row.done).toSorted(byName)', 'rows.map((row) => ({ ...row, share: 1 }))', 'Array.from(rows).sort()', '(rows as Row[])']) {
      expect([list, await named(list)]).toEqual([list, ['rows']])
    }
    // One that the view makes there has none, and what one of two is, or is made of another, isn't known
    for (const list of ['Object.entries(votes)', 'open ? rows : others', '[...rows, ...others]', '[1, 2]', '[rows]', 'group(rows)']) expect([list, await named(list)]).toStrictEqual([list, [undefined]])
    expect(await keys('{#each Object.values(votes) as vote}<p></p>{/each}')).toEqual([])
  })

  test('are of a list by its name in the data, under the names that the view gives it too', async () => {
    const props = 'let { rows, open } = $props();'
    for (const script of [
      `${props} const shown = $derived(rows.filter((row) => !row.hidden))`,
      `${props} const shown = $derived(more.slice(0, 3)), more = $derived(open ? rows : [])`,
      `${props} const shown = $derived.by(() => rows.toSorted(byName))`,
      `${props} const shown = $derived.by(() => { const more = [...rows]; more.sort((a, b) => { return a.at - b.at }); return more })`,
      `${props} const shown = $derived.by(() => { if (open) return rows; return rows.slice(0, 3) })`,
      `${props} const shown = $derived.by(() => { if (!open) return; return rows })`,
      `${props} const shown = $derived.by(more); function more() { return rows.filter(Boolean) }`,
      `${props} let shown = $state(rows)`,
      `${props} let shown: Row[] = $state.raw($state.snapshot(rows)); function clear() { shown = others }`,
      'let { rows: shown = [] }: Props = $props()',
      'let { rows: shown = $bindable([]) } = $props()',
      "let { poll: { 'rows': shown } } = $props()",
      'const props = $props(); const { rows: shown } = $derived(props.poll)',
      `${props} const [first, ...shown] = $derived(rows)`,
      // Svelte 4's
      'export let rows = others; $: shown = rows.filter(Boolean)',
      'export let rows; let shown = []; $: { shown = rows.filter(Boolean) }',
      'export let rows; let shown; $: ({ rows: shown } = poll)',
      'export let rows; $: rows = rows.filter(Boolean); $: shown = rows',
      'let shown; export { shown as rows }',
    ]) expect([script, await named('shown', script)]).toEqual([script, ['rows']])
    for (const script of [`${props} const shown = () => rows.filter(Boolean)`, `${props} function shown() { return rows.filter(Boolean) }`]) expect([script, await named('shown()', script)]).toEqual([script, ['rows']])
    expect((await keys('{#if open}{@const shown = rows.slice(1)}{#each shown as row (row.id)}<p></p>{/each}{/if}', props))).toEqual([{ list: 'rows', by: ['id'] }])
    expect(await keys('{#each groups as { rows: shown } (shown)}{#each shown as row (row.id)}<p></p>{/each}{/each}', props)).toEqual([{ list: 'groups', by: ['rows'] }, { list: 'rows', by: ['id'] }])
    // The markup's own name for one hides the script's
    expect(await keys('{#if open}{@const shown = others}{#each shown as row (row.id)}<p></p>{/each}{/if}', `${props} const shown = $derived(rows)`)).toEqual([{ list: 'others', by: ['id'] }])
  })

  test('are of a list with no name, when the view makes it or it may be one of several', async () => {
    const props = 'let { rows, others, votes } = $props();'
    for (const script of [
      `${props} const shown = $derived(Object.entries(votes))`,
      `${props} let shown = $state([])`,
      `${props} let shown`,
      `${props} const shown = $derived(open ? rows : others)`,
      `${props} const shown = $derived.by(() => { if (open) return rows; return others })`,
      `${props} const shown = $derived.by(() => { rows.forEach((row) => { return row }) })`,
      `${props} const shown = $derived([...rows, ...others])`,
      `${props} const shown = $derived(more), more = $derived(shown)`,
      `${props} const [shown] = $derived(rows)`,
      `${props} const [, shown = []] = $derived(rows)`,
      `${props} const shown = $derived.by(shown())`,
      `${props} const { [name]: shown, ...rest } = $derived(poll)`,
      'export let rows, others; let shown; $: if (open) shown = rows; else shown = others',
    ]) expect([script, await named('shown', script)]).toStrictEqual([script, [undefined]])
    // A name that leads back to itself, and a function that calls itself
    expect(await named('shown()', 'function shown() { return more() } const more = () => shown()')).toStrictEqual([undefined])
  })

  test('are of every block, once each, those in others too', async () => {
    const markup = '{#each groups as group (group.name)}{#each group.rows as row (row.id)}<p></p>{/each}{/each}{#if open}{#each tabs as { id } (id)}<b></b>{/each}{#each group.rows as other (other.id)}<b></b>{/each}{#each rows as row}<b></b>{/each}{/if}'
    expect(await keys(markup)).toEqual([{ list: 'groups', by: ['name'] }, { list: 'rows', by: ['id'] }, { list: 'tabs', by: ['id'] }, { list: 'rows', by: [] }])
    expect((await readSource('src/keys.ts', 'export const a = 1', PACKAGE))!.keys).toBeUndefined()
  })
})

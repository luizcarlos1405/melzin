// no-svelte-4 and a plain variable, in views that a frame renders: written as the rule says, the view works, and a view that the
// rule says nothing of works as it is, and would throw with the variable in $state. Svelte throws at a change to $state as the page
// renders or a $derived works out its value, and at an $effect that never ends, only then: its compiler takes such views without a
// word.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { startServer, type MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, eventually, launchBrowser, makeProject, openFrame, readFrame } from './helpers.ts'
import { findings, view } from './rules-helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

/** A view with a plain variable, beside `value`, which is in $state and starts at 1. */
interface Case {
  /** The line with the variable. */
  line: string
  /** The rest of its script. */
  script?: string
  /** What's in its <p>. */
  markup: string
  /** What that shows, before and after a click on its button. */
  shows: [first: string, clicked: string]
  /** Its button, when it does something else than add 1 to `value`. */
  button?: string
}

const REMEMBER = 'const remember = (to: number) => { last = to; return to }'
const SAME = 'const same = (work: (to: number) => number) => (to: number) => work(to)'

/** Views that work as they are, and throw with the variable in $state: only what sets it as the page renders reads it. */
const PLAIN: Record<string, Case> = {
  'a $derived.by remembers it': { line: 'let last = 0', script: 'const odd = $derived.by(() => {\n  if (value % 2) last = value\n  return last\n})', markup: '{value}{odd}', shows: ['11', '21'] },
  'a $derived sets it, and so does a handler': { line: 'let last = 0', script: 'const sign = $derived((last = value) + last)', markup: '{sign}', shows: ['2', '4'], button: '<button onclick={() => { last = 0; value++ }}>Click</button>' },
  'a $derived counts with it': { line: 'let runs = 0', script: 'const sign = $derived.by(() => { runs++; return value * 10 + runs })', markup: '{sign}', shows: ['11', '22'] },
  'a $derived gives it its first value': { line: 'let first: number | undefined', script: 'const sign = $derived.by(() => { first ??= value; return value * 10 + first })', markup: '{sign}', shows: ['11', '21'] },
  'a $derived takes it from a list': { line: 'let last = 0', script: 'const sign = $derived.by(() => { [last] = [value]; return last })', markup: '{sign}', shows: ['1', '2'] },
  'a $derived takes it from an object': { line: 'let last = 0', script: 'const sign = $derived.by(() => { ({ value: last = 0 } = { value }); return last })', markup: '{sign}', shows: ['1', '2'] },
  'a $derived keeps in it what it worked out': { line: 'const known: Record<string, number> = {}', script: 'const sign = $derived.by(() => (known[value] ??= value * 10))', markup: '{sign}', shows: ['10', '20'] },
  'a $derived calls a function that sets it': { line: 'let last = 0', script: `${REMEMBER}\nconst sign = $derived.by(() => { remember(value); return last })`, markup: '{sign}', shows: ['1', '2'] },
  'a $derived calls one that calls another': { line: 'let last = 0', script: 'function keep(to: number) { last = to }\nfunction remember(to: number) { keep(to) }\nconst sign = $derived.by(() => { remember(value); return last })', markup: '{sign}', shows: ['1', '2'] },
  'a $derived calls one that calls itself': { line: 'let last = 0', script: 'function down(from: number): number { last += 1; return from === 0 ? last : down(from - 1) }\nconst sign = $derived(down(value) * last)', markup: '{sign}', shows: ['4', '25'] },
  'a $derived gives another function one that sets it': { line: 'let last = 0', script: 'const sign = $derived.by(() => { [value].forEach((each) => { last = each }); return last })', markup: '{sign}', shows: ['1', '2'] },
  'a $derived gives another function one by its name': { line: 'let last = 0', script: 'const remember = ((to) => { last = to }) as (to: number) => void\nconst sign = $derived.by(() => { [value].forEach(remember); return last })', markup: '{sign}', shows: ['1', '2'] },
  'a $derived.by takes a function by its name': { line: 'let last = 0', script: 'const work = () => { last = value; return last }\nconst sign = $derived.by(work)', markup: '{sign}', shows: ['1', '2'] },
  'a $derived adds to it, and a handler empties it': { line: 'let seen: number[] = []', script: 'const count = $derived.by(() => { seen.push(value); return seen.length })', markup: '{count}', shows: ['1', '1'], button: '<button onclick={() => { seen = []; value++ }}>Click</button>' },
  'a $derived removes from it, and a handler empties it': { line: "let left: Record<string, string> = { 1: 'a', 2: 'b' }", script: 'const count = $derived.by(() => { delete left[value]; return Object.keys(left).length })', markup: '{count}', shows: ['1', '0'], button: '<button onclick={() => { left = {}; value++ }}>Click</button>' },
  'a $derived remembers it, and a handler sets it': { line: 'let last = 0', script: 'const odd = $derived.by(() => { if (value % 2) last = value; return last })', markup: '{value}{odd}', shows: ['11', '20'], button: '<button onclick={() => { last = 0; value++ }}>Click</button>' },
  // The page should follow the handler here, and doesn't. The rule no longer says so, as it takes more than $state to put right
  'a $derived limits it, and a handler sets it': { line: 'let page = 1', script: 'const at = $derived.by(() => { page = Math.min(page, 3); return page * 10 })', markup: '{at}', shows: ['10', '10'], button: '<button onclick={() => page++}>Click</button>' },
  'a $derived remembers it, and an $effect sets it': { line: 'let last = 0', script: 'const sign = $derived.by(() => { last = value; return last })\n$effect(() => { last = value * 10 })', markup: '{sign}', shows: ['1', '2'] },
  'the markup calls a function that sets it': { line: 'let last = 0', script: REMEMBER, markup: '{remember(value) + last}', shows: ['2', '4'] },
  "the markup calls one where it's written": { line: 'let last = 0', markup: '{(() => { last = value; return last })()}', shows: ['1', '2'] },
  'the markup calls one that a $derived holds': { line: 'let last = 0', script: 'const sign = $derived(() => { last = value; return last })', markup: '{sign()}', shows: ['1', '2'] },
  "the markup calls an object's own": { line: 'let last = 0', script: 'const memory = { remember(to: number) { last = to; return to } } as const', markup: '{memory!.remember(value) + last}', shows: ['2', '4'] },
  "the markup calls one of an object's": { line: 'let last = 0', script: 'const memory = { ...{ size: 1 }, same: (to: number) => to, keep: (to: number) => { last = to; return to } }', markup: "{memory[value > 0 ? 'keep' : 'same'](value) + last}", shows: ['2', '4'] },
  'the markup calls one that another made': { line: 'let last = 0', script: `${SAME}\nconst remember = same((to) => { last = to; return last })`, markup: '{remember(value)}', shows: ['1', '2'] },
  'the markup makes an object with one': { line: 'let last = 0', markup: '{#await new Promise<number>((done) => { last = value; done(last) }) then each}{each}{/await}', shows: ['1', '2'] },
  'an attribute sets it': { line: 'let last = 0', script: REMEMBER, markup: '<b hidden={remember(value) + last > 2}>one</b>', shows: ['one', ''] },
  'an {#if} sets it': { line: 'let last = 0', markup: '{#if (last = value) + last > 2}two{:else}one{/if}', shows: ['one', 'two'] },
  'what a {@render} gives sets it': { line: 'let last = 0', script: REMEMBER, markup: '{#snippet row(at: number)}{at}{/snippet}{@render row?.(remember(value) + last)}', shows: ['2', '4'] },
}

/** A view written as the rule says: what changes in it, and what it then shows. */
interface Told {
  line: string
  script: string
  markup?: string
  works: [first: string, clicked: string]
}

/** Views that set the variable as the page renders and show it somewhere else too, where the page doesn't follow it. In $state it throws. */
const BESIDE: Record<string, Case & { told: Told }> = {
  'a $derived sets it': {
    line: 'let last = 0', script: `${REMEMBER}\nconst sign = $derived(remember(value))`, markup: '{last}{sign}', shows: ['01', '22'],
    told: { line: 'const remember = (to: number) => ({ sign: to, last: to })', script: 'const { sign, last } = $derived(remember(value))', works: ['11', '22'] },
  },
  'a $derived sets it, and another reads it': {
    line: 'let last = 0', script: 'const sign = $derived((last = value))\nconst label = $derived(last * 10)', markup: '{sign}{label}', shows: ['110', '210'],
    told: { line: 'const last = $derived(value)', script: 'const sign = $derived(last)\nconst label = $derived(last * 10)', works: ['110', '220'] },
  },
  'a function that checks something puts in it what is wrong': {
    line: 'let errors: Record<string, string> = {}', script: "const check = (of: number) => { errors = {}; if (of % 2) errors.value = 'odd, '; return Object.keys(errors).length === 0 }\nconst valid = $derived(check(value))", markup: '{#if errors.value}{errors.value}{/if}{valid}', shows: ['false', 'true'],
    told: { line: "const check = (of: number) => { const errors: Record<string, string> = {}; if (of % 2) errors.value = 'odd, '; return { errors, valid: Object.keys(errors).length === 0 } }", script: 'const { errors, valid } = $derived(check(value))', works: ['odd, false', 'true'] },
  },
  'a function that the markup calls counts with it': {
    line: 'let shown = 0', script: 'const from = (least: number) => { const found = [1, 2, 3].filter((each) => each >= least); shown = found.length; return found }', markup: '{shown} of 3: {#each from(value) as each (each)}{each}{/each}', shows: ['3 of 3: 123', '3 of 3: 23'],
    told: { line: 'const from = (least: number) => [1, 2, 3].filter((each) => each >= least)', script: 'const { found, shown } = $derived.by(() => { const found = from(value); return { found, shown: found.length } })', markup: '{shown} of 3: {#each found as each (each)}{each}{/each}', works: ['3 of 3: 123', '2 of 3: 23'] },
  },
  'an {#await} calls a function that sets it before it waits': {
    line: 'let asked = 0', script: 'const load = async (of: number) => { asked = of; await null; return of }', markup: '{asked}{#await load(value) then at}{at}{/await}', shows: ['11', '12'],
    told: { line: 'const load = async (of: number) => { await null; return of }', script: 'const asked = $derived(value)', works: ['11', '22'] },
  },
}

const HEDGE = (name: string) => ` If that throws state_unsafe_mutation, it's set while the page renders. Work it out in a $derived then, alone or with the value that it's set beside: const { …, ${name} } = $derived(…).`
const LATER = 'const later = (work: () => void) => () => { setTimeout(work) }'

/** Views that give the function that sets the variable to another one, which may call it then or later: they work in one of the two ways that the rule says. */
const UNSURE: Record<string, Case & { told?: Told }> = {
  'which gives back a handler': { line: 'let open = false', script: `${LATER}\nconst pick = $derived(later(() => (open = true)))`, markup: '{open}', shows: ['false', 'true'], button: '<button onclick={pick}>Click</button>' },
  "which puts it in a menu's item": { line: 'let open = true', script: 'const item = (label: string, run: () => void) => ({ label, run })', markup: '{open}', shows: ['true', 'false'], button: "{#each [item('Close', () => (open = false))] as each (each.label)}<button onclick={each.run}>{each.label}</button>{/each}" },
  'which calls it as the page renders': {
    line: 'let last = 0', script: `${SAME}\nconst remember = same((to) => { last = to; return to })`, markup: '{#if last}{last}{/if}{remember(value)}', shows: ['1', '2'],
    told: { line: SAME, script: 'const remember = same((to) => to)\nconst last = $derived(remember(value))', markup: '{last}{last}', works: ['11', '22'] },
  },
}

const ROW = '{#snippet row(pick: () => void)}<button onclick={pick}>Click</button>{/snippet}'

/** Views that the page doesn't follow the variable in, and that work with it in $state. */
const STATE: Record<string, Case> = {
  'a handler sets it': { line: 'let page = 1', script: 'const at = $derived(page * 10)\nconst label = (of: number) => `Page ${of}`\nconst next = () => { page++ }', markup: '{label(at)}', shows: ['Page 10', 'Page 20'], button: '<button onclick={next}>Click</button>' },
  "a handler is an object's own function, and the page calls another": { line: 'let open = false', script: "const menu = { ...{ size: 1 }, show: () => { open = true }, label: () => 'Open: ' }", markup: '{menu.label()}{open}', shows: ['Open: false', 'Open: true'], button: '<button onclick={menu.show}>Click</button>' },
  'a handler sets one that may have no value': { line: 'let clicks: number | undefined = 0', markup: '{clicks}', shows: ['0', '1'], button: '<button onclick={() => clicks!++}>Click</button>' },
  'a handler takes it from a list': { line: "let first = 'a'", script: "const next = () => { [first = ''] = ['b'] }", markup: '{first}', shows: ['a', 'b'], button: '<button onclick={next}>Click</button>' },
  'a handler takes it from an object': { line: 'let rest: Record<string, string> = {}', script: "const next = () => { ({ ...rest } = { last: 'c' }) }", markup: '{rest.last}', shows: ['', 'c'], button: '<button onclick={next}>Click</button>' },
  'an $effect sets it': { line: 'let last = 0', script: '$effect(() => { last = value })', markup: '{last}', shows: ['1', '2'] },
  'an $effect takes it from a list': { line: 'let last = 0', script: '$effect(() => { [last] = [value] })', markup: '{last}', shows: ['1', '2'] },
  'an $effect sets it to a field of that name': { line: 'let last = 0', script: 'const poll = $derived({ last: value })\n$effect(() => { last = poll.last })', markup: '{last}', shows: ['1', '2'] },
  'an $effect sets a part of it': { line: 'let form = { title: 0 }', script: '$effect(() => { form.title = value })', markup: '{form.title}', shows: ['1', '2'] },
  'an $effect counts with it in untrack()': { line: 'let runs = 0', script: "import { untrack } from 'svelte'\n$effect(() => { value; untrack(() => { runs++ }) })", markup: '{runs}', shows: ['1', '2'] },
  'an $effect sets it, and its timer adds to it': { line: 'let ticks = 0', script: '$effect(() => {\n  ticks = 0\n  if (value === 1) return\n  const timer = setInterval(() => (ticks += 1), 5)\n  return () => clearInterval(timer)\n})', markup: "{ticks > 1 ? 'counts' : 'waits'}", shows: ['waits', 'counts'] },
  'an $effect.root counts with it, once': { line: 'let runs = 0', script: '$effect.root(() => { value; runs++ })', markup: '{runs}', shows: ['1', '1'] },
  'a bind: sets it': { line: 'let open = false', script: "const label = $derived(open ? 'open' : 'closed')", markup: '{label}', shows: ['closed', 'open'], button: '<input type="checkbox" bind:checked={open} />' },
  'a handler that another function made sets it': { line: 'let open = false', script: LATER, markup: '{open}', shows: ['false', 'true'], button: '<button onclick={later(() => (open = true))}>Click</button>' },
  'an attachment that another function made sets it': { line: 'let open = false', script: "const clicked = (work: () => void) => (node: HTMLElement) => { node.addEventListener('click', work) }", markup: '{open}', shows: ['false', 'true'], button: '<button {@attach clicked(() => (open = true))}>Click</button>' },
  'an {#await} calls a function that sets it after a wait': { line: 'let loaded = 0', script: 'const load = async (of: number) => { await null; loaded = of; return of }', markup: '{#await load(value) then at}{at}{/await}{loaded}', shows: ['11', '22'] },
  'an {#await} calls one that sets it when it fails': { line: "let error = ''", script: "const load = async (of: number) => { try { await (of === 1 ? null : Promise.reject(new Error('gone'))) } catch (thrown) { error = (thrown as Error).message } return of }", markup: '{#await load(value) then at}{at}{/await}{error}', shows: ['1', '2gone'] },
  'an action sets it': { line: 'let open = false', script: `${LATER}\nconst clicked = (node: HTMLElement, work: () => void) => { node.addEventListener('click', work) }`, markup: '{open}', shows: ['false', 'true'], button: '<button use:clicked={later(() => (open = true))}>Click</button>' },
  'a handler that a {@render} gives sets it': { line: 'let open = false', markup: '{open}', shows: ['false', 'true'], button: `${ROW}{@render row(() => (open = true))}` },
  'a handler that a function returns sets it': { line: "let open = ''", script: 'const opener = (to: string) => () => { open = to }', markup: '{open}', shows: ['', 'tea'], button: `${ROW}{@render row(opener('tea'))}` },
  'a handler that a $derived holds sets it': { line: 'let open = false', script: 'const toggle = $derived(() => { open = !open })', markup: '{open}', shows: ['false', 'true'], button: '<button onclick={toggle}>Click</button>' },
  'a handler that a $derived returns sets it': { line: 'let open = false', script: 'const toggle = $derived.by(() => { const to = !open; return () => { open = to } })', markup: '{open}', shows: ['false', 'true'], button: '<button onclick={toggle}>Click</button>' },
  'a handler in the options that a $derived gives sets it': { line: 'let open = false', script: 'const make = (options: { onpick: () => void }) => options\nconst menu = $derived(make({ onpick: () => (open = true) }))', markup: '{open}', shows: ['false', 'true'], button: '<button onclick={menu.onpick}>Click</button>' },
  'a $derived sets one of its own by that name': { line: 'let last = 1', script: 'const sign = $derived.by(() => { let last = 0; last += 10; return last })', markup: '{sign}{last}', shows: ['101', '102'], button: '<button onclick={() => last++}>Click</button>' },
  'the page sorts a copy of it': { line: 'let items = [3, 1, 2]', markup: '{#each items.slice().sort() as each (each)}{each}{/each}', shows: ['123', '0123'], button: '<button onclick={() => (items = [...items, 0])}>Click</button>' },
  'the page sorts a part of it': { line: 'let items = [3, 1, 2]', markup: '{#each items.filter((each) => each !== 2).sort() as each (each)}{each}{/each}', shows: ['13', '013'], button: '<button onclick={() => (items = [...items, 0])}>Click</button>' },
}

/** Views with an $effect that reads what it sets, which its own change runs again with only the variable in $state. */
const EFFECT: Record<string, Case & { alone: string; told: string }> = {
  'counts with it': { line: 'let runs = 0', script: '$effect(() => { value; runs++ })', markup: '{runs}', shows: ['1', '2'], alone: 'effect_update_depth_exceeded', told: '$effect(() => { value; untrack(() => { runs++ }) })' },
  'counts with it before the page shows': { line: 'let runs = 0', script: '$effect.pre(() => { value; runs += 1 })', markup: '{runs}', shows: ['1', '2'], alone: 'effect_update_depth_exceeded', told: '$effect.pre(() => { value; untrack(() => { runs += 1 }) })' },
  'calls a function that counts with it': { line: 'let runs = 0', script: 'const count = () => { runs++ }\n$effect(() => { value; count() })', markup: '{runs}', shows: ['1', '2'], alone: 'effect_update_depth_exceeded', told: 'const count = () => { runs++ }\n$effect(() => { value; untrack(count) })' },
  'adds up a list with it': { line: 'let total = 0', script: '$effect(() => { total = 0; [value, 1].forEach((each) => { total += each }) })', markup: '{total}', shows: ['2', '3'], alone: 'effect_update_depth_exceeded', told: '$effect(() => { const votes = [value, 1]; untrack(() => { total = 0; votes.forEach((each) => { total += each }) }) })' },
  'adds to a copy of it': { line: 'let list: number[] = []', script: '$effect(() => { list = [...list, value] })', markup: '{list.join()}', shows: ['1', '1,2'], alone: 'effect_update_depth_exceeded', told: '$effect(() => { const next = value; untrack(() => { list = [...list, next] }) })' },
  'adds to it': { line: 'let list: number[] = []', script: '$effect(() => { list.push(value) })', markup: '{list.join()}', shows: ['1', '2'], button: '<button onclick={() => { list = []; value++ }}>Click</button>', alone: 'effect_update_depth_exceeded', told: '$effect(() => { const next = value; untrack(() => { list.push(next) }) })' },
  'keeps the last one': { line: 'let now = 0', script: 'let before = $state(0)\n$effect(() => { before = now; now = value })', markup: '{before}{now}', shows: ['01', '12'], alone: '11', told: 'let before = $state(0)\n$effect(() => { const next = value; untrack(() => { before = now; now = next }) })' },
}

/** Views that sort a list where it is as the page renders, which Svelte throws at once it's state, and what the rule says makes of them. */
const SORT: Record<string, { script: string; markup: string; told: string; shown?: string }> = {
  'a $: sorts a prop': { script: 'export let items: number[]\n$: sorted = items.sort()', markup: '{sorted.join()}', told: 'let { items = $bindable() }: { items: number[] } = $props()\nlet sorted = $derived(items.slice().sort())' },
  'a $: sorts a variable': { script: 'let items = [3, 1, 2]\n$: sorted = items.sort()', markup: '{sorted.join()}', told: 'let items = $state([3, 1, 2])\nlet sorted = $derived(items.slice().sort())' },
  'a $derived sorts a variable': { script: 'let items = [3, 1, 2]\nconst sorted = $derived(items.sort())', markup: '{sorted.join()}', told: 'let items = $state([3, 1, 2])\nconst sorted = $derived(items.slice().sort())' },
  'the markup calls a function that sorts a prop': { script: 'export let items: number[]\nconst sorted = () => items.sort()', markup: '{sorted().join()}', told: 'let { items = $bindable() }: { items: number[] } = $props()\nconst sorted = () => items.slice().sort()' },
  'the markup sorts a prop': { script: 'export let items: number[]', markup: '{items.sort().join()}', told: 'let { items = $bindable() }: { items: number[] } = $props()', shown: '{items.slice().sort().join()}' },
  'the markup sorts a variable': { script: 'let items = [3, 1, 2]', markup: '{items.sort().join()}', told: 'let items = $state([3, 1, 2])', shown: '{items.slice().sort().join()}' },
  'a $: sorts one that has no value yet, or else another': { script: 'let items = [3, 1, 2]\nlet first: number[] | undefined\n$: sorted = first?.sort() ?? items.sort()', markup: '{sorted.join()}', told: 'let items = $state([3, 1, 2])\nlet first: number[] | undefined\nlet sorted = $derived(first?.slice().sort() ?? items.slice().sort())' },
}

/** One of those, with a button that adds to the list. */
function sorting(script: string, markup: string): string {
  return view(script, `<p>${markup}</p><button onclick={() => (items = [...items, 0])}>Click</button>`)
}

function sourceOf({ line, script = '', markup, button = '<button onclick={() => value++}>Click</button>' }: Case): string {
  return view(`let value = $state(1)\n${line}\n${script}`, `<p>${markup}</p>${button}`)
}

/** What the rule says of the variable; undefined when it says nothing. */
async function saidOf(each: Case): Promise<string | undefined> {
  const [message, ...others] = (await findings(sourceOf(each))).filter((each) => each.rule === 'no-svelte-4').map((each) => each.message)
  if (others.length > 0) throw new Error(`it says more: ${[message, ...others].join('\n')}`)
  return message?.replace("A plain variable for state is Svelte 4's. ", '')
}

/** What it says to write: the variable's line with $state, and what else it needs. */
async function told(each: Case): Promise<{ line: string; more: string }> {
  const said = await saidOf(each)
  const [, line, more] = /^Write (let .+), since with runes the page doesn't follow a plain one\.(.*)$/.exec(said ?? '') ?? []
  if (line === undefined || more === undefined) throw new Error(`it says something else: ${said}`)
  return { line, more }
}

/** `let last = $state(0)`, for `let last = 0`. */
function inState(line: string): string {
  const [, variable, value = ''] = /^(?:let|const) ([^=]+?)(?: = (.+))?$/.exec(line)!
  return `let ${variable} = $state(${value})`
}

test.each(Object.entries(PLAIN))('it says nothing of a variable when %s', async (_, each) => {
  expect(await saidOf(each)).toBeUndefined()
})

test.each(Object.entries(BESIDE))('it says to work a variable out in a $derived when it is shown elsewhere and %s', async (_, each) => {
  const [, name] = /^(?:let|const) (\w+)/.exec(each.line)!
  expect(await saidOf(each)).toBe(`With runes the page doesn't follow a plain one, and in $state this one throws, as it's set while the page renders. Work it out in a $derived instead, alone or with the value that it's set beside: const { …, ${name} } = $derived(…).`)
})

test.each(Object.entries(UNSURE))('it says what to do if $state throws when another function gets the one that sets a variable, %s', async (_, each) => {
  expect(await told(each)).toEqual({ line: inState(each.line), more: expect.stringMatching(/^ If that throws state_unsafe_mutation, it's set while the page renders\. Work it out in a \$derived then, alone or with the value that it's set beside: const \{ …, \w+ \} = \$derived\(…\)\.$/) })
})

test.each(Object.entries(STATE))('it says to put a variable in $state when %s', async (_, each) => {
  expect(await told(each)).toEqual({ line: expect.stringMatching(/^let .+ = \$state/), more: '' })
})

test.each(Object.entries(EFFECT))('it says what an $effect needs too when it %s', async (_, each) => {
  expect(await told(each)).toEqual({ line: inState(each.line), more: ' An $effect here both reads and sets it, and would then run again at its own change: read what it should follow first, and do the rest in untrack(() => { … }).' })
})

test.each(Object.entries(SORT))('it says to sort a copy when %s', async (_, { script, markup, told }) => {
  const said = (await findings(sorting(script, markup))).map((each) => each.message).join('\n')
  expect(said).toContain(told.split('\n')[0]!)
  const [change, copy] = script.includes('first?.') ? ['first?.sort() and items.sort() change the lists themselves', 'first?.slice().sort() and items.slice().sort()'] : ['items.sort() changes items itself', 'items.slice().sort()']
  expect(said.split(`${change}, which throws in a $derived or the markup when ${change!.includes(' and ') ? "they're" : "it's"} state: write ${copy}.`).length - 1).toBe(1)
})

describe.skipIf(BROWSER_PATH === undefined)('in its frame', () => {
  let root: string
  let server: MelzinServer
  let browser: Browser
  let page: Page

  beforeAll(async () => {
    const views = new Map<string, string>()
    Object.values(PLAIN).forEach((each, at) => {
      views.set(`Plain${at}`, sourceOf(each))
      views.set(`Thrown${at}`, sourceOf({ ...each, line: inState(each.line) }))
    })
    Object.values(BESIDE).forEach((each, at) => {
      views.set(`Beside${at}`, sourceOf(each))
      views.set(`BesideThrown${at}`, sourceOf({ ...each, line: inState(each.line) }))
      views.set(`BesideTold${at}`, sourceOf({ ...each, ...each.told }))
    })
    Object.values(UNSURE).forEach((each, at) => {
      if (each.told) views.set(`Unsure${at}`, sourceOf(each)).set(`UnsureTold${at}`, sourceOf({ ...each, ...each.told }))
      views.set(`UnsureState${at}`, sourceOf({ ...each, line: inState(each.line) }))
    })
    for (const [at, each] of Object.values(STATE).entries()) views.set(`State${at}`, sourceOf({ ...each, line: (await told(each)).line }))
    Object.values(EFFECT).forEach((each, at) => {
      const line = inState(each.line)
      views.set(`Alone${at}`, sourceOf({ ...each, line }))
      views.set(`Effect${at}`, sourceOf({ ...each, line, script: `import { untrack } from 'svelte'\n${each.told}` }))
    })
    Object.values(SORT).forEach(({ markup, told, shown = markup }, at) => {
      const source = sorting(told, shown)
      views.set(`Sort${at}`, source)
      views.set(`Itself${at}`, source.replaceAll('.slice()', ''))
    })
    const files = [...views].flatMap(([name, source]) => [
      [`src/${name}.svelte`, source],
      [`src/${name}.stories.js`, `import View from './${name}.svelte'\nexport default { component: View, args: { items: [3, 1, 2] } }\nexport const Typical = {}\n`],
    ])
    root = await makeProject(Object.fromEntries(files))
    server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    browser = await launchBrowser()
    page = await browser.newPage()
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  const open = (name: string) => openFrame(page, server, `src/${name}.stories.js`, 'Typical')
  const shows = async ([first, clicked]: Case['shows']) => {
    expect(await page.locator('p').innerText()).toBe(first)
    await page.locator('button, input').click()
    await eventually(async () => expect(await page.locator('p').innerText()).toBe(clicked))
    expect((await readFrame(page)).error).toBeUndefined()
  }

  test.each(Object.entries(PLAIN).map(([name, each], at) => [name, each, at] as const))('a view works with a plain variable, and not with $state, when %s', async (_, each, at) => {
    await open(`Plain${at}`)
    await shows(each.shows)

    expect((await open(`Thrown${at}`)).error).toContain('state_unsafe_mutation')
  })

  test.each(Object.entries(BESIDE).map(([name, each], at) => [name, each, at] as const))("a page doesn't follow a plain variable, throws with $state, and works as the rule says, when it's shown elsewhere and %s", async (_, each, at) => {
    await open(`Beside${at}`)
    await shows(each.shows)
    expect((await open(`BesideThrown${at}`)).error).toContain('state_unsafe_mutation')

    await open(`BesideTold${at}`)
    await shows(each.told.works)
  })

  test.each(Object.entries(UNSURE).map(([name, each], at) => [name, each, at] as const))('a view works in one of the ways that the rule says when another function gets the one that sets the variable, %s', async (_, each, at) => {
    const { error } = await open(`UnsureState${at}`)
    if (each.told === undefined) return shows(each.shows)

    expect(error).toContain('state_unsafe_mutation')
    await open(`Unsure${at}`)
    await shows(each.shows)
    await open(`UnsureTold${at}`)
    await shows(each.told.works)
  })

  test.each(Object.entries(STATE).map(([name, each], at) => [name, each, at] as const))('a view works with the variable in $state, as the rule says, when %s', async (_, each, at) => {
    await open(`State${at}`)
    await shows(each.shows)
  })

  test.each(Object.entries(EFFECT).map(([name, each], at) => [name, each, at] as const))('a view works as the rule says, and not with only $state, when its $effect %s', async (_, each, at) => {
    await open(`Effect${at}`)
    await shows(each.shows)

    const { error, text } = await open(`Alone${at}`)
    expect(error ?? text).toContain(each.alone)
  })

  test.each(Object.keys(SORT).map((name, at) => [name, at] as const))('a view works with a sorted copy, as the rule says, and not with the list itself, when %s', async (_, at) => {
    await open(`Sort${at}`)
    await shows(['1,2,3', '0,1,2,3'])

    expect((await open(`Itself${at}`)).error).toContain('state_unsafe_mutation')
  })
})

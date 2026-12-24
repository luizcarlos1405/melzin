// The rules about the browser's globals, in views written here: what each flags, what it leaves alone
// and what it says.

import { describe, expect, test } from 'bun:test'
import type { RuleName } from '../src/analyzer/types.ts'
import { broken, findings, view } from './rules-helpers.ts'

const CASES: Partial<Record<RuleName, { flags: string[]; leaves: string[] }>> = {
  'no-storage': {
    flags: ["localStorage.getItem('x')", "window.localStorage['x']", 'sessionStorage.clear()', "indexedDB.open('x')", "document.cookie = 'x=1'", "cookieStore.get('x')"],
    leaves: ['const localStorage = new Map()\nlocalStorage.get(1)', "document.title = 'x'"],
  },
  'no-location': {
    flags: ['const a = location.hash', "window.location.href = '/x'", "location.assign('/x')", "history.pushState({}, '', '/x')", 'const a = document.location.search', 'const { pathname } = location'],
    leaves: ['let { location }: { location: { city: string } } = $props()\nconst a = location.city', "const history: string[] = []\nhistory.push('x')", 'const shown = { location: 1 }\nshown.location', "let { location = 'Lisbon' }: { location?: string } = $props()\nconst a = location.length", 'const last = (...history: string[]) => history.at(-1)', 'class Trip { location = 1; history() {} }', 'class Trip { constructor(private location: string) { location.trim() } }'],
  },
  'no-clock': {
    flags: ['const a = Date.now()', 'const a = new Date()', 'const a = Date()', 'const now = Date.now', 'const a = Temporal.Now.instant()', "import { SvelteDate } from 'svelte/reactivity'\nconst a = new SvelteDate()"],
    leaves: ['const a = new Date(0)', "const a = Date.parse('2026-01-01')", 'const a = performance.now()', "import { SvelteDate } from 'svelte/reactivity'\nconst a = new SvelteDate(0)", 'setTimeout(() => {}, 100)'],
  },
  'no-random': {
    flags: ['const a = Math.random()', 'const a = crypto.randomUUID()', 'const a = window.crypto.getRandomValues(new Uint8Array(1))'],
    leaves: ['const id = $props.id()', 'const a = Math.round(1.5)', 'const a = crypto.subtle'],
  },
  'no-machine-locale': {
    flags: ['const a = (12).toLocaleString()', "const a = new Date(0).toLocaleTimeString([], { hour: 'numeric' })", "const a = new Date(0).toLocaleDateString('default')", 'const a = new Intl.NumberFormat()', 'const a = navigator.language'],
    leaves: ["const a = (12).toLocaleString('en')", 'const f = (locale: string) => (12).toLocaleString(locale)', "const a = 'x'.toLocaleUpperCase()", "const a = new Intl.Locale('en')"],
  },
}

for (const [rule, { flags, leaves }] of Object.entries(CASES)) {
  describe(rule, () => {
    test.each(flags)('flags %s', async (script) => expect(await broken(view(script))).toEqual([rule]))
    test.each(leaves)('leaves %s alone', async (script) => expect(await broken(view(script))).toEqual([]))
  })
}

test('they look in the markup too', async () => {
  expect(await broken('<p>{new Date().getFullYear()}</p>')).toEqual(['no-clock'])
})

test.each([
  '{#each trips as location, history (location.id)}{location.id}{history}{/each}',
  '{#await trip then location}{location.id}{:catch history}{history.message}{/await}',
  '{#snippet history(location)}{location.id}{/snippet}{@render history(trip)}',
  '<Trips let:location let:trip={history}>{location.id}{history.id}</Trips>',
])("they leave the markup's own names alone: %s", async (markup) => {
  expect(await broken(markup)).not.toContain('no-location')
})

const newId = " For the id of an item the view adds, use a counter that can't give one the host has: `new-${++added}`, or --added for a number."
test.each([
  ["localStorage.getItem('x')", 'localStorage is shared by the whole site, so stories can change each other through it. Take the value as a prop, and send changes out through a callback, for the host to keep.'],
  ['const a = location.hash', "location.hash is the page's, and on the canvas that page is the story's frame. Take what the view needs of it as a prop."],
  ["location.href = '/x'", "location.href takes the page elsewhere, which is the host's to do. Take links as props and write <a href={href}>, or call a callback and let the host navigate."],
  ['const a = Date.now()', `Date.now() reads the clock, so what the view does depends on when it runs. Take the time as a prop or from context, like now: number. When a callback sends it out, let the host add it instead. To time a gesture or an animation, use performance.now().${newId}`],
  ['const a = new Date()', 'new Date() reads the clock, so what the view does depends on when it runs. Take the time as a prop or from context, like now: Date. When a callback sends it out, let the host add it instead. To time a gesture or an animation, use performance.now().'],
  ['const a = Math.random()', `Math.random() gives another value every time, so the view is never the same twice. Take the value as a prop.${newId} For an element's id, use $props.id().`],
  ["const a = new Intl.DateTimeFormat(undefined, { weekday: 'long' })", "Intl.DateTimeFormat without a locale uses the machine's, so the view reads differently on another. Take the locale as a prop or from context, and pass it: new Intl.DateTimeFormat(locale, …)."],
])('%s: the message has the fix', async (script, message) => {
  expect((await findings(view(script))).map((each) => each.message)).toEqual([message])
})

test.each(['let { now = new Date() }: { now?: Date } = $props()', 'export let now = new Date()'])("%s: in a prop's default, the fix is to make the prop required", async (script) => {
  const [found] = (await findings(view(script))).filter((each) => each.rule === 'no-clock')
  expect(found!.message).toEndWith(" use performance.now(). It's in a prop's default: leave that out, and make the prop required.")
})

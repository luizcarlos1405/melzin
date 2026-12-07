// no-svelte-4, in views written here: what it says of each old syntax, and which variables it takes for state.

import { describe, expect, test } from 'bun:test'
import { findings, view } from './rules-helpers.ts'

const TOGETHER = " Change all of this file's Svelte 4 syntax in one edit, since some of it doesn't work beside Svelte 5's. A variable that changes needs $state then: let open = $state(false)."

/** What the rule says of a view. */
async function messages(source: string): Promise<string[]> {
  return (await findings(source, 'src/Poll.svelte')).filter((each) => each.rule === 'no-svelte-4').map((each) => each.message)
}

/** What it says of a view with one old syntax. */
async function message(source: string): Promise<string> {
  const said = await messages(source)
  expect(said).toHaveLength(1)
  expect(said[0]).toEndWith(TOGETHER)
  return said[0]!.slice(0, -TOGETHER.length)
}

describe('says what to write instead of', () => {
  type Case = [code: string, source: string, message: string]
  const says = async (_: string, source: string, expected: string) => expect(await message(source)).toBe(expected)

  const bindable = " One that the view sets needs $bindable(): value = $bindable('')."
  test.each<Case>([
    ['export let', view('export let label: string\nexport let count = 0'), `export let is Svelte 4's. Take the props from $props(): let { label, count = 0 }: { label: string; count?: number } = $props().${bindable}`],
    ['export let, in JavaScript', '<script>\nexport let label\nexport let count = 0\nexport let onvote = undefined\n</script>', `export let is Svelte 4's. Take the props from $props(): /** @type {{ label: …; count?: number; onvote?: (event: { … }) => void }} */ let { label, count = 0, onvote = undefined } = $props().${bindable}`],
    ['a prop by another name', view("let klass = 'card'\nexport { klass as class }"), `export let is Svelte 4's. Take the props from $props(): let { class: klass = 'card' }: { class?: string } = $props().${bindable}`],
    ['many props, and a long default', view(`export let a = { title: 'A title of some length', description: 'and a description of it' }\n${['b', 'c', 'd', 'e'].map((name) => `export let ${name}: string`).join('\n')}`), `export let is Svelte 4's. Take the props from $props(): let { a = …, b, c, d, … }: { a?: …; b: string; c: string; d: string; … } = $props().${bindable}`],
  ])('%s', says)

  const other = "$: is Svelte 4's. Write $derived.by(() => { … }) for a value it works out, or $effect(() => { … }) for something it does. An effect runs again when anything it reads changes, even what it sets itself or what a callback it calls reads. If it does either, read what it should follow first, and do the rest in untrack(() => { … })."
  test.each<Case>([
    ['$: with a value', view('const count = 1\n$: doubled = count * 2'), "$: is Svelte 4's. Write let doubled = $derived(count * 2)."],
    ['$: with a long value', view("const polls: string[] = []\n$: long = polls.filter((poll) => poll.length > 10).map((poll) => poll.toUpperCase())"), "$: is Svelte 4's. Write let long = $derived(…)."],
    ['$: with something to do', view("const open = true\n$: if (open) console.log('open')"), other],
    ["$: that adds to a variable's value", view('const count = 1\nlet total = 0\n$: total += count'), other],
    ['$: that sets a part of an object', view('const count = 1\nconst form = { count }\n$: form.count = count'), other],
    ['$: for a value that comes from the last one', view('const last = 3\nlet at = 5\n$: at = Math.min(at, last)'), other],
    ['x = x', view("let polls = ['a']\nexport const add = () => { polls.push('b'); polls = polls }"), "polls = polls is Svelte 4's. Set it to a copy, like [...polls] or new Set(polls), since with runes the page only follows a new value."],
    ['beforeUpdate', view("import { beforeUpdate as before } from 'svelte'\nbefore(() => {})"), "beforeUpdate is Svelte 4's. Write $effect.pre(() => { … }). It runs again only when a value it reads changes, so read in it what it should follow."],
    ['afterUpdate', view("import { afterUpdate } from 'svelte'\nafterUpdate(() => {})"), "afterUpdate is Svelte 4's. Write $effect(() => { … }). It runs again only when a value it reads changes, so read in it what it should follow."],
    ['context="module"', '<script context="module" lang="ts">\nexport const SIZES = [1, 2]\n</script>', 'context="module" is Svelte 4\'s. Write <script module>.'],
    ['$$props', '<p class={$$props.class}>{$$props.label}</p>', "$$props is Svelte 4's. Take what it reads from $props() by name, like class: klass for $$props.class."],
    ['$$restProps', '<p {...$$restProps}>Poll</p>', "$$restProps is Svelte 4's. Take ...rest from $props() too, after the others, and spread {...rest}."],
    ['$$slots', '{#if $$slots.footer}<hr />{/if}', "$$slots is Svelte 4's. Take each slot's content as a snippet prop, and ask for that: {#if footer} for $$slots.footer."],
  ])('%s', says)

  const dispatcher = (calls: string) => view(`import { createEventDispatcher } from 'svelte'\nconst dispatch = createEventDispatcher()\nconst send = (id: string) => { ${calls} }`)
  const takesObject = ' Its handler takes that object, not an event with a detail.'
  const mustTake = (name: string) => ` The component must take ${name} from $props(): one from a package does in its version for Svelte 5.`
  test.each<Case>([
    ['createEventDispatcher', dispatcher("dispatch('vote', { id })"), `createEventDispatcher is Svelte 4's. Take onvote as a callback prop: dispatch('vote', { … }) becomes onvote?.({ … }). Where the view is used, on:vote becomes onvote.${takesObject}`],
    ['one for several events', dispatcher("console.log('sent', id); dispatch('move-up', id); dispatch('close'); dispatch('move-up', id)"), `createEventDispatcher is Svelte 4's. Take onmoveUp and onclose as callback props: dispatch('move-up', { … }) becomes onmoveUp?.({ … }). Where the view is used, on:move-up becomes onmoveUp.${takesObject}`],
    ['one that other code sends with', view("import { createEventDispatcher } from 'svelte'\nimport { keys } from './keys'\nkeys(createEventDispatcher())"), `createEventDispatcher is Svelte 4's. Take a callback prop for each event: dispatch('vote', { … }) becomes onvote?.({ … }). Where the view is used, on:vote becomes onvote.${takesObject}`],
    ['one that sends nothing', view("import { createEventDispatcher } from 'svelte'\nconst dispatch = createEventDispatcher()"), "createEventDispatcher is Svelte 4's. The view sends nothing with it, so remove it."],
    ['on:', '<button on:click={() => {}}>Vote</button>', "on:click is Svelte 4's. Write onclick={…}."],
    ['on: with modifiers', '<form on:submit|preventDefault|once={() => {}}></form>', "on:submit is Svelte 4's. Write onsubmit={…}, and do in the handler what |preventDefault|once did."],
    ['on: with only a modifier', '<form on:submit|preventDefault></form>', "on:submit is Svelte 4's. Write onsubmit={…}, and do in the handler what |preventDefault did. It passes the event on too: if a host listens to it, take a callback prop, onsubmit, and call it there. Where the view is used, on:submit becomes onsubmit."],
    ['on: with a modifier that the attribute has too', '<div on:click|capture={() => {}}></div>', "on:click is Svelte 4's. Write onclickcapture={…}."],
    ['on: that passes an event on', '<button on:click>Vote</button>', "on:click is Svelte 4's. It passes the event on to the host: take a callback prop, onclick, and write {onclick} here. Where the view is used, on:click becomes onclick."],
    ['on: on a component', view("import Poll from './Poll.svelte'", '<Poll on:vote={() => {}} />'), `on:vote is Svelte 4's. Pass a callback prop: onvote={…}. Its handler takes what was in event.detail.${mustTake('onvote')}`],
    ["on: that passes a component's event on", view("import Poll from './Poll.svelte'", '<Poll on:move-up />'), `on:move-up is Svelte 4's. It passes the event on to the host: take a callback prop, onmoveUp, and write {onmoveUp} here. Where the view is used, on:move-up becomes onmoveUp.${mustTake('onmoveUp')}`],
  ])('%s', says)

  const slot = "<slot> is Svelte 4's. Take its content as a snippet prop, "
  const card = (markup: string) => view("import Card from './Card.svelte'", markup)
  test.each<Case>([
    ['<slot />', '<slot />', `${slot}children?: import('svelte').Snippet, and write {@render children?.()}.`],
    ['a slot with a name and a default', '<slot name="footer">Nobody yet</slot>', `${slot}footer?: import('svelte').Snippet, and write {#if footer}{@render footer()}{:else} … {/if}. Where the view is used, slot="footer" becomes {#snippet footer()} … {/snippet}.`],
    ['a slot that gives values', view('const poll = 1\nconst first = 1', '<slot name="poll-row" {poll} isFirst={poll === first} tone="warm" />'), `${slot}pollRow?: import('svelte').Snippet<[{ … }]>, and write {@render pollRow?.({ poll, isFirst: poll === first, tone: … })}. Where the view is used, slot="poll-row" becomes {#snippet pollRow({ poll, isFirst, tone })} … {/snippet}.`],
    ["a slot called like one of the view's own names", view('const polls = [1]', '{#each polls as poll}<slot name="poll" {poll} />{/each}'), `${slot}pollSnippet?: import('svelte').Snippet<[{ … }]>, and write {@render pollSnippet?.({ poll })}. Where the view is used, slot="poll" becomes {#snippet pollSnippet({ poll })} … {/snippet}.`],
    ['a slot that gives values, with no name', view('const poll = 1', '<slot {poll} />'), `${slot}children?: import('svelte').Snippet<[{ … }]>, and write {@render children?.({ poll })}. Where the view is used, let:poll becomes {#snippet children({ poll })} … {/snippet}.`],
    ['slot="…"', card('<Card><p class="wide" slot="footer">Tea</p></Card>'), 'slot="…" is Svelte 4\'s. Pass it to the component as a snippet: {#snippet footer()} … {/snippet}.'],
    ['let: on a component', card('<Card let:item let:index={i}>{i}{item}</Card>'), "let: is Svelte 4's. Take what the component gives as the snippet's parameter: {#snippet children({ item, index: i })} … {/snippet}."],
    ['let: beside slot="…"', card('<Card><Card slot="row" let:item>{item}</Card></Card>'), 'slot="…" is Svelte 4\'s. Pass it to the component as a snippet: {#snippet row({ item })} … {/snippet}.'],
    ['<svelte:fragment>', card('<Card><svelte:fragment slot="top-row" let:item>{item}</svelte:fragment></Card>'), `<svelte:fragment> is Svelte 4's. Pass its content as a snippet: {#snippet topRow({ item })} … {/snippet}.${mustTake('topRow')}`],
    ['<svelte:component>', view("import * as icons from './icons'", '<svelte:component this={icons.Tea} />'), "<svelte:component> is Svelte 4's. Write its component as the tag: <Icon />, or <item.icon />. Give any other a name with a capital first: {@const Icon = …} in a block, or const Icon = $derived(…) in the script."],
    ['<svelte:self>', '{#if false}<svelte:self />{/if}', "<svelte:self> is Svelte 4's. Import the view in itself: import Self from './Poll.svelte', and write <Self />."],
  ])('%s', says)
})

test('it points at the old syntax, says once what goes for all of it, and points once at what the view does in many places', async () => {
  const source = view("import { createEventDispatcher } from 'svelte'\nexport let a = 1\nexport let b = 2", '<p class={$$props.class} title={$$props.title} on:click={() => {}}>{a}{b}</p>')
  const found = (await findings(source)).filter((each) => each.rule === 'no-svelte-4')
  expect(found.map((each) => source.slice(each.start, each.end))).toEqual(['createEventDispatcher', 'a = 1', '$$props', 'on:click={() => {}}'])
  expect(found[2]!.start).toBe(source.indexOf('$$props'))
  expect(found.map((each) => each.message.endsWith(TOGETHER))).toEqual([true, false, false, false])
})

describe('a plain variable', () => {
  const toggle = '<button onclick={() => (open = !open)}>{open}</button>'
  const says = (line: string) => `A plain variable for state is Svelte 4's. Write let ${line}, since with runes the page doesn't follow a plain one.`

  test.each([
    ['in a file with runes', 'let { label }: { label: string } = $props()\nlet open = false', `{label}${toggle}`, 'open = $state(false)'],
    ['in one without', 'let open: boolean = false', toggle, 'open: boolean = $state(false)'],
    ['with no first value', 'let query: string', '<input bind:value={query} />', 'query: string = $state(…)'],
  ])('is state when the view changes and shows it, %s', async (_, script, markup, line) => expect(await messages(view(script, markup))).toEqual([says(line)]))

  test('is looked for once the rest is Svelte 5: until then, every message says that it needs $state', async () => {
    expect(await messages(view('export let label: string\nlet open = false', `{label}${toggle}`))).toHaveLength(1)
  })

  test.each([
    ['what has its rune', 'let open = $state(false)', toggle],
    ['what stays the same', 'let open = false', '{open}'],
    ["what the page doesn't show", 'let open = false', '<button onclick={() => (open = !open)}>Menu</button>'],
    ['an element', 'let menu: HTMLElement', '<nav bind:this={menu}></nav><button onclick={() => menu.focus()}>Menu</button>'],
    ["another variable of that name", 'let open = false\nconst toggle = (open: boolean) => { open = !open }', '<button onclick={() => toggle(true)}>{open}</button>'],
  ])("isn't when it's %s", async (_, script, markup) => expect(await messages(view(script, markup))).toEqual([]))

  test('is found in a view whose styles need a preprocessor', async () => {
    expect(await messages(`${view('let open = false', toggle)}\n<style lang="scss">\n$red: #f00;\nbutton { color: $red }\n</style>`)).toEqual([says('open = $state(false)')])
  })
})

test.each([
  ['what a host can call', view('let open = $state(false)\nexport const toggle = () => { open = !open }\nexport function close() { open = false }', '{open}')],
  ['a module script', '<script module lang="ts">\nexport const SIZES = [1, 2]\n</script>'],
  ["a web component's slots", '<poll-card><p slot="footer">Tea</p></poll-card>'],
  ['another label', view('outer: for (;;) break outer')],
  ["svelte's other functions", view("import { onMount, tick, untrack } from 'svelte'\nonMount(() => { untrack(tick) })")],
])('it leaves alone %s', async (_, source) => expect(await messages(source)).toEqual([]))

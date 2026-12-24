// no-svelte-4, in views written here: what it says of each old syntax, and which variables it takes for state.

import { describe, expect, test } from 'bun:test'
import { findings, view } from './rules-helpers.ts'

/** What the rule says of a view. */
async function messages(source: string): Promise<string[]> {
  return (await findings(source, 'src/Poll.svelte')).filter((each) => each.rule === 'no-svelte-4').map((each) => each.message)
}

describe('says what to write instead of', () => {
  type Case = [code: string, source: string, message: string]
  const says = async (_: string, source: string, expected: string) => expect(await messages(source)).toEqual([expected])

  const props = "export let is Svelte 4's. Take the props from $props(): "
  const inside = 'only shows when the host has it in $state: set the prop to a changed copy instead.'
  const five = ['b', 'c', 'd', 'e'].map((name) => `export let ${name}: string`).join('\n')
  test.each<Case>([
    ['export let', view('export let label: string\nexport let count = 0'), `${props}let { label, count = 0 }: { label: string; count?: number } = $props().`],
    ['export let, in JavaScript', '<script>\nexport let label\nexport let count = 0\nexport let onvote = undefined\n</script>', `${props}/** @type {{ label: …; count?: number; onvote?: (event: { … }) => void }} */ let { label, count = 0, onvote = undefined } = $props().`],
    ['a prop by another name', view("let klass = 'card'\nexport { klass as class }"), `${props}let { class: klass = 'card' }: { class?: string } = $props().`],
    ['many props, and a long default', view(`export let a = { title: 'A title of some length', description: 'and a description of it' }\n${five}`), `${props}let { a = …, b, c, d, … }: { a?: …; b: string; c: string; d: string; … } = $props().`],
    ['props that the view sets', view("export let query = ''\nexport let open: boolean", '<input bind:value={query} /><button onclick={() => (open = !open)}>Open</button>'), `${props}let { query = $bindable(''), open = $bindable() }: { query?: string; open: boolean } = $props().`],
    ['many props, with the last one set', view(`export let a = 1\n${five}`, '<input bind:value={e} />'), `${props}let { a = 1, b, c, d, … }: { a?: number; b: string; c: string; d: string; … } = $props(). The others that the view sets need $bindable() too, like e = $bindable().`],
    ['a prop that the view changes inside', view('export let form: { name: string }', '<button onclick={() => (form.name = "")}>Clear</button>'), `${props}let { form }: { form: { name: string } } = $props(). A change inside a prop, as to form.name, ${inside}`],
    ['a prop that the view sorts as the page renders', view('export let items: number[]', '{#each items.sort() as item (item)}{item}{/each}'), `${props}let { items }: { items: number[] } = $props(). items.sort() changes items itself, which throws in a $derived or the markup when it's state: write items.slice().sort().`],
    ['props that the view sorts as the page renders', view('export let todo: number[]\nexport let done: number[]', '{#each todo.sort() as each (each)}{each}{/each}{#each done.sort().reverse() as each (each)}{each}{/each}{todo.sort().length}'), `${props}let { todo, done }: { todo: number[]; done: number[] } = $props(). todo.sort() and done.sort() change the lists themselves, which throws in a $derived or the markup when they're state: write todo.slice().sort() and done.slice().sort().`],
    ['a prop whose items the view changes', view('export let todos: { done: boolean }[]', '{#each todos.filter(Boolean) as todo (todo)}<input type="checkbox" bind:checked={todo.done} />{/each}'), `${props}let { todos }: { todos: { done: boolean }[] } = $props(). A change inside a prop, as to todo.done, ${inside}`],
  ])('%s', says)

  const other = "$: is Svelte 4's. Write $derived.by(() => { … }) for a value it works out, or $effect(() => { … }) for something it does. An effect runs again when anything it reads changes, even what it sets itself or what a callback it calls reads. If it does either, read what it should follow first, and do the rest in untrack(() => { … })."
  test.each<Case>([
    ['$: with a value', view('const count = 1\n$: doubled = count * 2'), "$: is Svelte 4's. Write let doubled = $derived(count * 2)."],
    ['$: with a long value', view("const polls: string[] = []\n$: long = polls.filter((poll) => poll.length > 10).map((poll) => poll.toUpperCase())"), "$: is Svelte 4's. Write let long = $derived(…)."],
    ['$: with a value from a field of that name', view('const folder = { files: [1] }\n$: files = folder.files'), "$: is Svelte 4's. Write let files = $derived(folder.files)."],
    ['$: for a variable that has a let', view('const count = 1\nlet doubled: number\n$: doubled = count * 2'), "$: is Svelte 4's. Write let doubled = $derived(count * 2), in place of its own let."],
    ['$: that sorts a part of a prop', view('let { poll }: { poll: { options: number[] } } = $props()\n$: sorted = poll.options.sort((a, b) => a - b)'), "$: is Svelte 4's. Write let sorted = $derived(poll.options.sort((a, b) => a - b)). poll.options.sort(…) changes poll.options itself, which throws in a $derived or the markup when it's state: write poll.options.slice().sort(…)."],
    ['$: that sorts a list that may not be there', view('let { polls }: { polls?: number[] } = $props()\n$: sorted = polls?.sort() ?? []'), "$: is Svelte 4's. Write let sorted = $derived(polls?.sort() ?? []). polls?.sort() changes polls itself, which throws in a $derived or the markup when it's state: write polls?.slice().sort()."],
    ['$: that calls a function that sorts a prop', view('let { polls }: { polls: number[] } = $props()\nconst byName = () => polls.sort()\n$: sorted = byName()'), "$: is Svelte 4's. Write let sorted = $derived(byName()). polls.sort() changes polls itself, which throws in a $derived or the markup when it's state: write polls.slice().sort()."],
    ["$: that sorts a copy, beside a const with several names", view('const { polls } = { polls: [3, 1] }\n$: sorted = [...polls].sort()'), "$: is Svelte 4's. Write let sorted = $derived([...polls].sort())."],
    ['$: that sorts a list of its own', view('const polls = [3, 1]\n$: sorted = polls.filter(Boolean).sort()'), "$: is Svelte 4's. Write let sorted = $derived(polls.filter(Boolean).sort())."],
    ["$: that sorts a function's own list", view('const polls = [3, 1]\n$: sorted = [[2, 1]].map((polls) => polls.sort())'), "$: is Svelte 4's. Write let sorted = $derived([[2, 1]].map((polls) => polls.sort()))."],
    ['$: that sorts a list from elsewhere', view("import { SIZES } from './sizes'\n$: sorted = SIZES.sort()"), "$: is Svelte 4's. Write let sorted = $derived(SIZES.sort())."],
    ['$: that sets a store', view("import { errors } from './errors'\nconst open = true\n$: $errors = open ? [] : ['closed']"), other],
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

  test('$: that sets a prop, as its host can follow that', async () => {
    expect((await messages(view('export let polls: string[]\nexport let open = false\n$: open = polls.length > 0')))[1]).toBe(other)
  })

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
    ['on: for a touch', '<div on:touchmove|preventDefault={() => {}}></div>', "on:touchmove is Svelte 4's. Write ontouchmove={…}, and do in the handler what |preventDefault did. A handler that stops the scroll needs {@attach (node) => on(node, 'touchmove', …, { passive: false })} instead, with on from svelte/events."],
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
    ["a slot called like an {#each}'s item", view('const polls = [1]', '{#each polls as poll}<slot name="poll" {poll} />{/each}'), `${slot}poll?: import('svelte').Snippet<[{ … }]>, by another name, poll: pollSnippet, and write {@render pollSnippet?.({ poll })}. Where the view is used, slot="poll" becomes {#snippet poll({ poll })} … {/snippet}.`],
    ['a slot called like a prop', view('let { title }: { title: string } = $props()', '<slot name="title">{title}</slot>'), `${slot}titleSnippet?: import('svelte').Snippet, and write {#if titleSnippet}{@render titleSnippet()}{:else} … {/if}. Where the view is used, slot="title" becomes {#snippet titleSnippet()} … {/snippet}.`],
    ['a slot that gives values, with no name', view('const poll = 1', '<slot {poll} />'), `${slot}children?: import('svelte').Snippet<[{ … }]>, and write {@render children?.({ poll })}. Where the view is used, let:poll becomes {#snippet children({ poll })} … {/snippet}.`],
    ['slot="…"', card('<Card><p class="wide" slot="footer">Tea</p></Card>'), 'slot="…" is Svelte 4\'s. Pass it to the component as a snippet: {#snippet footer()} … {/snippet}.'],
    ['let: on a component', card('<Card let:item let:index={i}>{i}{item}</Card>'), "let: is Svelte 4's. Take what the component gives as the snippet's parameter: {#snippet children({ item, index: i })} … {/snippet}."],
    ['let: beside slot="…"', card('<Card><Card slot="row" let:item>{item}</Card></Card>'), 'slot="…" is Svelte 4\'s. Pass it to the component as a snippet: {#snippet row({ item })} … {/snippet}.'],
    ['<svelte:fragment>', card('<Card><svelte:fragment slot="top-row" let:item>{item}</svelte:fragment></Card>'), `<svelte:fragment> is Svelte 4's. Pass its content as a snippet: {#snippet topRow({ item })} … {/snippet}.${mustTake('topRow')}`],
    ['<svelte:component>', view("import * as icons from './icons'", '<svelte:component this={icons.Tea} />'), "<svelte:component> is Svelte 4's. Write its component as the tag: <Icon />, or <item.icon />. Give any other a name with a capital first: {@const Icon = …} in a block, or const Icon = $derived(…) in the script."],
    ['<svelte:self>', '{#if false}<svelte:self />{/if}', "<svelte:self> is Svelte 4's. Import the view in itself: import Self from './Poll.svelte', and write <Self />."],
  ])('%s', says)
})

test.each([
  ['itself', '<Card><slot name="footer" slot="footer" /></Card>', 'footer?: import(\'svelte\').Snippet, by another name, footer: footerSnippet, and write {@render footerSnippet?.()}.', '{#snippet footer()} … {/snippet}.'],
  ['inside an element', '<Card><p slot="footer"><slot name="footer" /></p></Card>', 'footer?: import(\'svelte\').Snippet, by another name, footer: footerSnippet, and write {@render footerSnippet?.()}.', '{#snippet footer()} … {/snippet}.'],
  ['with what the component gives', '<Card let:poll><slot {poll} /></Card>', "children?: import('svelte').Snippet<[{ … }]>, by another name, children: childrenSnippet, and write {@render childrenSnippet?.({ poll })}.", '{#snippet children({ poll })} … {/snippet}.'],
])("a slot that's passed on, %s, gets another name there: on the server, a snippet that renders its own name never ends", async (_, markup, prop, passed) => {
  const said = (await messages(view("import Card from './Card.svelte'", markup))).join('\n')
  expect(said).toContain(prop)
  expect(said).toContain(passed)
})

test('it points at the old syntax, once at what the view does in many places, and says with the first to change it all together', async () => {
  const source = view("import { createEventDispatcher } from 'svelte'\nexport let a = 1\nexport let b = 2", '<p class={$$props.class} title={$$props.title} on:click={() => {}}>{a}{b}</p>')
  const found = (await findings(source)).filter((each) => each.rule === 'no-svelte-4')
  expect(found.map((each) => source.slice(each.start, each.end))).toEqual(['createEventDispatcher', 'a = 1', '$$props', 'on:click={() => {}}'])
  expect(found[2]!.start).toBe(source.indexOf('$$props'))
  const together = " Change all of this file's Svelte 4 syntax in one edit, since some of it doesn't work beside Svelte 5's."
  expect(found.map((each) => each.message.endsWith(together))).toEqual([true, false, false, false])
})

describe('a plain variable', () => {
  const toggle = '<button onclick={() => (open = !open)}>{open}</button>'
  const says = (line: string) => `A plain variable for state is Svelte 4's. Write let ${line}, since with runes the page doesn't follow a plain one.`
  const workOut = (name: string, when: string) => `Work it out in a $derived ${when}, alone or with the value that it's set beside: const { …, ${name} } = $derived(…).`
  const throws = (name: string) => `A plain variable for state is Svelte 4's. With runes the page doesn't follow a plain one, and in $state this one throws, as it's set while the page renders. ${workOut(name, 'instead')}`
  const mayThrow = (name: string) => ` If that throws state_unsafe_mutation, it's set while the page renders. ${workOut(name, 'then')}`

  test.each([
    ['in a file with runes', 'let { label }: { label: string } = $props()\nlet open = false', `{label}${toggle}`, 'open = $state(false)'],
    ['in one without', 'let open: boolean = false', toggle, 'open: boolean = $state(false)'],
    ['with no first value', 'let query: string', '<input bind:value={query} />', 'query = $state<string>()'],
    ['through a $derived', "let query = ''\nconst found = $derived(['tea'].filter((each) => each.includes(query)))", "{found}<button onclick={() => (query = 'a')}>a</button>", "query = $state('')"],
    ['through a $derived.by', 'let page = 1\nconst first = $derived.by(() => { const at = page; return at * 10 })', '{first}<button onclick={() => page++}>Next</button>', 'page = $state(1)'],
    ['inside', "let form = { name: '' }", '<input bind:value={form.name} />', "form = $state({ name: '' })"],
    ['given to an action', "import { tooltip } from './tooltip'\nlet label = ''", "<p use:tooltip={label}>Tea</p><button onclick={() => (label = 'a')}>a</button>", "label = $state('')"],
    ['holding elements it shows something by', 'const rows: Record<string, HTMLElement> = {}\nconst ids = [\'a\']', "{#each ids as id (id)}<li bind:this={rows[id]}>{rows[id] ? 'shown' : ''}</li>{/each}", 'rows: Record<string, HTMLElement> = $state({})'],
    ["in the {:else} of an {#if} with an {@const} of that name", "let poll = ''\nconst polls = ['a']", "{#if polls.length > 0}{@const poll = polls[0]}{poll}{:else}{poll}{/if}<button onclick={() => (poll = 'b')}>b</button>", "poll = $state('')"],
    ["by whether a block with an {@const} of that name is there", "let poll = ''\nconst polls = ['a']", "{#if poll}{@const poll = polls[0]}{poll}{/if}<button onclick={() => (poll = 'b')}>b</button>", "poll = $state('')"],
    ['beside a block with an {@const} of that name', "let poll = ''\nconst polls = ['a']", "{#if polls.length > 0}{@const poll = polls[0]}{poll}{/if}{poll}<button onclick={() => (poll = 'b')}>b</button>", "poll = $state('')"],
  ])('is state when the view changes and shows it, %s', async (_, script, markup, line) => expect(await messages(view(script, markup))).toEqual([says(line)]))

  /** The ones it finds in Svelte 4's syntax. */
  const plain = async (script: string, markup: string) => (await messages(view(script, markup))).filter((each) => each.startsWith('A plain')).map((each) => /let (\w+)/.exec(each)![1])

  test("is state beside Svelte 4's syntax too, when a $: follows it", async () => {
    expect(await plain("export let polls: string[]\nlet query = ''\n$: found = polls.filter((each) => each.includes(query))", `{found}<button on:click={() => (query = 'a')}>a</button>`)).toEqual(['query'])
    // It starts from the last value, so it isn't only worked out
    expect(await plain('export let last: number\nlet at = 0\n$: at = Math.min(at, last)', '{at}<button on:click={() => at++}>Next</button>')).toEqual(['at'])
    // Its $: becomes an $effect, which can change state
    expect(await plain('export let value: number\nlet last = 0\nlet total = 0\nconst remember = (to: number) => { last = to; return to }\n$: total += remember(value)', '{total}{last}')).toEqual(['last'])
    // What a function does with the handler that it's given, now or later, isn't known, but an on: only takes the one it gives back
    const debounced = view("import { debounce } from './debounce'\nlet query = ''", "{query}<button on:click={debounce(() => (query = 'a'))}>a</button>")
    expect((await messages(debounced))[0]).toStartWith(`${says("query = $state('')")} Change all of this file's`)
  })

  test.each([
    ['what a $: works out', 'export let polls: string[]\nlet first = ""\n$: first = polls[0]!', '{first}<button on:click={() => (first = "a")}>a</button>'],
    ['what only a $: sets', 'export let votes: number[]\nlet total = 0\n$: { total = 0; votes.forEach((each) => { total += each }) }', '{total}'],
    ["what only a function reads and sets that a $: works a value out with, as a $derived then calls it", 'export let value: number\nlet last = 0\nconst change = (to: number) => { const by = to - last; last = to; return by }\n$: by = change(value)', '{by}'],
    ['what a $: sets but nothing reads', 'export let open: boolean\nlet last = 0\n$: if (open) last = 1', '<button on:click={() => (last = 0)}>Open</button>'],
    ['a prop by another name', 'let klass = "card"\nexport { klass as class }', '<button class={klass} on:click={() => (klass = "wide")}>Open</button>'],
    ["a component's let: of that name", "import Card from './Card.svelte'\nlet poll = ''\nexport const choose = (to: string) => { poll = to }", '<Card let:poll>{poll}</Card>'],
  ])("isn't in Svelte 4's syntax when it's %s", async (_, script, markup) => expect(await plain(script, markup)).toEqual([]))

  test.each([
    ['what has its rune', 'let open = $state(false)', toggle],
    ['what stays the same', 'let open = false', '{open}'],
    ["what the page doesn't show", 'let open = false', '<button onclick={() => (open = !open)}>Menu</button>'],
    ['what only its script sets, as it runs', "let { big }: { big: boolean } = $props()\nlet size = 'md'\nif (big) size = 'lg'\nconst sizes: Record<string, number> = {}\nsizes.md = 1", '{size}{sizes.md}'],
    ['an object with state of its own', "import { Tween } from 'svelte/motion'\nconst votes = new Tween(0)", '{votes.current}<button onclick={() => (votes.target = 1)}>Vote</button>'],
    ['what a $derived only reads later', 'let at = 0\nlet open = $state(false)\nconst move = $derived(open ? () => (at = at + 1) : undefined)', '<button onclick={move} ondblclick={() => (open = true)}>Move</button>'],
    ["what a $derived calls something else", 'let page = 1\nconst sizes = $derived([1, 2].map((page) => page * 2))', '{sizes}<button onclick={() => (page = 2)}>Next</button>'],
    ['what Svelte takes for a store, after a prop called state', 'let { state }: { state: string } = $props()\nlet open = $state(false)', `{state}${toggle}`],
    ['an element', 'let menu: HTMLElement', '<nav bind:this={menu}></nav><button onclick={() => menu.focus()}>Menu</button>'],
    ['elements by key', "const rows: Record<string, HTMLElement> = {}\nconst ids = ['a']", '{#each ids as id (id)}<li bind:this={rows[id]}>{id}</li>{/each}<button onclick={() => rows.a?.focus()}>First</button>'],
    ["its module's, which Svelte 4 didn't follow either", '</script>\n<script module lang="ts">\nlet views = 0', '{views}<button onclick={() => views++}>Add</button>'],
    ["another variable of that name", 'let open = false\nconst toggle = (open: boolean) => { open = !open }', '<button onclick={() => toggle(true)}>{open}</button>'],
    ["an {#each}'s item of that name", "let poll = ''\nconst polls = ['a']\nconst choose = (to: string) => { poll = to }", '{#each polls as poll (poll)}<button onclick={() => choose(poll)}>{poll}</button>{/each}'],
    ["an {@const} of that name", "let poll = ''\nconst polls = ['a']\nconst choose = (to: string) => { poll = to }", '{#if polls.length > 0}{@const poll = polls[0]!}<button onclick={() => choose(poll)}>{poll}</button>{/if}'],
  ])("isn't when it's %s", async (_, script, markup) => expect(await messages(view(script, markup))).toEqual([]))

  describe("that's set as the page renders, where $state throws, is worked out in a $derived", () => {
    const FILTER = 'const filter = (list: string[]) => { const found = list.filter(Boolean); count = found.length; return found }'
    test.each([
      ["a function that a $: works a value out with, and the markup shows it", `export let items: string[]\nlet count = 0\n${FILTER}\n$: found = filter(items)`, '{found}{count}'],
      ['a function that the markup calls, and another part of the markup shows it', `let count = 0\n${FILTER}`, "{#each filter(['a']) as each (each)}{each}{/each}{#if count > 0}{count}{/if}"],
      ['a $derived, and another reads it', 'let count = 0\nconst found = $derived((count = 1))\nconst label = $derived(`${count} found`)', '{found}{label}'],
      ['a $derived.by, and the markup shows it', 'let count = 0\nconst found = $derived.by(() => { count = 1; return 1 })', '{found}{count}'],
      ['a function called like another of a function of its own', 'let count = 0\nconst add = () => { const keep = () => { count += 1 }; keep(); return 1 }\nconst other = () => { const keep = () => {}; keep() }', '{add()}{count}'],
      ['a $derived, and a bind: shows it', `let count = 0\n${FILTER}\nconst found = $derived(filter(['a']))`, '{found}<input bind:value={count} />'],
      ['a $derived, and a $: does something with it', `let count = 0\n${FILTER}\nconst found = $derived(filter(['a']))\n$: if (count > 0) console.log(count)`, '{found}'],
      ['a $derived, and a handler sets it too', `let count = 0\n${FILTER}\nconst found = $derived(filter(['a']))`, '{found}{count}<button onclick={() => (count = 0)}>Clear</button>'],
      ['a function that empties an object and fills it', "let count: Record<string, string> = {}\nconst check = (name: string) => { count = {}; if (!name) count.name = 'No name'; return !name }\nconst valid = $derived(check(''))", '{valid}{count.name}'],
      ['a function that only fills an object', "const count: Record<string, string> = {}\nconst check = (name: string) => { count.name = name; return !name }\nconst valid = $derived(check(''))", '{valid}{count.name}'],
      ["one that a list's own method calls", 'let count = 0', '{[1].map((each) => { count += each; return each })}{count}'],
      ['one that untrack() calls', "import { untrack } from 'svelte'\nlet count = 0\nconst found = $derived(untrack(() => { count = 1; return 1 }))", '{found}{count}'],
    ])('%s', async (_, script, markup) => expect((await messages(view(script, markup))).filter((each) => each.startsWith('A plain')).map((each) => each.replace(/ Change all of .*/, ''))).toEqual([throws('count')]))

    // What an async function does after an await, it does once the page has rendered
    test.each([
      ['at first', 'count = 1; await 0', 'now'],
      ['after an await', 'await 0; count = 1', 'later'],
      ['to what it awaits', 'count = await of', 'later'],
      ['in what it awaits', 'await (count = 1)', 'now'],
      ['with what it calls after an await', 'await 0; add()', 'later'],
      ['with what it calls to wait for', 'await add()', 'now'],
      ['when what it awaited fails', "try { await 0 } catch { count = 1 }", 'later'],
      ['after an await that may not come', 'if (of) await 0; count = 1', 'now'],
      ['beside an await that may not come', 'if (of) await 0; else count = 1', 'now'],
      ['after an else with an await', 'if (of) of++; else await 0; count = 1', 'now'],
      ['after an await that may not come, in its branch', 'if (of) { await 0; count = 1 }', 'later'],
      ['after a && with an await', 'of && (await 0); count = 1', 'now'],
      ['after a ? with an await', 'of ? await 0 : 0; count = 1', 'now'],
      ['after a case with an await', 'switch (of) { case 1: await 0 } count = 1', 'now'],
      ['after an await in its case', 'switch (of) { case 1: await 0; count = 1 }', 'later'],
      ['after a loop with an await', 'for (const each of [of]) await each; count = 1', 'now'],
      ['after an await in its loop', 'while (of) { await 0; count = 1 }', 'later'],
      ["after another function's await", 'const wait = async () => { await 0 }; count = 1', 'now'],
    ])('or is state when an {#await} calls an async function that sets it %s: %s, %s', async (_, body, when) => {
      const script = `let count = 0\nconst add = () => { count += 1 }\nconst load = async (of: number) => { ${body} }`
      expect(await messages(view(script, '{#await load(1)}Loading{/await}{count}'))).toEqual([when === 'now' ? throws('count') : says('count = $state(0)')])
    })

    test.each([
      ["another function gets the one that sets it, like a menu's item", "import { item } from './menu'\nlet open = false\nconst items = $derived([item('Close', () => (open = false))])", '{items}{open}'],
      ['another function made the one that sets it, which the page calls', "import { once } from './once'\nlet open = false\nconst first = once(() => { open = true })", '{first()}{open}'],
      ['a $: gives it to another function', "import { columns } from './columns'\nexport let rows: string[]\nlet open = ''\nfunction edit(row: string) { open = row }\n$: all = columns(rows, edit)", '{all}{open}'],
    ])("or in one if $state turns out to throw, when that can't be told: %s", async (_, script, markup) => {
      const [plain] = (await messages(view(script, markup))).filter((each) => each.startsWith('A plain')).map((each) => each.replace(/ Change all of .*/, ''))
      const line = /let (open = .+)/.exec(script)![1]!
      expect(plain).toBe(says(line.replace(/= (.+)/, '= $state($1)')) + mayThrow('open'))
    })
  })

  test.each([
    ['another function gets', "import { item } from './menu'\nlet open = false\nconst items = $derived([item(open ? 'Close' : 'Open', () => (open = !open))])", '{items}'],
    ['another function made', "import { once } from './once'\nlet last = 0\nconst sign = once((to: number) => { last = to; return last })", '{sign(1)}'],
    ['a {@render} calls for its argument', 'let last = 0\nconst sign = (to: number) => { const by = to - last; last = to; return by }', '{#snippet row(by: number)}{by}{/snippet}{@render row(sign(1) + last)}'],
    ['a text calls before it shows it', 'let last = 0\nconst sign = (to: number) => { last = to; return to }', '{`${sign(1)} ${last}`}'],
    ['a $derived holds', 'let last = 0\nconst sign = $derived((to: number) => { last += to; return last })', '{sign(1)}'],
  ])("isn't when only what sets it as the page renders reads it, as a function that %s", async (_, script, markup) => expect(await messages(view(script, markup))).toEqual([]))

  test.each(['copyWithin(0, 1)', 'fill(0)', 'pop()', 'push(1)', 'shift()', 'splice(0, 1)', 'unshift(1)'])("isn't when a $derived changes it where it is, as state throws there: %s", async (change) => {
    const script = (list: string) => `let seen = [3, 1, 2]\nconst count = $derived.by(() => { ${list}.${change}; return seen.length })`
    expect(await plain(script('seen'), '{count}<button onclick={() => (seen = [])}>Clear</button>')).toEqual([])
    expect(await plain(script('seen.slice()'), '{count}<button onclick={() => (seen = [])}>Clear</button>')).toEqual(['seen'])
  })

  test.each([
    ['sort()', 'sort()'],
    ['sort((a, b) => a - b)', 'sort(…)'],
    ['reverse()', 'reverse()'],
  ])('is state when the page only sorts it, as it can sort a copy: %s', async (call, short) => {
    const script = `let open = false\nlet seen = [3, 1, 2]\nconst sorted = $derived(seen.${call})`
    expect(await messages(view(script, `{sorted}${toggle}<button onclick={() => (seen = [])}>Clear</button>`))).toEqual([
      `${says('open = $state(false)')} Change all of this file's Svelte 4 syntax in one edit, since some of it doesn't work beside Svelte 5's.`,
      `${says('seen = $state([3, 1, 2])')} seen.${short} changes seen itself, which throws in a $derived or the markup when it's state: write seen.slice().${short}.`,
    ])
  })

  test.each([
    ...['every', 'filter', 'find', 'findLast', 'flatMap', 'forEach', 'map', 'reduce', 'some'].map((each): [string, string] => [`[1].${each}`, 'now']),
    ['setInterval', 'later'],
    ['wait.then', 'later'],
  ])('needs untrack() in an $effect when the $effect adds to it as it runs: %s(…) calls what adds to it %s', async (call, when) => {
    const [message] = await messages(view(`let total = 0\nconst wait = Promise.resolve()\n$effect(() => { ${call}(() => { total += 1 }) })`, '{total}'))
    expect(message!.endsWith('untrack(() => { … }).')).toBe(when === 'now')
  })

  test('is state with no word of a copy when only what a handler or a snippet gets sorts it', async () => {
    const script = 'let seen = [3, 1, 2]\nconst sort = () => { seen.sort(); seen = [...seen] }'
    const markup = '{seen}<button onclick={sort}>Sort</button>{#snippet row(by: () => void)}<button onclick={by}>Sort</button>{/snippet}{@render row(() => { seen.reverse(); seen = [...seen] })}'
    expect(await messages(view(script, markup))).toEqual([says('seen = $state([3, 1, 2])')])
  })

  test('needs untrack() only when the $effect reads it as well', async () => {
    const said = await messages(view('let [runs, last] = [0, 0]\nlet total = 0\nlet at = 0\n$effect(() => { total += 1; at = 1 })', '{total}{at}'))
    expect(said.map((each) => [/let (\w+)/.exec(each)![1], each.includes('untrack(')])).toEqual([
      ['total', true],
      ['at', false],
    ])
  })

  test('is found in a view whose styles need a preprocessor', async () => {
    expect(await messages(`${view('let open = false', toggle)}\n<style lang="scss">\n$red: #f00;\nbutton { color: $red }\n</style>`)).toEqual([says('open = $state(false)')])
  })
})

test.each([
  ['what a host can call', view('let open = $state(false)\nexport const toggle = () => { open = !open }\nexport function close() { open = false }', '{open}')],
  ['a module script', '<script module lang="ts">\nexport const SIZES = [1, 2]\n</script>'],
  ["a web component's slots", '<poll-card><p slot="footer">Tea</p></poll-card>'],
  ['the slots of a view that is one', '<svelte:options customElement="poll-card" />\n<slot name="footer" />'],
  ['a store that is set to itself', view("import { polls } from './polls'\nconst add = () => { $polls.push('b'); $polls = $polls }", '<button onclick={add}>{$polls}</button>')],
  ['another label', view('outer: for (;;) break outer')],
  ["svelte's other functions", view("import { onMount, tick, untrack } from 'svelte'\nonMount(() => { untrack(tick) })")],
])('it leaves alone %s', async (_, source) => expect(await messages(source)).toEqual([]))

// The rules about a view's markup, its links and its lists, in views written here: what each flags, what it
// leaves alone and what it says.

import { describe, expect, test } from 'bun:test'
import { broken, findings, view } from './rules-helpers.ts'

describe('link-props', () => {
  const withMarkup = (markup: string) => view("import Card from './Card.svelte'\nlet { id, href, open }: { id: string; href: string; open: boolean } = $props()", markup)

  test.each([
    '<a href="/polls">Polls</a>',
    '<a href="/polls/{id}">Poll</a>',
    '<a href={`/polls/${id}`}>Poll</a>',
    "<a href={'/polls/' + id}>Poll</a>",
    '<Card href="/polls" />',
  ])('flags %s', async (markup) => expect(await broken(withMarkup(markup))).toEqual(['link-props']))

  test.each([
    '<a {href}>Poll</a>',
    '<a href>Poll</a>',
    '<a href={undefined}>Poll</a>',
    '<a href={/* the host resolves it */ href}>Poll</a>',
    '<a href={/^https?:/.test(href) ? href : `https://${href}`}>Poll</a>',
    '<a href="{href}/edit">Edit</a>',
    '<a href="#results">Results</a>',
    '<a href="https://svelte.dev">Svelte</a>',
    '<a href="//svelte.dev">Svelte</a>',
    // A default, for when the host says nothing
    "<a href={open ? href : '/'}>Poll</a>",
    "<a href={href ?? '/'}>Poll</a>",
    '<svg><use href="/icons.svg#tick" /></svg>',
  ])('leaves %s alone', async (markup) => expect(await broken(withMarkup(markup))).toEqual([]))

  const inScript = (script: string) => view(`interface Link { href: string; label: string }\nlet { id, links = [{ href: '/', label: 'Home' }] }: { id: string; links?: Link[] } = $props()\n${script}`, '{#each links as { href, label } (href)}<a {href}>{label}</a>{/each}')

  test.each(["const more = [{ href: '/polls', label: 'Polls' }]", "const more = { 'href': '/polls' }", 'const linkTo = (poll: string) => ({ href: `/polls/${poll}` })'])('flags %s, in the script', async (script) => {
    expect(await broken(inScript(script))).toEqual(['link-props'])
  })

  test.each(["const more = [{ href: 'https://svelte.dev', label: 'Svelte' }]", "const more = { path: '/polls' }", 'const more = { href: links[0]?.href }'])("leaves %s alone, and a prop's default", async (script) => {
    expect(await broken(inScript(script))).toEqual([])
  })

  test("leaves a view alone while it takes no props: it's still being explored", async () => {
    expect(await broken('<a href="/polls">Polls</a>')).toEqual([])
  })

  test('the message has the fix', async () => {
    const said = async (source: string) => (await findings(source)).map((each) => each.message)
    expect(await said(withMarkup('<a\n  href={`/polls/${id}`}>Poll</a>'))).toEqual([
      "href={`/polls/${id}`} is an address of the app, and only the host knows the app's pages. Take the whole link as a prop, like href: string. In a list, give each item its own.",
    ])
    expect(await said(inScript("const more = [{ href: '/polls', label: 'Polls' }]"))).toEqual([
      "The href in this object is an address of the app, and only the host knows the app's pages. Take the list of links as a prop, like links: { href: string; label: string }[].",
    ])
  })
})

describe('each-key', () => {
  const withMarkup = (markup: string) =>
    view(
      `import { SvelteSet } from 'svelte/reactivity'
      import Card from './Card.svelte'
      import Icon from './Icon.svelte'
      import { Chat } from './chat.svelte'
      import { saved, usePolls } from './saved.svelte'
      import { TABS, daysFrom } from './shared'
      interface Poll { id: string; title: string; tags: string[] }
      let { polls, tags, votes }: { polls: Poll[]; tags: string[]; votes: Record<string, number> } = $props()
      let drafts = $state(['a'])
      const open = $derived.by(() => polls.slice(1))
      const last = $derived(polls.slice(-3))
      const [first] = $derived([1, 2])
      const stats = $derived([{ label: 'Polls', count: polls.length }, { label: 'Tags', count: tags.length }])
      const picked = new SvelteSet(['a'])
      const chat = new Chat()
      const store = usePolls()
      export const SIZES = ['S', 'M']
      const MENU = { Polls: ['New', 'Open'] }
      const days = daysFrom(1)
      let colors = ['red', 'blue']
      const half = [...half]`,
      markup,
    )

  test.each(['polls', 'polls.filter(Boolean)', '[...tags]', 'Object.keys(votes)', 'drafts', 'open', 'last', 'picked', 'chat.messages', 'store.polls', 'saved.polls', 'SIZES.filter((size) => tags.includes(size))'])('flags a list that can change: %s', async (list) => {
    expect(await broken(withMarkup(`{#each ${list} as item}<button>{item}</button>{/each}`))).toEqual(['each-key'])
  })

  test.each([
    "['a', 'b']",
    // Its values change, and they stay in their places
    "['All', tags[0]]",
    "Object.entries({ Polls: polls.length, Tags: tags.length })",
    'stats',
    'Array(tags.length)',
    'Array.from({ length: tags.length }, (_, index) => index + 1)',
    'SIZES',
    'SIZES.map((size) => size + SIZES.length)',
    'Object.entries(MENU)',
    'TABS',
    // The page doesn't follow a plain variable, whatever makes it
    'days',
    'colors',
    'half',
  ])("leaves a list alone when it can't: %s", async (list) => {
    expect(await broken(withMarkup(`{#each ${list} as item}<button>{item}</button>{/each}`))).toEqual([])
  })

  test("leaves a list alone when it's made of one that stays, with JavaScript's own", async () => {
    expect(await broken(view("const SIZES = new Map([['s', 'Small']])", '{#each [...SIZES.keys()] as size}<button>{size}</button>{/each}'))).toEqual([])
  })

  test("flags Svelte 4's props too", async () => {
    expect(await broken('<script>export let tags = []</script>{#each tags as tag}<button>{tag}</button>{/each}')).toContain('each-key')
  })

  test("a list in an item can change when the item's own list can", async () => {
    const nested = (list: string, key: string) => `{#each ${list} as [name, items] (${key})}{name}{#each items as item}<button>{item}</button>{/each}{/each}`
    expect(await broken(withMarkup(nested('Object.entries(MENU)', 'name')))).toEqual([])
    expect(await broken(withMarkup(nested('polls.map((poll) => [poll.title, poll.tags])', 'name')))).toEqual(['each-key'])
    expect(await broken(withMarkup(nested("[['Tags', tags]]", 'name')))).toEqual(['each-key'])
  })

  test.each(['<a href="#{tag}">{tag}</a>', '<label>{tag} <input /></label>', '<Card title={tag} />', '<Card>{tag}</Card>', '{@render row(tag)}'])('flags rows with a state: %s', async (row) => {
    expect(await broken(withMarkup(`{#snippet row(tag: string)}<button>{tag}</button>{/snippet}{#each tags as tag}${row}{/each}`))).toEqual(['each-key'])
  })

  test.each([
    '<li>{tag}</li>',
    '<Icon name="tag" /> {tag}',
    '{@render text(tag)}',
    // The key further in keeps each state with its own item
    '{#each polls as poll (poll.id)}<button>{poll.title}</button>{/each}',
  ])('leaves rows alone when they have none: %s', async (row) => {
    expect(await broken(withMarkup(`{#snippet text(tag: string)}<b>{tag}</b>{#if tag}{@render text('')}{/if}{/snippet}{#each tags as tag}${row}{/each}`))).toEqual([])
  })

  test('leaves a list alone when it has a key, or its items are never used', async () => {
    expect(await broken(withMarkup('{#each polls as poll (poll.id)}<button>{poll.title}</button>{/each}'))).toEqual([])
    expect(await broken(withMarkup('{#each polls as _, index}<button>{index}</button>{/each}'))).toEqual([])
    expect(await broken(withMarkup('{#each { length: tags.length }, index}<button>{index}</button>{/each}'))).toEqual([])
  })

  const NO_KEY = "This {#each} has no key, so when its list changes, one item's state, like the focus, can end up on another."
  const IF_RENAMED = 'If the row has a field that renames it, give each item an id instead: a row is made anew when its key changes, and loses the focus.'
  const IF_UNIQUE = 'if every item has an id of its own: Svelte throws when two keys are the same.'
  const THAT_STAYS = "with a key that stays with its item: not the index, and not a text that's edited in the row. No two keys can be the same, or Svelte throws. If there's nothing like that, give each item an id."

  test.each([
    ['{#each polls as poll}<button>{poll.id}</button>{/each}', `Write {#each polls as poll (poll.id)}, ${IF_UNIQUE}`],
    ['{#each polls as { id, title }, index}<button>{index} {title}</button>{/each}', `Write {#each polls as { id, title }, index (id)}, ${IF_UNIQUE}`],
    ['{#each Object.keys(votes) as name}<button>{name}</button>{/each}', `Write {#each Object.keys(votes) as name (name)}. ${IF_RENAMED}`],
    ['{#each Object.entries(votes) as [name, count]}<button>{name} {count}</button>{/each}', `Write {#each Object.entries(votes) as [name, count] (name)}. ${IF_RENAMED}`],
    // Two tags can be equal, and so can two titles
    ['{#each tags as tag}<button>{tag}</button>{/each}', `Write {#each tags as tag (…)}, ${THAT_STAYS}`],
    ['{#each polls as { title }}<button>{title}</button>{/each}', `Write {#each polls as { title } (…)}, ${THAT_STAYS}`],
    ['{#each polls as { author }}<button>{author.team.id}</button>{/each}', `Write {#each polls as { author } (…)}, ${THAT_STAYS}`],
    // With that key, each letter typed would make the row anew, without the focus
    ['{#each polls as poll}<input bind:value={poll.id} />{/each}', `Write {#each polls as poll (…)}, ${THAT_STAYS}`],
    ["{#each polls.filter((poll) => poll.title.toLowerCase().includes('tea')) as poll}<button>{poll.id}</button>{/each}", `Write {#each … as poll (poll.id)}, ${IF_UNIQUE}`],
  ])('%s: the message has the fix', async (markup, fix) => {
    expect((await findings(withMarkup(markup))).map((each) => each.message)).toEqual([`${NO_KEY} ${fix}`])
  })
})

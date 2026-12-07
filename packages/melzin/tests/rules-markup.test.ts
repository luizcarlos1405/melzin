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
    '<a href={open ? `/polls/${id}` : undefined}>Poll</a>',
    "<a href={open ? '/polls/open' : '/polls'}>Polls</a>",
    '<Card href="/polls" />',
  ])('flags %s', async (markup) => expect(await broken(withMarkup(markup))).toEqual(['link-props']))

  test.each([
    '<a {href}>Poll</a>',
    '<a href={undefined}>Poll</a>',
    '<a href="{href}/edit">Edit</a>',
    '<a href="#results">Results</a>',
    '<a href="https://svelte.dev">Svelte</a>',
    '<a href="//svelte.dev">Svelte</a>',
    // A default, for when the host says nothing
    "<a href={open ? href : '/'}>Poll</a>",
    "<a href={href ?? '/'}>Poll</a>",
    '<svg><use href="/icons.svg#tick" /></svg>',
  ])('leaves %s alone', async (markup) => expect(await broken(withMarkup(markup))).toEqual([]))

  test("leaves a view alone while it takes no props: it's still being explored", async () => {
    expect(await broken('<a href="/polls">Polls</a>')).toEqual([])
  })

  test('the message has the fix', async () => {
    expect((await findings(withMarkup('<a\n  href={`/polls/${id}`}>Poll</a>'))).map((each) => each.message)).toEqual([
      "href={`/polls/${id}`} is an address of the app, and only the host knows the app's pages. Take the whole link as a prop, like href: string. In a list, give each item its own.",
    ])
  })
})

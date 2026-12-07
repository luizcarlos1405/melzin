// The rules about a view's props, in views written here: what each flags, what it leaves alone and what it
// says.

import { describe, expect, test } from 'bun:test'
import { broken, findings, view } from './rules-helpers.ts'

describe('typed-props', () => {
  test.each([
    'let { title } = $props()',
    "let { title, size = 'md' } = $props()",
    'let { title = undefined } = $props()',
    // any, or any[], to svelte-check
    'let { offset = -1 } = $props()',
    'let { polls = [] } = $props()',
    'let { open = $bindable() } = $props()',
    'let { ...rest } = $props()',
    'const props = $props()',
    'let { title } = $props<{ title: string }>()',
  ])('flags %s', async (script) => expect(await broken(view(script))).toEqual(['typed-props']))

  test.each([
    'let { title }: { title: string } = $props()',
    'let { title } = $props() as { title: string }',
    // svelte-check finds these types in the defaults
    "let { size = 'md', ratio = .5, open = $bindable(false) } = $props()",
    'let { polls = [] as string[] } = $props()',
    "const SIZE = 'md'\nlet { size = SIZE } = $props()",
    'const id = $props.id()',
  ])('leaves %s alone', async (script) => expect(await broken(view(script))).toEqual([]))

  test.each([
    ['let { title, done = false } = $props()', "There's no type for title, so a host or a story can pass the wrong thing unnoticed. Write interface Props { title: …; done?: boolean }, and let { title, done = false }: Props = $props()."],
    ['let { children } = $props()', "There's no type for children, so a host or a story can pass the wrong thing unnoticed. Write interface Props { children: import('svelte').Snippet }, and let { children }: Props = $props()."],
    ['let { title, ...rest } = $props()', "There's no type for title and rest, so a host or a story can pass the wrong thing unnoticed. Write interface Props { title: …; … }, and let { title, ...rest }: Props = $props()."],
    ['const props = $props()', "There's no type for props, so a host or a story can pass the wrong thing unnoticed. Write interface Props { … }, and const props: Props = $props()."],
    ['let { title, description, author, closesAt, options = [], votes = 0, children, footer } = $props()', "There's no type for title, description and 5 more, so a host or a story can pass the wrong thing unnoticed. Write interface Props { title: …; description: …; author: …; closesAt: …; … }, and let { … }: Props = $props()."],
    ['let { title } = $props<{ title: string }>()', '$props() takes no type argument, so nothing checks what a host or a story passes. Put the type on the variable: let { title }: Props = $props().'],
  ])('%s: the message has the fix', async (script, message) => {
    expect((await findings(view(script))).map((each) => each.message)).toEqual([message])
  })

  test('a prop is optional when the view can do without it', async () => {
    const source = view('let { id, title, onclose, children } = $props()\nconst close = () => onclose?.({ id })', '{#if title}<h1>{title}</h1>{/if}<button onclick={close}>Close</button>{@render children?.()}')
    expect((await findings(source))[0]?.message).toContain("interface Props { id: …; title?: …; onclose?: (event: { … }) => void; children?: import('svelte').Snippet }")
  })

  test('in JavaScript, the type is a JSDoc comment', async () => {
    const script = 'let { done = false, children } = $props()'
    const type = "/** @type {{ done?: boolean, children: import('svelte').Snippet }} */"
    expect((await findings(`<script>\n${script}\n</script>`)).map((each) => each.message)).toEqual([
      `There's no type for children, so a host or a story can pass the wrong thing unnoticed. Write one on the line above: ${type}.`,
    ])
    expect(await broken(`<script>\n${type}\n${script}\n</script>`)).toEqual([])
    // As svelte-check reads it, with a comment that silences something in between
    expect(await broken(`<script>\n${type}\n/* Kept */\n// eslint-disable-next-line prefer-const\n${script}\n</script>`)).toEqual([])
    expect(await broken(`<script>\n${type}\nconst a = 1\n${script}\n</script>`)).toEqual(['typed-props'])
  })
})

describe('callback-object', () => {
  /** A view with a callback of this type, and the types it can name. */
  const taking = (type: string) => `
    import type { File, Poll } from './polls'
    type Choice = 'yes' | 'no'
    type OnVote = (choice: Choice) => void
    type Loop = Loop | null
    type Each<T> = (item: T, index: number) => void
    let { onvote }: { onvote?: ${type} } = $props()`

  test.each([
    '(id: string) => void',
    '(id: string, to: number) => void',
    '(event: MouseEvent, id: string) => void',
    '((id?: string | null) => Promise<void>) | null',
    '(ids: string[]) => void',
    '(at: Date) => void',
    '(choice: Choice) => void',
    'OnVote',
  ])('flags %s', async (type) => expect(await broken(view(taking(type)))).toEqual(['callback-object']))

  test.each([
    '() => void',
    '(event: { id: string }) => void',
    '({ id }: { id: string }) => void',
    // The browser's own, and what the file doesn't show
    '(event: MouseEvent) => void',
    '(this: Window, event: MouseEvent) => void',
    '(poll: Poll) => void',
    '(file: File) => void',
    '(value: unknown) => void',
    '(...ids: string[]) => void',
    'Each<string>',
    'Loop',
    '(loop: Loop) => void',
  ])('leaves %s alone', async (type) => expect(await broken(view(taking(type)))).toEqual([]))

  test('only looks at callbacks', async () => {
    expect(await broken(view('let { format }: { format: (votes: number) => string } = $props()'))).toEqual([])
  })

  test.each([
    ['onmove?: (id: string, to: number) => void', "onmove should take one object with named fields, so every value it sends has a name. Write onmove?: (event: { id: string; to: number }) => void, and call it with { id, to }, here and in any component it's passed to. Where the view is used, its handler takes ({ id, to })."],
    // `delete` can't name a parameter, and a null default needs its | null
    ['ondelete: ((id: string) => void) | null', "ondelete should take one object with named fields, so every value it sends has a name. Write ondelete: ((event: { id: string }) => void) | null, and call it with { id }, here and in any component it's passed to. Where the view is used, its handler takes ({ id })."],
  ])('%s: the message has the fix', async (prop, message) => {
    const name = /^\w+/.exec(prop)![0]
    expect((await findings(view(`let { ${name} }: { ${prop} } = $props()`))).map((each) => each.message)).toEqual([message])
  })
})

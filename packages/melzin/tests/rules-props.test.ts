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

  test('in JavaScript, the type is a JSDoc comment', async () => {
    const script = 'let { done = false, children } = $props()'
    const type = "/** @type {{ done?: boolean, children: import('svelte').Snippet }} */"
    expect((await findings(`<script>\n${script}\n</script>`)).map((each) => each.message)).toEqual([
      `There's no type for children, so a host or a story can pass the wrong thing unnoticed. Write one on the line above: ${type}.`,
    ])
    expect(await broken(`<script>\n${type}\n${script}\n</script>`)).toEqual([])
  })
})

// The analyzer, which reads a view's file for the catalog with the project's own Svelte, and runs
// nothing in it: its props, callbacks and snippets, with their types as written, defaults and docs;
// the types they use; and its stage. On the poll's views, on the catalog fixture's awkward ones (props
// typed in place, a rest prop, $bindable, JavaScript with no types, a props' type from another file),
// and on views written here.

import { describe, expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { analyzeView, type ViewInfo } from '../src/analyzer/index.ts'
import { CALLBACK_NAME, stageOf } from '../src/analyzer/types.ts'
import { CALLBACK_PROP } from '../src/client/callbacks.ts'

/** Melzin's package: its Svelte reads the views written here. */
const PACKAGE = resolve(import.meta.dir, '..')
const POLL = resolve(PACKAGE, '..', '..', 'examples', 'poll')
const FIXTURE = join(import.meta.dir, 'fixtures', 'catalog')

/** A view's file in a project, read as the catalog reads it. */
async function readView(root: string, file: string): Promise<ViewInfo> {
  return viewOf(await analyzeView(file, await readFile(join(root, file), 'utf8'), root))
}

/** A view written here. */
async function read(source: string): Promise<ViewInfo> {
  return viewOf(await analyzeView('src/View.svelte', source, PACKAGE))
}

function viewOf(read: Awaited<ReturnType<typeof analyzeView>>): ViewInfo {
  if ('problem' in read) throw new Error(read.problem)
  return read
}

describe("the poll's views", () => {
  test('Header has no script: no props, one <svg>, and stage 1', async () => {
    expect(await readView(POLL, 'src/Header.svelte')).toEqual({
      file: 'src/Header.svelte',
      language: 'none',
      props: [],
      callbacks: [],
      snippets: [],
      extends: [],
      types: [],
      imports: [],
      svgs: 1,
      unread: [],
      stage: 1,
    })
  })

  test('Poll: its props, its callback and the type they use, each with its doc on one line', async () => {
    const poll = await readView(POLL, 'src/Poll.svelte')
    expect(poll.props).toEqual([
      { name: 'question', type: 'string', optional: false },
      {
        name: 'options',
        type: 'readonly PollOption[]',
        optional: false,
        doc: "The choices, in the poll's order. Never sort them by votes: a row would move away from the pointer that's about to vote on it.",
      },
      { name: 'totalLabel', type: 'string', optional: false, doc: 'Like "12 votes", or "No votes yet".' },
      { name: 'votedId', type: 'string', optional: true, doc: expect.stringContaining("The option the reader's vote went to, by its id") },
    ])
    expect(poll.callbacks).toEqual([{ name: 'onvote', type: '(vote: { optionId: string }) => void', optional: false, doc: expect.stringContaining('One vote for an option.') }])
    expect(poll.types).toEqual([
      {
        name: 'PollOption',
        text: 'interface PollOption { id: string; label: string; emoji: string; votes: string; percent: string }',
        members: [
          { name: 'id', type: 'string', optional: false, doc: expect.stringContaining('What a vote for it sends back') },
          { name: 'label', type: 'string', optional: false, doc: 'Like "Pizza".' },
          { name: 'emoji', type: 'string', optional: false, doc: expect.any(String) },
          { name: 'votes', type: 'string', optional: false, doc: expect.any(String) },
          { name: 'percent', type: 'string', optional: false, doc: expect.any(String) },
        ],
      },
    ])
    expect([poll.language, poll.snippets, poll.extends, poll.unread, poll.stage]).toEqual(['ts', [], [], [], 3])
  })
})

describe("the catalog fixture's views", () => {
  test('props typed in place: a default, $bindable, a snippet, a callback and a rest prop', async () => {
    expect(await readView(FIXTURE, 'src/Inline.svelte')).toEqual({
      file: 'src/Inline.svelte',
      language: 'ts',
      props: [
        { name: 'label', type: 'string', optional: false, doc: 'What the field is for. Shown above it.' },
        { name: 'count', type: 'number', optional: true, default: '0', doc: 'How many, so far.' },
        { name: 'value', type: 'string', optional: true, default: "''", bindable: true },
      ],
      callbacks: [{ name: 'onchange', type: '(value: string) => void', optional: true, doc: 'The value, each time it changes.' }],
      snippets: [{ name: 'children', type: 'Snippet', optional: true }],
      rest: 'rest',
      extends: [],
      types: [],
      imports: [
        { specifier: 'svelte', names: ['type Snippet'] },
        { specifier: './icons/Heart.svelte', names: ['Heart'] },
      ],
      svgs: 0,
      unread: [],
      stage: 3,
    })
  })

  test('JavaScript with no types: the names the destructuring takes, a snippet it renders, a callback by its name', async () => {
    expect(await readView(FIXTURE, 'src/Plain.svelte')).toEqual({
      file: 'src/Plain.svelte',
      language: 'js',
      props: [
        { name: 'title', optional: false },
        { name: 'items', optional: true, default: '[]' },
      ],
      callbacks: [{ name: 'onpick', optional: false }],
      snippets: [{ name: 'header', optional: false }],
      extends: [],
      types: [],
      imports: [],
      svgs: 1,
      unread: [],
      stage: 3,
    })
  })

  test("a props' type from another file: the names the destructuring takes, and where the rest is", async () => {
    const card = await readView(FIXTURE, 'src/lib/Card.svelte')
    expect(card.props).toEqual([
      { name: 'title', optional: false },
      { name: 'tone', optional: true, default: "'plain'" },
    ])
    expect(card.callbacks).toEqual([{ name: 'onopen', optional: false }])
    expect(card.unread).toEqual(["the props' type, CardProps, is imported from ./card.ts: their types and docs are there"])
    expect(card.imports).toEqual([{ specifier: './card.ts', names: ['type CardProps'] }])
    expect(card.stage).toBe(3)
  })

  test("a view that doesn't parse, or isn't Svelte's, is a problem in a sentence", async () => {
    const broken = await analyzeView('src/Broken.svelte', await readFile(join(FIXTURE, 'src/Broken.svelte'), 'utf8'), FIXTURE)
    expect(broken).toEqual({ problem: expect.stringContaining("it doesn't parse at 2:32: ") })
    expect(await analyzeView('src/Card.tsx', 'export default () => null', FIXTURE)).toEqual({ problem: "it isn't a .svelte file: Melzin reads Svelte views only" })
  })
})

describe('the props', () => {
  test("of an interface, with each doc's text before its tags, and the types they use in the order they're met", async () => {
    const view = await read(`<script lang="ts">
  import type { Snippet } from 'svelte'
  import Avatar from './Avatar.svelte'

  type Tone = 'plain' | 'loud'
  interface Member {
    /** Their name, as they write it. */
    name: string
    tone: Tone
  }
  interface Props {
    /** The people, in the order they joined. Never sorted. */
    members: Member[]
    /**
     * What it says when there's nobody.
     * @default 'Nobody yet'
     */
    empty?: string
    footer?: Snippet<[count: number]>
    onpick(member: Member): void
    onclose?: () => Promise<boolean>
  }

  let { members, empty = 'Nobody yet', footer, onpick, onclose }: Props = $props()
</script>`)
    expect(view.props).toEqual([
      { name: 'members', type: 'Member[]', optional: false, doc: 'The people, in the order they joined. Never sorted.' },
      { name: 'empty', type: 'string', optional: true, default: "'Nobody yet'", doc: "What it says when there's nobody." },
    ])
    expect(view.snippets).toEqual([{ name: 'footer', type: 'Snippet<[count: number]>', optional: true }])
    expect(view.callbacks).toEqual([
      { name: 'onpick', type: '(member: Member) => void', optional: false },
      { name: 'onclose', type: '() => Promise<boolean>', optional: true },
    ])
    expect(view.types).toEqual([
      {
        name: 'Member',
        text: 'interface Member { name: string; tone: Tone }',
        members: [
          { name: 'name', type: 'string', optional: false, doc: 'Their name, as they write it.' },
          { name: 'tone', type: 'Tone', optional: false },
        ],
      },
      { name: 'Tone', text: "type Tone = 'plain' | 'loud'" },
    ])
    expect(view.imports).toEqual([
      { specifier: 'svelte', names: ['type Snippet'] },
      { specifier: './Avatar.svelte', names: ['Avatar'] },
    ])
    expect([view.language, view.stage]).toEqual(['ts', 3])
  })

  test("of what an interface extends and an intersection joins: the view's own read, the others named", async () => {
    const extended = await read(`<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements'
  interface Base {
    /** Its key. */
    id: string
  }
  interface Props extends Base, HTMLButtonAttributes {
    label: string
  }
  let { id, label, ...rest }: Props = $props()
</script>`)
    expect(extended.props).toEqual([
      { name: 'id', type: 'string', optional: false, doc: 'Its key.' },
      { name: 'label', type: 'string', optional: false },
    ])
    expect([extended.extends, extended.rest, extended.types, extended.stage]).toEqual([['HTMLButtonAttributes'], 'rest', [], 2])

    const joined = await read(`<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements'
  type Own = { title: string }
  type Props = Own & HTMLAttributes<HTMLDivElement> & { [key: string]: unknown }
  let { title, ...attributes }: Props = $props()
</script>`)
    expect(joined.props).toEqual([{ name: 'title', type: 'string', optional: false }])
    expect([joined.extends, joined.rest, joined.types]).toEqual([['HTMLAttributes<HTMLDivElement>', '[key: string]: unknown'], 'attributes', []])
  })

  test('of a generic interface or alias of the view, their types as written', async () => {
    const view = await read(`<script lang="ts" generics="T">
  interface Props<T> {
    items: T[]
    selected?: T
    onselect?: (item: T) => void
  }
  let { items, selected, onselect }: Props<T> = $props()
</script>`)
    expect(view.props).toEqual([
      { name: 'items', type: 'T[]', optional: false },
      { name: 'selected', type: 'T', optional: true },
    ])
    expect(view.callbacks).toEqual([{ name: 'onselect', type: '(item: T) => void', optional: true }])
    expect([view.generics, view.extends, view.types, view.unread, view.stage]).toEqual(['T', [], [], [], 3])

    const nested = await read(`<script lang="ts" generics="T extends { id: string }">
  interface Base<T> {
    /** The one picked. */
    picked?: T
  }
  interface List<T> extends Base<T> { items: T[] }
  type Props<T> = List<T> & { title: string }
  let { items, picked, title }: Props<T> = $props()
</script>`)
    expect(nested.props).toEqual([
      { name: 'picked', type: 'T', optional: true, doc: 'The one picked.' },
      { name: 'items', type: 'T[]', optional: false },
      { name: 'title', type: 'string', optional: false },
    ])
    expect([nested.extends, nested.types, nested.unread]).toEqual([[], [], []])

    // One it can't read says what it is
    const mapped = await read(`<script lang="ts" generics="T">
  interface Base<T> { picked: T }
  type Props<T> = Partial<Base<T>>
  let { picked }: Props<T> = $props()
</script>`)
    expect(mapped.unread).toEqual([
      "the props' type, Props<T>, is Partial<Base<T>>, which isn't an interface or an object's type of the view's own, so the analyzer doesn't list it prop by prop",
    ])
  })

  test('typed in place, each type on one line with its comments dropped, quoted and renamed names too', async () => {
    const view = await read(`<script lang="ts">
  let { rows, 'aria-label': label, class: className = '' }: {
    // The rows, in order
    rows: {
      id: string // its key
      label: string
    }[]
    'aria-label': string
    class?: string
  } = $props()
</script>`)
    expect(view.props).toEqual([
      { name: 'rows', type: '{ id: string; label: string }[]', optional: false },
      { name: 'aria-label', type: 'string', optional: false },
      { name: 'class', type: 'string', optional: true, default: "''" },
    ])
  })

  test('typed by a cast rather than on the left: $props() as Props, or satisfies Props, through ! too', async () => {
    for (const init of ['$props() as Props', '$props() satisfies Props', '($props()!) as unknown as Props']) {
      const view = await read(`<script lang="ts">
  interface Props {
    /** Its title. */
    title: string
    count?: number
    onpick: (id: string) => void
  }
  let { title, count = 0, onpick } = ${init}
</script>`)
      expect([view.props, view.callbacks, view.unread, view.stage]).toEqual([
        [
          { name: 'title', type: 'string', optional: false, doc: 'Its title.' },
          { name: 'count', type: 'number', optional: true, default: '0' },
        ],
        [{ name: 'onpick', type: '(id: string) => void', optional: false }],
        [],
        3,
      ])
    }
    const untyped = await read(`<script lang="ts">
  let props = $props()!
</script>`)
    expect([untyped.unread, untyped.stage]).toEqual([["it takes its props as one object, props, with no type, so the analyzer can't name them"], 2])
  })

  test('written on one line, one ; between members, whether they end in ; or , or nothing', async () => {
    const view = await read(`<script lang="ts">
  interface Item { id: string; label: string }
  type Pair = { first: Item, second: Item; }
  let { rows, pair }: { rows: { id: string, label: string }[]; pair: Pair } = $props()
</script>`)
    expect(view.props).toEqual([
      { name: 'rows', type: '{ id: string; label: string }[]', optional: false },
      { name: 'pair', type: 'Pair', optional: false },
    ])
    expect(view.types.map((type) => type.text)).toEqual(['type Pair = { first: Item; second: Item }', 'interface Item { id: string; label: string }'])
  })

  test("in JavaScript: a JSDoc @type, or a @typedef with @property lines; a type that isn't TypeScript's is said", async () => {
    const typedef = await read(`<script>
  /**
   * @typedef {Object} Props
   * @property {string} title The card's title.
   * @property {'plain' | 'loud'} [tone] How it stands out.
   * @property {(id: string) => void} onopen
   */

  /** @type {Props} */
  let { title, tone = 'plain', onopen } = $props()
</script>`)
    expect(typedef.props).toEqual([
      { name: 'title', type: 'string', optional: false, doc: "The card's title." },
      { name: 'tone', type: "'plain' | 'loud'", optional: true, default: "'plain'", doc: 'How it stands out.' },
    ])
    expect(typedef.callbacks).toEqual([{ name: 'onopen', type: '(id: string) => void', optional: false }])
    expect([typedef.language, typedef.types, typedef.unread, typedef.stage]).toEqual(['js', [], [], 3])

    const inline = await read(`<script>
  /** @type {{ title: string, count?: number }} */
  let { title, count = 0 } = $props()
</script>`)
    expect(inline.props).toEqual([
      { name: 'title', type: 'string', optional: false },
      { name: 'count', type: 'number', optional: true, default: '0' },
    ])

    const closure = await read(`<script>
  /** @type {{ name: ?string }} */
  let { name } = $props()
</script>`)
    expect(closure.props).toEqual([{ name: 'name', optional: false }])
    expect(closure.unread).toEqual(["its JSDoc type {{ name: ?string }} isn't TypeScript's syntax, so the props' types aren't read"])
  })

  test("from Svelte 4's export let, with their types, defaults and docs; createEventDispatcher is said", async () => {
    const typed = await read(`<script lang="ts">
  /** The question, as asked. */
  export let question: string
  export let votes = 0
  export let onvote: (id: string) => void = () => {}
  export const VERSION = 1
</script>`)
    expect(typed.props).toEqual([
      { name: 'question', type: 'string', optional: false, doc: 'The question, as asked.' },
      { name: 'votes', optional: true, default: '0' },
    ])
    expect(typed.callbacks).toEqual([{ name: 'onvote', type: '(id: string) => void', optional: true, default: '() => {}' }])
    expect(typed.stage).toBe(3)

    const javascript = await read(`<script>
  import { createEventDispatcher } from 'svelte'
  /** @type {string | undefined} */
  export let name = undefined
  const dispatch = createEventDispatcher()
</script>`)
    expect(javascript.props).toEqual([{ name: 'name', type: 'string | undefined', optional: true, default: 'undefined' }])
    expect(javascript.unread).toEqual(["it sends events with createEventDispatcher, which the analyzer doesn't list: a Svelte 5 view sends them through callback props"])
    expect(javascript.stage).toBe(2)
  })

  test("from Svelte 4's export { klass as class }, by the name it's exported as; $$restProps is a rest prop", async () => {
    const view = await read(`<script>
  /** Classes for its root. */
  let klass = ''
  /** @type {number} */
  let size = 2
  const VERSION = 1
  function reset() {}
  export { klass as class, size, VERSION, reset }
</script>

<div class={klass} {...$$restProps}>{size}</div>`)
    expect(view.props).toEqual([
      { name: 'class', optional: true, default: "''", doc: 'Classes for its root.' },
      { name: 'size', type: 'number', optional: true, default: '2' },
    ])
    expect([view.rest, view.stage]).toEqual(['$$restProps', 2])

    const passing = await read('<button {...$$restProps}><slot /></button>')
    expect([passing.language, passing.props, passing.rest, passing.stage]).toEqual(['none', [], '$$restProps', 2])
  })

  test("callbacks: on… with a function's type, or one it can't tell, or untyped and not plainly a value", async () => {
    const typed = await read(`<script lang="ts">
  import type { Handler } from './handlers.ts'
  type Pick = (id: string) => void
  let { onpick, onsave, online, onward = 'north', onchange }: {
    onpick: Pick
    onsave?: Handler
    online: boolean
    onward?: string
    onchange: ((value: string) => void) | undefined
  } = $props()
</script>`)
    expect(typed.callbacks.map((callback) => callback.name)).toEqual(['onpick', 'onsave', 'onchange'])
    expect(typed.props.map((prop) => prop.name)).toEqual(['online', 'onward'])
    expect(typed.types).toEqual([{ name: 'Pick', text: 'type Pick = (id: string) => void' }])

    const untyped = await read(`<script>
  let { onpick, onlabel = 'Pick', onclear = undefined } = $props()
</script>`)
    expect(untyped.callbacks.map((callback) => callback.name)).toEqual(['onpick', 'onclear'])
    expect(untyped.props.map((prop) => prop.name)).toEqual(['onlabel'])
  })

  test('snippets: a Snippet, a Snippet or nothing, an untyped children, and what {@render} calls', async () => {
    const typed = await read(`<script lang="ts">
  import type { Snippet as S } from 'svelte'
  let { row, empty }: { row: S<[string]>; empty?: import('svelte').Snippet | undefined } = $props()
</script>

{#each ['a'] as item}{@render row(item)}{/each}`)
    expect(typed.snippets).toEqual([
      { name: 'row', type: 'S<[string]>', optional: false },
      { name: 'empty', type: "import('svelte').Snippet | undefined", optional: true },
    ])
    expect(typed.stage).toBe(2)

    const untyped = await read(`<script>
  let { children, footer } = $props()
</script>

{@render footer?.()}`)
    expect(untyped.snippets.map((snippet) => snippet.name)).toEqual(['children', 'footer'])
  })

  test('generics, and props taken as one object, named by their type or not at all', async () => {
    const generic = await read(`<script lang="ts" generics="T extends { id: string }">
  let { items, onpick }: { items: T[]; onpick: (item: T) => void } = $props()
</script>`)
    expect(generic.generics).toBe('T extends { id: string }')
    expect(generic.props).toEqual([{ name: 'items', type: 'T[]', optional: false }])
    expect(generic.callbacks).toEqual([{ name: 'onpick', type: '(item: T) => void', optional: false }])
    expect(generic.types).toEqual([])

    const whole = await read(`<script lang="ts">
  let props: { title: string } = $props()
</script>`)
    expect([whole.props, whole.unread, whole.stage]).toEqual([[{ name: 'title', type: 'string', optional: false }], [], 2])

    const unnamed = await read(`<script>
  let props = $props()
</script>`)
    expect([unnamed.props, unnamed.unread, unnamed.stage]).toEqual([[], ["it takes its props as one object, props, with no type, so the analyzer can't name them"], 2])
  })

  test("a props' type it can't read is said plainly, not guessed", async () => {
    const elsewhere = await read(`<script lang="ts">
  let { title }: import('./card.ts').CardProps = $props()
</script>`)
    expect(elsewhere.props).toEqual([{ name: 'title', optional: false }])
    expect(elsewhere.unread).toEqual(["the props' type, import('./card.ts').CardProps, is in another file: their types and docs are there"])

    const mapped = await read(`<script lang="ts">
  interface Base { title: string }
  type Props = Partial<Base>
  let { title }: Props = $props()
</script>`)
    expect(mapped.props).toEqual([{ name: 'title', optional: false }])
    expect(mapped.unread).toEqual([
      "the props' type, Props, is Partial<Base>, which isn't an interface or an object's type of the view's own, so the analyzer doesn't list it prop by prop",
    ])
  })

  test('as written, in a file that starts with a byte order mark too', async () => {
    const view = await read('\uFEFF<script lang="ts">let { votes = 0 }: { votes?: number } = $props()</script>{votes}')
    expect(view.props).toEqual([{ name: 'votes', type: 'number', optional: true, default: '0' }])
  })

  test("as written, after a style in SCSS, which Svelte's parser can't read", async () => {
    const view = await read('<style lang="scss">\n  $accent: tomato; // as on the site\n  p { color: $accent }\n</style>\n<script lang="ts">let { votes = 0 }: { votes?: number } = $props()</script>\n<p>{votes}</p>')
    expect(view.props).toEqual([{ name: 'votes', type: 'number', optional: true, default: '0' }])
  })

  test("a module script's types count, and so do the <svg> elements, though not one inside another", async () => {
    const view = await read(`<script module lang="ts">
  export interface Item { id: string }
</script>

<script lang="ts">
  let { items }: { items: Item[] } = $props()
</script>

<svg><svg></svg></svg>
<div><svg></svg></div>
{#if items.length === 0}<svg></svg>{/if}`)
    expect(view.types).toEqual([{ name: 'Item', text: 'interface Item { id: string }', members: [{ name: 'id', type: 'string', optional: false }] }])
    expect(view.svgs).toBe(3)
  })
})

describe('the stage', () => {
  test('no props is exploration, props are states, callbacks are contracts', () => {
    const none = { props: [], callbacks: [], snippets: [], extends: [] }
    expect(stageOf(none)).toBe(1)
    expect(stageOf({ ...none, props: [{ name: 'title', optional: false }] })).toBe(2)
    expect(stageOf({ ...none, snippets: [{ name: 'children', optional: true }] })).toBe(2)
    expect(stageOf({ ...none, rest: 'rest' })).toBe(2)
    expect(stageOf({ ...none, extends: ['HTMLAttributes<HTMLDivElement>'] })).toBe(2)
    // Props it couldn't name are props
    expect(stageOf(none, true)).toBe(2)
    expect(stageOf({ ...none, props: [{ name: 'title', optional: false }], callbacks: [{ name: 'onpick', optional: false }] })).toBe(3)
  })

  test('a callback is named as the frames name one', () => {
    expect([CALLBACK_NAME.source, CALLBACK_NAME.flags]).toEqual([CALLBACK_PROP.source, CALLBACK_PROP.flags])
  })
})

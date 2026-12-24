// The analyzer, which reads a view's file for the catalog with the project's own Svelte, and runs
// nothing in it: its props, callbacks and snippets, with their types as written, defaults and docs;
// the types they use; and its stage. On the poll's views, on the catalog fixture's awkward ones (props
// typed in place, a rest prop, $bindable, JavaScript with no types, a props' type from another file),
// and on views written here. And which callbacks a view asks about, so its frames leave them out.

import { describe, expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { analyzeView, type ViewInfo } from '../src/analyzer/index.ts'
import { CALLBACK_NAME, leftOut, stageOf } from '../src/analyzer/types.ts'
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

/** Those of these forms with which a view asks about its optional `onselect`: each is its script's last lines, its markup, or both. */
async function asking(forms: readonly string[]): Promise<string[]> {
  const asks = await Promise.all(
    forms.map(async (form) => {
      const script = form.split(/^[<{]/m)[0]!
      const { callbacks } = await read(`<script lang="ts">
  let { row, rows, locked, close, onselect }: { row: Row; rows: Row[]; locked: boolean; close: () => void; onselect?: (row: Row) => any } = $props()
  let saving = $state(false)
  const select = () => onselect?.(row)
  function reselect() { select() }
  function nothing() {}
  ${script}
</script>

${form.slice(script.length)}`)
      return callbacks.find((callback) => callback.name === 'onselect')?.askedAbout ?? false
    }),
  )
  return forms.filter((_, index) => asks[index])
}

describe('a callback', () => {
  test("is asked about where the view's look follows from it, or from whether it's set", async () => {
    const forms = [
      '{#if onselect}Pick{/if}',
      '{#if locked}Locked{:else if onselect}Pick{/if}',
      '{#if !locked && onselect}Pick{/if}',
      '{#if onselect && !locked}Pick{/if}',
      '{#if !onselect}Only to look at{/if}',
      '{#if onselect !== undefined}Pick{/if}',
      "{#if typeof onselect === 'function'}Pick{/if}",
      '{#if Boolean(onselect)}Pick{/if}',
      '{#if !onselect || onselect(row)}Row{/if}',
      '{#if (onselect as unknown)}Pick{/if}',
      '{#each onselect ? rows : [] as row}{row.name}{/each}',
      '{#if locked}{@const onselect = row}Locked{:else if onselect}Pick{/if}',
      '{#snippet cell()}{#if onselect}Pick{/if}{/snippet}',
      "<p>{onselect ? 'Pick' : 'Look'}</p>",
      '<p>{onselect}</p>',
      '{@html onselect}',
      '<p title={`Pick ${onselect}`}>Row</p>',
      "<p title={onselect && 'Pick'}>Row</p>",
      '<button disabled={!onselect}>Pick</button>',
      '<button disabled={onselect}>Pick</button>',
      "<svelte:element this={onselect ? 'button' : 'div'}>Row</svelte:element>",
      "<div {...onselect && { role: 'button' }}>Row</div>",
      '<div class:clickable={onselect}>Row</div>',
      "<div style:cursor={onselect && 'pointer'}>Row</div>",
      '<div class={{ clickable: onselect }}>Row</div>',
      "<div class={['row', { clickable: onselect }]}>Row</div>",
      '<Row class={{ clickable: onselect }} />',
      '<Row selectable={!!onselect} />',
      '<Row onselect={onselect ? () => onselect(row) : undefined} />',
      '<p>{hintFor(!!onselect)}</p>',
      "const actions = $derived([onselect && { label: 'Pick', run: () => onselect(row) }])",
      "const actions = $derived.by(() => { const all = []; if (onselect) all.push({ label: 'Pick', run: onselect }); return all })",
      "$effect(() => { if (onselect) document.title = 'Pick one' })",
      "$effect(() => { if (!onselect) return; document.title = 'Pick one' })",
    ]
    expect(await asking(forms)).toEqual(forms)
  })

  test("is asked about where the view's look follows from what a variable has of it", async () => {
    const forms = [
      'const canPick = $derived(!locked && !!onselect)\n{#if canPick}Pick{/if}',
      'const canPick = onselect !== undefined\n<Row {canPick} />',
      'const pick = $derived(!locked && onselect)\n{#if pick}Pick{/if}',
      "const pick = $derived(!locked && onselect)\nconst label = $derived(pick ? 'Pick' : 'Look')\n<p>{label}</p>",
      "const isLocked = $derived(onselect ? locked : true)\n<p class={{ clickable: !isLocked }}>Row</p>",
      '{#each rows as row}{@const canPick = !row.locked && onselect}{#if canPick}Pick{/if}{/each}',
      'const pick = $derived(onselect ?? null)\n{#if pick}Pick{/if}',
      'const canPick = $derived(!!onselect || undefined)\n<Row {canPick} />',
      'const { canPick } = $derived({ canPick: !!onselect })',
      'const [first] = $derived(onselect ? rows : [])',
    ]
    expect(await asking(forms)).toEqual(forms)
  })

  test("is asked about where something is made with it, and shows, is handed to a component or is kept in a list", async () => {
    const forms = [
      '{onselect && hint(onselect)}',
      '<p title={onselect ? hint(onselect) : undefined}>Row</p>',
      '{#if onselect && can(onselect)}Pick{/if}',
      "const actions = $derived([onselect && action('Pick', onselect)].filter(Boolean))",
      'const search = $derived(onselect && debounce(onselect, 300))\n{#if search}<input oninput={search}>{/if}',
      'const pick = $derived(onselect ? () => onselect(row) : undefined)\n<Row onselect={pick} />',
      'const pick = $derived(onselect && select)\n<button disabled={!pick} onclick={pick}>Pick</button>',
      '{#each rows as row}{@const pick = onselect && (() => onselect(row))}{#if pick}<button onclick={pick}>Pick</button>{/if}{/each}',
    ]
    expect(await asking(forms)).toEqual(forms)
  })

  test('is asked about where the view does something else without it', async () => {
    const forms = [
      '<button onclick={onselect ?? close}>Pick</button>',
      '<button onclick={onselect || close}>Pick</button>',
      '<button onclick={onselect ? undefined : close}>Pick</button>',
      '<button onclick={onselect && close}>Pick</button>',
      '<button onclick={() => (onselect ?? close)(row)}>Pick</button>',
      'const pick = $derived(onselect ?? close)\n<button onclick={pick}>Pick</button>',
      'const pick = $derived(onselect ?? close)\nfunction pickNow() { pick(row) }',
      '<button onclick={() => (onselect ? onselect(row) : close())}>Pick</button>',
      '<button onclick={() => { if (onselect) onselect(row); else close() }}>Pick</button>',
      '<button onclick={() => { if (onselect) return onselect(row); close() }}>Pick</button>',
      '<button onclick={() => { if (onselect) { onselect(row); return } close() }}>Pick</button>',
      '<button onclick={() => { if (!onselect) close() }}>Pick</button>',
      '<button onclick={() => { !onselect && close() }}>Pick</button>',
      '<button onclick={() => !onselect || close()}>Pick</button>',
      "function onkey({ key }) { switch (key) { case 'Enter': if (onselect) { onselect(row); break } close() } }",
      'function pickAll() { for (const each of rows) { if (onselect) { onselect(each); continue } close() } }',
      'async function pick() { const isPicked = onselect ? await onselect(row) : true; if (isPicked) close() }',
      "function hint() { if (!onselect) return 'Look'; return onselect(row) }",
      'function pick() { if (onselect) pickAgain() }\nfunction pickAgain() { pick() }', // which never call it
    ]
    expect(await asking(forms)).toEqual(forms)
  })

  test("isn't asked about where the view only calls it, or guards the call and does nothing else without it", async () => {
    const forms = [
      '<button onclick={() => onselect?.(row)}>Pick</button>',
      '<button onclick={() => onselect(row)}>Pick</button>',
      '{#if onselect?.(row)}Picked{/if}',
      '<div class={{ picked: onselect?.(row) }}>Row</div>',
      '<button onclick={() => { if (onselect) onselect(row) }}>Pick</button>',
      '<button onclick={() => onselect && onselect(row)}>Pick</button>',
      '<button onclick={() => !onselect || onselect(row)}>Pick</button>',
      '<button onclick={() => { if (!locked && onselect) onselect(row) }}>Pick</button>',
      '<button onclick={() => { if (onselect && !locked) onselect(row) }}>Pick</button>',
      "<button onclick={() => { if (typeof onselect === 'function') onselect(row) }}>Pick</button>",
      '<button onclick={() => { if (Boolean(onselect)) onselect!(row) }}>Pick</button>',
      '<button onclick={() => (onselect ? onselect(row) : null)}>Pick</button>',
      '<button onclick={() => { if (!onselect) return; onselect(row) }}>Pick</button>',
      '<button onclick={() => { if (!onselect) { return } onselect(row) }}>Pick</button>',
      'function pick() { if (!onselect) return null; return onselect(row) }',
      '<button onclick={() => { if (onselect) { close(); onselect(row) } }}>Pick</button>',
      "function onkey(event) { if (event.key === 'Enter' && onselect) { event.preventDefault(); onselect(row) } }",
      "function onkey({ key }) { switch (key) { case 'Enter': if (!onselect) break; onselect(row) } }",
      'async function pick() { if (!onselect) return; saving = true; await onselect(row); saving = false }',
      'async function pick() { if (onselect && (await onselect(row)) === false) return; close() }',
      'function pickAll() { for (const each of rows) { if (!onselect) continue; onselect(each) } }',
      'function pick() { if (onselect) onselect(rows.filter((each) => { return !each.locked })[0]); close() }',
      'function pick() { if (onselect) { if (locked) return; onselect(row) } close() }',
      'function pick() { if (onselect) close(); else return; onselect(row) }',
      'function pick() { if (onselect) select() }',
      'function pick() { if (onselect) reselect() }',
      '$effect(() => { if (onselect) setTimeout(() => onselect(row), 300) })',
      "$effect(() => { if (!onselect) return; const pick = () => onselect(row); addEventListener('focus', pick); return () => removeEventListener('focus', pick) })",
      '$effect(() => { if (onselect) new ResizeObserver(() => onselect(row)).observe(document.body) })',
      '$effect(() => { if (onselect) (async () => { await onselect(row) })() })',
      '$effect(() => { onselect && setTimeout(onselect, 300) })',
      '<button onclick={() => onselect && setTimeout(onselect, 300)}>Pick</button>',
      'function pickSoon() { return onselect && setTimeout(onselect, 300) }',
      '$effect(() => { void onselect })',
      '<button onclick={onselect ?? (() => {})}>Pick</button>',
      '<button onclick={onselect ?? nothing}>Pick</button>',
      '<button onclick={onselect ?? noop}>Pick</button>', // imported, as from lodash
    ]
    expect(await asking(forms)).toEqual([])
  })

  test("isn't asked about where the view only calls or guards what a variable has of it, or never reads the variable", async () => {
    const forms = [
      'const canPick = $derived(!locked && !!onselect)',
      'const canPick = $derived(!locked && !!onselect)\n<button onclick={() => { if (canPick) onselect(row) }}>Pick</button>',
      'const canPick = $derived(!locked && !!onselect)\n<button onclick={canPick ? () => onselect(row) : undefined}>Pick</button>',
      'const pick = $derived(!locked && onselect)\nfunction pickNow() { if (pick) pick(row) }',
      'const pick = $derived(locked ? undefined : onselect)\nfunction pickNow() { pick?.(row) }',
      'const pick = $derived(!locked && onselect)\nconst pickNow = $derived(saving ? undefined : pick)\nfunction go() { if (pickNow) pickNow(row) }',
      'const pick = $derived(onselect ? () => onselect(row) : undefined)\n<button onclick={pick}>Pick</button>',
      'const pick = $derived(onselect && select)\n<button onclick={() => pick?.()}>Pick</button>',
      'const pick = $derived(onselect ? select : undefined)\n<button onclick={() => { if (pick) pick() }}>Pick</button>',
      'const pick = $derived(onselect && debounce(onselect, 300))\n<button onclick={() => { if (pick) pick(row) }}>Pick</button>',
      'const pick = $derived(onselect ?? nothing)\n<button onclick={() => { if (onselect) pick(row) }}>Pick</button>',
      '{#each rows as row}{@const pick = onselect && (() => onselect(row))}<button onclick={pick}>Pick</button>{/each}',
      'const pick = $derived(onselect && again)\nconst again = $derived(pick && rows)', // which go round
    ]
    expect(await asking(forms)).toEqual([])
  })

  test("isn't asked about in a view that throws without it, which needs it", async () => {
    const forms = [
      "if (!onselect) throw new Error('List needs onselect')\n{#if onselect}Pick{/if}",
      "$effect(() => { if (saving || !onselect) { close(); throw new Error('List needs onselect') } })\n<button disabled={!onselect}>Pick</button>",
      "if (onselect) select()\nelse throw new Error('List needs onselect')\n{#if onselect}Pick{/if}",
    ]
    expect(await asking(forms)).toEqual([])
    const throwsAtItsAnswer = "async function pick() { if ((await onselect?.(row)) === false) throw new Error('Not picked') }\n{#if onselect}Pick{/if}"
    expect(await asking([throwsAtItsAnswer])).toEqual([throwsAtItsAnswer])
  })

  test("isn't asked about where it's an element's event handler, or goes to a component or a function, which may ask in turn", async () => {
    const forms = [
      '<button onclick={onselect}>Pick</button>',
      '<button {onselect}>Pick</button>',
      '<button on:click={onselect}>Pick</button>',
      '<button onclick={locked ? undefined : onselect}>Pick</button>',
      '<button onclick={onselect ? (event) => { event.stopPropagation(); onselect(row) } : undefined}>Pick</button>',
      '<button onclick={onselect ? select : undefined}>Pick</button>',
      '<button on:click={onselect ? select : undefined}>Pick</button>',
      '<button onclick={onselect && select}>Pick</button>',
      '<button onclick={onselect && once(onselect)}>Pick</button>',
      '<Row {onselect} />',
      '<Row pick={onselect} />',
      'const canPick = $derived(!locked && !!onselect)\n<Row pick={canPick ? onselect : undefined} />',
      '<my-row pick={onselect}></my-row>',
      '<div use:drag={onselect}>Row</div>',
      '{@render cell(onselect)}',
      'close(onselect)',
      '<div class={once(onselect)}>Row</div>',
    ]
    expect(await asking(forms)).toEqual([])
  })

  test("is asked about in a view that parses but doesn't compile, too", async () => {
    const forms = ['{@const misplaced = row}{#if onselect}Pick{/if}']
    expect(await asking(forms)).toEqual(forms)
  })

  test("isn't asked about where the name is another's", async () => {
    const forms = [
      '{#each rows as onselect}{#if onselect}Row{/if}{/each}',
      '{#snippet cell(onselect)}{#if onselect}Row{/if}{/snippet}',
      '{#if locked}{@const onselect = row}{#if onselect}Row{/if}{/if}',
      '{#each rows as pick}{#if locked}{@const pick = onselect}<button onclick={pick}>Pick</button>{/if}{#if pick}Row{/if}{/each}',
      '{#if row.onselect}Row{/if}',
      '<div class={{ onselect: row.onselect }}>Row</div>',
      '<button onclick={(onselect) => (onselect ? close() : null)}>Pick</button>',
      'function label(onselect) { return onselect ? 1 : 2 }',
      'const row2 = { onselect: true }',
    ]
    expect(await asking(forms)).toEqual([])
  })

  test('is asked about by the name the view gives it, or as a member of its props', async () => {
    const asked = async (props: string, markup: string) => {
      const { callbacks } = await read(`<script lang="ts">\n  let ${props}: { ondelete?: () => void; onsave?: () => void } = $props()\n  const other = { ondelete: 1 }\n</script>\n\n${markup}`)
      return callbacks.filter((callback) => callback.askedAbout).map((callback) => callback.name)
    }
    expect(await asked('{ ondelete: remove, onsave }', '{#if remove}Delete{/if}{#if ondelete}Not it{/if}')).toEqual(['ondelete'])
    expect(await asked('{ ondelete: remove, onsave }', '{#if ondelete}Not it{/if}')).toEqual([])
    expect(await asked('props', "{#if props.ondelete}Delete{/if}{#if props['onsave']}Save{/if}")).toEqual(['ondelete', 'onsave'])
    expect(await asked('props', '{#if (props as any).ondelete}Delete{/if}<button onclick={() => { if (props.onsave) props.onsave() }}>Save</button>')).toEqual(['ondelete'])
    expect(await asked('props', '{#if other.ondelete}Not it{/if}{#if ondelete}Nor this{/if}{#each [other] as props}{#if props.ondelete}Nor this{/if}{/each}')).toEqual([])
    expect(await asked('{ onsave, ...rest }', '{#if rest.ondelete}Delete{/if}')).toEqual(['ondelete'])
    expect(await asked('{ onsave }', '{#if ondelete}Not it{/if}')).toEqual([])

    const inModule = await read(`<script module>\n  const onsave = 1\n  export const has = onsave ? 1 : 2\n</script>\n\n<script>\n  let { onsave } = $props()\n</script>\n\n<button onclick={onsave}>Save</button>`)
    expect(inModule.callbacks).toEqual([{ name: 'onsave', optional: false }])
    const legacy = await read('<script>\n  export let onsave\n  $: canSave = !!onsave\n</script>')
    expect(legacy.callbacks.map((callback) => callback.askedAbout)).toEqual([true])
  })
})

describe('what a frame leaves out when a story does', () => {
  /** What it leaves out of a view that asks about `ondelete` and only calls `onsave`. */
  const out = async (script: string, lang = ' lang="ts"') =>
    leftOut(await read(`<script${lang}>\n  ${script}\n</script>\n\n{#if ondelete}Delete{/if}<button onclick={() => onsave?.()}>Save</button>`))

  test('the optional callbacks the view asks about, not one its type says must be there', async () => {
    expect(await out('let { ondelete, onsave }: { ondelete?: () => void; onsave?: () => void } = $props()')).toEqual(['ondelete'])
    expect(await out('let { ondelete, onsave }: { ondelete: () => void; onsave: () => void } = $props()')).toEqual([])
    expect(await out('let { ondelete, onsave }: { ondelete: (() => void) | undefined; onsave?: () => void } = $props()')).toEqual([])
  })

  test('with no type, those the view asks about, which says they can be left out', async () => {
    expect(await out('let { ondelete, onsave } = $props()', '')).toEqual(['ondelete'])
    expect(await out('export let ondelete\n  export let onsave', '')).toEqual(['ondelete'])
    expect(await out('/** @type {{ ondelete: () => void, onsave?: () => void }} */\n  let { ondelete, onsave } = $props()', '')).toEqual([])
    const view = await read('<script>\n  let { ondelete, onsave } = $props()\n</script>\n\n{#if ondelete}Delete{/if}<button onclick={onsave}>Save</button>')
    expect(view.callbacks).toEqual([
      { name: 'ondelete', optional: true, askedAbout: true },
      { name: 'onsave', optional: false },
    ])
  })

  test("with a type from another file, none, as it may say they must be there; an element's attributes are all optional", async () => {
    const typed = (type: string) => out(`import type { Other } from './props.ts'\n  let { ondelete, onsave }: ${type} = $props()`)
    expect(await typed('Other')).toEqual([])
    expect(await typed('Other & { title: string }')).toEqual([])
    expect(await typed('HTMLButtonAttributes')).toEqual(['ondelete'])
    expect(await typed("Omit<HTMLAttributes<HTMLDivElement>, 'class'> & { title: string }")).toEqual(['ondelete'])
    expect(await typed("WithElementRef<SvelteHTMLElements['button']>")).toEqual(['ondelete'])
    expect(await typed('HTMLButtonAttributes & Other')).toEqual([])
    expect(await typed('WithElementRef<HTMLButtonAttributes & { ondelete: () => void }>')).toEqual([])
    expect(await out('interface Props extends HTMLButtonAttributes { onsave: () => void }\n  let { ondelete, onsave }: Props = $props()')).toEqual(['ondelete'])
    expect(await out('interface Props extends HTMLButtonAttributes, Other { onsave: () => void }\n  let { ondelete, onsave }: Props = $props()')).toEqual([])
  })

  test('those whose default does something in their place, not those whose default does nothing or is from elsewhere', async () => {
    const typed = (defaults: string, more = '', types = '{ ondelete?: () => void; onsave?: () => void }') => out(`let { ${defaults} }: ${types} = $props()\n  ${more}`)
    expect(await typed('ondelete, onsave = () => { isOpen = false }', 'let isOpen = $state(true)')).toEqual(['ondelete', 'onsave'])
    expect(await typed('ondelete, onsave = close', 'let isOpen = $state(true)\n  function close() { isOpen = false }')).toEqual(['ondelete', 'onsave'])
    expect(await out('let { ondelete, onsave = () => true } = $props()', '')).toEqual(['ondelete', 'onsave'])
    expect(await typed('ondelete = () => {}, onsave')).toEqual([])
    expect(await typed('ondelete = nothing, onsave', 'const nothing = () => {}')).toEqual([])
    expect(await typed('ondelete = fallback, onsave', "import { fallback } from './fallback.ts'")).toEqual([])
    // A type that says it must be there
    expect(await typed('ondelete, onsave = () => { isOpen = false }', 'let isOpen = $state(true)', '{ ondelete: () => void; onsave: () => void }')).toEqual([])
    // No default
    expect(await out('let { ondelete = undefined, onsave } = $props()', '')).toEqual(['ondelete'])
    expect(await out('let { ondelete = null, onsave = null } = $props()', '')).toEqual(['ondelete'])
  })

  test("not one whose type is a function's through what it extends, or may be", async () => {
    const typed = (types: string) => out(`${types}\n  let { ondelete, onsave }: { ondelete: Handler; onsave: Handler } = $props()`)
    expect(await typed('interface Call { (): void }\n  interface Handler extends Call {}')).toEqual([])
    expect(await typed("import type { EventHandler } from 'svelte/elements'\n  interface Handler extends EventHandler<SubmitEvent, HTMLFormElement> {}")).toEqual([])
    expect(await typed('interface Base { at: string }\n  interface Handler extends Base {}')).toEqual(['ondelete', 'onsave'])
    expect(await typed('interface Handler extends Handler {}')).toEqual([]) // as it's being written
  })

  test("the on… props that aren't callbacks, asked about or not", async () => {
    const view = await read(`<script lang="ts">
  import type { Snippet } from 'svelte'
  let { onlyStep, online, onheader, title, onsave }: { onlyStep?: boolean; online: boolean; onheader?: Snippet; title?: string; onsave: () => void } = $props()
</script>

{#if title}{title}{/if}{@render onheader?.()}`)
    expect(leftOut(view)).toEqual(['onlyStep', 'online', 'onheader'])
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

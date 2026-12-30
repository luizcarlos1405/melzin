// The shapes of what a view takes, read from its types as they're written, in the view and in the files
// they're imported from.

import { describe, expect, test } from 'bun:test'
import { join, resolve } from 'node:path'
import { readSource } from '../src/analyzer/index.ts'
import { isData, type Fields, type Shape } from '../src/analyzer/shape.ts'
import { viewFields, type TypeSources } from '../src/shapes.ts'

const ROOT = resolve(import.meta.dir, '..')

/** A project of these files, which says what it was asked to resolve. */
function project(files: Record<string, string>): TypeSources & { asked: string[] } {
  const asked: string[] = []
  return {
    asked,
    async read(path) {
      const source = files[path]
      return source === undefined ? undefined : readSource(path, source, ROOT)
    },
    async resolve(specifier, importer) {
      asked.push(specifier)
      return specifier.startsWith('.') ? join(importer, '..', specifier) : undefined
    },
  }
}

/** What `src/View.svelte`, one of these files, takes, and the files it asked for on the way. */
async function read(files: Record<string, string>): Promise<{ fields: Fields; asked: string[] }> {
  const sources = project(files)
  return { fields: (await viewFields('src/View.svelte', sources))!, asked: sources.asked }
}

/** What a view with these props takes; `types` go before them in its script. */
async function props(members: string, types = '', files: Record<string, string> = {}): Promise<Fields> {
  const script = `${types}\n  interface Props {\n${members}\n  }\n  let props: Props = $props()`
  return (await read({ 'src/View.svelte': `<script lang="ts">\n${script}\n</script>\n`, ...files })).fields
}

/** The shape of one type. */
async function shape(type: string, types = '', files: Record<string, string> = {}): Promise<Shape> {
  return (await props(`value: ${type}`, types, files)).value!.shape
}

const TEXT = { is: 'text' } as const
const NUMBER = { is: 'number' } as const
const UNKNOWN = { is: 'unknown' } as const

describe('the shape of a type', () => {
  test('is a text, a number, a boolean or a date', async () => {
    expect(await props('a: string\n b: number\n c: boolean\n d: Date\n e: `on-${string}`')).toEqual({
      a: { shape: TEXT },
      b: { shape: NUMBER },
      c: { shape: { is: 'boolean' } },
      d: { shape: { is: 'date' } },
      e: { shape: TEXT },
    })
  })

  test('is one of the values a union names', async () => {
    expect(await shape("'draft' | 'sent'")).toEqual({ is: 'choice', of: ['draft', 'sent'] })
    expect(await shape("| 'draft' | 2 | -1 | `on` | true")).toEqual({ is: 'choice', of: ['draft', 2, -1, 'on', true] })
    expect(await shape('true | false')).toEqual({ is: 'boolean' })
    expect(await shape("'auto' | boolean")).toEqual({ is: 'choice', of: ['auto', true, false] })
    expect(await shape("('a' | 'b') | 'a'")).toEqual({ is: 'choice', of: ['a', 'b'] })
  })

  test('is any text when a union names some and takes the others', async () => {
    expect(await shape("'sm' | string")).toEqual(TEXT)
    expect(await shape("'sm' | (string & {})")).toEqual(TEXT)
    expect(await shape('1 | 2 | number')).toEqual(NUMBER)
    expect(await shape("'auto' | number")).toEqual({ is: 'either', of: [{ is: 'choice', of: ['auto'] }, NUMBER] })
  })

  test('is a list, however it is written', async () => {
    for (const type of ['string[]', 'readonly string[]', 'Array<string>', 'ReadonlyArray<string>', 'Readonly<string[]>', '(string)[]', '(string | null)[]']) expect([type, await shape(type)]).toEqual([type, { is: 'list', of: TEXT }])
    expect(await shape('{ id: string }[][]')).toEqual({ is: 'list', of: { is: 'list', of: { is: 'object', has: { id: { shape: TEXT } } } } })
  })

  test('says which members can be missing, and which can be null', async () => {
    expect(await props('a?: string\n b: string | undefined\n c: string | null\n d?: number | null\n e: null')).toEqual({
      a: { shape: TEXT, optional: true },
      b: { shape: TEXT, optional: true },
      c: { shape: TEXT, null: true },
      d: { shape: NUMBER, optional: true, null: true },
      e: { shape: UNKNOWN, null: true },
    })
  })

  test('is a list of so many, for one whose type says each of its items', async () => {
    const either = { is: 'either', of: [TEXT, NUMBER] }
    const lists: [string, object][] = [
      ['[number, number]', { of: NUMBER, least: 2, most: 2 }],
      ['[from: string, to?: string]', { of: TEXT, least: 1, most: 2 }],
      ['[string, ...string[]]', { of: TEXT, least: 1 }],
      ['[string, ...[string, string]]', { of: TEXT, least: 3, most: 3 }],
      ['[string, ...Missing]', { of: UNKNOWN, least: 1 }],
      ['[]', { of: UNKNOWN, most: 0 }],
      // Each can be either
      ['[string | number, ...(string | number)[]]', { of: either, least: 1 }],
      // Or its place says which it is
      ['readonly [string, number]', { of: UNKNOWN, least: 2, most: 2 }],
      ['[label: string, value?: number]', { of: UNKNOWN, least: 1, most: 2 }],
      ["['a', 'b']", { of: UNKNOWN, least: 2, most: 2 }],
      ['[first: string, ...rest: number[]]', { of: UNKNOWN, least: 1 }],
      ['[string, ...[number, number]]', { of: UNKNOWN, least: 3, most: 3 }],
    ]
    for (const [type, says] of lists) expect([type, await shape(type)]).toEqual([type, { is: 'list', ...says }] as never)
    expect(await shape('NonEmpty<string>', 'type NonEmpty<T> = [T, ...T[]]')).toEqual({ is: 'list', of: TEXT, least: 1 })
    expect(await shape('[number, number][1]')).toEqual(NUMBER)
  })

  test("is each of what a tuple's items are, or the one at a place", async () => {
    const types = "type Sizes = ['small', 'medium', 'large']\n type Row = readonly [name: string, votes: number]\n type More = [...Sizes, 'huge']\n type Of<T extends readonly unknown[]> = T[number]"
    const choice = (...of: string[]) => ({ is: 'choice', of }) as Shape
    const shapes: [string, Shape][] = [
      ['Sizes[number]', choice('small', 'medium', 'large')],
      ['Of<Sizes>', choice('small', 'medium', 'large')],
      ['More[number]', choice('small', 'medium', 'large', 'huge')],
      ['Sizes[1]', choice('medium')],
      ['More[3]', choice('huge')],
      ['Row[number]', { is: 'either', of: [TEXT, NUMBER] }],
      ['Row[1]', NUMBER],
      // Past its end, and what a list has besides its items
      ['Sizes[3]', UNKNOWN],
      ["Row['length']", UNKNOWN],
      ["string[]['length']", UNKNOWN],
      ['string[][0]', TEXT],
    ]
    for (const [type, says] of shapes) expect([type, await shape(type, types)]).toEqual([type, says])
  })

  test('is unknown for a function, and what takes working out', async () => {
    for (const type of ['() => void', 'Map<string, number>', 'any', 'unknown', 'Missing', 'string extends infer T ? T : never', 'Record<string, number>', "typeof import('./a')", 'Uppercase<string>', '{ a: string }[keyof Missing]', 'Missing.Name', 'string | Missing']) {
      expect([type, await shape(type)]).toEqual([type, UNKNOWN])
    }
  })

  test('is unknown for what is called as a function, whatever else it has, and for an interface that says nothing but an unknown one', async () => {
    const types = "interface Pick { (id: string): void }\n interface Debounced { (): void; cancel(): void; waits: number }\n interface Submit extends EventHandler<SubmitEvent> {}\n interface Attributes extends ButtonAttributes { tone: string }\n interface Empty {}"
    for (const type of ['Pick', 'Debounced', '{ (id: string): void }', 'Submit', 'Pick | string']) expect([type, await shape(type, types)]).toEqual([type, UNKNOWN])
    expect(await shape('Attributes', types)).toEqual({ is: 'object', has: { tone: { shape: TEXT } } })
    expect(await shape('Empty', types)).toEqual({ is: 'object', has: {} })
  })

  test("is data's, but for a function's, and an object's that nothing is known of", async () => {
    const types = 'interface Debounced extends EventHandler { cancel(): void }'
    for (const type of ['string', 'boolean', 'Date', "'on' | 'off'", 'unknown[]', "{ step: number }", '{ open(): void; at: { day: Date } }', "'auto' | number"]) expect([type, isData(await shape(type, types))]).toEqual([type, true])
    for (const type of ['() => void', 'string | (() => void)', 'Missing', 'Debounced', '{}', '{ at: { open(): void } }']) expect([type, isData(await shape(type, types))]).toEqual([type, false])
    expect(isData({ is: 'either', of: [TEXT, UNKNOWN] })).toBe(false)
  })

  test("knows an object's members, a method's and a quoted name's too", async () => {
    expect(await shape("{ 'aria-label'?: string; open(): void; readonly n: number; [key: string]: unknown }")).toEqual({
      is: 'object',
      has: { 'aria-label': { shape: TEXT, optional: true }, open: { shape: UNKNOWN }, n: { shape: NUMBER } },
    })
  })

  test('is either of the objects a union names, each once', async () => {
    const card = { is: 'object', has: { kind: { shape: { is: 'choice', of: ['card'] } }, last4: { shape: TEXT } } }
    const pix = { is: 'object', has: { kind: { shape: { is: 'choice', of: ['pix'] } } } }
    expect(await shape("Card | { kind: 'pix' } | Card", "type Card = { kind: 'card'; last4: string }")).toEqual({ is: 'either', of: [card, pix] } as Shape)
  })
})

describe('two types at once', () => {
  const types = [
    "interface Invoice { id: string; status: 'draft' | 'sent' | 'paid'; paidAt?: string | null }",
    'interface Dish { id: string; name: string; cook: string }',
    "type Done = { done: true; doneAt: string }\n type Open = { done: false; due: string | null }",
  ].join('\n')
  const has = async (type: string) => {
    const read = await shape(type, types)
    return read.is === 'object' ? read.has : read
  }

  test('have a member that either says is always there, and the values that both say, in any order', async () => {
    const paid = { id: { shape: TEXT }, status: { shape: { is: 'choice', of: ['paid'] } }, paidAt: { shape: TEXT } }
    expect(await has("{ status: 'paid'; paidAt: string } & Invoice")).toEqual(paid as never)
    expect(await has("Invoice & { status: 'paid' | 'late'; paidAt: string }")).toEqual(paid as never)
    expect(await has("Pick<Dish, 'id' | 'name'> & Partial<Dish>")).toEqual({ id: { shape: TEXT }, name: { shape: TEXT }, cook: { shape: TEXT, optional: true } } as never)
    // Missing only when both say it can be
    expect(await has('{ a?: string; b?: string | null } & { a?: string; b: string | null }')).toEqual({ a: { shape: TEXT, optional: true }, b: { shape: TEXT, null: true } } as never)
    expect(await has('{ size: string } & { size: number | 3 } & { size: 3 | 4 }')).toEqual(UNKNOWN as never)
    expect(await has('{ size: string | number; of: { a?: string } } & { size: 3 | 4; of: { a: string } }')).toEqual({ size: { shape: { is: 'choice', of: [3, 4] } }, of: { shape: { is: 'object', has: { a: { shape: TEXT } } } } } as never)
  })

  test('are each of the objects that a union names, with the members of the other', async () => {
    const id = { shape: TEXT }
    expect(await shape('{ id: string } & (Done | Open)', types)).toEqual({
      is: 'either',
      of: [
        { is: 'object', has: { id, done: { shape: { is: 'choice', of: [true] } }, doneAt: { shape: TEXT } } },
        { is: 'object', has: { id, done: { shape: { is: 'choice', of: [false] } }, due: { shape: TEXT, null: true } } },
      ],
    } as Shape)
    // And only those that can be both
    expect(await has('(Done | Open) & { done: true }')).toEqual({ done: { shape: { is: 'choice', of: [true] } }, doneAt: { shape: TEXT } } as never)
  })

  test("are one's values, when the other says less of them", async () => {
    expect(await shape("('a' | 'b' | 3) & string")).toEqual({ is: 'choice', of: ['a', 'b'] })
    expect(await shape("string & ('a' | 'b' | 3)")).toEqual({ is: 'choice', of: ['a', 'b'] })
    expect(await shape("boolean & true")).toEqual({ is: 'choice', of: [true] })
    expect(await shape("string & { kind: 'Id' }")).toEqual(TEXT)
    expect(await shape("{ kind: 'Id' } & string[]")).toEqual({ is: 'list', of: TEXT })
    expect(await shape('string & number')).toEqual(UNKNOWN)
    expect(await shape('Missing & { a: string }')).toEqual({ is: 'object', has: { a: { shape: TEXT } } })
    // What T & {} takes off
    expect(await props('value: (string | null | undefined) & {}')).toEqual({ value: { shape: TEXT } })
  })

  test('are unknown past a thousand parts', async () => {
    const union = (name: string) => `type ${name} = ${Array.from({ length: 40 }, (_, index) => `{ ${name.toLowerCase()}: ${index} }`).join(' | ')}`
    expect(await shape('A & B', `${union('A')}\n${union('B')}`)).toEqual(UNKNOWN)
  })
})

describe('a type by its name', () => {
  test('is an interface with what it extends, or an alias, whatever the order', async () => {
    const types = "interface Order extends Base, Timed { lines: Line[] }\n type Line = { label: string } & Priced\n interface Priced { price: number }\n interface Base { id: string; note?: string }\n type Timed = { at: Date }"
    expect(await shape('Order', types)).toEqual({
      is: 'object',
      has: {
        id: { shape: TEXT },
        note: { shape: TEXT, optional: true },
        at: { shape: { is: 'date' } },
        lines: { shape: { is: 'list', of: { is: 'object', has: { label: { shape: TEXT }, price: { shape: NUMBER } } } } },
      },
    })
  })

  test("takes what it's given, or its default", async () => {
    const types = 'interface Sheet<T, U = number> { values: T; size: U; list: T[] }\n type Named<T> = Sheet<{ name: T }>'
    const name = { is: 'object', has: { name: { shape: TEXT } } }
    expect(await shape('Named<string>', types)).toEqual({ is: 'object', has: { values: { shape: name }, size: { shape: NUMBER }, list: { shape: { is: 'list', of: name } } } } as Shape)
    expect(await shape("Sheet<'a' | 'b', boolean>", types)).toMatchObject({ has: { values: { shape: { of: ['a', 'b'] } }, size: { shape: { is: 'boolean' } } } })
    // Without a default nor anything given
    expect(await shape('Sheet', types)).toMatchObject({ has: { values: { shape: UNKNOWN } } })
  })

  test('changes the members of another: Pick, Omit, Partial, Required, Record', async () => {
    const types = "interface User { name: string; age?: number; role: 'admin' | 'guest' | null }"
    const role = { shape: { is: 'choice', of: ['admin', 'guest'] }, null: true }
    expect(await shape("Pick<User, 'name' | 'role'>", types)).toEqual({ is: 'object', has: { name: { shape: TEXT }, role } } as Shape)
    expect(await shape("Omit<User, 'role'>", types)).toEqual({ is: 'object', has: { name: { shape: TEXT }, age: { shape: NUMBER, optional: true } } })
    expect(await shape("Partial<Pick<User, 'name'>>", types)).toEqual({ is: 'object', has: { name: { shape: TEXT, optional: true } } })
    expect(await shape("Required<Pick<User, 'age'>>", types)).toEqual({ is: 'object', has: { age: { shape: NUMBER } } })
    expect(await shape("Record<'light' | 'dark', string>")).toEqual({ is: 'object', has: { light: { shape: TEXT }, dark: { shape: TEXT } } })
    expect(await shape("{ [K in 'light' | 'dark']?: K }")).toEqual({
      is: 'object',
      has: { light: { shape: { is: 'choice', of: ['light'] }, optional: true }, dark: { shape: { is: 'choice', of: ['dark'] }, optional: true } },
    })
    // The members of two objects at once can't be told apart by name alone
    expect(await shape("Pick<User, Missing>", types)).toEqual(UNKNOWN)
    expect(await props('value: NonNullable<string | null | undefined>')).toEqual({ value: { shape: TEXT } })
  })

  test("is a member's type, a constant's values or an object's keys", async () => {
    const types =
      "interface User { role: 'admin' | 'guest'; tags: { label: string }[]; note?: string }\n const KINDS = ['a', 'b'] as const satisfies readonly string[]\n const LABELS = { open: 'Open', 'closed-late': 'Closed' } as const\n const LOOSE = ['a', 'b']\n const MORE = [...KINDS, 'c'] as const\n const WIDER = { ...LABELS, late: 'Late' } as const\n const MADE = { ...make(), late: 'Late' } as const"
    expect(await props("role: User['role']\n tag: User['tags'][number]\n note: User['note']", types)).toEqual({
      role: { shape: { is: 'choice', of: ['admin', 'guest'] } },
      tag: { shape: { is: 'object', has: { label: { shape: TEXT } } } },
      note: { shape: TEXT, optional: true },
    })
    expect(await shape('(typeof KINDS)[number]', types)).toEqual({ is: 'choice', of: ['a', 'b'] })
    expect(await shape('keyof typeof LABELS', types)).toEqual({ is: 'choice', of: ['open', 'closed-late'] })
    expect(await shape('(typeof LABELS)[keyof typeof LABELS]', types)).toEqual({ is: 'choice', of: ['Open', 'Closed'] })
    expect(await shape('keyof User', types)).toEqual({ is: 'choice', of: ['role', 'tags', 'note'] })
    expect(await shape("Exclude<(typeof KINDS)[number], 'a'>", types)).toEqual({ is: 'choice', of: ['b'] })
    expect(await shape("Extract<(typeof KINDS)[number], 'a'>", types)).toEqual({ is: 'choice', of: ['a'] })
    // Not `as const`: any text
    expect(await shape('(typeof LOOSE)[number]', types)).toEqual(TEXT)
    // With another constant's in it, and with what a function makes
    expect(await shape('(typeof MORE)[number]', types)).toEqual({ is: 'choice', of: ['a', 'b', 'c'] })
    expect(await shape('keyof typeof WIDER', types)).toEqual({ is: 'choice', of: ['open', 'closed-late', 'late'] })
    expect(await shape('keyof typeof MADE', types)).toEqual(UNKNOWN)
  })

  test('is some of the objects a union names: Extract and Exclude, by a member', async () => {
    const types = "type Pay = { type: 'card'; last4: string } | { type: 'pix' } | { type: 'cash' | 'check' }\n type Of<T> = Extract<Pay, { type: T }>"
    const pix = { is: 'object', has: { type: { shape: { is: 'choice', of: ['pix'] } } } }
    const card = { is: 'object', has: { type: { shape: { is: 'choice', of: ['card'] } }, last4: { shape: TEXT } } }
    const paper = { is: 'object', has: { type: { shape: { is: 'choice', of: ['cash', 'check'] } } } }
    expect(await shape("Of<'pix'>", types)).toEqual(pix as Shape)
    expect(await shape("Of<'pix' | 'card'>", types)).toEqual({ is: 'either', of: [card, pix] } as Shape)
    expect(await shape("Exclude<Pay, { type: 'card' }>", types)).toEqual({ is: 'either', of: [pix, paper] } as Shape)
    expect(await shape("Of<'other'>", types)).toEqual(UNKNOWN)
    expect(await shape("Exclude<string | number, string>", types)).toEqual(NUMBER)
  })

  test('ends in a type inside itself', async () => {
    const comment = await shape('Comment', 'interface Comment { text: string; replies: Comment[]; parent?: Comment }')
    expect(comment).toMatchObject({ is: 'object', has: { text: { shape: TEXT }, replies: { shape: { is: 'list', of: { has: { text: { shape: TEXT }, replies: { shape: { is: 'list', of: UNKNOWN } } } } } } } })
    expect(await shape('Loop', 'type Loop = Loop | Loop')).toEqual(UNKNOWN)
  })
})

describe('a type of another file', () => {
  test("is followed there, by its name there, through the files that export it again, and what it's made of from there", async () => {
    const files = {
      'src/orders.ts': "export * from './other.ts'\nexport type { Status as State } from './status.ts'\nexport type { default as Money } from './money.ts'\ninterface Hidden { x: string }",
      'src/other.ts': "import type { Kind } from './status.ts'\nexport interface Order { kind: Kind; status: 'own' }",
      'src/status.ts': "export const STATUSES = ['open', 'closed'] as const\nexport type Status = (typeof STATUSES)[number]\ntype Kind = Status | 'late'\nexport type { Kind }",
      'src/money.ts': 'export default interface Money { cents: number }',
    }
    const types = "import type { Order as Sale, State } from './orders.ts'\n import type { Money } from './orders.ts'\n import * as All from './orders.ts'\n import type { Hidden } from './orders.ts'\n type Status = number"
    const { fields, asked } = await read({
      ...files,
      'src/View.svelte': `<script lang="ts">\n${types}\n let { sale, state, money, all, far, hidden }: { sale: Sale; state?: State; money: Money; all: All.State; far: import('./status.ts').Kind; hidden: Hidden } = $props()\n</script>\n`,
    })
    expect(fields).toEqual({
      sale: { shape: { is: 'object', has: { kind: { shape: { is: 'choice', of: ['open', 'closed', 'late'] } }, status: { shape: { is: 'choice', of: ['own'] } } } } },
      state: { shape: { is: 'choice', of: ['open', 'closed'] }, optional: true },
      money: { shape: { is: 'object', has: { cents: { shape: NUMBER } } } },
      all: { shape: { is: 'choice', of: ['open', 'closed'] } },
      far: { shape: { is: 'choice', of: ['open', 'closed', 'late'] } },
      hidden: { shape: UNKNOWN },
    })
    expect(new Set(asked)).toEqual(new Set(['./orders.ts', './other.ts', './status.ts', './money.ts']))
  })

  test('is found from file to file, but not without end, and each by the file that imports it', async () => {
    // Each file has its type from the next, and the last one says it
    const chain = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, index) => [`src/${index}.ts`, index === count - 1 ? 'export type T = string' : `export type { T } from './${index + 1}.ts'`]))
    expect(await shape('T', "import type { T } from './0.ts'", chain(10))).toEqual(TEXT)
    expect(await shape('T', "import type { T } from './0.ts'", chain(40))).toEqual(UNKNOWN)
    // Two that are written the same lead to two files
    const files = {
      'src/a/index.ts': "export type { Size } from './types.ts'",
      'src/a/types.ts': "export type Size = 's' | 'm'",
      'src/b/index.ts': "export type { Size } from './types.ts'",
      'src/b/types.ts': 'export type Size = number',
    }
    expect(await props('a: A\n b: B', "import type { Size as A } from './a/index.ts'\n import type { Size as B } from './b/index.ts'", files)).toEqual({ a: { shape: { is: 'choice', of: ['s', 'm'] } }, b: { shape: NUMBER } })
  })

  test('is of a view alone: a file that is none, or that is not there, takes nothing', async () => {
    const sources = project({ 'src/size.ts': 'export type Size = number' })
    expect(await Promise.all(['src/size.ts', 'src/Gone.svelte'].map((path) => viewFields(path, sources)))).toEqual([undefined, undefined])
  })

  test("isn't known when it's a package's, or the file isn't there", async () => {
    const files = { 'src/orders.ts': "export type { Thing } from './gone'" }
    expect(await shape('ClassValue', "import type { ClassValue } from 'svelte/elements'", files)).toEqual(UNKNOWN)
    expect(await shape('Thing', "import type { Thing } from './orders.ts'", files)).toEqual(UNKNOWN)
    // Nor taken for TypeScript's own of the same name
    expect(await shape('Array<string>', "import type { Array } from './gone'", files)).toEqual(UNKNOWN)
  })

  test("is a JSDoc @typedef of a module's, and the props' type can be another file's too", async () => {
    const files = {
      'src/envelope.js': "/** @typedef {{ name: string, color?: 'red' | 'blue' }} Envelope */\n/**\n * @typedef {Object} Props\n * @property {Envelope[]} envelopes\n * @property {string} [title]\n */\nexport const nothing = 1\n",
      'src/View.svelte': "<script lang=\"ts\">\n import type { Props } from './envelope.js'\n let { envelopes, title, more = 2 }: Props & { extra: boolean } = $props()\n</script>\n",
    }
    expect((await read(files)).fields).toEqual({
      envelopes: { shape: { is: 'list', of: { is: 'object', has: { name: { shape: TEXT }, color: { shape: { is: 'choice', of: ['red', 'blue'] }, optional: true } } } } },
      title: { shape: TEXT, optional: true },
      extra: { shape: { is: 'boolean' } },
      more: { shape: UNKNOWN, optional: true, default: 2 },
    })
  })
})

test("a view's own way of saying what it takes: a type in place, JSDoc, export let, or none", async () => {
  const fields = async (script: string, lang = ' lang="ts"') => (await read({ 'src/View.svelte': `<script${lang}>\n${script}\n</script>\n` })).fields
  expect(await fields('let { a, b = 1 }: { a: string; b?: number } = $props()')).toEqual({ a: { shape: TEXT }, b: { shape: NUMBER, optional: true, default: 1 } })
  expect(await fields('/** @type {{ a: string }} */\n let { a } = $props()', '')).toEqual({ a: { shape: TEXT } })
  expect(await fields('/** @type {string} */\n export let a\n export let b = 2', '')).toEqual({ a: { shape: TEXT }, b: { shape: UNKNOWN, optional: true, default: 2 } })
  expect(await fields('export let a: string | null = null')).toEqual({ a: { shape: TEXT, optional: true, null: true } })
  expect(await fields('let { a, b = 1 } = $props()', '')).toEqual({ a: { shape: UNKNOWN }, b: { shape: UNKNOWN, optional: true, default: 1 } })
  expect(await fields('const x = 1', '')).toEqual({})
})

test("what a prop is taken for when it's left out, where the view has it as it is", async () => {
  const defaults = async (script: string) => {
    const { fields } = await read({ 'src/View.svelte': `<script lang="ts">\n${script}\n</script>\n` })
    return Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, field.default]))
  }
  const type = '{ a?: boolean; b?: string; c?: number; d?: string; e?: string[]; f?: string; g?: string; h?: boolean; i?: string }'
  expect(await defaults(`let { a = true, b = 'md', c = -1, d = \`x\`, e = [], f = other, g = \`x\${other}\`, h = $bindable(true), i }: ${type} = $props()`)).toEqual({ a: true, b: 'md', c: -1, d: 'x', e: undefined, f: undefined, g: undefined, h: true, i: undefined })
  expect(await defaults("export let a: boolean = true\n export let b: string = 'md' as string\n export let c: string | null = null")).toEqual({ a: true, b: 'md', c: undefined })
})

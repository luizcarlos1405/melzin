// What a view can't hold, as `melzin check` finds it in a real browser: views whose limits are known, by the
// width of a monospace font's characters, checked with their stories as an app has them. The changes, the
// states, the search and the report's words have tests of their own (hostile.test.ts, check-report.test.ts).

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, spyOn, test } from 'bun:test'
import { rm } from 'node:fs/promises'
import type { CheckReport } from '../src/commands/check-report.ts'
import { CHECK_PATH } from '../src/routes/paths.ts'
import { startServer, type MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, chromium, makeProject, runCli } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const STYLE = `<style>
  * { margin: 0; padding: 0; box-sizing: border-box; font: 16px/1.5 monospace }
  .line { width: 20ch; white-space: nowrap }
  .wraps { width: 10ch }
  .row { display: flex; list-style: none }
  .row > * { flex: none; width: 100px }
</style>`

/** A view: the start of its script, with its Props, and its markup. */
const view = (script: string, markup: string) => `<script lang="ts">\n${script}\n</script>\n\n${markup}\n\n${STYLE}\n`
/** Its stories file: what its default export has besides the component, and its stories. */
const stories = (name: string, body: string, meta = '') => `import ${name} from './${name}.svelte'\n\nexport default { component: ${name}, ${meta} }\n\n${body}\n`

const TITLE = view('interface Props { title: string }\nlet { title }: Props = $props()', '<h1 class="line">{title}</h1>')

const FILES: Record<string, string> = {
  // A text on one line, and one that wraps, but for its words
  'src/Title.svelte': view('interface Props { title: string; note: string }\nlet { title, note }: Props = $props()', '<h1 class="line">{title}</h1>\n<p class="wraps">{note}</p>'),
  'src/Title.stories.ts': stories('Title', "export const Other = { args: { title: 'Dinner' } }\nexport const AsDesigned = { args: { title: 'Lunch today', note: 'Bring your drinks' } }"),

  // Cards of 100 px, which the view tells apart by a member whose name doesn't say so
  'src/Cards.svelte': view(
    'interface Card { href: string; label: string }\ninterface Props { cards: readonly Card[] }\nlet { cards }: Props = $props()',
    '<ul class="row">{#each cards as card (card.href)}<li><a href={card.href}>{card.label}</a></li>{/each}</ul>',
  ),
  'src/Cards.stories.ts': stories('Cards', "export const AsDesigned = { args: { cards: [{ href: '/a', label: 'A' }, { href: '/b', label: 'B' }] } }"),

  // What its types say can be, in another file, and the view can't do with
  'src/order.ts': "export const KINDS = ['sale', 'refund', 'fee'] as const\nexport interface Order {\n  note?: string\n  kind: (typeof KINDS)[number]\n}\n",
  'src/Order.svelte': view(
    "import type { Order } from './order'\ninterface Props { order: Order; rows: readonly string[]; icon: string }\nlet { order, rows, icon }: Props = $props()\nconst ICONS: Record<string, string[]> = { clock: ['tick'] }",
    '<p>{order.note!.length} and {rows[0]!.length} and {ICONS[icon]![0]} {icon}</p>\n<p class="line">{order.kind === "refund" ? "This order was paid back" : "Paid"}</p>',
  ),
  'src/Order.stories.ts': stories('Order', "export const AsDesigned = { args: { order: { note: 'Thanks', kind: 'sale' }, rows: ['a', 'b'], icon: 'clock' } }\nexport const Fee = { args: { order: { note: '', kind: 'fee' }, rows: ['a'], icon: 'clock' } }"),

  // Two values that can be the same by their types, and never are: the view tells them apart by them
  'src/Pair.svelte': view(
    "type Side = 'left' | 'right'\ninterface Props { one: Side; other: Side }\nlet { one, other }: Props = $props()",
    '{#each [one, other] as side (side)}<p>{side}</p>{/each}',
  ),
  'src/Pair.stories.ts': stories('Pair', "export const AsDesigned = { args: { one: 'left', other: 'right' } }"),

  // One that opens as its story plays, by a button's text
  'src/Dialog.svelte': view('interface Props { title: string; action: string }\nlet { title, action }: Props = $props()\nlet open = $state(false)', '<button onclick={() => (open = true)}>{action}</button>\n{#if open}<h2 class="line">{title}</h2>{/if}'),
  'src/Dialog.stories.ts': stories(
    'Dialog',
    "export const AsDesigned = { args: { title: 'Lunch today', action: 'Open it' }, play: async ({ canvas, userEvent }) => { await userEvent.click(canvas.getByRole('button', { name: 'Open it' })) } }",
  ),

  // What the app sends, said: no more than the view holds, more than that, and what's always the same
  'src/Within.svelte': TITLE,
  'src/Within.stories.ts': stories('Within', "export const AsDesigned = { args: { title: 'Lunch today' } }", 'limits: { title: 20 }'),
  'src/Past.svelte': TITLE,
  'src/Past.stories.ts': stories('Past', "export const AsDesigned = { args: { title: 'Lunch today' } }", 'limits: { title: 25 }'),
  'src/Fixed.svelte': TITLE,
  'src/Fixed.stories.ts': stories('Fixed', "export const AsDesigned = { args: { title: 'Lunch today' }, limits: 'fixed' }"),
  'src/Typo.svelte': TITLE,
  'src/Typo.stories.ts': stories('Typo', "export const AsDesigned = { args: { title: 'Lunch today' } }", 'limits: { title: 20, titel: 9 }'),

  // A story that isn't the main one, held to what it says itself
  'src/Header.svelte': TITLE,
  'src/Header.stories.ts': stories('Header', "export const AsDesigned = { args: { title: 'Lunch today' }, limits: 'fixed' }\nexport const Friday = { args: { title: 'Friday lunch' }, limits: { title: 25, titel: 9 } }"),

  // Data that points to an item, or leads back to itself
  'src/Tabs.svelte': view(
    'interface Tab { id: string; label: string }\ninterface Props { tabs: readonly Tab[]; active: string }\nlet { tabs, active }: Props = $props()\nconst open = $derived(tabs.find((tab) => tab.id === active)!)',
    '<nav>{#each tabs as tab (tab.id)}<b>{tab.label}</b>{/each}</nav>\n<h2>{open.label}</h2>',
  ),
  'src/Tabs.stories.ts': stories('Tabs', "export const AsDesigned = { args: { tabs: [{ id: 'home', label: 'Home' }, { id: 'team', label: 'Team' }], active: 'team' } }", 'limits: { tabs: [1, 3] }'),
  'src/Team.svelte': view(
    'interface Member { id: string; group: Group }\ninterface Group { name: string; members: readonly Member[] }\ninterface Props { group: Group }\nlet { group }: Props = $props()',
    '{#each group.members as member (member.id)}<p>{member.id}, {member.group.name}</p>{/each}',
  ),
  'src/Team.stories.ts': stories('Team', 'export const AsDesigned = { args: { group: TEAM } }').replace('\n\n', "\n\nconst TEAM: { name: string; members: object[] } = { name: 'Team', members: [] }\nfor (const id of ['ana', 'bia']) TEAM.members.push({ id, group: TEAM })\n\n"),

  // One whose play finds an item by its label
  'src/Menu.svelte': view(
    'interface Item { id: string; label: string }\ninterface Props { items: readonly Item[] }\nlet { items }: Props = $props()\nlet chosen = $state("")',
    '{#each items as item (item.id)}<button onclick={() => (chosen = item.label)}>{item.label}</button>{/each}\n<p>{chosen}</p>',
  ),
  'src/Menu.stories.ts': stories(
    'Menu',
    "export const AsDesigned = { args: { items: [{ id: 'a', label: 'Copy' }, { id: 'b', label: 'Move' }] }, play: async ({ canvas, userEvent }) => { await userEvent.click(canvas.getByRole('button', { name: 'Copy' })) } }",
    "limits: { items: [1, 6], 'items[].label': 'fixed' }",
  ),

  // One that takes what doesn't fit away a moment after it has rendered
  'src/Nav.svelte': view(
    'interface Props { tabs: readonly string[] }\nlet { tabs }: Props = $props()\nlet nav: HTMLElement\nlet fits = $state(Infinity)\n$effect(() => {\n  const timer = setTimeout(() => (fits = Math.floor(nav.clientWidth / 100)), 100)\n  return () => clearTimeout(timer)\n})',
    '<ul class="row" bind:this={nav}>{#each tabs.slice(0, fits) as tab (tab)}<li>{tab}</li>{/each}</ul>',
  ),
  'src/Nav.stories.ts': stories('Nav', "export const AsDesigned = { args: { tabs: ['T1', 'T2'] } }", 'limits: { tabs: [1, 12] }'),

  // One whose play finds what it left the first time
  'src/Rename.svelte': view(
    "interface Props { name: string }\nlet { name }: Props = $props()\nfunction save() {\n  document.body.append(Object.assign(document.createElement('p'), { textContent: 'Saved' }))\n}",
    '<h1 class="line">{name}</h1>\n<button onclick={save}>Save</button>',
  ),
  'src/Rename.stories.ts': stories(
    'Rename',
    "export const AsDesigned = { args: { name: 'Lunch today' }, play: async ({ canvas, userEvent }) => { await userEvent.click(canvas.getByRole('button')); if (document.querySelectorAll('body > p').length !== 1) throw new Error('two toasts') } }",
    'limits: { name: 25 }',
  ),

  // One broken as it is: that comes first
  'src/Broken.svelte': TITLE,
  'src/Broken.stories.ts': stories('Broken', "export const AsDesigned = { args: { title: 'What should we eat at the next team meetup?' } }"),
  'src/Field.svelte': view('interface Props { label: string; hint: string }\nlet { label, hint }: Props = $props()\nconst id = $props.id()', '<label for={id}>{label}</label><input {id} aria-describedby="{id}-hint" />\n<p class="line" id="{id}-hint">{hint}</p>'),
  'src/Field.stories.ts': stories('Field', "export const AsDesigned = { args: { label: 'Name', hint: 'As your friends know you' } }"),
  'src/Failing.svelte': view("interface Props { title: string }\nlet { title }: Props = $props()\nconsole.error('No icon')", '<h1 class="line">{title}</h1>'),
  'src/Failing.stories.ts': stories('Failing', "export const AsDesigned = { args: { title: 'Lunch today' } }"),

  // A type of a package's: its files aren't the project's to read
  'node_modules/shades/package.json': '{ "name": "shades", "main": "./index.ts" }',
  'node_modules/shades/index.ts': "export type Shade = 'light' | 'dark'\nexport const SHADES = 2\n",
  'src/Shade.svelte': view("import type { Shade } from 'shades'\ninterface Props { shade: Shade }\nlet { shade }: Props = $props()", '<p class="line">{shade === "dark" ? "It is quite dark in here" : "Light"}</p>'),
  'src/Shade.stories.ts': stories('Shade', "export const AsDesigned = { args: { shade: 'light' } }"),
}

describe.skipIf(BROWSER_PATH === undefined)('melzin check, on what a view cannot hold', () => {
  let root: string
  let server: MelzinServer
  let report: CheckReport
  const check = (...args: string[]) => runCli(['check', ...args, '--port', new URL(server.url).port], { cwd: root })
  /** A story's problems, as the text says them, one a line. */
  const said = (out: string) => out.split('\n').flatMap((line) => (/^ {2}(?:note|layout|error) /.test(line) ? [line.trim().replace(/\s+/g, ' ')] : []))
  const of = async (name: string, ...args: string[]) => said((await check(`src/${name}.stories.ts`, '--size', 'mobile', ...args)).out)

  beforeAll(async () => {
    root = await makeProject(FILES)
    server = await startServer({ root, port: 0, logLevel: 'silent', browser: chromium(), tabs: 3 })
    report = JSON.parse((await check('src/Title.stories.ts', 'src/Cards.stories.ts', '--json')).out) as CheckReport
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('says how long its texts can be, and their words', async () => {
    expect(await of('Title')).toEqual([
      'note title over 20 characters: text spills out of h1.line: "Lunch today Lunch tod"',
      'note note with a word over 10 letters: text spills out of p.wraps: "Bringyourdr"',
    ])
  })

  test('says it in JSON, in the frames where it looked', () => {
    const story = report.stories.find(({ story }) => story === 'src/Title.stories.ts:AsDesigned')!
    const at = ['mobile', 'tablet', 'desktop'].map((size) => ({ size, theme: null, holds: 20 }))
    expect(story.problems[0]).toEqual({ level: 'note', kind: 'limit', args: ['title'], change: 'text', holds: 20, problem: { level: 'layout', kind: 'spill', selector: 'h1.line', text: 'Lunch today Lunch tod' }, at })
    // One story of the file says it for the view
    expect(report.stories.find(({ story }) => story === 'src/Title.stories.ts:Other')!.problems).toEqual([])
  })

  test('says how many items it can have, at each size', () => {
    const story = report.stories.find(({ story }) => story === 'src/Cards.stories.ts:AsDesigned')!
    expect(story.problems).toEqual([
      {
        level: 'note', kind: 'limit', args: ['cards'], change: 'items', holds: 3,
        problem: { level: 'layout', kind: 'beyond', frame: 390, elements: [{ selector: 'li:nth-child(4)', right: 408 }] },
        at: [{ size: 'mobile', theme: null, holds: 3 }, { size: 'tablet', theme: null, holds: 7 }],
      },
    ])
  })

  test('says what it needs that its types say can go, and which value breaks it, and leaves alone what is a key', async () => {
    const cause = "threw while rendering: TypeError: Cannot read properties of undefined (reading 'length') (in src/Order.svelte)"
    expect(await of('Order')).toEqual([`note no items in rows and without order.note: ${cause}`, 'note order.kind "refund": text spills out of p.line: "This order was paid back"'])
  })

  test('says nothing of data that no app has', async () => {
    expect(await of('Pair')).toEqual([])
  })

  test('plays the story again, and leaves alone what its play looks for', async () => {
    expect(await of('Dialog')).toEqual(['note title over 20 characters: text spills out of h2.line: "Lunch today Lunch tod"'])
  })

  test('holds it to what the stories file says the app sends, and no further', async () => {
    expect(await of('Within')).toEqual([])
    expect(await of('Fixed')).toEqual([])
    const { code, out } = await check('src/Past.stories.ts')
    expect(code).toBe(1)
    expect(said(out)).toEqual(['layout title over 20 characters (limits says up to 25): text spills out of h1.line: "Lunch today Lunch tod"'])
    // The notes alone don't fail it
    expect((await check('src/Title.stories.ts')).code).toBe(0)
  })

  test('says which of the limits said are of nothing', async () => {
    expect(await of('Typo')).toEqual(['error limits says "titel", and no story of the file has a text or a list there, with something in it'])
  })

  test('with --quiet, looks only at what the stories file says', async () => {
    const fetched = spyOn(globalThis, 'fetch')
    try {
      expect(await of('Title', '--quiet')).toEqual([])
      const [, asked] = fetched.mock.calls.find(([url]) => String(url).endsWith(CHECK_PATH))!
      expect(JSON.parse(asked!.body as string)).toMatchObject({ quiet: true })
      // It doesn't look, rather than leave out what it finds
      const problems = async (body: object) => (await (await fetch(new URL(CHECK_PATH, server.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).text()).match(/"kind":"limit"/g)?.length ?? 0
      const designs = [report.stories.find(({ story }) => story === 'src/Title.stories.ts:AsDesigned')!.frames[0]!.design]
      expect([await problems({ designs }), await problems({ designs, quiet: true })]).toEqual([2, 0])
    } finally {
      fetched.mockRestore()
    }
    expect(await of('Past', '--quiet')).toEqual(['layout title over 20 characters (limits says up to 25): text spills out of h1.line: "Lunch today Lunch tod"'])
  })

  test("holds each story to what it says itself, and says what's wrong with that", async () => {
    const { out } = await check('src/Header.stories.ts', '--size', 'mobile', '--quiet')
    expect(out).toContain('\nsrc/Header.stories.ts:Friday\n')
    expect(said(out)).toEqual([
      'error limits says "titel", and the story doesn\'t have a text or a list there, with something in it',
      'layout title over 20 characters (limits says up to 25): text spills out of h1.line: "Friday lunch Friday l"',
    ])
  })

  test("has the rest of its data point at the items there are, and copies what leads back to itself", async () => {
    expect(await of('Tabs')).toEqual([])
    expect(await of('Team')).toEqual([])
  })

  test('gives the copies of an item that its play finds by its label labels of their own', async () => {
    expect(await of('Menu')).toEqual([])
  })

  test('waits for a view that changes after it has rendered', async () => {
    expect(await of('Nav')).toEqual([])
  })

  test("says when it couldn't try what the stories file says", async () => {
    expect(await of('Rename')).toEqual(["note couldn't try what limits says, as the story doesn't render twice in its page: play failed: Error: two toasts (in src/Rename.stories.ts)"])
  })

  test("doesn't say again what's wrong with the story as it is, and looks no further when it fails", async () => {
    expect(await of('Broken')).toEqual(['layout text spills out of h1.line: "What should we eat at the next team mee…"'])
    expect(await of('Field')).toEqual(['layout text spills out of #c1-hint: "As your friends know you"'])
    expect(await of('Failing')).toEqual(['error console.error: No icon'])
  })

  test("doesn't read the types of a package, nor have Vite bundle one that's there only for them", async () => {
    expect(await of('Shade')).toEqual([])
    const { optimized, discovered } = server.vite.environments.client.depsOptimizer!.metadata
    const bundled = Object.keys({ ...optimized, ...discovered })
    expect(bundled).toContain('svelte')
    expect(bundled).not.toContain('shades')
  })
})

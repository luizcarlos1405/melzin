// The controls of a story's args in the panel, in a real browser: each arg has the one its type says, which
// changes it in every frame of the story, leaves out what can be missing and puts it back; where the keyboard
// goes on from; and the buttons that try the view with data it may not hold, on the canvas and on the page a
// design opens on by itself. canvas-args.test.ts and canvas-panel.test.ts have the core's side.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import type { Board } from '../src/canvas/core/types.ts'
import { BOARD_PATH } from '../src/canvas/paths.ts'
import { startServer, type MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, eventually, launchBrowser, makeProject } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

/** A view with a prop of each kind that has a control, and what it shows of each on a line. */
const CHORE = `<script lang="ts">
  import type { Step } from './step.ts'

  interface Props {
    title: string
    priority: 'low' | 'normal' | 'high'
    repeats?: 'never' | 'every day' | 'every week' | 'every month'
    minutes?: number
    due?: Date
    urgent?: boolean
    steps: Step[]
    tags?: [string, string?]
    owner: { name: string; photo?: string } | null
    onsave?: (step: Step) => void
  }

  let { title, priority, repeats, minutes, due, urgent, steps, tags, owner, onsave }: Props = $props()
</script>

<h1>{title}</h1>
<p>{priority}</p>
<p>{repeats ?? 'no repeats'}</p>
<p>{minutes ?? 'no minutes'}</p>
<p>{due?.toISOString() ?? 'no date'}</p>
<p>{urgent ?? 'no urgent'}</p>
<p>{tags?.join('+') ?? 'no tags'}</p>
<p>{owner === null ? 'no owner' : owner.name + (owner.photo === undefined ? '' : ', ' + owner.photo)}</p>
{#each steps as step (step.code)}<li><button onclick={() => onsave?.(step)}>{step.label}{step.done ? ', done' : ''}</button></li>{/each}
`

const PROJECT = {
  'melzin.config.js': 'export default { sizes: { tablet: false } }\n',
  'src/step.ts': 'export interface Step {\n  label: string\n  code: string\n  done?: boolean\n}\n',
  'src/Chore.svelte': CHORE,
  'src/Chore.stories.js': [
    "import Chore from './Chore.svelte'",
    "const steps = [{ label: 'Fill the can', code: 'can', done: true }, { label: 'Balcony first', code: 'balcony' }]",
    "export default { component: Chore, args: { title: 'Water the plants', priority: 'normal', due: new Date('2026-02-01T18:30:00Z'), steps, owner: { name: 'Ana' } } }",
    'export const AsDesigned = {}',
    "export const Errand = { args: { title: 'Buy bread', steps: [{ label: 'Go to the shop', code: 'shop' }] } }",
    '',
  ].join('\n'),
}

/** A view with a union, whose card has what nothing here can start, a list that can only have one of each, and defaults, and what it shows of them. */
const VISIT = `<script lang="ts">
  type Paid = { kind: 'card'; last4: string; name?: string; drawnOn?: { canvas: HTMLElement } } | { kind: 'cash'; change?: number }
  interface Props {
    paid: Paid
    days: ('mon' | 'tue' | 'wed')[]
    reminds?: boolean
    tip?: number
    shifts?: string[][]
  }

  let { paid = $bindable(), days, reminds = true, tip = $bindable(10), shifts }: Props = $props()

  // As one that saves itself does, with nothing used in the page
  $effect(() => {
    Object.assign(window, { sign: (name: string) => { if (paid.kind === 'card') paid.name = name } })
  })
</script>

<h1>{JSON.stringify(paid)}</h1>
{#each days as day (day)}<li>{day}</li>{/each}
<p>{reminds}</p>
<p><button onclick={() => (tip = 5)}>{tip}</button></p>
<pre>{JSON.stringify(shifts)}</pre>
`

/** A view of an imported type, with a switch whose name starts like a callback's, a date, and a list that points to another's items. */
const SHIFT = `<script lang="ts">
  import type { Shift } from './shift.ts'

  let { online, starts, people, staff }: Shift = $props()
</script>

<h1>{online ? 'Online' : 'Offline'}</h1>
<p>{starts.toLocaleString('en-GB')}</p>
{#each staff as { personId } (personId)}<li>{people.find(({ id }) => id === personId)!.name}</li>{/each}
`

const VISIT_PROJECT = {
  'melzin.config.js': 'export default { sizes: { tablet: false, desktop: false } }\n',
  'src/shift.ts': 'export interface Shift {\n  online: boolean\n  starts: Date\n  people: { id: string; name: string }[]\n  staff: { personId: string }[]\n}\n',
  'src/Shift.svelte': SHIFT,
  'src/Shift.stories.js': [
    "import Shift from './Shift.svelte'",
    "const people = [{ id: 'ana', name: 'Ana' }, { id: 'bia', name: 'Bia' }, { id: 'caio', name: 'Caio' }]",
    "export default { component: Shift, timeZone: 'Asia/Tokyo', args: { online: false, starts: new Date('2026-02-01T18:30:00Z'), people, staff: [{ personId: 'ana' }, { personId: 'bia' }] } }",
    'export const InTokyo = {}',
    '',
  ].join('\n'),
  'src/Visit.svelte': VISIT,
  'src/Visit.stories.js': [
    "import Visit from './Visit.svelte'",
    "export default { component: Visit, args: { paid: { kind: 'card', last4: '1234' }, days: ['mon', 'tue'] } }",
    'export const AsDesigned = {}',
    'export const Tipped = { args: { tip: 12 } }',
    '',
  ].join('\n'),
}

/** A window wide enough for the panel to show at first, in which the canvas fits the frames of both stories with their pages. */
const VIEWPORT = { width: 1600, height: 1400 }

const READY = (count: number) => {
  const frames = [...document.querySelectorAll('.frame')]
  return frames.length === count && frames.every((frame) => frame.querySelector('iframe')?.contentDocument?.documentElement?.dataset.melzinStatus === 'ready')
}

async function select(page: Page, id: string): Promise<void> {
  const box = (await page.locator(`.frame[data-id="${id}"]`).boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}

describe.skipIf(BROWSER_PATH === undefined)("the controls of a story's args", () => {
  let root: string
  let server: MelzinServer
  let browser: Browser
  let mobile: string
  let desktop: string
  /** A frame of the other story. */
  let errand: string

  beforeAll(async () => {
    root = await makeProject(PROJECT)
    server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    browser = await launchBrowser()
    const board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
    mobile = board.designs.find((design) => design.size === 'mobile')!.id
    desktop = board.designs.find((design) => design.size === 'desktop')!.id
    errand = board.designs.find((design) => design.ref?.endsWith(':Errand'))!.id
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  /** The canvas in a new window, with the story's mobile frame selected, and its controls in the panel. */
  async function openCanvas(): Promise<Page> {
    // Dates show in the machine's time zone, which isn't always UTC
    const page = await (await browser.newContext({ viewport: VIEWPORT, timezoneId: 'America/Sao_Paulo' })).newPage()
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(server.url)
    await page.waitForFunction(READY, 4)
    await select(page, mobile)
    await page.locator('#panel').getByRole('radiogroup', { name: 'priority' }).waitFor()
    return page
  }

  /** What went wrong in the canvas's own page. */
  const errors: string[] = []
  const close = async (page: Page) => {
    await page.context().close()
    expect(errors).toEqual([])
  }

  /** What each frame of the story shows, a text for each of the view's elements: the same in both. */
  async function shown(page: Page): Promise<string[]> {
    const [one, other] = await Promise.all([mobile, desktop].map((id) => page.frameLocator(`.frame[data-id="${id}"] iframe`).locator('h1, p, li, melzin-error').allTextContents()))
    expect(one).toEqual(other!)
    return one!
  }

  const DUE = '2026-02-01T18:30:00.000Z'
  const AS_SET = ['Water the plants', 'normal', 'no repeats', 'no minutes', DUE, 'no urgent', 'no tags', 'Ana', 'Fill the can, done', 'Balcony first']
  /** The story as it's set, with what's named at a place changed. */
  const withText = (changes: Record<number, string>) => AS_SET.map((text, index) => changes[index] ?? text)

  test('each has one for its type, which changes it in every frame', async () => {
    const page = await openCanvas()
    const panel = page.locator('#panel')
    const shows = (changes: Record<number, string>) => eventually(async () => expect(await shown(page)).toEqual(withText(changes)))
    const reset = () => panel.getByRole('button', { name: 'Reset', exact: true }).click()
    expect(await shown(page)).toEqual(AS_SET)
    expect(await panel.getByRole('button', { name: /^Put / }).count()).toBe(0)
    // In the order of the type, with those the story doesn't set, and the callback apart
    expect(await panel.locator('.fields > .field > .head > .name').allTextContents()).toEqual(['title', 'priority', 'repeats', 'minutes', 'due', 'urgent', 'steps', 'tags', 'owner'])
    expect(await panel.getByText('what it’s called with shows in the events').innerText()).toStartWith('onsave:')

    const title = panel.getByLabel('title', { exact: true })
    const place = await title.boundingBox()
    await title.click()
    await page.keyboard.press('End')
    await page.keyboard.type(' at 8')
    await shows({ 0: 'Water the plants at 8' })
    expect(await title.inputValue()).toBe('Water the plants at 8')
    // Edited, it has an arrow by its name, where nothing moves for it as it's typed
    await panel.getByRole('button', { name: 'Put title back as the story sets it' }).waitFor()
    expect(await title.boundingBox()).toEqual(place)
    expect(await panel.getByRole('button', { name: /^Put / }).count()).toBe(1)
    await panel.getByRole('radiogroup', { name: 'priority' }).getByText('high').click()
    await shows({ 0: 'Water the plants at 8', 1: 'high' })
    await panel.getByLabel('repeats', { exact: true }).selectOption('every week')
    await shows({ 0: 'Water the plants at 8', 1: 'high', 2: 'every week' })
    await reset()
    await shows({})

    const minutes = panel.getByLabel('minutes', { exact: true })
    expect(await minutes.getAttribute('placeholder')).toBe('not set')
    await minutes.pressSequentially('-2.5')
    await shows({ 3: '-2.5' })
    // Emptied, it isn't a number: the frames keep the last that was, and so does the field once it's left
    await minutes.fill('')
    await page.waitForTimeout(200)
    expect(await shown(page)).toEqual(withText({ 3: '-2.5' }))
    await minutes.blur()
    expect(await minutes.inputValue()).toBe('-2.5')
    await reset()

    const due = panel.getByLabel('due', { exact: true })
    expect(await due.inputValue()).toBe('2026-02-01T15:30')
    await due.fill('2027-03-04T09:15')
    await shows({ 4: '2027-03-04T12:15:00.000Z' })
    await due.blur()
    expect(await due.inputValue()).toBe('2027-03-04T09:15')
    await reset()

    const urgent = panel.getByLabel('urgent', { exact: true })
    await urgent.click()
    await shows({ 5: 'true' })
    await urgent.click()
    await shows({ 5: 'false' })
    await reset()
    await shows({})
    await close(page)
  })

  test('a cross leaves out what can be missing, or makes it null, and an arrow puts it back; what is not set starts from its type', async () => {
    const page = await openCanvas()
    const panel = page.locator('#panel')
    const button = (name: string) => panel.getByRole('button', { name, exact: true })
    const shows = (changes: Record<number, string>) => eventually(async () => expect(await shown(page)).toEqual(withText(changes)))
    // One that has to be set has none
    expect(await button('Leave title out').count()).toBe(0)
    await button('Leave due out').click()
    await shows({ 4: 'no date' })
    // On the frames of its story, and no other's
    expect(await Promise.all([mobile, desktop, errand].map((id) => page.locator(`.frame[data-id="${id}"] iframe`).getAttribute('data-without')))).toEqual(['["due"]', '["due"]', null])
    expect(await page.locator('.frame iframe[data-args]').count()).toBe(0)
    await button('Put due back as the story sets it').click()
    await shows({})
    expect(await page.locator('.frame iframe[data-without]').count()).toBe(0)

    // One that only its edit set goes with it: nothing is edited then
    await panel.getByLabel('minutes', { exact: true }).fill('5')
    await shows({ 3: '5' })
    await button('Leave minutes out').click()
    await shows({})
    await eventually(async () => expect(await button('Reset').count()).toBe(0))

    await button('Make owner null').click()
    await shows({ 7: 'no owner' })
    await button('Set owner').click()
    await shows({ 7: 'Name' })
    await panel.getByLabel('name', { exact: true }).fill('Bia')
    await panel.getByLabel('photo', { exact: true }).fill('bia.png')
    await shows({ 7: 'Bia, bia.png' })
    await button('Leave photo out').click()
    await shows({ 7: 'Bia' })
    await button('Reset').click()
    await shows({})

    // One or two of them, by their type: from the one there has to be
    await button('Set tags').click()
    await shows({ 6: 'Item' })
    expect(await button('Take item 1 out of tags').isDisabled()).toBe(true)
    expect(await button('Take the last item out of tags').isDisabled()).toBe(true)
    expect(await button('Leave item 1 of tags out').count()).toBe(0)
    await panel.getByLabel('item 1 of tags', { exact: true }).fill('Home')
    await button('Add an item to tags, like the last').click()
    await shows({ 6: 'Home+Home 2' })
    expect(await button('Add an item to tags, like the last').isDisabled()).toBe(true)
    const count = panel.getByLabel('How many items tags has')
    for (const [typed, has] of [['9', '2'], ['0', '1']] as const) {
      await count.fill(typed)
      await count.press('Enter')
      expect(await count.inputValue()).toBe(has)
    }
    await shows({ 6: 'Home' })
    await close(page)
  })

  test('a list grows, shrinks and changes places, and its items open to their own', async () => {
    const page = await openCanvas()
    const panel = page.locator('#panel')
    const button = (name: string) => panel.getByRole('button', { name, exact: true })
    const steps = async () => (await shown(page)).slice(8)
    const shows = (...texts: string[]) => eventually(async () => expect(await steps()).toEqual(texts))
    // With a code of its own, which the view keys them by
    await button('Add an item to steps, like the last').click()
    await shows('Fill the can, done', 'Balcony first', 'Balcony first 2')
    await button('Balcony first').click()
    await panel.getByLabel('label', { exact: true }).fill('Balcony')
    await panel.getByLabel('done', { exact: true }).check()
    await shows('Fill the can, done', 'Balcony, done', 'Balcony first 2')
    // Open, it stays so as it moves, as another is moved over it, and as one before it goes
    const open = () => panel.getByLabel('label', { exact: true })
    await button('Move item 2 of steps up').click()
    await shows('Balcony, done', 'Fill the can, done', 'Balcony first 2')
    expect(await open().inputValue()).toBe('Balcony')
    await button('Move item 2 of steps up').click()
    await shows('Fill the can, done', 'Balcony, done', 'Balcony first 2')
    expect(await open().inputValue()).toBe('Balcony')
    await button('Take item 1 out of steps').click()
    await shows('Balcony, done', 'Balcony first 2')
    expect(await open().inputValue()).toBe('Balcony')
    // It closes as it goes itself
    await button('Take item 1 out of steps').click()
    await shows('Balcony first 2')
    expect(await open().count()).toBe(0)

    const count = panel.getByLabel('How many items steps has')
    await count.fill('14')
    await count.press('Enter')
    await eventually(async () => expect(await steps()).toHaveLength(14))
    expect(await panel.locator('.entry').count()).toBe(13)
    await button('Show all 14').click()
    expect(await panel.locator('.entry').count()).toBe(14)
    // Not a number: it stays as it is
    await count.fill('many')
    await count.press('Enter')
    expect(await count.inputValue()).toBe('14')
    await count.fill('0')
    await count.press('Enter')
    await shows()

    // Another story's start closed
    await button('Reset').click()
    await button('Fill the can').click()
    expect(await open().count()).toBe(1)
    await select(page, errand)
    await button('Go to the shop').waitFor()
    expect(await button('Go to the shop').getAttribute('aria-expanded')).toBe('false')
    await close(page)
  })

  test('the view is tried with what it may not hold in every frame, one at a time, and pressed again has the story back', async () => {
    const page = await openCanvas()
    const panel = page.locator('#panel')
    const tries = panel.getByRole('group', { name: 'Try the view with' })
    const pressed = () => tries.locator('[aria-pressed="true"]').allTextContents()
    const shows = (index: number, text: string) => eventually(async () => expect((await shown(page))[index]).toBe(text))
    await eventually(async () => expect(await tries.getByRole('button').allTextContents()).toEqual(['Long texts', 'Long words', 'No items', 'One item', 'Many items', 'Nothing optional']))
    expect(await pressed()).toEqual([])

    await tries.getByRole('button', { name: 'Long texts' }).click()
    await shows(0, 'Water the plants Water the plants Water the plan')
    expect(await pressed()).toEqual(['Long texts'])
    // Another takes its place
    await tries.getByRole('button', { name: 'Many items' }).click()
    await eventually(async () => expect((await shown(page)).length).toBe(8 + 12))
    expect((await shown(page))[0]).toBe('Water the plants')
    expect(await pressed()).toEqual(['Many items'])

    // Edited on, it's still what's tried, in the story's other frame too, which offers the same
    await panel.getByLabel('title', { exact: true }).fill('Water them')
    await shows(0, 'Water them')
    await select(page, desktop)
    await eventually(async () => expect(await pressed()).toEqual(['Many items']))
    await tries.getByRole('button', { name: 'Long texts' }).click()
    await shows(9, 'Balcony first Balcony first Balcony fir')
    await tries.getByRole('button', { name: 'Long texts' }).click()
    await eventually(async () => expect(await shown(page)).toEqual(AS_SET))
    expect(await pressed()).toEqual([])
    await close(page)
  })

  test("the page a design opens on by itself has the canvas's edits, what it's tried with and the controls", async () => {
    const page = await openCanvas()
    const panel = page.locator('#panel')
    const tries = panel.getByRole('group', { name: 'Try the view with' })
    await tries.getByRole('button', { name: 'Nothing optional' }).click()
    await eventually(async () => expect((await shown(page))[4]).toBe('no date'))
    await page.locator('#viewport').focus()
    await Promise.all([page.waitForURL((url) => url.pathname !== '/'), page.keyboard.press('Enter')])
    const texts = () => page.frameLocator('#screen iframe').locator('h1, p, li').allTextContents()
    await eventually(async () => expect(await texts()).toEqual(withText({ 4: 'no date', 7: 'no owner', 8: 'Fill the can' })))
    await eventually(async () => expect(await tries.locator('[aria-pressed="true"]').allTextContents()).toEqual(['Nothing optional']))
    // What it shows less of is offered still
    await tries.getByRole('button', { name: 'One item' }).click()
    await eventually(async () => expect(await texts()).toEqual(AS_SET.slice(0, 9)))
    await panel.getByLabel('title', { exact: true }).fill('Water them')
    await eventually(async () => expect((await texts())[0]).toBe('Water them'))
    await panel.getByRole('button', { name: 'Leave due out' }).click()
    await eventually(async () => expect((await texts())[4]).toBe('no date'))
    await tries.getByRole('button', { name: 'One item' }).click()
    await eventually(async () => expect(await texts()).toEqual(AS_SET))
    await close(page)
  })

  test('a type saved changes the controls, on the canvas and on the page a design opens on, with nothing rendered again', async () => {
    const page = await openCanvas()
    const panel = page.locator('#panel')
    const types = PROJECT['src/step.ts']
    const saved = async (text: string, iframe: string, shows: number) => {
      const renders = () => page.locator(iframe).evaluate((element) => (element as HTMLIFrameElement).contentWindow!.__melzin.render)
      const before = await renders()
      await writeFile(join(root, 'src/step.ts'), text)
      await eventually(async () => expect(await panel.getByLabel('note', { exact: true }).count()).toBe(shows))
      expect(await renders()).toBe(before)
    }
    try {
      await panel.getByRole('button', { name: 'Fill the can', exact: true }).click()
      await saved(types.replace('done?: boolean', 'done?: boolean\n  note?: string'), `.frame[data-id="${mobile}"] iframe`, 1)
      await page.locator('#viewport').focus()
      await Promise.all([page.waitForURL((url) => url.pathname !== '/'), page.keyboard.press('Enter')])
      await panel.getByRole('button', { name: 'Fill the can', exact: true }).click()
      await panel.getByLabel('note', { exact: true }).waitFor()
      await saved(types, '#screen iframe', 0)
    } finally {
      await writeFile(join(root, 'src/step.ts'), types)
    }
    await close(page)
  })

  test('zoomed out, the frames of an edited story show their pages, and their pictures again once it is put back', async () => {
    const page = await openCanvas()
    const panel = page.locator('#panel')
    const pictured = () => page.locator('.frame.is-picture').evaluateAll((frames) => frames.map((frame) => (frame as HTMLElement).dataset.id!).sort())
    const headings = () => page.locator('.frame:not(.is-picture) iframe').evaluateAll((frames) => frames.map((frame) => (frame as HTMLIFrameElement).contentDocument?.querySelector('h1')?.textContent))
    const all = await page.locator('.frame').evaluateAll((frames) => frames.map((frame) => (frame as HTMLElement).dataset.id!).sort())
    const own = [mobile, desktop].sort()
    const others = all.filter((id) => !own.includes(id))
    await page.locator('#zoom').fill('20')
    await page.locator('#zoom').press('Enter')
    await eventually(async () => expect(await pictured()).toEqual(all))
    // The args show there too, as the page of the one selected says them
    await panel.getByLabel('title', { exact: true }).fill('Water them')
    await eventually(async () => expect([await pictured(), await headings()]).toEqual([others, ['Water them', 'Water them']]))
    await panel.getByRole('button', { name: 'Reset', exact: true }).click()
    await eventually(async () => expect(await pictured()).toEqual(all))
    await close(page)
  })
})

test.skipIf(BROWSER_PATH === undefined)('a view that takes nothing has none, which the panel says in its own place, not over the designs', async () => {
  const root = await makeProject({ 'melzin.config.js': "export default { views: 'src/*.svelte', sizes: { tablet: false, desktop: false } }\n", 'src/Sign.svelte': '<h1>Open</h1>\n' })
  const server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
  const browser = await launchBrowser()
  try {
    const page = await browser.newPage({ viewport: VIEWPORT })
    await page.goto(server.url)
    await page.waitForFunction(READY, 1)
    await select(page, 'src-sign--as-designed:mobile')
    const text = page.getByText('The story sets none.')
    await text.waitFor()
    const [said, args, panel] = await Promise.all([text, page.locator('#panel .args-head'), page.locator('#panel')].map(async (each) => (await each.boundingBox())!))
    expect([said!.x >= panel!.x, said!.x + said!.width <= panel!.x + panel!.width, said!.y >= args!.y + args!.height, said!.height < 40]).toEqual([true, true, true, true])
  } finally {
    await browser.close()
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})

describe.skipIf(BROWSER_PATH === undefined)("the controls of a union, of what's keyed by one of a few, and of a default", () => {
  let root: string
  let server: MelzinServer
  let browser: Browser
  let page: Page
  let designed: string
  let tipped: string
  let shift: string

  beforeAll(async () => {
    root = await makeProject(VISIT_PROJECT)
    server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    browser = await launchBrowser()
    const board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
    ;[designed, tipped, shift] = ['AsDesigned', 'Tipped', 'InTokyo'].map((story) => board.designs.find((design) => design.ref?.endsWith(`:${story}`))!.id) as [string, string, string]
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)
  beforeEach(async () => {
    page = await browser.newPage({ viewport: VIEWPORT, timezoneId: 'America/Sao_Paulo' })
    await page.goto(server.url)
    await page.waitForFunction(READY, 3)
    await select(page, designed)
    await panel().getByRole('radiogroup', { name: 'kind' }).waitFor()
  })
  afterEach(() => page?.close())

  const panel = () => page.locator('#panel')
  const button = (name: string) => panel().getByRole('button', { name, exact: true })
  const shows = (...texts: string[]) => eventually(async () => expect(await page.frameLocator(`.frame[data-id="${designed}"] iframe`).locator('h1, li, p').allTextContents()).toEqual(texts))
  const CARD = '{"kind":"card","last4":"1234"}'
  /** What has the keyboard: a button by what it says, a field by its type. */
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? (document.activeElement as HTMLInputElement | null)?.type ?? null)

  test('one made another kind has what that kind has, and what it had when it was that kind last', async () => {
    const kind = (name: string) => panel().getByRole('radiogroup', { name: 'kind' }).getByText(name, { exact: true }).click()
    await kind('cash')
    await shows('{"kind":"cash"}', 'mon', 'tue', 'true', '10')
    await panel().getByLabel('change', { exact: true }).fill('5')
    await shows('{"kind":"cash","change":5}', 'mon', 'tue', 'true', '10')
    await kind('card')
    await shows(CARD, 'mon', 'tue', 'true', '10')
    await kind('cash')
    await shows('{"kind":"cash","change":5}', 'mon', 'tue', 'true', '10')
  })

  test("a list grows until it has every one there can be, and a switch that isn't set is as the view takes it", async () => {
    const add = button('Add an item to days, like the last')
    await add.click()
    await shows(CARD, 'mon', 'tue', 'wed', 'true', '10')
    expect(await add.isDisabled()).toBe(true)
    // So a number past them has as many as there are
    const count = panel().getByLabel('How many items days has')
    await count.fill('9')
    await count.press('Enter')
    expect(await count.inputValue()).toBe('3')

    const reminds = panel().getByRole('switch', { name: 'reminds' })
    expect([await reminds.isChecked(), await panel().getByText('not set').first().isVisible()]).toEqual([true, true])
    await reminds.click()
    await shows(CARD, 'mon', 'tue', 'wed', 'false', '10')
    await button('Leave reminds out').click()
    await shows(CARD, 'mon', 'tue', 'wed', 'true', '10')
    expect(await reminds.isChecked()).toBe(true)
  })

  test('of an imported type, a switch named like a callback changes its prop, a date is in the story’s time zone, and an item points to one there is', async () => {
    await select(page, shift)
    await button('Add an item to staff, like the last').waitFor()
    const shows = (...texts: string[]) => eventually(async () => expect(await page.frameLocator(`.frame[data-id="${shift}"] iframe`).locator('h1, p, li').allTextContents()).toEqual(texts))
    await shows('Offline', '02/02/2026, 03:30:00', 'Ana', 'Bia')
    await panel().getByRole('switch', { name: 'online' }).click()
    await shows('Online', '02/02/2026, 03:30:00', 'Ana', 'Bia')

    const starts = panel().getByLabel('starts', { exact: true })
    expect(await starts.inputValue()).toBe('2026-02-02T03:30')
    await starts.fill('2026-03-04T09:00')
    await shows('Online', '04/03/2026, 09:00:00', 'Ana', 'Bia')
    await starts.blur()
    expect(await starts.inputValue()).toBe('2026-03-04T09:00')

    // The one who isn't there yet, and then there's no other
    const add = button('Add an item to staff, like the last')
    await add.click()
    await shows('Online', '04/03/2026, 09:00:00', 'Ana', 'Bia', 'Caio')
    expect(await add.isDisabled()).toBe(true)
  })

  test('what is in a list of lists is called by its place in each', async () => {
    const shifts = (json: string) => eventually(async () => expect(await page.frameLocator(`.frame[data-id="${designed}"] iframe`).locator('pre').textContent()).toBe(json))
    await button('Set shifts').click()
    await shifts('[]')
    await button('Add an item to shifts, like the last').click()
    await shifts('[[]]')
    await panel().getByRole('list', { name: 'shifts' }).getByRole('button', { expanded: false }).click()
    await button('Add an item to item 1 of shifts, like the last').click()
    await shifts('[["Item"]]')
    await panel().getByLabel('item 1 of item 1 of shifts', { exact: true }).fill('Ana')
    await shifts('[["Ana"]]')
    await button('Take the last item out of item 1 of shifts').click()
    await shifts('[[]]')
  })

  test('an edit keeps what the view changed since the panel showed it, and what nothing can start says that it is not set', async () => {
    expect(await button('Set drawnOn').isDisabled()).toBe(true)
    const last4 = panel().getByLabel('last4', { exact: true })
    await last4.focus()
    await page.locator(`.frame[data-id="${designed}"] iframe`).evaluate((iframe) => ((iframe as HTMLIFrameElement).contentWindow as unknown as { sign(name: string): void }).sign('Ana'))
    await last4.fill('9876')
    await shows('{"kind":"card","last4":"9876","name":"Ana"}', 'mon', 'tue', 'true', '10')
    await eventually(async () => expect(await panel().getByLabel('name', { exact: true }).inputValue()).toBe('Ana'))
  })

  test('an edit to what it was edited to before is made again, once the view has changed it, on the page a design opens on too', async () => {
    const tip = panel().getByLabel('tip', { exact: true })
    const editTwice = async (iframe: string) => {
      const own = page.frameLocator(iframe).locator('button')
      const says = (text: string) => eventually(async () => expect([await own.textContent(), await tip.inputValue()]).toEqual([text, text]))
      await says('12')
      await tip.fill('20')
      await says('20')
      await own.click()
      await says('5')
      await tip.fill('20')
      await says('20')
    }
    await select(page, tipped)
    // In use, its page takes the click
    await button('Use').click()
    await editTwice(`.frame[data-id="${tipped}"] iframe`)
    await button('Reset').click()
    await page.locator('#viewport').focus()
    await Promise.all([page.waitForURL((url) => url.pathname !== '/'), page.keyboard.press('Enter')])
    await tip.waitFor()
    await editTwice('#screen iframe')
  })

  test('the wheel over a number scrolls the panel, and leaves the number as it is', async () => {
    const tip = panel().getByLabel('tip', { exact: true })
    await tip.fill('20')
    await shows(CARD, 'mon', 'tue', 'true', '20')
    const box = (await tip.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.wheel(0, 100)
    await page.waitForTimeout(200)
    expect(await tip.inputValue()).toBe('20')
    await shows(CARD, 'mon', 'tue', 'true', '20')
  })

  test('a key that presses a button which goes, or can’t be pressed again, leaves the keyboard next to it; an item moved keeps it', async () => {
    await select(page, tipped)
    await button('Leave tip out').waitFor()
    await button('Leave tip out').focus()
    await page.keyboard.press('Enter')
    await eventually(async () => expect(await focused()).toBe('number'))
    // The next Enter isn't the canvas's, which would open the design
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
    expect(new URL(page.url()).pathname).toBe('/')

    const add = button('Add an item to days, like the last')
    await add.focus()
    await page.keyboard.press('Enter')
    await eventually(async () => expect(await add.isDisabled()).toBe(true))
    expect(await focused()).toBe('Take the last item out of days')

    // To the last place, a press each, and back from there
    await button('Move item 1 of days down').focus()
    await page.keyboard.press('Enter')
    await eventually(async () => expect(await focused()).toBe('Move item 2 of days down'))
    await page.keyboard.press('Enter')
    await eventually(async () => expect(await focused()).toBe('Move item 3 of days up'))
    const days = () => page.frameLocator(`.frame[data-id="${tipped}"] iframe`).locator('li').allTextContents()
    await eventually(async () => expect(await days()).toEqual(['tue', 'wed', 'mon']))

    // The last one goes: to the one that's the last now
    await button('Take item 3 out of days').focus()
    await page.keyboard.press('Enter')
    await eventually(async () => expect(await days()).toEqual(['tue', 'wed']))
    const item = () => page.evaluate(() => [...document.querySelectorAll('#panel .entry')].findIndex((entry) => entry.contains(document.activeElement)))
    await eventually(async () => expect(await item()).toBe(1))
  })
})

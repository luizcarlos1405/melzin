// What a story opens in play, written as an app writes it (the layout fixture's Open stories): a
// popover anchored below its trigger, with a fallback above it, high in the page or low in a tall one,
// on a card or shown only by its colors; a list below a field near the bottom of the page, in the top layer, placed absolutely, or placed by
// a script of its own; a modal dialog, and a sheet at the window's bottom; what a component library
// fixes to the window: a menu, a dialog in the window's middle, a sheet at its right edge; menus whose
// long word doesn't fit. Its page builds itself in a window exactly as tall as its size, so what play
// opens goes where it would in the app, and its frame then fits it whole, the same in check, shot and
// inspect, and on the canvas, live and in its picture. So do stories that read the window's height, and
// what slides into place as it opens is measured where it lands. On the canvas, a frame once fitted
// grows with its content, a story builds itself so again when it's saved or loaded again, and one done
// while its frame isn't drawn is fitted once it is. A page that's no story is measured as it is, with
// what's open over it.
//
// Only what's shown open makes a frame taller than before: a story that opens nothing (a closed drawer
// or snackbar, an empty live region, a box that moves by itself, one that flies into place) is as tall
// as it was before stories built themselves at their size's height, in every view, and what's fixed to
// the window ends where the window does. A menu a script places again a frame after its window changes, and a page that changes
// itself once fitted, are fitted the same in every view.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { designKey } from '../src/canvas/core/pictures.ts'
import type { Board, Design, Rect } from '../src/canvas/core/types.ts'
import { BOARD_PATH, PICTURES_PATH } from '../src/canvas/paths.ts'
import type { CheckReport } from '../src/commands/check-report.ts'
import { INSPECT_PATH } from '../src/routes/paths.ts'
import type { MelzinServer } from '../src/server.ts'
import { startServer } from '../src/server.ts'
import { BROWSER_PATH, FIXTURES, HOOK_TIMEOUT, TEST_TIMEOUT, chromium, eventually, keepHeight, launchBrowser, makeProject, runCli, serve } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const LAYOUT = join(FIXTURES, 'layout')
const story = (name: string) => `src/Open.stories.ts:${name}`

/** Each story's frame, as tall as what it shows: at mobile, and the dialog's at desktop too. */
const FRAMES: [story: string, size: string, frame: string][] = [
  // The picker, below its swatch: 100 to 140
  ['Picker', 'mobile', '390 × 140'],
  // The same with no card, shown only by its colors, though none has any blue in it
  ['BarePicker', 'mobile', '390 × 140'],
  // The list, below its field: 204 to 340, and its margin
  ['PopoverList', 'mobile', '390 × 344'],
  ['FloatingList', 'mobile', '390 × 344'],
  // A modal dialog is centered in the window: the frame keeps the window it opened in
  ['Dialog', 'mobile', '390 × 844'],
  ['Dialog', 'desktop', '1280 × 800'],
  // A sheet at the window's bottom would move up with a shorter window: the frame keeps the one it opened in too
  ['Sheet', 'mobile', '390 × 844'],
  // The menu, below its button: 52 to 124, and its margin
  ['CutMenu', 'mobile', '390 × 128'],
  // A list a script places again as the window changes would flip above its field in a window that
  // ends below it: the frame keeps the one it opened in
  ['ScriptedList', 'mobile', '390 × 844'],
  // A menu a script places once, fixed below its button: 52 to 188
  ['FixedMenu', 'mobile', '390 × 188'],
  // A dialog fixed in the window's middle, and a sheet as tall as the window: the window they opened in
  ['FixedDialog', 'mobile', '390 × 844'],
  ['FixedDialog', 'desktop', '1280 × 800'],
  ['SideSheet', 'mobile', '390 × 844'],
  // The picker, above its swatch low in the page: the page's height
  ['LowPicker', 'mobile', '390 × 1400'],
  // A header that reads the window's height whenever it changes: 80 px in a short window, as before
  // stories built themselves at their size's height
  ['WindowHeader', 'mobile', '390 × 112'],
  ['WindowHeader', 'desktop', '1280 × 112'],
  // A box as tall as half the window it's made in, which is the size's
  ['MountHeight', 'mobile', '390 × 454'],
  ['MountHeight', 'desktop', '1280 × 432'],
]

/** Where what each story opens is, at mobile: below its trigger, centered in the window, at its bottom, or at its right edge. */
const OPENED: [story: string, selector: string, box: { x: number; y: number; width: number; height: number }][] = [
  ['Picker', '.picker', { x: 24, y: 100, width: 168, height: 40 }],
  ['PopoverList', '.options', { x: 16, y: 204, width: 358, height: 136 }],
  ['FloatingList', '.options', { x: 16, y: 204, width: 358, height: 136 }],
  ['Dialog', '.confirm', { x: 55, y: 322, width: 280, height: 200 }],
  ['Sheet', '.sheet', { x: 16, y: 668, width: 358, height: 160 }],
  ['ScriptedList', '.scripted', { x: 16, y: 204, width: 358, height: 136 }],
  ['FixedMenu', '.fixed-menu', { x: 16, y: 52, width: 160, height: 136 }],
  ['FixedDialog', '.fixed-dialog', { x: 55, y: 322, width: 280, height: 200 }],
  ['SideSheet', '.side-sheet', { x: 90, y: 0, width: 300, height: 844 }],
  ['LowPicker', '.picker', { x: 24, y: 736, width: 168, height: 40 }],
]

/** Where a story opens what it opens, at mobile. */
const openedBy = (name: string) => OPENED.find(([story]) => story === name)![2]

describe.skipIf(BROWSER_PATH === undefined)('in check, shot and inspect', () => {
  let server: MelzinServer
  let port: string
  /** Where shot puts its pictures: a folder of the test's own. */
  let folder: string
  const run = (command: string, ...argv: string[]) => runCli([command, ...argv, '--port', port], { cwd: LAYOUT })

  beforeAll(async () => {
    server = await serve('layout', { browser: chromium() })
    port = new URL(server.url).port
    folder = await mkdtemp(join(tmpdir(), 'melzin-open-test-'))
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (folder !== undefined) await rm(folder, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('a frame is as tall as what play opens, in the top layer or placed absolutely', async () => {
    for (const [name, size, frame] of FRAMES) {
      const { code, out } = await run('inspect', story(name), 'body', '--depth', '0', '--size', size)
      expect([name, size, code, out.split('\n')[0]]).toEqual([name, size, 0, `${story(name)} at ${size} · light (${frame}): body`])
    }
  })

  test('what play opens is where the app puts it: below its trigger, centered in the window, or at its bottom', async () => {
    for (const [name, selector, box] of OPENED) {
      const { code, out } = await run('inspect', story(name), selector, '--depth', '0', '--json')
      expect([name, code]).toEqual([name, 0])
      const { rows } = JSON.parse(out) as { rows: { x: number; y: number; width: number; height: number }[] }
      expect([name, { x: rows[0]?.x, y: rows[0]?.y, width: rows[0]?.width, height: rows[0]?.height }]).toEqual([name, box])
    }
  })

  test("shot takes what's open whole", async () => {
    const { code, out } = await run('shot', story('PopoverList'), '-o', join(folder, 'list.png'))
    expect(code).toBe(0)
    expect(out).toEndWith('(390 × 344)')
  })

  test('a list a script places is shot the same each time: below its field, in the window it opened in', async () => {
    for (const shot of [1, 2, 3]) {
      const { code, out } = await run('shot', story('ScriptedList'), '-o', join(folder, `scripted-${shot}.png`))
      expect([shot, code, out.slice(out.lastIndexOf('('))]).toEqual([shot, 0, '(390 × 844)'])
    }
  })

  test("the layout check covers what's open in the top layer: a menu that cuts its long word off, or that it spills out of", async () => {
    const { code, out, err } = await run('check', 'src/Open.stories.ts', '--json')
    expect(err).toBe('')
    const report = JSON.parse(out) as CheckReport
    const found = Object.fromEntries(report.stories.map((each) => [each.story.replace('src/Open.stories.ts:', ''), each.problems]))
    expect(found).toMatchObject({
      Picker: [],
      BarePicker: [],
      PopoverList: [],
      FloatingList: [],
      Dialog: [],
      Sheet: [],
      CutMenu: [{ level: 'layout', kind: 'cut', selector: '#sort', text: 'Supercalifragilisticexpialidocious' }],
      SpillingMenu: [{ level: 'layout', kind: 'spill', selector: 'li:nth-child(2)', text: 'Supercalifragilisticexpialidocious' }],
      ScriptedList: [],
      FixedMenu: [],
      FixedDialog: [],
      SideSheet: [],
      WindowHeader: [],
      MountHeight: [],
      LowPicker: [],
    })
    expect(code).toBe(1)
  })
})

describe.skipIf(BROWSER_PATH === undefined)('on the canvas', () => {
  let browser: Browser
  beforeAll(async () => {
    browser = await launchBrowser()
  }, HOOK_TIMEOUT)
  afterAll(() => browser?.close(), HOOK_TIMEOUT)

  /** The designs of the Open stories, by story and size, in the light theme. */
  async function openDesigns(server: MelzinServer): Promise<Map<string, Design>> {
    const board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
    const designs = new Map<string, Design>()
    for (const design of board.designs) {
      const found = /^src-open--([a-z-]+):(mobile|desktop):light$/.exec(design.id)
      if (found !== null) designs.set(`${found[1]}:${found[2]}`, design)
    }
    return designs
  }

  /** The height of a design's frame, as the stage placed it. */
  const frameHeight = (page: Page, id: string) => page.evaluate((id) => Number.parseFloat(document.querySelector<HTMLElement>(`.frame[data-id="${id}"]`)!.style.height), id)

  /**
   * Opens each design on a link to it, fitted, and waits for its page to have built itself and its
   * frame to be `height` tall: its window is too, and what it opened is at `box`, and it stays so
   * once its content changes.
   */
  async function liveDesigns(page: Page, server: MelzinServer, expected: (readonly [key: string, selector: string, box: Rect, height: number])[]): Promise<void> {
    const designs = await openDesigns(server)
    for (const [key, selector, box, height] of expected) {
      const design = designs.get(key)!
      await page.goto(`${server.url}#${design.id}`)
      const iframe = page.locator(`iframe[title="${design.name}"]`)
      await page.frameLocator(`iframe[title="${design.name}"]`).locator('html[data-melzin-status="ready"]').waitFor({ state: 'attached' })
      // The frame and its window both: a frame its picture made that tall is so before its page is
      // fitted, while the page is still in the window it builds itself in
      await eventually(async () => {
        const tall = await frameHeight(page, design.id)
        const window = await iframe.evaluate((frame) => (frame as HTMLIFrameElement).contentWindow!.innerHeight)
        expect([key, tall, window]).toEqual([key, height, height])
      }, 30_000)
      const opened = await iframe.evaluate((frame, selector) => {
        const rect = (frame as HTMLIFrameElement).contentDocument!.querySelector(selector)!.getBoundingClientRect()
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
      }, selector)
      expect([key, opened]).toEqual([key, box])
      // It stays so, measured again as its content changes: the frame doesn't grow or shrink again
      await iframe.evaluate((frame) => {
        const doc = (frame as HTMLIFrameElement).contentDocument!
        doc.body.append(doc.createElement('span'))
      })
      await page.waitForTimeout(300)
      expect([key, await frameHeight(page, design.id)]).toEqual([key, height])
    }
  }

  test("live: the page builds itself at its size's height, then its frame fits what's open", async () => {
    const server = await serve('layout')
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
    try {
      await liveDesigns(page, server, [
        ['picker:mobile', '.picker', openedBy('Picker'), 140],
        ['floating-list:mobile', '.options', openedBy('FloatingList'), 344],
        ['dialog:mobile', '.confirm', openedBy('Dialog'), 844],
        ['sheet:mobile', '.sheet', openedBy('Sheet'), 844],
        ['low-picker:mobile', '.picker', openedBy('LowPicker'), 1400],
      ])
    } finally {
      await page.close()
      await server.close()
    }
  }, 60_000)

  test("live: what a component library fixes to the window, or a script places, fits the same; and a page that reads the window's height", async () => {
    const server = await serve('layout')
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
    try {
      await liveDesigns(page, server, [
        ['scripted-list:mobile', '.scripted', openedBy('ScriptedList'), 844],
        ['fixed-menu:mobile', '.fixed-menu', openedBy('FixedMenu'), 188],
        ['fixed-dialog:mobile', '.fixed-dialog', openedBy('FixedDialog'), 844],
        ['side-sheet:mobile', '.side-sheet', openedBy('SideSheet'), 844],
        ['window-header:mobile', '.banner', { x: 16, y: 16, width: 358, height: 80 }, 112],
        ['mount-height:mobile', '.half', { x: 16, y: 16, width: 358, height: 422 }, 454],
      ])
    } finally {
      await page.close()
      await server.close()
    }
  }, 60_000)

  /**
   * A project whose first story's play waits for the test to let it go (letGo), then opens a menu at
   * 100 to 140 px; and the server that shows it. `more` adds stories after it.
   */
  async function heldProject(more = ''): Promise<{ root: string; server: MelzinServer }> {
    const held =
      'export const Held = { play: async ({ canvasElement }) => {\n' +
      '  const doc = canvasElement.ownerDocument\n' +
      '  while (doc.documentElement.dataset.go === undefined) await new Promise((resolve) => setTimeout(resolve, 20))\n' +
      `  doc.body.insertAdjacentHTML('beforeend', '<div id="menu" popover="manual" style="inset: 100px auto auto 0; margin: 0; padding: 0; border: 0; width: 100px; height: 40px">Menu</div>')\n` +
      "  doc.getElementById('menu').showPopover()\n} }\n"
    const root = await makeProject({
      'melzin.config.js': 'export default { sizes: { tablet: false, desktop: false }, themes: false }\n',
      'src/Note.svelte': '<script>let { text } = $props()</script>\n<p>{text}</p>\n',
      'src/Note.stories.js': `import Note from './Note.svelte'\nexport default { component: Note, args: { text: 'Hi' } }\n${held}${more}`,
    })
    const server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    return { root, server }
  }

  /** Lets the held story's play go on, in its frame's page. */
  const letGo = (page: Page, name: string) =>
    page.locator(`iframe[title="${name}"]`).evaluate((frame) => {
      ;(frame as HTMLIFrameElement).contentDocument!.documentElement.dataset.go = ''
    })

  test('live: while its story builds itself, the page is cut to its frame', async () => {
    const { root, server } = await heldProject()
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
    try {
      const board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
      const design = board.designs[0]!
      await page.goto(`${server.url}#${design.id}`)
      const iframe = page.locator(`iframe[title="${design.name}"]`)
      // Its play waits for the test: until then, the page builds itself in a window as tall as its size
      await page.frameLocator(`iframe[title="${design.name}"]`).locator('html[data-melzin-status="playing"]').waitFor({ state: 'attached' })
      expect(await iframe.evaluate((frame) => (frame as HTMLIFrameElement).style.height)).toBe('844px')
      expect(await frameHeight(page, design.id)).toBe(100)
      // How much of the page shows on the canvas, and how tall it is, both as zoomed
      const [shown, tall] = await iframe.evaluate(
        (frame) =>
          new Promise<number[]>((resolve) => {
            const watch = new IntersectionObserver(([entry]) => {
              watch.disconnect()
              resolve([entry!.intersectionRect.height, entry!.boundingClientRect.height])
            })
            watch.observe(frame)
          }),
      )
      const zoom = tall! / 844
      expect(Math.round(shown! / zoom)).toBe(100)
      // Let go, it opens its menu, and its frame fits it
      await letGo(page, design.name)
      await page.waitForFunction(([id, height]) => Number.parseFloat(document.querySelector<HTMLElement>(`.frame[data-id="${id}"]`)!.style.height) === height, [design.id, 140] as const)
    } finally {
      await page.close()
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  }, 60_000)

  test('live: a story opens as tall as it was last time, builds itself in its window all the same, then its frame fits it, shorter too', async () => {
    const { root, server } = await heldProject()
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
    try {
      const board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
      const design = board.designs[0]!
      await keepHeight(server, design, 500)
      await page.goto(`${server.url}#${design.id}`)
      await page.frameLocator(`iframe[title="${design.name}"]`).locator('html[data-melzin-status="playing"]').waitFor({ state: 'attached' })
      expect(await page.locator(`iframe[title="${design.name}"]`).evaluate((frame) => (frame as HTMLIFrameElement).style.height)).toBe('844px')
      expect(await frameHeight(page, design.id)).toBe(500)
      await letGo(page, design.name)
      await page.waitForFunction(([id, height]) => Number.parseFloat(document.querySelector<HTMLElement>(`.frame[data-id="${id}"]`)!.style.height) === height, [design.id, 140] as const)
    } finally {
      await page.close()
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  }, 60_000)

  test("live: once fitted, a frame grows with its page's content, and its window with it", async () => {
    const { root, server } = await heldProject()
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
    try {
      const board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
      const design = board.designs[0]!
      await page.goto(`${server.url}#${design.id}`)
      await page.frameLocator(`iframe[title="${design.name}"]`).locator('html[data-melzin-status="playing"]').waitFor({ state: 'attached' })
      await letGo(page, design.name)
      await page.waitForFunction(([id, height]) => Number.parseFloat(document.querySelector<HTMLElement>(`.frame[data-id="${id}"]`)!.style.height) === height, [design.id, 140] as const)
      // A box 400 px tall comes below its content: its window grows with its frame, so the box shows whole
      await page.locator(`iframe[title="${design.name}"]`).evaluate((frame) => {
        ;(frame as HTMLIFrameElement).contentDocument!.body.insertAdjacentHTML('beforeend', '<div style="height: 400px"></div>')
      })
      await page.waitForFunction((id) => {
        const frame = document.querySelector<HTMLElement>(`.frame[data-id="${id}"]`)!
        const tall = Number.parseFloat(frame.style.height)
        return tall > 400 && frame.querySelector('iframe')?.contentWindow?.innerHeight === tall
      }, design.id)
    } finally {
      await page.close()
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  }, 60_000)

  test("live: a story rendered again after a save, or loaded again, builds itself at its size's height again, then fits again", async () => {
    const stories = (text: string) =>
      `import Note from './Note.svelte'\nexport default { component: Note, args: { text: '${text}' } }\n` +
      'export const Measured = { play: async ({ args, canvasElement }) => { canvasElement.ownerDocument.documentElement.dataset.built = `${args.text} in ${innerHeight}` } }\n'
    const root = await makeProject({
      'melzin.config.js': 'export default { sizes: { tablet: false, desktop: false }, themes: false }\n',
      'src/Note.svelte': '<script>let { text } = $props()</script>\n<p>{text}</p>\n',
      'src/Note.stories.js': stories('First'),
    })
    const server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
    try {
      const board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
      const design = board.designs[0]!
      await page.goto(`${server.url}#${design.id}`)
      const built = () => page.frameLocator(`iframe[title="${design.name}"]`).locator('html').getAttribute('data-built')
      /** Until the frame is fitted to its page, and its window with it. */
      const fitted = () =>
        page.waitForFunction((id) => {
          const frame = document.querySelector<HTMLElement>(`.frame[data-id="${id}"]`)
          return frame?.style.height === '100px' && frame.querySelector('iframe')?.contentWindow?.innerHeight === 100
        }, design.id)
      await eventually(async () => expect(await built()).toBe('First in 844'))
      await fitted()
      await writeFile(join(root, 'src', 'Note.stories.js'), stories('Second'))
      await eventually(async () => expect(await built()).toBe('Second in 844'))
      await fitted()
      // Loaded again, it builds itself at its size's height again too
      await page.locator(`iframe[title="${design.name}"]`).evaluate((frame) => {
        const view = (frame as HTMLIFrameElement).contentWindow!
        view.document.documentElement.removeAttribute('data-built')
        view.location.reload()
      })
      await eventually(async () => expect(await built()).toBe('Second in 844'))
      await fitted()
    } finally {
      await page.close()
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  }, 60_000)

  test("live: a story done while its frame is away is fitted once it's drawn again", async () => {
    // A row of stories after the held one, the first far from the last
    const { root, server } = await heldProject(Array.from({ length: 11 }, (_, index) => `export const Note${index} = {}\n`).join(''))
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
    try {
      const board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
      const first = board.designs[0]!
      const last = board.designs.at(-1)!
      const iframe = page.locator(`iframe[title="${first.name}"]`)
      await page.goto(`${server.url}#${first.id}`)
      await page.frameLocator(`iframe[title="${first.name}"]`).locator('html[data-melzin-status="playing"]').waitFor({ state: 'attached' })
      // At the last story, the first's frame is away, and its page isn't drawn: let go, it's done there
      await page.goto(`${server.url}#${last.id}`)
      await page.waitForFunction((id) => document.querySelector(`.frame[data-id="${id}"]`)?.classList.contains('is-away'), first.id)
      await letGo(page, first.name)
      await page.frameLocator(`iframe[title="${first.name}"]`).locator('html[data-melzin-status="ready"]').waitFor({ state: 'attached' })
      // Its window doesn't follow its frame while it isn't drawn: it stays as it built itself
      await page.waitForTimeout(300)
      expect(await iframe.evaluate((frame) => (frame as HTMLIFrameElement).contentWindow!.innerHeight)).toBe(844)
      // Drawn again, it's fitted to its menu, and its window with it
      const fitted = () =>
        page.waitForFunction((id) => {
          const frame = document.querySelector<HTMLElement>(`.frame[data-id="${id}"]`)
          return frame?.style.height === '140px' && frame.querySelector('iframe')?.contentWindow?.innerHeight === 140
        }, first.id)
      await page.goto(`${server.url}#${first.id}`)
      await fitted()
      // Away again, its page loads again, and builds itself in the window its size asks: its frame stays as tall as
      // it was, though that window isn't laid out yet as the page loads, and says the height of the one before
      await page.goto(`${server.url}#${last.id}`)
      await page.waitForFunction((id) => document.querySelector(`.frame[data-id="${id}"]`)?.classList.contains('is-away'), first.id)
      await iframe.evaluate((frame) => (frame as HTMLIFrameElement).contentWindow!.location.reload())
      const playing = page.frameLocator(`iframe[title="${first.name}"]`).locator('html[data-melzin-status="playing"]')
      await playing.waitFor({ state: 'attached' })
      await letGo(page, first.name)
      await playing.waitFor({ state: 'detached' })
      expect(await frameHeight(page, first.id)).toBe(140)
      await page.goto(`${server.url}#${first.id}`)
      await fitted()
    } finally {
      await page.close()
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  }, 60_000)

  test('in its picture: as tall as what play opened, with the picker below its swatch', async () => {
    const server = await serve('layout', { browser: { path: BROWSER_PATH!, name: 'Chromium', engine: 'chromium' } })
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
    try {
      const designs = await openDesigns(server)
      // Zoomed out on all of them: each shows its picture, made out of sight
      await page.goto(server.url)
      const keys = [
        'picker:mobile',
        'popover-list:mobile',
        'floating-list:mobile',
        'dialog:mobile',
        'dialog:desktop',
        'sheet:mobile',
        'cut-menu:mobile',
        'scripted-list:mobile',
        'fixed-menu:mobile',
        'fixed-dialog:mobile',
        'side-sheet:mobile',
        'low-picker:mobile',
        'window-header:mobile',
        'mount-height:mobile',
      ]
      const pictures = await eventually(async () => {
        const listed = (await (await fetch(new URL(`${PICTURES_PATH}?scheme=light&scale=0.25&scrollbars=overlay`, server.url))).json()) as {
          pictures: Record<string, { url: string; height: number }>
        }
        const made = new Map(keys.map((key) => [key, listed.pictures[designKey(designs.get(key)!)]]))
        if ([...made.values()].includes(undefined)) throw new Error(`pictures still to make: ${keys.filter((key) => made.get(key) === undefined).join(', ')}`)
        return made as Map<string, { url: string; height: number }>
      }, 90_000)
      const pictureOf = (key: string) => pictures.get(key)
      expect(Object.fromEntries(keys.map((key) => [key, pictureOf(key)?.height]))).toEqual({
        'picker:mobile': 140,
        'popover-list:mobile': 344,
        'floating-list:mobile': 344,
        'dialog:mobile': 844,
        'dialog:desktop': 800,
        'sheet:mobile': 844,
        'cut-menu:mobile': 128,
        'scripted-list:mobile': 844,
        'fixed-menu:mobile': 188,
        'fixed-dialog:mobile': 844,
        'side-sheet:mobile': 844,
        'low-picker:mobile': 1400,
        'window-header:mobile': 112,
        'mount-height:mobile': 454,
      })
      /** A pixel of a picture, at a quarter of the page's px. */
      const pixel = (url: string, x: number, y: number) =>
        page.evaluate(
          async ([url, x, y]) => {
            const bitmap = await createImageBitmap(await (await fetch(url)).blob())
            const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
            const context = canvas.getContext('2d')!
            context.drawImage(bitmap, 0, 0)
            return [...context.getImageData(x, y, 1, 1).data]
          },
          [url, x, y] as const,
        )
      // The picker's first color, red, at 32,108 to 56,132
      const red = await pixel(pictureOf('picker:mobile')!.url, 11, 30)
      expect(red[0]).toBeGreaterThan(140)
      expect(red[1]).toBeLessThan(80)
      // Low in the page, above its swatch, at 32,744 to 56,768, as in shot and on the canvas live
      const above = await pixel(pictureOf('low-picker:mobile')!.url, 11, 189)
      expect(above[0]).toBeGreaterThan(140)
      expect(above[1]).toBeLessThan(80)
      // Its picture kept, the frame is as tall as the page before its page loads, and the page still
      // builds itself in a window as tall as its size: the picker opens above its swatch again
      await liveDesigns(page, server, [['low-picker:mobile', '.picker', openedBy('LowPicker'), 1400]])
    } finally {
      await page.close()
      await server.close()
    }
  }, 120_000)

  test('what slides into place as it opens is measured where it lands: live, in its picture and in inspect', async () => {
    // A menu at 100 to 140 that slides 300 px down as it opens, for 0.6 s: it lands at 400 to 440
    const sliding =
      'export const Sliding = { play: async ({ canvasElement }) => {\n' +
      '  const doc = canvasElement.ownerDocument\n' +
      "  doc.head.insertAdjacentHTML('beforeend', '<style>#menu { inset: 100px auto auto 0; margin: 0; padding: 0; border: 0; width: 100px; height: 40px; translate: 0 300px; transition: translate 0.6s linear } @starting-style { #menu:popover-open { translate: 0 0 } }</style>')\n" +
      `  doc.body.insertAdjacentHTML('beforeend', '<div id="menu" popover="manual">Menu</div>')\n` +
      "  doc.getElementById('menu').showPopover()\n} }\n"
    const root = await makeProject({
      'melzin.config.js': 'export default { sizes: { tablet: false, desktop: false }, themes: false }\n',
      'src/Note.svelte': '<script>let { text } = $props()</script>\n<p>{text}</p>\n',
      'src/Note.stories.js': `import Note from './Note.svelte'\nexport default { component: Note, args: { text: 'Hi' } }\n${sliding}`,
    })
    const server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: { path: BROWSER_PATH!, name: 'Chromium', engine: 'chromium' } })
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
    try {
      const board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
      const design = board.designs[0]!
      await page.goto(`${server.url}#${design.id}`)
      await page.waitForFunction((id) => {
        const frame = document.querySelector<HTMLElement>(`.frame[data-id="${id}"]`)
        return frame?.style.height === '440px' && frame.querySelector('iframe')?.contentWindow?.innerHeight === 440
      }, design.id)
      const picture = await eventually(async () => {
        const listed = (await (await fetch(new URL(`${PICTURES_PATH}?scheme=light&scale=0.25&scrollbars=overlay`, server.url))).json()) as {
          pictures: Record<string, { height: number }>
        }
        const made = listed.pictures[designKey(design)]
        if (made === undefined) throw new Error('its picture is still to make')
        return made
      }, 60_000)
      expect(picture.height).toBe(440)
      const { code, out } = await runCli(['inspect', 'src/Note.stories.js:Sliding', 'body', '--depth', '0', '--port', new URL(server.url).port], { cwd: root })
      expect([code, out.split('\n')[0]]).toEqual([0, 'src/Note.stories.js:Sliding at mobile (390 × 440): body'])
    } finally {
      await page.close()
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  }, 90_000)

  /**
   * Serves a project, with a browser to make its pictures, and gives each of its designs' heights: live
   * on the canvas once fitted and its page has answered, the same twice in a row, then again `hold` ms
   * later (the same, or the test fails), in its picture and in inspect; and, as `before`, how tall it
   * was before stories built themselves at their size's height: its page built in a window as tall as
   * its frame starts, and measured once, once what moves into place has landed.
   */
  async function heightsOf(files: Record<string, string>, hold: Record<string, number> = {}): Promise<Record<string, Record<'before' | 'live' | 'picture' | 'inspect', number>>> {
    const root = await makeProject(files)
    const server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: { path: BROWSER_PATH!, name: 'Chromium', engine: 'chromium' } })
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
    try {
      const board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
      const heights: Record<string, Record<'before' | 'live' | 'picture' | 'inspect', number>> = {}
      for (const design of board.designs) {
        const before = await browser.newPage({ viewport: { width: design.width, height: design.height ?? design.startHeight ?? 100 } })
        try {
          await before.goto(new URL(design.url, server.url).href)
          await before.waitForFunction(() => ['ready', 'error', null].includes(document.documentElement.getAttribute('data-melzin-status')))
          await before.waitForTimeout(300)
          await before.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== 'running' || !Number.isFinite(animation.effect?.getComputedTiming().endTime)))
          heights[design.id] = { before: await before.evaluate(() => Math.ceil(Math.max(document.documentElement.scrollHeight, document.body.scrollHeight))), live: 0, picture: 0, inspect: 0 }
        } finally {
          await before.close()
        }
      }
      // Their pictures, made out of sight while the canvas shows them all
      await page.goto(server.url)
      const pictures = await eventually(async () => {
        const listed = (await (await fetch(new URL(`${PICTURES_PATH}?scheme=light&scale=0.25&scrollbars=overlay`, server.url))).json()) as {
          pictures: Record<string, { height: number }>
        }
        const missing = board.designs.filter((design) => listed.pictures[designKey(design)] === undefined)
        if (missing.length > 0) throw new Error(`pictures still to make: ${missing.map((design) => design.id).join(', ')}`)
        return listed.pictures
      }, 90_000)
      for (const design of board.designs) {
        heights[design.id]!.picture = pictures[designKey(design)]!.height
        const inspected = (await (
          await fetch(new URL(INSPECT_PATH, server.url), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ design: design.id, selector: 'body', depth: 0 }) })
        ).json()) as { height: number }
        heights[design.id]!.inspect = inspected.height
        // Live, on a link to it: fitted once its window is as tall as its frame, the same twice in a
        // row, and staying so
        await page.goto(`${server.url}#${design.id}`)
        const html = page.frameLocator(`.frame[data-id="${design.id}"] iframe`).locator('html')
        await page.frameLocator(`.frame[data-id="${design.id}"] iframe`).locator('html[data-melzin-status="ready"]').waitFor({ state: 'attached' })
        const measured = () =>
          page.evaluate((id) => {
            const frame = document.querySelector<HTMLElement>(`.frame[data-id="${id}"]`)!
            return [Number.parseFloat(frame.style.height), frame.querySelector('iframe')?.contentWindow?.innerHeight ?? 0] as const
          }, design.id)
        // Until its page has answered its window: two frames drawn, then a moment with nothing left to
        // do. A page that changes itself once its window does, as a list that loads more once its end
        // shows, can take longer than that to under load, and is fitted again once it has.
        const answered = () =>
          html.evaluate(
            () =>
              new Promise<void>((resolve) => {
                setTimeout(resolve, 2000)
                requestAnimationFrame(() => requestAnimationFrame(() => requestIdleCallback(() => resolve(), { timeout: 1000 })))
              }),
          )
        let last: number | null = null
        const live = await eventually(async () => {
          await answered()
          await page.waitForTimeout(300)
          const [tall, window] = await measured()
          if (tall !== window) throw new Error(`${design.id}: its frame is ${tall} px tall, its window ${window}`)
          if (tall !== last) {
            last = tall
            throw new Error(`${design.id}: its frame is ${tall} px tall, until it's so twice in a row`)
          }
          return tall
        })
        await page.waitForTimeout(hold[design.id] ?? 300)
        expect([design.id, ...(await measured())]).toEqual([design.id, live, live])
        heights[design.id]!.live = live
      }
      return heights
    } finally {
      await page.close()
      await server.close()
      await rm(root, { recursive: true, force: true })
    }
  }

  test("a page is measured as it is: what's open over it, fixed to the window, is cut where the window ends, and a closed snackbar doesn't count, however often the page changes: live, in its picture and in inspect", async () => {
    const heights = await heightsOf(
      {
        'melzin.config.js': "export default { views: ['pages/*.html'], sizes: { tablet: false, desktop: false }, themes: false }\n",
        // A menu open from 800 to 1000, past the window of 844 the page loads in
        'pages/menu.html':
          '<!doctype html>\n<html><head><style>body { margin: 0 } #menu { inset: 800px auto auto 0; margin: 0; padding: 0; border: 0; width: 100px; height: 200px }</style></head>\n' +
          "<body><p>A page</p><div id=\"menu\" popover=\"manual\">Menu</div><script>document.getElementById('menu').showPopover()</script></body></html>\n",
        // A snackbar waiting below the window, under a clock that changes four times a second
        'pages/snack.html':
          '<!doctype html>\n<html><head><style>body { margin: 0 } .snack { position: fixed; left: 16px; right: 16px; bottom: 16px; padding: 16px; background: #333; color: white; transform: translateY(200%) }</style></head>\n' +
          '<body><p id="clock">0</p><div class="snack" role="status">Saved</div><script>let n = 0; setInterval(() => document.getElementById(\'clock\').replaceChildren(String(++n)), 250)</script></body></html>\n',
      },
      { 'pages-snack--as-designed:mobile': 2000 },
    )
    expect(heights).toEqual({
      'pages-menu--as-designed:mobile': { before: 844, live: 844, picture: 844, inspect: 844 },
      'pages-snack--as-designed:mobile': { before: 844, live: 844, picture: 844, inspect: 844 },
    })
  }, 120_000)

  /** A project of one component, Kinds.svelte, with a story of each kind it shows, at mobile only. */
  const kindsProject = (svelte: string, stories: string) => ({
    'melzin.config.js': 'export default { sizes: { tablet: false, desktop: false }, themes: false }\n',
    'src/Kinds.svelte': svelte,
    'src/Kinds.stories.js': `import Kinds from './Kinds.svelte'\nexport default { component: Kinds }\n${stories}`,
  })

  test("a story that opens nothing is as tall as it was before stories built themselves at their size's height, live, in its picture and in inspect: what waits closed out of the window or left out, what shows nothing, what moves in the page's own boxes or by itself, what flies into place once mounted, at once or after a while, and a box a script makes as tall as the window each time it changes; a closed snackbar under content that changes stays so", async () => {
    const svelte = `<script>
  import { fly } from 'svelte/transition'
  let { kind } = $props()
  let seconds = $state(0)
  let x = $state(0)
  let shown = $state(false)
  $effect(() => {
    shown = true
  })
  $effect(() => {
    if (kind !== 'window-hero') return
    const set = () => document.documentElement.style.setProperty('--vh', innerHeight / 100 + 'px')
    set()
    addEventListener('resize', set)
    return () => removeEventListener('resize', set)
  })
  $effect(() => {
    if (kind !== 'ticking') return
    const timer = setInterval(() => seconds++, 250)
    return () => clearInterval(timer)
  })
  $effect(() => {
    if (kind !== 'fixed-ticker') return
    let frame = requestAnimationFrame(function tick() { x = (x + 3) % 200; frame = requestAnimationFrame(tick) })
    return () => cancelAnimationFrame(frame)
  })
</script>

<div class="card">Card</div>
{#if kind === 'bottom-drawer'}<div class="drawer">Drawer</div>
{:else if kind === 'snackbar'}<div class="snack" role="status">Saved</div>
{:else if kind === 'side-drawer'}<aside class="side" role="dialog" aria-hidden="true">Filters</aside>
{:else if kind === 'empty-toaster'}<section class="toaster" role="status" aria-live="polite"></section>
{:else if kind === 'offcanvas'}<nav class="offcanvas">Menu</nav>
{:else if kind === 'hero'}<section class="hero"><div class="bg"></div><h1>Hero</h1></section>
{:else if kind === 'progress'}<div class="track"><div class="bar"></div></div>
{:else if kind === 'float-top'}<div class="wrap"><div class="blob"></div></div>
{:else if kind === 'fixed-ticker'}<div class="ticker" style="left: {x}px">News</div>
{:else if kind === 'ticking'}{#key seconds}<p>{seconds}</p>{/key}<div class="snack" role="status">Saved</div>
{:else if kind === 'fly' && shown}<div class="flyer" in:fly={{ y: 400, duration: 300 }}>Welcome</div>
{:else if kind === 'fly-later' && shown}<div class="flyer" in:fly={{ y: 400, delay: 300, duration: 300 }}>Welcome</div>
{:else if kind === 'window-hero'}<section class="window-hero">Hero</section>
{/if}

<style>
  :global(body) { margin: 0; font: 16px/24px sans-serif }
  .card { height: 120px; background: #eef }
  .drawer { position: fixed; left: 0; right: 0; bottom: 0; height: 200px; background: white; transform: translateY(100%) }
  .snack { position: fixed; left: 16px; right: 16px; bottom: 16px; padding: 16px; background: #333; color: white; transform: translateY(200%) }
  .side { position: fixed; top: 0; right: 0; width: 300px; height: 100vh; background: white; transform: translateX(100%) }
  .toaster { position: fixed; right: 0; bottom: 0; width: 320px; padding: 16px }
  .offcanvas { position: fixed; top: 0; left: 0; width: 280px; height: 100vh; background: white; transform: translateX(-100%) }
  .hero { position: relative; min-height: 70vh; padding: 16px }
  .bg { position: absolute; inset: 0; background: linear-gradient(#cde, #fff) }
  h1 { position: relative; margin: 0 }
  .track { position: relative; height: 8px; overflow: hidden; background: #eee }
  .bar { position: absolute; top: 0; bottom: 0; width: 30%; background: #36c; animation: slide 1s linear infinite }
  @keyframes slide { from { left: -30% } to { left: 100% } }
  .wrap { position: relative; height: 160px }
  .blob { position: absolute; left: 16px; top: 0; width: 60px; height: 60px; border-radius: 30px; background: #fc6; animation: float 2s ease-in-out infinite alternate }
  @keyframes float { to { top: 80px } }
  .ticker { position: fixed; bottom: 0; padding: 8px; background: #333; color: white }
  .flyer { padding: 16px; background: #fee }
  .window-hero { min-height: calc(var(--vh, 1vh) * 100); background: #efe }
</style>
`
    const kinds = ['bottom-drawer', 'snackbar', 'side-drawer', 'empty-toaster', 'offcanvas', 'hero', 'progress', 'float-top', 'fixed-ticker', 'ticking', 'fly', 'fly-later', 'window-hero']
    const name = (kind: string) => kind.replace(/(^|-)(\w)/g, (_, __, letter: string) => letter.toUpperCase())
    const heights = await heightsOf(kindsProject(svelte, kinds.map((kind) => `export const ${name(kind)} = { args: { kind: '${kind}' } }\n`).join('')), { 'src-kinds--ticking:mobile': 2000 })
    for (const [id, { before, ...now }] of Object.entries(heights)) expect([id, now]).toEqual([id, { live: before, picture: before, inspect: before }])
    expect(Object.keys(heights)).toHaveLength(kinds.length)
  }, 240_000)

  test("what's fixed to the window ends where the window does: a dialog taller than the window keeps the window it opened in, live, in its picture and in inspect", async () => {
    const svelte = `<script>
  let { kind } = $props()
  let open = $state(false)
  let modal = $state()
  $effect(() => { if (open && kind === 'modal') modal?.showModal() })
</script>

<button type="button" onclick={() => (open = true)}>Open</button>
{#if open && kind === 'fixed'}<div class="tall" role="dialog">Terms</div>{/if}
{#if kind === 'modal'}<dialog bind:this={modal} class="tall">Terms</dialog>{/if}

<style>
  :global(body) { margin: 0 }
  .tall { position: fixed; left: 16px; top: 100px; width: 300px; height: 1200px; max-height: none; margin: 0; padding: 0; border: 0; background: #eef }
</style>
`
    const play = "play: async ({ canvas, userEvent }) => { await userEvent.click(canvas.getByRole('button', { name: 'Open' })) }"
    const heights = await heightsOf(kindsProject(svelte, `export const Fixed = { args: { kind: 'fixed' }, ${play} }\nexport const Modal = { args: { kind: 'modal' }, ${play} }\n`), {
      'src-kinds--fixed:mobile': 1000,
    })
    expect(heights).toEqual({
      'src-kinds--fixed:mobile': { before: 100, live: 844, picture: 844, inspect: 844 },
      'src-kinds--modal:mobile': { before: 100, live: 844, picture: 844, inspect: 844 },
    })
  }, 120_000)

  test("a menu a script places again a frame after its window changes moves with it: the frame keeps the window it opened in, live, in its picture and in inspect", async () => {
    // A menu fixed 300 px above the window's bottom, placed in the frame after each resize: at 544 to
    // 644 in the window of 844 it opens in
    const svelte = `<script>
  let open = $state(false)
  let top = $state(0)
  const place = () => (top = innerHeight - 300)
  $effect(() => {
    if (!open) return
    place()
    const later = () => requestAnimationFrame(place)
    addEventListener('resize', later)
    return () => removeEventListener('resize', later)
  })
</script>

<button type="button" onclick={() => (open = true)}>Sort by</button>
{#if open}<div class="menu" role="menu" style="top: {top}px">Newest first</div>{/if}

<style>
  :global(body) { margin: 0 }
  .menu { position: fixed; left: 16px; width: 200px; height: 100px; background: #eef }
</style>
`
    const play = "play: async ({ canvas, userEvent }) => { await userEvent.click(canvas.getByRole('button', { name: 'Sort by' })) }"
    const heights = await heightsOf(kindsProject(svelte, `export const Placed = { ${play} }\n`))
    expect(heights).toEqual({ 'src-kinds--placed:mobile': { before: 100, live: 844, picture: 844, inspect: 844 } })
  }, 120_000)

  test("a page that changes itself once fitted is fitted again: a list that loads more once its end shows, a tip the page closes once its window is tall enough, and rows a component adds in its shadow root then, live, in its picture and in inspect", async () => {
    // 900 px of rows, past the window of 844 the page builds itself in, then 300 more once the end of
    // the list shows in its window, once. Its watch goes by the last of what it's told: under load, the
    // browser can tell it at once that the end was hidden in the window of 844 and shows in the one
    // it's fitted to. Measured once in a short window, it was cut at 900. And 100 px of votes under a
    // tip 500 px tall, which the page closes once its window is 500 px tall or more: in the short
    // window its content is measured in, the tip is there. And 300 px of votes in a shadow root, which
    // a watch for changes doesn't see into, with 300 more once the window is 300 px tall.
    const svelte = `<script>
  if (!customElements.get('more-later')) {
    customElements.define('more-later', class extends HTMLElement {
      connectedCallback() {
        if (this.shadowRoot) return
        const root = this.attachShadow({ mode: 'open' })
        root.innerHTML = '<div style="height: 300px; background: #eef">Votes</div>'
        const more = document.createElement('div')
        more.style.cssText = 'height: 300px; background: #fee'
        const add = () => {
          if (innerHeight < 300) return
          root.append(more)
          removeEventListener('resize', add)
        }
        addEventListener('resize', add)
      }
    })
  }
  let { kind } = $props()
  let more = $state(false)
  let tip = $state(true)
  let end = $state()
  $effect(() => {
    if (end === undefined) return
    const watch = new IntersectionObserver((entries) => { if (entries.at(-1).isIntersecting) more = true }, { root: document })
    watch.observe(end)
    return () => watch.disconnect()
  })
  $effect(() => {
    const close = () => {
      if (innerHeight >= 500) tip = false
    }
    addEventListener('resize', close)
    return () => removeEventListener('resize', close)
  })
</script>

{#if kind === 'lazy'}
  <div style="height: 899px; background: #eef">Rows</div>
  {#if more}<div style="height: 300px; background: #fee">More rows</div>{/if}
  <div bind:this={end} style="height: 1px"></div>
{:else if kind === 'tip'}
  <div style="height: 100px; background: #eef">Votes</div>
  {#if tip}<div style="height: 500px; background: #ffe">Tip</div>{/if}
{:else}
  <more-later></more-later>
{/if}

<style>
  :global(body) { margin: 0 }
</style>
`
    const stories = ['Lazy', 'Tip', 'Shadow'].map((name) => `export const ${name} = { args: { kind: '${name.toLowerCase()}' } }\n`).join('')
    const heights = await heightsOf(kindsProject(svelte, stories))
    expect(heights).toEqual({
      'src-kinds--lazy:mobile': { before: 900, live: 1200, picture: 1200, inspect: 1200 },
      'src-kinds--tip:mobile': { before: 600, live: 100, picture: 100, inspect: 100 },
      'src-kinds--shadow:mobile': { before: 300, live: 600, picture: 600, inspect: 600 },
    })
  }, 120_000)
})

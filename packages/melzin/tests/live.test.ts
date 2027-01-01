// What a save changes while Melzin runs: a story's frames render it again in place, through Vite's hot
// reload, and only the frames that use what changed; the canvas shows the board as it is, loads again
// the HTML designs' pages that used a file saved, and makes their pictures again.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import type { Board } from '../src/canvas/core/types.ts'
import { BOARD_PATH, EVENTS_PATH } from '../src/canvas/paths.ts'
import { startServer, type MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, eventually, launchBrowser, makeProject, openFrame, readFrame, styleOf } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const NOTE = (text: string) => `<script>let { text } = $props(); let clicks = $state(0)</script>\n<button onclick={() => clicks++}>${text}</button>\n`
const NOTE_STORIES = (text: string) =>
  `import Note from './Note.svelte'\nexport default { component: Note, args: { text: '${text}' } }\nexport const Typical = {}\n` +
  "export const Clicked = { play: async ({ canvas, userEvent }) => { await userEvent.click(canvas.getByRole('button')) } }\n"

/** Stories of a note (one clicked by its `play`) and of another component, and htmlboard's designs at one size. */
const PROJECT = {
  'melzin.config.js': "export default { html: 'design', sizes: { tablet: false, desktop: false } }\n",
  'melzin.preview.js': "import './src/app.css'\nexport default {}\n",
  'src/app.css': 'body { margin: 0 }\n',
  'src/Note.svelte': NOTE('{text} {clicks}'),
  'src/Note.stories.js': NOTE_STORIES('First'),
  'src/Other.svelte': '<p class="other">Other</p>\n',
  'src/Other.stories.js': "import Other from './Other.svelte'\nexport default { component: Other }\nexport const Plain = {}\n",
  'design/home.html': '<title>Home</title>\n<meta name="htmlboard" content="width=390, height=300">\n<link rel="stylesheet" href="styles.css">\n<p>Home</p>\n',
  // With a page of another site in it, as far as the browser can tell, and one of its own
  'design/about.html':
    '<title>About</title>\n<meta name="htmlboard" content="width=390, height=300">\n<p>About</p>\n' +
    '<iframe hidden src="data:text/html,Another site"></iframe>\n<iframe hidden srcdoc="<link rel=stylesheet href=inner.css><p>Inner</p>"></iframe>\n',
  'design/styles.css': 'p { color: rgb(255, 0, 0) }\n',
  'design/inner.css': 'p { color: rgb(255, 0, 0) }\n',
}

/** A card with a Delete button, that shows always or only with `ondelete`, which its story leaves out. */
const CARD = (button: 'always' | 'only with it', ondelete = 'ondelete?: () => void') => {
  const markup = '<button onclick={ondelete}>Delete</button>'
  return `<script lang="ts">let { ondelete }: { ${ondelete} } = $props()</script>\n<h1>Card</h1>\n${button === 'always' ? markup : `{#if ondelete}${markup}{/if}`}\n`
}
const CARD_STORIES = (from: string) => `import Card from '${from}'\nexport default { component: Card }\nexport const Plain = {}\n`
const CARDS = {
  'src/Card.svelte': CARD('always'),
  'src/Asking.svelte': CARD('only with it'),
  'src/Card.stories.js': CARD_STORIES('./Card.svelte'),
  'src/Typed.svelte': '<script lang="ts">import type { Props } from \'./types.ts\'\n  let { online }: Props = $props()</script>\n<h1>Card {online ? \'online\' : \'away\'}</h1>\n',
  'src/types.ts': 'export interface Props { online?: boolean }\n',
}

/** Saves the card, and then its story file, and sees the button come and go from a frame open on it, the same page all along. */
async function savesOfCard(root: string, server: MelzinServer, browser: Browser): Promise<void> {
  const page = await browser.newPage()
  expect((await openFrame(page, server, 'src/Card.stories.js', 'Plain')).text).toBe('Card Delete')
  await page.evaluate(() => Object.assign(window, { marker: true }))
  const saved = async (file: string, content: string, text: string) => {
    await writeFile(join(root, 'src', file), content)
    await eventually(async () => expect(await readFrame(page)).toMatchObject({ status: 'ready', text }))
    expect(await page.evaluate(() => 'marker' in window)).toBe(true)
  }
  await saved('Card.svelte', CARD('only with it'), 'Card')
  // Its type alone, which compiles to the same code
  await saved('Card.svelte', CARD('only with it', 'ondelete: () => void'), 'Card Delete')
  await saved('Card.svelte', CARD('only with it'), 'Card')
  await saved('Card.svelte', CARD('always'), 'Card Delete')
  await saved('Card.stories.js', CARD_STORIES('./Asking.svelte'), 'Card')
  // And one whose type is in another file, which no page loads
  await saved('Card.stories.js', CARD_STORIES('./Typed.svelte'), 'Card away')
  await saved('types.ts', 'export interface Props { online?: () => void }\n', 'Card online')
  await saved('types.ts', 'export interface Props { online?: boolean }\n', 'Card away')
  await page.close()
}

/** A sign whose colour is its own `<style>`'s, or that has none, in a frame that shows it inside another view. */
const SIGN = (text: string, color?: string) => `<p class="sign">${text}</p>\n${color === undefined ? '' : `<style>.sign { color: ${color} }</style>\n`}`
const SIGNS = {
  'src/Sign.svelte': SIGN('Open', 'rgb(1, 0, 0)'),
  'src/Door.svelte': "<script>import Sign from './Sign.svelte'</script>\n<h1>Door</h1>\n<Sign />\n<style>h1 { color: rgb(0, 1, 0) }</style>\n",
  'src/Door.stories.js': "import Door from './Door.svelte'\nexport default { component: Door }\nexport const Plain = {}\n",
}

/** Saves the sign's styles, alone and with its text, and takes them away and back, and sees each save in a frame open on it. */
async function savesOfSign(root: string, server: MelzinServer, browser: Browser): Promise<void> {
  const page = await browser.newPage()
  await openFrame(page, server, 'src/Door.stories.js', 'Plain')
  const saved = async (text: string, color?: string) => {
    await writeFile(join(root, 'src', 'Sign.svelte'), SIGN(text, color))
    await eventually(async () => expect([(await readFrame(page)).text, await styleOf(page, '.sign', 'color')]).toEqual([`Door ${text}`, color ?? 'rgb(0, 0, 0)']), 5000)
  }
  expect(await styleOf(page, '.sign', 'color')).toBe('rgb(1, 0, 0)')
  for (const red of [2, 3, 4]) await saved('Open', `rgb(${red}, 0, 0)`)
  await saved('Closed', 'rgb(5, 0, 0)')
  await saved('Closed')
  // One frame can ask for them after another had the sign compiled without: what's `:global` in them would stay
  const styles = await fetch(new URL('/src/Sign.svelte?svelte&type=style&lang.css', server.url), { headers: { 'Sec-Fetch-Dest': 'script' } })
  expect([styles.status, (await styles.text()).includes('.sign')]).toEqual([200, false])
  await saved('Closed', 'rgb(6, 0, 0)')
  await saved('Open')
  await saved('Open', 'rgb(7, 0, 0)')
  // Those of the view around it are as they were
  expect(await styleOf(page, 'h1', 'color')).toBe('rgb(0, 1, 0)')
  await page.close()
}

/** A view that says the day, with parts that do too. One has a file of its own besides, and the other one that has the day too. And a script that only pages without a frame run. */
const DAY = (...parts: string[]) => `<script>\n  import { day } from './day.js'\n${parts.map((part) => `  import ${part} from './${part}.svelte'\n`).join('')}</script>\n\n<p>{day}${parts.map((part) => ` <${part} />`).join('')}</p>\n`
const DAYS = {
  'src/week.js': "export const today = 'Monday'\n",
  'src/day.js': "export { today as day } from './week.js'\n",
  'src/word.js': "export const word = 'this'\n",
  'src/own.js': "export { today as own } from './week.js'\n",
  'src/First.svelte': "<script>\n  import { day } from './day.js'\n  import { word } from './word.js'\n</script>\n\n<b>{word} {day}</b>\n",
  'src/Second.svelte': "<script>\n  import { day } from './day.js'\n  import { own } from './own.js'\n</script>\n\n<i>{day} {own}</i>\n",
  'src/Day.svelte': DAY('First', 'Second'),
  'src/Day.stories.js': "import Day from './Day.svelte'\nimport './day.css'\nexport default { component: Day }\nexport const Plain = {}\n",
  'src/day.css': "@import './reset.css';\n@import './ink.css';\n",
  'src/reset.css': 'p { margin: 0 }\n',
  'src/ink.css': 'p { color: rgb(1, 0, 0) }\n',
  'src/linked.css': 'p { margin: 1px }\n',
  'src/script.js': "import { today } from './week.js'\ndocument.title = today\n",
}

/** A view that loads a script by its address, and has a page in an <iframe> that loads one too, with Vite's client, as it imports a stylesheet. */
const INNER = (text: string) => `import './inner.css'\ndocument.querySelector('p').textContent = '${text}'\n`
const ADDRESSED = {
  'src/Addressed.svelte': '<svelte:head><script type="module" src="/src/addressed.js"></script></svelte:head>\n\n<iframe title="Inner" src="/index.html"></iframe>\n',
  'src/Addressed.stories.js': "import Addressed from './Addressed.svelte'\nexport default { component: Addressed }\nexport const Plain = {}\n",
  'src/addressed.js': "import { word } from './spoken.js'\ndocument.documentElement.dataset.word = word\n",
  'src/spoken.js': "export const word = 'one'\n",
  'public/index.html': '<!doctype html>\n<title>Inner</title>\n<p></p>\n<script type="module" src="/src/inner.js"></script>\n',
  'src/inner.js': INNER('one'),
  'src/inner.css': 'p { margin: 0 }\n',
}

/** A view that names the stylesheets and parts it uses. */
const MENU = (...uses: string[]) => {
  const parts = uses.filter((each) => !each.endsWith('.css'))
  const imports = uses.map((each) => `  import ${parts.includes(each) ? `${each} from './${each}.svelte'` : `'./${each}'`}\n`)
  return `<script>\n${imports.join('')}</script>\n\n<p>${uses.join(' ')}</p>\n${parts.map((part) => `<${part} />\n`).join('')}`
}
/** One that uses the other, and the same as that does, and one that uses nothing. A part has styles of its own, for it alone or for everyone, or a file with some. */
const MENUS = {
  ...Object.fromEntries(
    ['Menu', 'Page', 'Plain'].flatMap((name) => [
      [`src/${name}.svelte`, name === 'Plain' ? MENU() : MENU('menu.css', 'Scoped', 'Global', 'Styled', ...(name === 'Page' ? ['Menu'] : []))],
      [`src/${name}.stories.js`, `import View from './${name}.svelte'\nexport default { component: View }\nexport const Plain = {}\n`],
    ]),
  ),
  'src/Scoped.svelte': '<b>1</b>\n\n<style>\n  b { color: rgb(1, 0, 0) }\n</style>\n',
  'src/Global.svelte': '<b>2</b>\n\n<style>\n  :global(p) { letter-spacing: 1px }\n</style>\n',
  'src/Styled.svelte': "<script>\n  import './styled.css'\n</script>\n\n<b>3</b>\n",
  'src/Mine.svelte': "<script>\n  import './mine.css'\n</script>\n\n<b>4</b>\n",
  'src/Gone.svelte': '<b>5</b>\n\n<style>\n  b, :global(p) { padding-right: 1px }\n</style>\n',
  'src/menu.css': "@import './base.css';\np { text-indent: 1px }\n",
  'src/styled.css': "@import './base.css';\np { word-spacing: 1px }\n",
  'src/base.css': 'p { margin: 0 }\n',
  'src/mine.css': 'p { padding-left: 1px }\n',
  'src/own.css': 'p { padding-right: 1px }\n',
}

/** A view that comes to import a stylesheet before the one it has, for the same elements, and a part with all that styles of its own alone can have. */
const ORDERED = {
  'src/Ordered.svelte': MENU('last.css'),
  'src/Ordered.stories.js': "import View from './Ordered.svelte'\nexport default { component: View }\nexport const Plain = {}\n",
  'src/first.css': 'p { letter-spacing: 1px; word-spacing: 1px }\n',
  'src/last.css': 'p { letter-spacing: 2px }\n',
  'src/late.js': 'await new Promise((resolve) => setTimeout(resolve, 500))\n',
  'src/Turning.svelte': '<i>6</i>\n\n<style>\n  @media (min-width: 1px) { i, b { color: rgb(2, 0, 0); animation: turn 1s } }\n  @keyframes turn { to { rotate: 1turn } }\n</style>\n',
}
/** A view that doesn't compile. */
const STUCK = {
  'src/Stuck.svelte': '<p\n',
  'src/Stuck.stories.js': "import View from './Stuck.svelte'\nexport default { component: View }\nexport const Plain = {}\n",
}

/** A view with a part and a stylesheet that imports another, each right, and saying a number. */
const WHOLE = {
  'View.stories.js': () => "import View from './View.svelte'\nexport default { component: View }\nexport const Plain = {}\n",
  'View.svelte': (number: number) => `<script>\n  import Part from './Part.svelte'\n  import './part.css'\n</script>\n\n<h1>${number}</h1>\n<Part />\n\n<style>\n  h1 { margin-top: ${number}px }\n</style>\n`,
  'Part.svelte': (number: number) => `<p>Part</p>\n\n<style>\n  p { margin-top: ${number}px }\n</style>\n`,
  // With an @import, as Vite reads a stylesheet only then
  'part.css': (number: number) => `@import './base.css';\np { letter-spacing: ${number}px }\n`,
  'base.css': (number: number) => `p { margin: 0; word-spacing: ${number}px }\n`,
}
/** The file of it that isn't right, and what it says: undefined for one that isn't there. */
const BROKEN: Record<string, [file: keyof typeof WHOLE, text: string | undefined]> = {
  view: ['View.svelte', '<Part\n'],
  part: ['Part.svelte', '<p>Part</p\n'],
  'part-styles': ['Part.svelte', '<p>Part</p>\n\n<style>\n  p { margin-top: }}\n</style>\n'],
  'no-part': ['Part.svelte', undefined],
  stylesheet: ['part.css', "@import './base.css';\np { letter-spacing: 1px\n"],
  'no-stylesheet': ['part.css', undefined],
  'an imported stylesheet': ['base.css', 'p { word-spacing: 1px\n'],
  'no imported stylesheet': ['base.css', undefined],
}
const BROKEN_VIEWS = Object.fromEntries(
  Object.entries(BROKEN).flatMap(([folder, [broken, text]]) => Object.entries(WHOLE).flatMap(([file, right]) => (file === broken && text === undefined ? [] : [[`src/${folder}/${file}`, file === broken ? text! : right(1)]]))),
)

/** Opens a frame on each of them, puts right what isn't, and sees it in the frame; then again in a frame opened once it's broken anew. */
async function putRight(root: string, server: MelzinServer, browser: Browser): Promise<void> {
  for (const [folder, [file, broken]] of Object.entries(BROKEN)) {
    const path = join(root, 'src', folder, file)
    const page = await browser.newPage()
    const open = async () => [folder, (await openFrame(page, server, `src/${folder}/View.stories.js`, 'Plain')).status]
    expect(await open()).toEqual([folder, 'error'])
    // The app's own Svelte plugin still gives the pages a component that's gone, as it was
    for (const number of folder === 'no-part' ? [1] : [1, 2]) {
      if (number === 2) {
        await (broken === undefined ? rm(path) : writeFile(path, broken))
        await eventually(async () => expect(await open()).toEqual([folder, 'error']))
      }
      await writeFile(path, WHOLE[file](number))
      const px = async (selector: string, property: string) => Number.parseFloat((await styleOf(page, selector, property)) ?? '')
      const shown = async () => [folder, await page.locator('h1').allInnerTexts(), await px('h1', 'margin-top'), await px('p', 'margin-top'), await px('p', 'letter-spacing'), await px('p', 'word-spacing')]
      const says = (each: keyof typeof WHOLE) => (each === file ? number : 1)
      await eventually(async () => expect(await shown()).toEqual([folder, [`${says('View.svelte')}`], says('View.svelte'), says('Part.svelte'), says('part.css'), says('base.css')]), 5000)
    }
    await page.close()
  }
}

/** A view that compiles at once, but whose props' types take the server a while to read: each file's are in the next one. */
const SLOW = (text: string) => `<script lang="ts">import type { Props } from './slow/0.ts'\n  let { online }: Props = $props()</script>\n<p>${text}</p>\n`
const SLOWS = {
  'src/Slow.svelte': SLOW('One'),
  'src/Slow.stories.js': "import Slow from './Slow.svelte'\nexport default { component: Slow }\nexport const Plain = {}\n",
  ...Object.fromEntries(Array.from({ length: 300 }, (_, index) => [`src/slow/${index}.ts`, index === 299 ? 'export interface Props { online?: boolean }\n' : `export type { Props } from './${index + 1}.ts'\n`])),
}

/** A view that says what its worker tells it, as the page starts. */
const WORK = (text: string) => `postMessage('${text}')\n`
const WORKING = {
  'src/Working.svelte':
    "<script>\n  let said = $state('')\n  const worker = new Worker(new URL('./work.js', import.meta.url), { type: 'module' })\n  worker.onmessage = ({ data }) => (said = data)\n</script>\n\n<p>{said}</p>\n",
  'src/Working.stories.js': "import Working from './Working.svelte'\nexport default { component: Working }\nexport const Plain = {}\n",
  'src/work.js': WORK('One'),
}

/** A story that shows all the same when a file it loads on the side is broken, once Vite has said so. */
const ON_THE_SIDE = {
  'src/Aside.stories.js':
    "import Other from './Other.svelte'\nawait import('./Broken.svelte').catch(() => new Promise((resolve) => setTimeout(resolve, 200)))\nexport default { component: Other }\nexport const Plain = {}\n",
  'src/Broken.svelte': '<p\n',
}

const serveProject = (root: string) => startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })

describe.skipIf(BROWSER_PATH === undefined)('a story, as its files are saved', () => {
  let root: string
  let server: MelzinServer
  let browser: Browser
  /** Frames of Note's two stories, and of Other's. */
  const pages: Record<'typical' | 'clicked' | 'other', Page> = {} as never

  beforeAll(async () => {
    root = await makeProject({ ...PROJECT, ...CARDS, ...SIGNS, ...DAYS, ...ADDRESSED, ...MENUS, ...ORDERED, ...STUCK, ...BROKEN_VIEWS, ...ON_THE_SIDE })
    server = await serveProject(root)
    browser = await launchBrowser()
    for (const [name, file, story] of [
      ['typical', 'src/Note.stories.js', 'Typical'],
      ['clicked', 'src/Note.stories.js', 'Clicked'],
      ['other', 'src/Other.stories.js', 'Plain'],
    ] as const) {
      pages[name] = await browser.newPage()
      await openFrame(pages[name], server, file, story)
      // Gone if the page loads again
      await pages[name].evaluate(() => Object.assign(window, { marker: true }))
    }
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  /** Each frame's text, status, and whether it's the page it was. */
  const looks = async () =>
    Object.fromEntries(
      await Promise.all(
        Object.entries(pages).map(async ([name, page]) => {
          const frame = await readFrame(page)
          return [name, `${frame.status}: ${frame.text}${(await page.evaluate(() => 'marker' in window)) ? '' : ' (loaded again)'}`]
        }),
      ),
    )

  test('a component saved renders its stories again in place, `play` and all, and no other', async () => {
    await writeFile(join(root, 'src', 'Note.svelte'), NOTE('{text}! {clicks}'))
    await eventually(async () => expect(await looks()).toEqual({ typical: 'ready: First! 0', clicked: 'ready: First! 1', other: 'ready: Other' }))
  })

  test('a story file saved renders its stories again in place, and no other', async () => {
    const renders = () => pages.other.evaluate(() => performance.getEntriesByType('resource').filter((entry) => entry.name.includes('Other.svelte')).length)
    const before = await renders()
    await writeFile(join(root, 'src', 'Note.stories.js'), NOTE_STORIES('Second'))
    await eventually(async () => expect(await looks()).toEqual({ typical: 'ready: Second! 0', clicked: 'ready: Second! 1', other: 'ready: Other' }))
    // And the component saved again after it: Svelte's own swap wouldn't reach a story file loaded again
    await writeFile(join(root, 'src', 'Note.svelte'), NOTE('{text}? {clicks}'))
    await eventually(async () => expect(await looks()).toEqual({ typical: 'ready: Second? 0', clicked: 'ready: Second? 1', other: 'ready: Other' }))
    expect(await renders()).toBe(before)
  })

  test('a save that breaks a story shows its error, and the next shows the story again', async () => {
    await writeFile(join(root, 'src', 'Note.svelte'), "<script>throw new Error('Broken on purpose')</script>\n")
    await eventually(async () => expect((await readFrame(pages.typical)).error).toStartWith('Error: Broken on purpose'))
    expect(await pages.typical.locator('melzin-error').count()).toBe(1)
    await writeFile(join(root, 'src', 'Note.stories.js'), "import Note from './Note.svelte'\nexport default { component: Note \n") // doesn't parse
    await eventually(async () => expect((await readFrame(pages.typical)).error).toStartWith('TypeError: Failed to fetch dynamically imported module'))
    await writeFile(join(root, 'src', 'Note.svelte'), NOTE('{text}. {clicks}'))
    await writeFile(join(root, 'src', 'Note.stories.js'), NOTE_STORIES('Third'))
    await eventually(async () => expect(await looks()).toEqual({ typical: 'ready: Third. 0', clicked: 'ready: Third. 1', other: 'ready: Other' }))
    expect(await pages.typical.locator('melzin-error').count()).toBe(0)
    expect((await readFrame(pages.typical)).error).toBeUndefined()
  })

  test("Vite's error for a view that doesn't compile shows over its own frames, where it can be read, and no others", async () => {
    await writeFile(join(root, 'src', 'Note.svelte'), '<button\n')
    const overlays = async () => Promise.all([pages.typical, pages.clicked, pages.other].map((page) => page.locator('vite-error-overlay').count()))
    await eventually(async () => expect(await overlays()).toEqual([1, 1, 0]))
    const opened = await browser.newPage()
    expect((await openFrame(opened, server, 'src/Note.stories.js', 'Typical')).error).toContain('Vite says why over this frame')
    await eventually(async () => expect(await opened.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.localName)).toBe('vite-error-overlay'))
    expect(await overlays()).toEqual([1, 1, 0])
    // Nor do they try again at a save that can't have put it right
    const renders = () => pages.typical.evaluate(() => (window as unknown as { __melzin: { render: number } }).__melzin.render)
    const rendered = await renders()
    await writeFile(join(root, 'notes.txt'), 'A note\n')
    await Bun.sleep(300)
    expect(await renders()).toBe(rendered)
    await writeFile(join(root, 'src', 'Note.svelte'), NOTE('{text}. {clicks}'))
    await eventually(async () => expect(await looks()).toEqual({ typical: 'ready: Third. 0', clicked: 'ready: Third. 1', other: 'ready: Other' }))
    expect(await overlays()).toEqual([0, 0, 0])
    // And one in a file that Vite knows nothing of yet, as what a stylesheet imports as it's first compiled
    await openFrame(opened, server, 'src/an imported stylesheet/View.stories.js', 'Plain')
    await eventually(async () => expect(await opened.locator('vite-error-overlay .file').allTextContents()).toEqual([expect.stringContaining('base.css')]))
    await eventually(async () => expect(await overlays()).toEqual([0, 0, 0]))
    await opened.close()
  })

  test("Vite's error for what the preview's stylesheet comes to import, which is over every frame, goes once that's put right", async () => {
    const save = (file: string, content: string) => writeFile(join(root, 'src', file), content)
    const shown = async () => [await pages.other.locator('vite-error-overlay').count(), await styleOf(pages.other, 'p', 'text-indent')]
    await save('more.css', 'p { text-indent: 1px\n')
    await save('app.css', `@import './more.css';\n${PROJECT['src/app.css']}`)
    await eventually(async () => expect(await shown()).toEqual([1, '0px']))
    await Bun.sleep(300) // the look for the themes has it compiled once more, and no page hears of that
    await save('more.css', 'p { text-indent: 1px }\n')
    await eventually(async () => expect(await shown()).toEqual([0, '1px']))
    await save('app.css', PROJECT['src/app.css'])
    await eventually(async () => expect(await shown()).toEqual([0, '0px']))
    await rm(join(root, 'src', 'more.css'))
  })

  test("another story's error, which Vite shows before the frame can hear whose it is, goes once the frame's own has loaded", async () => {
    const page = await browser.newPage()
    const errors = () => page.locator('vite-error-overlay').count()
    await page.route(/@melzin\/frame\.js/, async (route) => {
      await eventually(async () => {
        server.vite.environments.client.hot.send({ type: 'error', err: { message: 'Broken', stack: '', id: join(root, 'src', 'Note.svelte') } })
        expect(await errors()).toBe(1)
      })
      await route.continue()
    })
    expect((await openFrame(page, server, 'src/Other.stories.js', 'Plain')).text).toBe('Other')
    expect(await errors()).toBe(0)
    // One of its own stays, though the story shows
    expect((await openFrame(page, server, 'src/Aside.stories.js', 'Plain')).text).toBe('Other')
    expect(await page.locator('vite-error-overlay .file').allTextContents()).toEqual([expect.stringContaining('Broken.svelte')])
    await page.close()
  })

  test('a view saved that starts to ask about a callback its story leaves out, or stops, shows so in place', () => savesOfCard(root, server, browser))

  test("a component's own styles show as saved, not as in the save before", () => savesOfSign(root, server, browser))

  test('what a story could not load as its frame opened shows once it is put right, or written', () => putRight(root, server, browser))

  test("a story that couldn't load keeps Vite's error, and its page, while other files are saved", async () => {
    const page = await browser.newPage()
    const errors = () => page.locator('vite-error-overlay').count()
    expect((await openFrame(page, server, 'src/Stuck.stories.js', 'Plain')).status).toBe('error')
    await eventually(async () => expect(await errors()).toBe(1))
    await page.evaluate(() => Object.assign(window, { marker: true }))
    // At the first update that the page hears of, and at the next
    for (const text of ['One', 'Two']) {
      await writeFile(join(root, 'src', 'Other.svelte'), `<p>${text}</p>\n`)
      await eventually(async () => expect((await readFrame(pages.other)).text).toBe(text))
      await Bun.sleep(200)
      expect([await errors(), await page.evaluate(() => 'marker' in window)]).toEqual([1, true])
    }
    await writeFile(join(root, 'src', 'Stuck.svelte'), '<p>Free</p>\n')
    await eventually(async () => expect([(await readFrame(page)).text, await errors()]).toEqual(['Free', 0]))
    await page.close()
    await writeFile(join(root, 'src', 'Other.svelte'), PROJECT['src/Other.svelte'])
    await eventually(async () => expect((await readFrame(pages.other)).text).toBe('Other'))
  })

  test("a frame whose story goes before it has asked for it shows the story once that's back", async () => {
    const file = join(root, 'src', 'Back.stories.js')
    const isListed = (wanted: boolean) => eventually(async () => expect(server.index.get('src/Back.stories.js') !== undefined).toBe(wanted))
    await writeFile(file, PROJECT['src/Other.stories.js'])
    await isListed(true)
    const page = await browser.newPage()
    await page.route(/@melzin\/frame\.js/, async (route) => (await rm(file), await isListed(false), await route.continue()), { times: 1 })
    expect(await openFrame(page, server, 'src/Back.stories.js', 'Plain')).toMatchObject({ status: 'error', error: expect.stringContaining("src/Back.stories.js isn't a story file") })
    await writeFile(file, PROJECT['src/Other.stories.js'])
    await eventually(async () => expect(await readFrame(page)).toMatchObject({ status: 'ready', text: 'Other' }))
    await page.close()
    await rm(file)
    await isListed(false)
  })

  test("a save is taken in place, though no frame uses the file, or one that imports it", async () => {
    const [page, other] = [await browser.newPage(), await browser.newPage()]
    await openFrame(page, server, 'src/Day.stories.js', 'Plain')
    await openFrame(other, server, 'src/Other.stories.js', 'Plain')
    const mark = (each: Page) => each.evaluate(() => Object.assign(window, { marker: true }))
    await Promise.all([page, other].map(mark))
    const isSame = (each = page) => each.evaluate(() => 'marker' in window)
    /** One that used the file before loads again, once, as it can't tell that it hasn't loaded it by its address. */
    const loadsOnce = async () => {
      await eventually(async () => expect([await isSame(), (await readFrame(page)).status]).toEqual([false, 'ready']))
      await mark(page)
    }
    const save = (file: string, content: string) => writeFile(join(root, 'src', file), content)
    const saved = async (file: string, content: string, text: string) => {
      await save(file, content)
      await eventually(async () => expect([(await readFrame(page)).text, await isSame()]).toEqual([text, true]), 5000)
    }
    const today = (name: string, text: string) => saved('week.js', `export const today = '${name}'\n`, text)
    await saved('Day.svelte', DAY('Second'), 'Monday Monday Monday')
    // Used again at once, it takes the saves of its own file
    await saved('Day.svelte', DAY('First', 'Second'), 'Monday this Monday Monday Monday')
    await saved('word.js', "export const word = 'that'\n", 'Monday that Monday Monday Monday')
    // One that nothing uses any more, which is as it is now once it's used again, and takes saves as before
    await saved('Day.svelte', DAY('Second'), 'Monday Monday Monday')
    await save('word.js', "export const word = 'the'\n")
    await loadsOnce()
    await save('word.js', "export const word = 'a'\n")
    await Bun.sleep(300)
    await save('word.js', "export const word = 'the'\n")
    await today('Tuesday', 'Tuesday Tuesday Tuesday')
    await saved('Day.svelte', DAY('First', 'Second'), 'Tuesday the Tuesday Tuesday Tuesday')
    await saved('word.js', "export const word = 'this'\n", 'Tuesday this Tuesday Tuesday Tuesday')
    // What one that's gone used, and nothing else
    await saved('Day.svelte', DAY(), 'Tuesday')
    await rm(join(root, 'src', 'Second.svelte'))
    await loadsOnce()
    await today('Thursday', 'Thursday')
    // A stylesheet that another one imported, which Vite forgets while that one still imports any, and a plain page's script
    await save('day.css', "@import './reset.css';\np { color: rgb(2, 0, 0) }\n")
    await eventually(async () => expect(await styleOf(page, 'p', 'color')).toBe('rgb(2, 0, 0)'))
    await fetch(new URL('/src/script.js', server.url), { headers: { 'Sec-Fetch-Dest': 'script' } })
    await save('ink.css', 'p { color: rgb(3, 0, 0) }\n')
    await save('script.js', `${DAYS['src/script.js']}\n`)
    await save('First.svelte', `${DAYS['src/First.svelte']}\n`)
    await Bun.sleep(300)
    await today('Friday', 'Friday')
    // A stylesheet that a page links takes its own saves, though no module imports it
    await page.addStyleTag({ url: new URL('/src/linked.css', server.url).href })
    for (const px of [1, 2]) {
      await save('linked.css', `p { margin: ${px}px }\n`)
      await eventually(async () => expect([await styleOf(page, 'p', 'margin-top'), await isSame()]).toEqual([`${px}px`, true]), 5000)
    }
    expect(await isSame(other)).toBe(true)
    await Promise.all([page, other].map((each) => each.close()))
  })

  test('a module that a page loads by its address, which nothing imports, has that page load again as it is saved, and no other', async () => {
    const [page, other, tab] = [await browser.newPage(), await browser.newPage(), await browser.newPage()]
    const save = (file: string, content: string) => writeFile(join(root, 'src', file), content)
    const inner = page.frameLocator('iframe').locator('p')
    await openFrame(page, server, 'src/Addressed.stories.js', 'Plain')
    await openFrame(other, server, 'src/Other.stories.js', 'Plain')
    await other.evaluate(() => Object.assign(window, { marker: true }))
    for (const word of ['two', 'three']) {
      await save('spoken.js', `export const word = '${word}'\n`)
      await eventually(async () => expect(await page.evaluate(() => document.documentElement.dataset.word)).toBe(word))
    }
    // With a mistake in it, and put right
    await save('addressed.js', "import { word } from './spoken.js'\ndocument.documentElement.dataset.word = `${word} {\n")
    await eventually(async () => expect(await page.evaluate(() => document.documentElement.dataset.word)).toBeUndefined())
    await save('addressed.js', "import { word } from './spoken.js'\ndocument.documentElement.dataset.word = `${word} more`\n")
    await eventually(async () => expect(await page.evaluate(() => document.documentElement.dataset.word)).toBe('three more'))
    // That of a page in its <iframe>, which is then open in a tab of its own too, and hears of saves once it's connected
    await save('inner.js', INNER('two'))
    await eventually(async () => expect(await inner.innerText()).toBe('two'))
    const isConnected = tab.waitForEvent('console', (message) => message.text() === '[vite] connected.')
    await tab.goto(new URL('/index.html', server.url).href)
    await isConnected
    await save('inner.js', INNER('three'))
    await eventually(async () => expect([await inner.innerText(), await tab.locator('p').innerText()]).toEqual(['three', 'three']))
    // It takes the saves of a stylesheet in place, as every page does
    await tab.evaluate(() => Object.assign(window, { marker: true }))
    await save('inner.css', 'p { margin: 3px }\n')
    await eventually(async () => expect(await Promise.all([styleOf(tab, 'p', 'margin-top'), inner.evaluate((element) => getComputedStyle(element).marginTop)])).toEqual(['3px', '3px']))
    await Bun.sleep(300)
    const areSame = () => Promise.all([tab, other].map((each) => each.evaluate(() => 'marker' in window)))
    expect(await areSame()).toEqual([true, true])
    // An app's own index.html has the page at its address load again, and no story
    await writeFile(join(root, 'index.html'), '<!doctype html>\n<title>App</title>\n')
    await eventually(async () => expect(await areSame()).toEqual([false, true]))
    await Bun.sleep(300)
    expect(await areSame()).toEqual([false, true])
    await rm(join(root, 'index.html'))
    await Promise.all([page, other, tab].map((each) => each.close()))
  })

  test('a view that stops using a stylesheet, or a part that has one, keeps none of its styles, though another view uses it', async () => {
    const pages = [await browser.newPage(), await browser.newPage()]
    const loads = [0, 0]
    for (const [index, name] of ['Menu', 'Page'].entries()) {
      await openFrame(pages[index]!, server, `src/${name}.stories.js`, 'Plain')
      pages[index]!.on('load', () => loads[index]!++)
    }
    const looks = (page: Page) => Promise.all(['text-indent', 'letter-spacing', 'word-spacing', 'padding-left', 'padding-right'].map((property) => styleOf(page, 'p', property)))
    const styles = async () => (await Promise.all(pages.map(looks))).map((each) => each.join(' '))
    const all = '1px 1px 1px 0px 0px'
    expect(await styles()).toEqual([all, all])
    for (const [uses, menu, page, loaded, gone] of [
      // What's for the part's own elements stays in the page, where it changes nothing
      ['menu.css Global Styled', all, all, [0, 0]],
      ['Global Styled', '0px 1px 1px 0px 0px', all, [1, 0]],
      ['Styled', '0px normal 1px 0px 0px', all, [2, 0]],
      ['Scoped', '0px normal 0px 0px 0px', all, [3, 0]],
      // The page starts again for one that it hadn't, which may come before those it had
      ['menu.css own.css styled.css Styled Mine', '1px normal 1px 1px 1px', '1px 1px 1px 1px 1px', [4, 1]],
      // Vite takes out one that nothing imports any more by itself, but would put it back
      ['menu.css styled.css Styled Mine', '1px normal 1px 1px 0px', '1px 1px 1px 1px 0px', [5, 2]],
      ['menu.css styled.css Styled', '1px normal 1px 0px 0px', all, [6, 3]],
      // It has this one from its part too
      ['menu.css Styled', '1px normal 1px 0px 0px', all, [6, 3]],
      ['menu.css styled.css Styled Gone', '1px normal 1px 0px 1px', '1px 1px 1px 0px 1px', [7, 4]],
      ['Styled', '0px normal 1px 0px 0px', all, [8, 5], 'Gone.svelte'],
    ] as const) {
      await Promise.all([writeFile(join(root, 'src', 'Menu.svelte'), MENU(...uses.split(' '))), gone === undefined ? undefined : rm(join(root, 'src', gone))])
      await eventually(async () => expect([(await pages[0]!.locator('p').allInnerTexts())[0], await styles(), loads]).toEqual([uses, [menu, page], [...loaded]]), 5000)
    }
    // A stylesheet that stops importing one that another still imports changes in place, as at any save
    await writeFile(join(root, 'src', 'menu.css'), 'p { text-indent: 2px }\n')
    await eventually(async () => expect([await styles(), loads]).toEqual([['0px normal 1px 0px 0px', all.replace('1px', '2px')], [8, 5]]), 5000)

    // A frame that opens after the save has nothing to load again for
    const [menu, page] = pages as [Page, Page]
    const save = (...uses: string[]) => writeFile(join(root, 'src', 'Menu.svelte'), MENU(...uses))
    for (const each of pages) await each.goto('about:blank')
    await save('menu.css')
    await Bun.sleep(300)
    loads.fill(0)
    await openFrame(menu, server, 'src/Menu.stories.js', 'Plain')
    await Bun.sleep(300)
    expect([await styles().then(([first]) => first), loads]).toEqual(['2px normal 0px 0px 0px', [1, 0]])
    // One that was loading the stylesheet as it was saved does, once it has it
    await page.route(/menu\.css/, async (route) => {
      await save('mine.css')
      await eventually(async () => expect(await looks(menu)).toEqual(['0px', 'normal', '0px', '1px', '0px']), 5000)
      await route.continue()
    })
    await openFrame(page, server, 'src/Menu.stories.js', 'Plain')
    await eventually(async () => expect(await styles()).toEqual(['0px normal 0px 1px 0px', '0px normal 0px 1px 0px']), 5000)
    // One that nothing imports any more stays out as it's saved, also once another view imports it, and is back as it's
    // then, or as it's written anew, once this one does
    const own = join(root, 'src', 'own.css')
    const saveOwn = (px: number) => writeFile(own, `p { padding-right: ${px}px }\n`)
    const padded = async (...px: number[]) => expect(await Promise.all(pages.map((each) => styleOf(each, 'p', 'padding-right')))).toEqual(px.map((each) => `${each}px`))
    /** Saves it until the pages show that: one that's loading again hears of no save. */
    const savedOwn = (px: number, ...shown: number[]) =>
      eventually(async () => {
        await saveOwn(px)
        await Bun.sleep(200)
        await padded(...shown)
      }, 5000)
    await openFrame(page, server, 'src/Plain.stories.js', 'Plain')
    await save('own.css')
    await eventually(async () => {
      await openFrame(menu, server, 'src/Menu.stories.js', 'Plain')
      await padded(1, 0)
    })
    loads.fill(0)
    await save()
    await eventually(async () => expect(loads).toEqual([1, 0]), 5000)
    await Bun.sleep(300)
    await saveOwn(2)
    await Bun.sleep(300)
    await padded(0, 0)
    await writeFile(join(root, 'src', 'Plain.svelte'), MENU('own.css'))
    await eventually(() => padded(0, 2), 5000)
    await savedOwn(3, 0, 3)
    await writeFile(join(root, 'src', 'Plain.svelte'), MENU())
    await eventually(() => padded(0, 0), 5000)
    await rm(own)
    await Bun.sleep(300) // or it's a save to Vite's watcher
    await saveOwn(4)
    await Bun.sleep(300)
    await save('own.css')
    await eventually(() => padded(4, 0), 5000)
    await savedOwn(5, 5, 0)
    for (const each of pages) await each.close()
  })

  test("a stylesheet that a save has a view import before one it had comes before it, and a part's own styles come in place", async () => {
    const page = await browser.newPage()
    await openFrame(page, server, 'src/Ordered.stories.js', 'Plain')
    const spacings = async () => [await styleOf(page, 'p', 'letter-spacing'), await styleOf(page, 'p', 'word-spacing')]
    expect(await spacings()).toEqual(['2px', '0px'])
    await writeFile(join(root, 'src', 'Ordered.svelte'), MENU('first.css', 'last.css'))
    await eventually(async () => expect(await spacings()).toEqual(['2px', '1px']))
    await page.evaluate(() => Object.assign(window, { marker: true }))
    await writeFile(join(root, 'src', 'Ordered.svelte'), MENU('first.css', 'last.css', 'Turning'))
    await eventually(async () => expect(await styleOf(page, 'i', 'color')).toBe('rgb(2, 0, 0)'))
    // One that the page loaded between two saves is in its place too
    await page.evaluate("import('/src/own.css')")
    await writeFile(join(root, 'src', 'Ordered.svelte'), MENU('first.css', 'last.css', 'Turning').replace('<p>', '<p>Again '))
    await eventually(async () => expect((await readFrame(page)).text).toBe('Again first.css last.css Turning 6'))
    expect(await page.evaluate(() => 'marker' in window)).toBe(true)

    // Also when the view is saved again before all that it came to import has run
    await writeFile(join(root, 'src', 'Ordered.svelte'), MENU('last.css'))
    await eventually(async () => expect(await spacings()).toEqual(['2px', '0px']))
    const waiting = MENU('first.css', 'last.css').replace('</script>', "  import './late.js'\n</script>")
    await writeFile(join(root, 'src', 'Ordered.svelte'), waiting)
    await eventually(async () => expect(await page.locator('style[data-vite-dev-id$="first.css"]').count()).toBe(1))
    await writeFile(join(root, 'src', 'Ordered.svelte'), waiting.replace('<p>', '<p>Again '))
    await eventually(async () => expect([(await readFrame(page)).text, ...(await spacings())]).toEqual(['Again first.css last.css', '2px', '1px']))
    await page.close()
  })

  test('a stylesheet saved changes the frames in place, without rendering their stories again', async () => {
    const status = () => pages.clicked.evaluate(() => Object.assign(window, { statuses: [] as string[] }))
    await status()
    await pages.clicked.evaluate(() =>
      new MutationObserver(() => (window as unknown as { statuses: string[] }).statuses.push(document.documentElement.dataset.melzinStatus ?? '')).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-melzin-status'],
      }),
    )
    await writeFile(join(root, 'src', 'app.css'), 'body { margin: 0; background: rgb(1, 2, 3) }\n')
    await eventually(async () => expect(await pages.clicked.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(1, 2, 3)'))
    expect(await pages.clicked.evaluate(() => (window as unknown as { statuses: string[] }).statuses)).toEqual([])
    expect(await looks()).toEqual({ typical: 'ready: Third. 0', clicked: 'ready: Third. 1', other: 'ready: Other' })
  })

  test("two views that don't compile each show their own error, whichever Vite says last", async () => {
    const files = () =>
      Promise.all(Object.values(pages).map(async (page) => /\w+\.svelte/.exec((await page.locator('vite-error-overlay .file').allTextContents()).join())?.[0]))
    // However close together they come, before a page gets to its timers, and in the styles of one too
    const timers = (delay: number, ...others: Page[]) =>
      Promise.all(
        [...Object.values(pages), ...others].map((page) =>
          page.evaluate((delay) => {
            const own = ((window as unknown as { setsTimeout?: typeof setTimeout }).setsTimeout ??= window.setTimeout)
            window.setTimeout = ((run: () => void, after = 0) => own(run, after + delay)) as typeof setTimeout
          }, delay),
        ),
      )
    const whole = await browser.newPage()
    await openFrame(whole, server, 'src/Door.stories.js', 'Plain')
    await whole.evaluate(() => Object.assign(window, { marker: true }))
    await timers(200, whole)
    const [note, other] = ['Note.svelte?svelte&type=style&lang.css', 'Other.svelte']
    const { hot } = server.vite.environments.client
    for (const broken of [[other, note], [note, other, other]]) {
      for (const file of broken) hot.send({ type: 'error', err: { message: 'Broken', stack: '', id: join(root, 'src', file) } })
      // As an update does, which has Vite load a page again that has an error
      hot.send({ type: 'update', updates: [{ type: 'js-update', timestamp: 1, path: '/src/none.js', acceptedPath: '/src/none.js' }] })
      await Bun.sleep(400)
      expect(await files()).toEqual(['Note.svelte', 'Note.svelte', 'Other.svelte'])
      expect([await whole.evaluate(() => 'marker' in window), await whole.locator('vite-error-overlay').count()]).toEqual([true, 0])
    }
    await whole.close()
    await timers(0)
    await writeFile(join(root, 'src', 'Note.svelte'), '<button\n')
    await eventually(async () => expect((await readFrame(pages.typical)).status).toBe('error'))
    await writeFile(join(root, 'src', 'Other.svelte'), '<p\n')
    await eventually(async () => expect((await readFrame(pages.other)).status).toBe('error'))
    await eventually(async () => expect(await files()).toEqual(['Note.svelte', 'Note.svelte', 'Other.svelte']))
    // And once the one that says so first does again, as its frames open
    const opened = await browser.newPage()
    await openFrame(opened, server, 'src/Note.stories.js', 'Typical')
    await opened.close()
    await Bun.sleep(200)
    expect(await files()).toEqual(['Note.svelte', 'Note.svelte', 'Other.svelte'])
    // One that names no file can be anyone's
    server.vite.environments.client.hot.send({ type: 'error', err: { message: 'Broken somewhere', stack: '' } })
    const messages = () => Promise.all(Object.values(pages).map(async (page) => (await page.locator('vite-error-overlay .message-body').allTextContents()).join().trim()))
    await eventually(async () => expect(await messages()).toEqual(['Broken somewhere', 'Broken somewhere', 'Broken somewhere']))
  })
})

describe.skipIf(BROWSER_PATH === undefined)("a story, with the app's own Vite config", () => {
  let root: string
  let server: MelzinServer
  let browser: Browser

  beforeAll(async () => {
    root = await makeProject({
      'vite.config.js': "import { svelte } from '@sveltejs/vite-plugin-svelte'\nexport default { plugins: [svelte()] }\n",
      'melzin.config.js': 'export default { viteConfig: true }\n',
      'src/Note.svelte': NOTE('{text} {clicks}'),
      'src/Note.stories.js': NOTE_STORIES('First'),
      ...CARDS,
      ...SIGNS,
      ...BROKEN_VIEWS,
      ...SLOWS,
      ...WORKING,
    })
    await mkdir(join(root, 'node_modules', '@sveltejs'))
    const plugin = join('node_modules', '@sveltejs', 'vite-plugin-svelte')
    await symlink(await realpath(join(import.meta.dir, '..', plugin)), join(root, plugin))
    server = await serveProject(root)
    browser = await launchBrowser()
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('a component its Svelte swaps in place loads the frames that use it again, so their stories render from the start', async () => {
    const page = await browser.newPage()
    await openFrame(page, server, 'src/Note.stories.js', 'Clicked')
    await page.evaluate(() => Object.assign(window, { marker: true }))
    await writeFile(join(root, 'src', 'Note.svelte'), NOTE('{text}! {clicks}'))
    await eventually(async () => expect(await page.evaluate(() => 'marker' in window)).toBe(false))
    await eventually(async () => expect(await readFrame(page)).toMatchObject({ status: 'ready', text: 'First! 1' }))
  })

  test('a view saved that starts to ask about a callback its story leaves out, or stops, shows so in place', () => savesOfCard(root, server, browser))

  test("a component's own styles show as saved, not as in the save before", () => savesOfSign(root, server, browser))

  test('what a story could not load as its frame opened shows once it is put right, or written', () => putRight(root, server, browser))

  test("a worker's file saved has the pages load again, as nothing else starts the worker anew", async () => {
    const page = await browser.newPage()
    await openFrame(page, server, 'src/Working.stories.js', 'Plain')
    for (const text of ['One', 'Two']) {
      await writeFile(join(root, 'src', 'work.js'), WORK(text))
      await eventually(async () => expect((await readFrame(page)).text).toBe(text), 5000)
    }
    await page.close()
  })

  test('a save reaches a page open on the component when something else asks for the component first', async () => {
    const page = await browser.newPage()
    await openFrame(page, server, 'src/Slow.stories.js', 'Plain')
    for (const text of ['Two', 'Three', 'Four']) {
      await writeFile(join(root, 'src', 'Slow.svelte'), SLOW(text))
      // As another canvas would, or a command: from before the server hears of the save until it's told the pages
      const until = Date.now() + 1000
      while (Date.now() < until) await (await fetch(new URL('/src/Slow.svelte', server.url), { headers: { 'Sec-Fetch-Dest': 'script' } })).text()
      await eventually(async () => expect((await readFrame(page)).text).toBe(text), 5000)
    }
    await page.close()
  })
})

describe.skipIf(BROWSER_PATH === undefined)('the canvas, as files are saved', () => {
  let root: string
  let server: MelzinServer
  let browser: Browser
  let canvas: Page

  beforeAll(async () => {
    root = await makeProject(PROJECT)
    server = await serveProject(root)
    browser = await launchBrowser()
    canvas = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage()
    await canvas.goto(server.url)
    // Every page loaded, and the stories ready
    await canvas.waitForFunction(() => {
      const iframes = [...document.querySelectorAll('iframe')]
      return (
        iframes.length === 5 &&
        iframes.every((iframe) => iframe.contentDocument?.readyState === 'complete' && !['loading', 'rendering', 'playing'].includes(iframe.contentDocument.documentElement.dataset.melzinStatus ?? ''))
      )
    })
    await mark()
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  /** Marks the canvas and each page in it: a mark is gone once its page loads again. */
  const mark = () =>
    canvas.evaluate(() => {
      Object.assign(window, { marker: true })
      for (const iframe of document.querySelectorAll('iframe')) Object.assign(iframe.contentWindow!, { marker: true })
    })
  /** The pages loaded again since they were marked, by their design's name; the canvas's own as "canvas". */
  const loadedAgain = () =>
    canvas.evaluate(() => [
      ...('marker' in window ? [] : ['canvas']),
      ...[...document.querySelectorAll('iframe')].filter((iframe) => !('marker' in iframe.contentWindow!)).map((iframe) => iframe.title),
    ])
  const textOf = (name: string) => canvas.frameLocator(`iframe[title="${name}"]`).locator('body').innerText()
  const colorOf = (name: string) => canvas.frameLocator(`iframe[title="${name}"]`).locator('p').evaluate((p) => getComputedStyle(p).color)

  test("a story saved shows in its frames, and no page loads again, the canvas's nor the others'", async () => {
    await writeFile(join(root, 'src', 'Note.stories.js'), NOTE_STORIES('Second'))
    await eventually(async () => expect([await textOf('Typical'), await textOf('Clicked')]).toEqual(['Second 0', 'Second 1']))
    expect(await loadedAgain()).toEqual([])
  })

  test("an HTML design's page loads again when a file it used is saved, and no other page does", async () => {
    await writeFile(join(root, 'design', 'styles.css'), 'p { color: rgb(0, 0, 255) }\n')
    await eventually(async () => expect(await colorOf('Home')).toBe('rgb(0, 0, 255)'))
    expect(await loadedAgain()).toEqual(['Home'])
    await mark()
    await writeFile(join(root, 'design', 'about.html'), PROJECT['design/about.html'].replace('<p>About</p>', '<p>About us</p>'))
    await eventually(async () => expect(await textOf('About')).toBe('About us'))
    expect(await loadedAgain()).toEqual(['About'])
    await mark()
    // One that the page in its <iframe> used
    await writeFile(join(root, 'design', 'inner.css'), 'p { color: rgb(0, 0, 255) }\n')
    await eventually(async () => expect(await loadedAgain()).toEqual(['About']))
    await mark()
  })

  test('a story file added shows on the canvas, an HTML design renamed shows its name, and a file removed takes its designs away', async () => {
    const names = () => canvas.evaluate(() => [...document.querySelectorAll('.label')].map((label) => label.textContent).toSorted())
    await writeFile(join(root, 'src', 'Second.stories.js'), "import Other from './Other.svelte'\nexport default { component: Other }\nexport const Hello = {}\n")
    await eventually(async () => expect(await names()).toEqual(['About', 'Clicked', 'Hello', 'Home', 'Plain', 'Typical']))
    await writeFile(join(root, 'design', 'home.html'), PROJECT['design/home.html'].replace('<title>Home</title>', '<title>Welcome</title>'))
    await eventually(async () => expect(await names()).toEqual(['About', 'Clicked', 'Hello', 'Plain', 'Typical', 'Welcome']))
    await rm(join(root, 'src', 'Second.stories.js'))
    await eventually(async () => expect(await names()).toEqual(['About', 'Clicked', 'Plain', 'Typical', 'Welcome']))
    expect(await loadedAgain()).not.toContain('canvas')
  })

  test("a page that loaded while its story was away shows it once it's back, as at the next file to change", async () => {
    const plain = canvas.frameLocator('iframe[title="Plain"]').locator('body')
    const away = /__melzin\/frame\?file=src\/Other/
    await canvas.route(away, (route) => route.fulfill({ status: 404, contentType: 'text/html', body: '<p>Gone</p>' }))
    await plain.evaluate(() => location.reload())
    await eventually(async () => expect(await plain.innerText()).toBe('Gone'))
    await canvas.unroute(away)
    await mark()
    await writeFile(join(root, 'notes.txt'), 'A note\n')
    await eventually(async () => expect(await plain.innerText()).toBe('Other'))
    expect(await loadedAgain()).toEqual(['Plain'])
    await mark()
  })

  test('stories that type at the same time each keep all of their text, and whoever searches the canvas keeps the keyboard', async () => {
    const field = (label: string) => `<label>${label} <input></label><dialog><input></dialog>\n`
    await writeFile(join(root, 'src', 'Field.svelte'), field('Email'))
    await writeFile(
      join(root, 'src', 'Field.stories.js'),
      "import Field from './Field.svelte'\nexport default { component: Field }\nconst play = ({ canvas, userEvent }) => userEvent.type(canvas.getByRole('textbox'), 'ana@example.com')\n" +
        'export const One = { play }\nexport const Other = { play }\n',
    )
    const pages = ['One', 'Other'].map((name) => canvas.frameLocator(`iframe[title="${name}"]`))
    /** Each one's label, what's typed in it, and whether its page says the field has the focus. */
    const typed = () =>
      Promise.all(
        pages.map((page) =>
          page.locator('label').evaluate((label) => {
            const input = label.querySelector('input')!
            return `${label.textContent.trim()}: ${input.value}${document.activeElement === input ? ', focused' : ''}`
          }),
        ),
      )
    await eventually(async () => expect(await typed()).toEqual(Array(2).fill('Email: ana@example.com, focused')))
    // Saved, they type again at once
    await canvas.locator('#search').focus()
    await writeFile(join(root, 'src', 'Field.svelte'), field('Address'))
    await canvas.keyboard.type('other', { delay: 60 })
    await eventually(async () => expect(await typed()).toEqual(Array(2).fill('Address: ana@example.com, focused')))
    await canvas.keyboard.type(' one')
    expect(await canvas.locator('#search').inputValue()).toBe('other one')
    await canvas.locator('#search').fill('')
  })

  test("a dialog that opens in a page gets the page's focus, not the keyboard, whether the canvas's window is in use or not", async () => {
    const open = async (name: string) => {
      const dialog = canvas.frameLocator(`iframe[title="${name}"]`).locator('dialog')
      await dialog.evaluate((dialog) => (dialog as HTMLDialogElement).showModal())
      return dialog.locator('input').evaluate((input) => document.activeElement === input)
    }
    const keyboard = () => canvas.evaluate(() => `${document.activeElement?.id}, ${document.hasFocus() ? 'in use' : 'not in use'}`)
    await canvas.locator('#search').focus()
    expect(await open('One')).toBe(true)
    expect(await keyboard()).toBe('search, in use')
    // As beside an editor: the browser sends no focus events then
    const devtools = await canvas.context().newCDPSession(canvas)
    await devtools.send('Emulation.setFocusEmulationEnabled', { enabled: false })
    const editor = await canvas.context().newPage()
    await editor.bringToFront()
    await eventually(async () => expect(await keyboard()).toBe('search, not in use'))
    expect(await open('Other')).toBe(true)
    expect(await keyboard()).toBe('search, not in use')
    await editor.close()
    await devtools.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await devtools.detach()
  })

  test("a field that asks for the focus as its page loads gets the page's, and the canvas keeps the keyboard for its keys", async () => {
    await canvas.locator('#search').blur() // nothing on the canvas has it, or the browser would leave the field alone
    await writeFile(join(root, 'src', 'Asking.svelte'), '<label>Title <input autofocus></label>\n')
    await writeFile(join(root, 'src', 'Asking.stories.js'), "import Asking from './Asking.svelte'\nexport default { component: Asking }\nexport const Asks = {}\n")
    const field = canvas.frameLocator('iframe[title="Asks"]').locator('input')
    await eventually(async () => expect(await field.evaluate((input) => document.activeElement === input)).toBe(true))
    await eventually(async () => expect(await canvas.evaluate(() => document.activeElement?.localName)).toBe('body'))
    await canvas.keyboard.press('?')
    expect(await canvas.locator('#help').isVisible()).toBe(true)
    await canvas.keyboard.press('Escape')
    await rm(join(root, 'src', 'Asking.stories.js'))
  })

  test('zoomed out, the picture of a design whose files were saved is made again, those of the page in its <iframe> among them', async () => {
    const board = (await (await fetch(new URL(BOARD_PATH, server.url))).json()) as Board
    const typical = canvas.locator(`.frame[data-id=${JSON.stringify(board.designs.find((design) => design.name === 'Typical')!.id)}]`)
    while (Number.parseInt(await canvas.locator('#zoom').inputValue(), 10) >= 25) await canvas.locator('#zoom-out').click()
    await canvas.waitForFunction(() => [...document.querySelectorAll('.frame')].every((frame) => frame.classList.contains('is-picture')), null, { timeout: 20_000 })
    const before = await typical.locator('.picture').getAttribute('src')
    await writeFile(join(root, 'src', 'Note.svelte'), NOTE('{text}, again {clicks}'))
    await eventually(async () => expect(await typical.locator('.picture').getAttribute('src')).not.toBe(before), 20_000)
    expect(await typical.evaluate((frame) => frame.classList.contains('is-picture'))).toBe(true)
    const kept = JSON.parse(await readFile(join(root, 'node_modules', '.cache', 'melzin', 'pictures', 'index.json'), 'utf8')) as { pictures: Record<string, { deps: object }> }
    const [, about] = Object.entries(kept.pictures).find(([key]) => key.includes('about.html'))!
    expect(Object.keys(about.deps)).toEqual(['design/about.html', 'design/inner.css'])
  })
})

describe('what the server tells the canvases', () => {
  let root: string
  let server: MelzinServer

  beforeAll(async () => {
    root = await makeProject(PROJECT)
    server = await serveProject(root)
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('each file saved, with the files saved with it; and the board, when it changed', async () => {
    await fetch(new URL(BOARD_PATH, server.url)) // a canvas has it
    const abort = new AbortController()
    const response = await fetch(new URL(EVENTS_PATH, server.url), { signal: abort.signal })
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
    let text = ''
    /** The board's and the files' events told so far. */
    const heard: string[] = []
    const listening = (async () => {
      for (;;) {
        const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }))
        if (done) return
        text += value
        let end: number
        while ((end = text.indexOf('\n\n')) >= 0) {
          const message = text.slice(0, end)
          text = text.slice(end + 2)
          const event = /^event: (.*)$/m.exec(message)?.[1]
          const data = JSON.parse(/^data: (.*)$/m.exec(message)?.[1] ?? 'null') as { files?: string[] }
          if (event === 'board') heard.push('board')
          if (event === 'files') heard.push(`files: ${data.files?.toSorted().join(', ')}`)
        }
      }
    })()
    try {
      await writeFile(join(root, 'src', 'app.css'), 'body { margin: 1px }\n')
      await eventually(async () => expect(heard).toEqual(['files: /src/app.css']))
      heard.length = 0
      await writeFile(join(root, 'src', 'More.stories.js'), "import Other from './Other.svelte'\nexport default { component: Other }\nexport const More = {}\n")
      await writeFile(join(root, 'src', 'Other.svelte'), '<p class="other">Another</p>\n')
      await eventually(async () => expect(heard).toEqual(['board', 'files: /src/More.stories.js, /src/Other.svelte']))
    } finally {
      abort.abort()
      await listening
    }
  })
})

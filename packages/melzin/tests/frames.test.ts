// Frames in a real browser: each story from its URL, built from the fixture's own component files
// with its preview file, on Melzin's own Vite server. A frame also says where an element is written.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { chmod, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { startServer, type MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, eventually, launchBrowser, makeProject, openFrame, readFrame, runCli, serve, styleOf } from './helpers.ts'

// A cold CI runner takes seconds to start a browser, and Vite to prebundle Svelte for a fixture.
setDefaultTimeout(TEST_TIMEOUT)

describe.skipIf(BROWSER_PATH === undefined)('frames', () => {
  let browser: Browser
  let page: Page

  beforeAll(async () => {
    browser = await launchBrowser()
    page = await browser.newPage()
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await browser?.close()
  }, HOOK_TIMEOUT)

  describe('a plain Svelte app with a preview file', () => {
    let server: MelzinServer
    beforeAll(async () => {
      server = await serve('app')
    }, HOOK_TIMEOUT)
    afterAll(() => server?.close(), HOOK_TIMEOUT)

    test('every story has a frame URL in the index', async () => {
      const index = await (await fetch(new URL('/__melzin/index.json', server.url))).json()
      const poll = index.stories.filter((story: { file: string }) => story.file === 'src/Poll.stories.ts')
      expect(poll.map((story: { story: string; url: string }) => [story.story, story.url])).toEqual([
        ['AsDesigned', '/__melzin/frame?file=src/Poll.stories.ts&story=AsDesigned'],
        ['Empty', '/__melzin/frame?file=src/Poll.stories.ts&story=Empty'],
        ['LongQuestion', '/__melzin/frame?file=src/Poll.stories.ts&story=LongQuestion'],
        ['AfterVoting', '/__melzin/frame?file=src/Poll.stories.ts&story=AfterVoting'],
      ])
      expect(index.preview).toBe('melzin.preview.ts')
      expect(index.problems).toEqual([{ file: 'src/NoDefault.stories.ts', message: 'it has no default export: export default { component: YourComponent }' }])
    })

    test('renders the component with the merged args, the global styles and the preview decorator', async () => {
      const frame = await openFrame(page, server, 'src/Poll.stories.ts', 'AsDesigned')
      expect(frame.status).toBe('ready')
      expect(frame.title).toBe('As Designed · src/Poll')
      expect(frame.story).toEqual({ id: 'src-poll--as-designed', file: 'src/Poll.stories.ts', story: 'AsDesigned', name: 'As Designed', title: 'src/Poll' })
      expect(frame.text).toBe('What should we eat at the next team meetup? Pizza 3 Vote Tacos 1 Vote')
      expect(await styleOf(page, 'body', 'background-color')).toBe('rgb(255, 248, 235)')
      expect(await styleOf(page, 'h1', 'color')).toBe('rgb(217, 119, 6)') // the component's <style>, with the app's --brand
      expect(await page.locator('#melzin-root > [data-layer="preview"] > .poll').getAttribute('data-tone')).toBe('warm') // args from the preview
    })

    test('a story overrides the args it names', async () => {
      expect((await openFrame(page, server, 'src/Poll.stories.ts', 'Empty')).text).toBe('What should we eat at the next team meetup? No options yet.')
      const long = await openFrame(page, server, 'src/Poll.stories.ts', 'LongQuestion')
      expect(long.title).toBe('Very long question · src/Poll')
      expect(long.text).toStartWith('What should we eat, keeping in mind that half the team is vegetarian?')
    })

    test('play runs after mount with canvas and userEvent, and an unset callback logs', async () => {
      const frame = await openFrame(page, server, 'src/Poll.stories.ts', 'AfterVoting')
      expect(frame.status).toBe('ready')
      expect(frame.text).toEndWith('Thanks for voting for Tacos!')
      expect(frame.events).toEqual([
        { type: 'call', seq: 1, time: expect.any(Number), render: 1, play: true, name: 'vote', prop: 'onvote', args: [{ optionId: 'tacos' }], shown: '{ optionId: "tacos" }' },
      ])
    })

    test('clicking in a ready frame logs too', async () => {
      const logs: string[] = []
      const listener = (message: { text(): string }) => void logs.push(message.text())
      page.on('console', listener)
      await openFrame(page, server, 'src/Poll.stories.ts', 'AsDesigned')
      await page.getByRole('button', { name: 'Vote for Pizza' }).click()
      page.off('console', listener)
      expect((await readFrame(page)).events).toEqual([
        { type: 'call', seq: 1, time: expect.any(Number), render: 1, play: false, name: 'vote', prop: 'onvote', args: [{ optionId: 'pizza' }], shown: '{ optionId: "pizza" }' },
      ])
      expect(logs).toContain('[melzin] vote {optionId: pizza}')
    })

    test('step labels parts of play, and a callback the story sets runs, logged', async () => {
      const filled = await openFrame(page, server, 'src/Form.stories.ts', 'Filled')
      expect(filled.text).toEndWith('Subscribed ana@example.com')
      const submitted = { type: 'call' as const, seq: 1, time: expect.any(Number), render: 1, play: true, name: 'submit', prop: 'onsubmit', args: [{ email: 'ana@example.com' }], shown: '{ email: "ana@example.com" }' }
      expect(filled.events).toEqual([submitted])
      const own = await openFrame(page, server, 'src/Form.stories.ts', 'OwnCallback')
      expect(own.events).toEqual([submitted])
      expect(await page.evaluate(() => (window as unknown as { submitted: string }).submitted)).toBe('ana@example.com')
    })

    test('decorators stack from the story outward, as in Storybook', async () => {
      await openFrame(page, server, 'src/Label.stories.ts', 'Stacked')
      const layers = await page.locator('#melzin-root [data-layer], #melzin-root [data-name]').evaluateAll((elements) =>
        elements.map((element) => element.getAttribute('data-layer') ?? element.getAttribute('data-name')),
      )
      expect(layers).toEqual(['preview', 'file', 'story outer', 'story inner'])
      expect((await openFrame(page, server, 'src/Label.stories.ts', 'NewArgs')).text).toBe('From a decorator')
      expect((await openFrame(page, server, 'src/Label.stories.ts', 'PassedThrough')).text).toBe('Hello')
      expect(await page.locator('[data-name]').count()).toBe(1)
    })

    test("the preview file's context reaches the component, and can follow parameters", async () => {
      expect((await openFrame(page, server, 'src/Greeting.stories.ts', 'FromPreview')).text).toBe('Hello from the preview, Ana!')
      expect((await openFrame(page, server, 'src/Greeting.stories.ts', 'FromParameters')).text).toBe('Olá, Ana!')
    })

    test('the clock is frozen and randomness seeded, the same on every load', async () => {
      const values = async (story: string) => JSON.parse((await openFrame(page, server, 'src/Clock.stories.ts', story)).text)
      const frozen = await values('Frozen')
      expect(frozen).toMatchObject({
        iso: '2026-01-15T12:00:00.000Z',
        now: Date.UTC(2026, 0, 15, 12),
        called: 'string',
        parsed: '2020-02-02T00:00:00.000Z',
        isDate: true,
      })
      expect(await values('Frozen')).toEqual(frozen)
      const other = await values('Other')
      expect(other.iso).toBe(frozen.iso)
      expect([other.random, other.uuid, other.bytes]).not.toEqual([frozen.random, frozen.uuid, frozen.bytes])
      expect((await values('Moved')).iso).toBe('2030-05-01T08:00:00.000Z')
    })

    test('a story that throws while it renders shows and records the error', async () => {
      const frame = await openFrame(page, server, 'src/Broken.stories.ts', 'MissingProps')
      expect(frame.status).toBe('error')
      expect(frame.error).toStartWith("TypeError: Cannot read properties of undefined (reading 'length')")
      expect(frame.error).toContain('Broken.svelte')
      expect(await page.locator('melzin-error').getAttribute('role')).toBe('alert')
    })

    test('a failing play stops the frame at the error', async () => {
      const frame = await openFrame(page, server, 'src/Form.stories.ts', 'FailingPlay')
      expect(frame.status).toBe('error')
      expect(frame.error).toStartWith('TestingLibraryElementError: Unable to find an accessible element with the role "button" and name "Unsubscribe"')
      // Over whatever the view shows over everything
      const over = await page.evaluate(() => {
        document.body.insertAdjacentHTML('beforeend', '<div style="position: fixed; inset: 0; z-index: 2147483646"></div>')
        return document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.localName
      })
      expect(over).toBe('melzin-error')
    })

    test.each([
      ['src/Mistakes.stories.ts', 'Csf2', 'Csf2 in src/Mistakes.stories.ts is a function, a CSF 2 story.'],
      ['src/Mistakes.stories.ts', 'WithRender', "The story WithRender sets render, which Melzin doesn't support yet."],
      ['src/Mistakes.stories.ts', 'SilentDecorator', "The story SilentDecorator's decorator 1 returned nothing."],
      ['src/Mistakes.stories.ts', 'NotAnObject', "NotAnObject in src/Mistakes.stories.ts isn't a story"],
      ['src/Mistakes.stories.ts', 'sampleText', 'src/Mistakes.stories.ts has no story named sampleText. Its stories: Csf2, NotAnObject, SilentDecorator, WithRender.'],
      ['src/NoDefault.stories.ts', 'Lonely', 'src/NoDefault.stories.ts has no default export.'],
    ])('%s %s explains what is wrong', async (file, story, message) => {
      const frame = await openFrame(page, server, file, story)
      expect(frame.status).toBe('error')
      expect(frame.error).toStartWith(message)
    })

    test("a file that isn't a story file gets a 404 frame that says so", async () => {
      const response = await page.goto(new URL('/__melzin/frame?file=src/Poll.svelte&story=AsDesigned', server.url).href)
      expect(response?.status()).toBe(404)
      const frame = await readFrame(page)
      expect(frame.status).toBe('error')
      expect(frame.error).toStartWith('src/Poll.svelte isn\'t a story file. Story files match **/*.stories.{ts,js}. The story files are: src/Broken.stories.ts,')
    })

    test('the canvas shows every story in its frame, at each size and in each theme', async () => {
      await page.goto(server.url)
      await page.waitForFunction(() => document.title !== 'Melzin')
      expect(await page.title()).toBe('fixture-app · Melzin')
      const board = (await (await fetch(new URL('/__melzin/board.json', server.url))).json()) as { designs: { id: string; name: string; url: string }[] }
      const question = board.designs.find((design) => design.name === 'Very long question · mobile · dark')!
      expect(question.url).toBe('/__melzin/frame?file=src/Poll.stories.ts&story=LongQuestion&theme=dark')
      await page.locator(`.frame[data-id=${JSON.stringify(question.id)}]`).waitFor({ state: 'attached' })
      // Three sizes, two themes; one story shows only in light
      const stories = (await (await fetch(new URL('/__melzin/index.json', server.url))).json()).stories.length
      expect(await page.locator('.frame').count()).toBe(stories * 6 - 3)
    })
  })

  describe('an app laid out like Meteor, with no Vite config and no Melzin config', () => {
    let server: MelzinServer
    beforeAll(async () => {
      server = await serve('meteor')
    }, HOOK_TIMEOUT)
    afterAll(() => server?.close(), HOOK_TIMEOUT)

    test('renders its stories with its /imports/… modules, its global styles and its public/ files', async () => {
      const failed: string[] = []
      const listener = (response: { status(): number; url(): string }) => void (response.status() >= 400 && failed.push(response.url()))
      page.on('response', listener)
      const frame = await openFrame(page, server, 'imports/ui/MemberCard.stories.ts', 'AsDesigned')
      page.off('response', listener)
      expect(frame.status).toBe('ready')
      expect(frame.text).toBe('AS Ana Souza Follow')
      expect(failed).toEqual([])
      expect(await styleOf(page, 'body', 'background-color')).toBe('rgb(28, 16, 7)') // client/main.css
      expect(await styleOf(page, '.member', 'background-color')).toBe('rgb(255, 243, 214)') // its --card variable
      expect(await page.evaluate(() => [...document.fonts].map((font) => `${font.family} ${font.status}`))).toEqual(['Fixture Sans loaded'])
      expect(await page.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(48) // /avatar.svg from public/
    })

    test('its other stories and their callbacks', async () => {
      expect((await openFrame(page, server, 'imports/ui/MemberCard.stories.ts', 'Following')).text).toBe('AS Ana Souza Following')
      expect((await openFrame(page, server, 'imports/ui/MemberCard.stories.ts', 'LongName')).text).toBe('MA Maria Aparecida dos Santos Albuquerque Follow')
      await page.getByRole('button', { name: 'Follow' }).click()
      expect((await readFrame(page)).events).toMatchObject([{ type: 'call', name: 'follow', prop: 'onfollow', args: [{ handle: 'maria' }], play: false }])
    })
  })

  describe('a config that places the stories, the preview file, aliases and the public folder', () => {
    let server: MelzinServer
    beforeAll(async () => {
      server = await serve('configured')
    }, HOOK_TIMEOUT)
    afterAll(() => server?.close(), HOOK_TIMEOUT)

    test('finds only the stories its globs name', () => {
      expect(server.index.stories().map((story) => `${story.file}#${story.story}`)).toEqual(['stories/Badge.stories.js#Default'])
    })

    test('renders with its alias, preview file, static folder and extra Vite config', async () => {
      const frame = await openFrame(page, server, 'stories/Badge.stories.js', 'Default')
      expect(frame.status).toBe('ready')
      expect(frame.title).toBe('Default · Design system/Badge')
      expect(frame.text).toBe('New from melzin.config.js')
      expect(await styleOf(page, '.badge', 'color')).toBe('rgb(0, 128, 0)')
      expect(await page.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(12)
    })
  })

  describe("an app whose stories need its own Vite config", () => {
    test("isn't given it by default", async () => {
      const server = await serve('vite-app')
      try {
        const frame = await openFrame(page, server, 'src/Banner.stories.ts', 'Default')
        expect(frame.status).toBe('error')
        expect(frame.error).toStartWith('TypeError: Failed to fetch dynamically imported module: ')
        expect(frame.error).toContain("The browser couldn't load the story file, or a module it imports. Vite says why over this frame")
      } finally {
        await server.close()
      }
    })

    test('gets it with viteConfig, without a second Svelte plugin', async () => {
      const server = await serve('vite-app', { config: { viteConfig: true } })
      try {
        const frame = await openFrame(page, server, 'src/Banner.stories.ts', 'Default')
        expect(frame.status).toBe('ready')
        expect(frame.text).toBe("Hello from the app's Vite config")
        const svelte = server.vite.config.plugins.filter((plugin) => plugin.name === 'vite-plugin-svelte:config')
        expect(svelte).toHaveLength(1)
        expect(server.vite.config.server.port).not.toBe(5999)
      } finally {
        await server.close()
      }
    })

    test('can extend it with a function', async () => {
      const server = await serve('vite-app', {
        config: {
          vite: (config) => ({ ...config, plugins: [...(config.plugins ?? []), { name: 'greeting', resolveId: (id) => (id === 'virtual:greeting' ? '\0greeting' : undefined), load: (id) => (id === '\0greeting' ? 'export default "From a vite function"' : undefined) }] }),
        },
      })
      try {
        expect((await openFrame(page, server, 'src/Banner.stories.ts', 'Default')).text).toBe('From a vite function')
      } finally {
        await server.close()
      }
    })
  })

  describe("the on… props a story doesn't set", () => {
    // A chore whose Delete button only shows with `ondelete`, which closes itself without `oncancel` or `onskip`
    const CHORE = `<script lang="ts">
  let { title, ondone, onrename, ondelete, oncancel, onskip = () => (isOpen = false), onlyStep }: {
    title: string
    ondone: () => void
    onrename?: () => void
    ondelete?: () => void
    oncancel?: () => void
    onskip?: () => void
    onlyStep?: boolean
  } = $props()
  let isOpen = $state(true)
  const cancel = $derived(oncancel ?? (() => (isOpen = false)))
</script>

<h1>{title}{onlyStep ? ', the only step' : ''}</h1>
{#if isOpen}
  <button onclick={() => ondone()}>Done</button>
  <button onclick={() => onrename?.()}>Rename</button>
  {#if ondelete}<button onclick={() => ondelete()}>Delete</button>{/if}
  <button onclick={() => cancel()}>Cancel</button>
  <button onclick={() => onskip()}>Skip</button>
{/if}
`
    const STORIES = `import Chore from './Chore.svelte'
export default { component: Chore, args: { title: 'Dishes' } }
export const Typical = {}
export const WithAll = { args: { ondelete: () => {}, oncancel: () => {}, onskip: () => {}, onlyStep: true } }
export const Changed = {
  play: async ({ args, canvas, updateArgs, resetArgs }) => {
    const seen = []
    const look = () => seen.push([typeof args.ondelete, canvas.queryByRole('button', { name: 'Delete' }) !== null])
    look()
    await updateArgs({ ondelete: () => {} })
    look()
    await resetArgs()
    look()
    Object.assign(window, { seen })
  },
}
`
    let root: string
    let server: MelzinServer
    beforeAll(async () => {
      root = await makeProject({ 'melzin.config.js': 'export default {}\n', 'src/Chore.svelte': CHORE, 'src/Chore.stories.js': STORIES })
      server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    }, HOOK_TIMEOUT)
    afterAll(async () => {
      await server?.close()
      if (root !== undefined) await rm(root, { recursive: true, force: true })
    }, HOOK_TIMEOUT)

    const click = (name: string) => page.getByRole('button', { name }).click()
    const called = async () => (await readFrame(page)).events.map((event) => event.type === 'call' && event.prop)

    test("aren't there when the view asks about an optional one, or it's no callback, and any other logs", async () => {
      expect((await openFrame(page, server, 'src/Chore.stories.js', 'Typical')).text).toBe('Dishes Done Rename Cancel Skip')
      await click('Done')
      await click('Rename')
      await click('Cancel')
      expect((await readFrame(page)).text).toBe('Dishes') // closed by the view itself
      expect(await called()).toEqual(['ondone', 'onrename'])
    })

    test("aren't there when their default does something, which runs", async () => {
      await openFrame(page, server, 'src/Chore.stories.js', 'Typical')
      await click('Skip')
      expect((await readFrame(page)).text).toBe('Dishes')
      expect(await called()).toEqual([])
    })

    test('are there in a story that sets them, logged', async () => {
      const all = 'Dishes, the only step Done Rename Delete Cancel Skip'
      expect((await openFrame(page, server, 'src/Chore.stories.js', 'WithAll')).text).toBe(all)
      await click('Delete')
      await click('Cancel')
      await click('Skip')
      expect((await readFrame(page)).text).toBe(all)
      expect(await called()).toEqual(['ondelete', 'oncancel', 'onskip'])
    })

    test("come and go with play's updateArgs and resetArgs", async () => {
      expect((await openFrame(page, server, 'src/Chore.stories.js', 'Changed')).status).toBe('ready')
      expect(await page.evaluate(() => (window as unknown as { seen: unknown }).seen)).toEqual([
        ['undefined', false],
        ['function', true],
        ['undefined', false],
      ])
    })
  })

  describe("the preview file's styles, and a stylesheet that a view loads", () => {
    let root: string
    let server: MelzinServer
    beforeAll(async () => {
      root = await makeProject({
        'melzin.preview.js': "import './app.css'\n",
        'app.css': 'h1 { color: rgb(1, 1, 1) }\n',
        'src/card.css': 'h1 { color: rgb(2, 2, 2) }\n',
        'src/Card.svelte': "<script>\n  import './card.css'\n</script>\n\n<h1>Card</h1>\n",
        'src/Card.stories.js': "import Card from './Card.svelte'\nexport default { component: Card }\nexport const AsDesigned = {}\n",
      })
      // As one that Tailwind compiles is the first time, which looking for the themes would have done before
      const slow = { name: 'slow', transform: { filter: { id: /app\.css/ }, handler: () => Bun.sleep(500).then(() => undefined) } }
      server = await serve('.', { root, config: { themes: false, vite: { plugins: [slow] } } })
    }, HOOK_TIMEOUT)
    afterAll(async () => {
      await server?.close()
      if (root !== undefined) await rm(root, { recursive: true, force: true })
    }, HOOK_TIMEOUT)

    test("the view's comes last, however long the project's take to compile", async () => {
      expect((await openFrame(page, server, 'src/Card.stories.js', 'AsDesigned')).status).toBe('ready')
      expect(await styleOf(page, 'h1', 'color')).toBe('rgb(2, 2, 2)')
    })

    test('and in the frame open, which starts again once a save of the preview file has it load another, and for no other save', async () => {
      const looks = async () => ({ text: (await readFrame(page)).text, spacing: await styleOf(page, 'h1', 'letter-spacing'), color: await styleOf(page, 'h1', 'color'), isInPlace: await page.evaluate(() => 'marker' in window) })
      const expectLooks = (text: string, spacing: string, isInPlace: boolean) => eventually(async () => expect(await looks()).toEqual({ text, spacing, color: 'rgb(2, 2, 2)', isInPlace }), 5000)
      await page.evaluate(() => Object.assign(window, { marker: true }))
      await writeFile(join(root, 'app.css'), 'h1 { color: rgb(1, 1, 1); letter-spacing: 1px }\n')
      await expectLooks('Card', '1px', true)
      // The project's stylesheet has changed since the page loaded it, as Tailwind's does with each save of a view
      await writeFile(join(root, 'src/Card.svelte'), "<script>\n  import './card.css'\n</script>\n\n<h1>A card</h1>\n")
      await expectLooks('A card', '1px', true)
      await writeFile(join(root, 'melzin.preview.js'), "import './app.css'\n\nexport default {}\n")
      await Bun.sleep(1000)
      await expectLooks('A card', '1px', true)
      await writeFile(join(root, 'more.css'), 'h1 { color: rgb(3, 3, 3); letter-spacing: 3px }\n')
      await writeFile(join(root, 'melzin.preview.js'), "import './app.css'\nimport './more.css'\n")
      await expectLooks('A card', '3px', false)
    })
  })

  describe('a view that fills the window with height: 100%', () => {
    let root: string
    let server: MelzinServer
    beforeAll(async () => {
      root = await makeProject({
        'melzin.preview.js': "import './src/app.css'\n",
        'src/app.css': 'html, body { height: 100%; margin: 0; }\n',
        'src/Shell.svelte': '<div class="shell"><header>Top</header><main>Middle</main></div>\n\n<style>\n  .shell { display: flex; flex-direction: column; height: 100%; }\n  main { flex: 1; }\n</style>\n',
        'src/Shell.stories.js': "import Shell from './Shell.svelte'\nexport default { component: Shell, parameters: { layout: 'fullscreen' } }\nexport const Screen = {}\n",
        'src/Card.svelte': '<div class="card">A card</div>\n\n<style>\n  .card { height: 100%; }\n</style>\n',
        'src/Card.stories.js': "import Card from './Card.svelte'\nexport default { component: Card }\nexport const InItsCell = {}\n",
      })
      server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    }, HOOK_TIMEOUT)
    afterAll(async () => {
      await server?.close()
      if (root !== undefined) await rm(root, { recursive: true, force: true })
    }, HOOK_TIMEOUT)

    const heights = (selector: string) => page.evaluate((selector) => ({ window: innerHeight, view: document.querySelector(selector)!.getBoundingClientRect().height }), selector)

    test('fills a fullscreen story\'s frame, as in <body>', async () => {
      expect((await openFrame(page, server, 'src/Shell.stories.js', 'Screen')).status).toBe('ready')
      const { window, view } = await heights('.shell')
      expect(view).toBe(window)
      expect((await heights('main')).view).toBeGreaterThan(window / 2)
    })

    test('is as tall as it renders in any other story, as a card in its cell is', async () => {
      expect((await openFrame(page, server, 'src/Card.stories.js', 'InItsCell')).status).toBe('ready')
      const { window, view } = await heights('.card')
      expect(view).toBeGreaterThan(0)
      expect(view).toBeLessThan(window / 4)
    })
  })

  describe('a story with a time zone', () => {
    // A view that shows a local time in each way, with formatters it makes as its module loads
    const VIEW = [
      '<script module>',
      "  const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })",
      "  const { format: clock } = new Intl.DateTimeFormat('en-GB', { timeStyle: 'short' })",
      '</script>',
      '',
      '<script>',
      '  let { at } = $props()',
      '  const date = $derived(new Date(at))',
      '</script>',
      '',
      "<p class=\"when\">{day.format(date)} {clock(date)}, {date.getHours()}h, now {new Date().toLocaleTimeString('en-GB')}</p>",
      '',
    ].join('\n')
    const stories = (settings: string) =>
      [
        "import When from './When.svelte'",
        '// Made as the file runs: like a date in its args, by the clock, and as a date library asks for the time zone',
        'globalThis.made = {',
        '  noon: new Date(2018, 10, 4, 12).toISOString(),',
        '  ran: new Date().toISOString(),',
        '  zone: Intl.DateTimeFormat().resolvedOptions().timeZone,',
        '}',
        `export default { component: When, args: { at: '2018-11-04T03:30:00Z' }${settings} }`,
        'export const Typical = {}',
        "export const InKolkata = { timeZone: 'Asia/Kolkata' }",
        "export const Unknown = { timeZone: 'Sao_Paulo' }",
        '',
      ].join('\n')
    // In São Paulo the clock went from midnight to 1:00 on that day; `now` says no offset, so it's a time there too
    const IN_SAO_PAULO = ", timeZone: 'America/Sao_Paulo', now: '2018-11-03T23:30:00'"
    const THERE = '4 Nov 01:30, 1h, now 23:30:00'
    const WORKED_OUT = IN_SAO_PAULO.replace("'America/Sao_Paulo'", "['America', 'Sao_Paulo'].join('/')")

    let root: string
    let server: MelzinServer
    /** Machines on both sides of the world, by their time zone. */
    let machines: Browser[]
    let frames: Page[]
    const machine = (timeZone: string) => launchBrowser({ env: { ...process.env, TZ: timeZone } as Record<string, string> })
    const open = (file: string, story: string) => Promise.all(frames.map(async (frame) => (await openFrame(frame, server, file, story)).text))
    /** What the story file made as it ran, on each machine. */
    const made = (name: 'noon' | 'ran' | 'zone') => Promise.all(frames.map((frame) => frame.evaluate((name) => (window as unknown as { made: Record<string, string> }).made[name], name)))
    const mark = () => Promise.all(frames.map((frame) => frame.evaluate(() => Object.assign(window, { marker: true }))))
    const looks = () => Promise.all(frames.map(async (frame) => `${(await readFrame(frame)).text}${(await frame.evaluate(() => 'marker' in window)) ? '' : ' (loaded again)'}`))

    beforeAll(async () => {
      root = await makeProject({
        'melzin.config.js': 'export default {}\n',
        'src/When.svelte': VIEW,
        'src/When.stories.js': stories(IN_SAO_PAULO),
        'src/Machine.stories.js': stories(''),
        'src/WorkedOut.stories.js': stories(WORKED_OUT),
      })
      // The browser that Melzin drives for its commands, on a third machine
      const elsewhere = join(root, 'elsewhere.sh')
      await writeFile(elsewhere, `#!/bin/sh\nTZ=Pacific/Auckland exec '${BROWSER_PATH}' "$@"\n`)
      await chmod(elsewhere, 0o755)
      const cacheDir = join(root, 'node_modules', '.cache', 'melzin')
      server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir, browser: { path: elsewhere, name: 'Chromium', engine: 'chromium' } })
      machines = await Promise.all([machine('Asia/Tokyo'), machine('America/Los_Angeles')])
      frames = await Promise.all(machines.map((each) => each.newPage()))
    }, HOOK_TIMEOUT)
    afterAll(async () => {
      await Promise.all((machines ?? []).map((each) => each.close()))
      await server?.close()
      if (root !== undefined) await rm(root, { recursive: true, force: true })
    }, HOOK_TIMEOUT)

    test('shows its local times on every machine, with its formatters made before it was known, and a command shows the same', async () => {
      expect(await open('src/When.stories.js', 'Typical')).toEqual([THERE, THERE])
      expect(await frames[0]!.evaluate(() => [window.__melzin.timeZone, window.__melzin.now])).toEqual(['America/Sao_Paulo', Date.UTC(2018, 10, 4, 2, 30)])
      expect([await made('noon'), await made('zone')]).toEqual([Array(2).fill('2018-11-04T14:00:00.000Z'), Array(2).fill('America/Sao_Paulo')])
      expect(await open('src/When.stories.js', 'InKolkata')).toEqual(Array(2).fill('4 Nov 09:00, 9h, now 23:30:00'))
      expect(await made('noon')).toEqual(Array(2).fill('2018-11-04T06:30:00.000Z'))
      const inspected = await runCli(['inspect', 'src/When.stories.js:Typical', '.when', '--json', '--port', new URL(server.url).port], { cwd: root })
      expect(inspected).toMatchObject({ code: 0, out: expect.stringContaining(`"${THERE}"`) })
    })

    test("shows the machine's without one, and says what to write for one the browser doesn't know", async () => {
      expect(await open('src/Machine.stories.js', 'Typical')).toEqual(['4 Nov 12:30, 12h, now 21:00:00', '3 Nov 20:30, 20h, now 04:00:00'])
      const { status, error } = await openFrame(frames[0]!, server, 'src/When.stories.js', 'Unknown')
      expect([status, error]).toEqual(['error', "timeZone in the story Unknown isn't a time zone this browser knows: it's \"Sao_Paulo\". Use an IANA name like 'America/Sao_Paulo', or 'UTC'."])
    })

    test("a save that changes it loads the frame again in the new one, and one that takes it away in the machine's", async () => {
      expect(await open('src/When.stories.js', 'Typical')).toEqual([THERE, THERE])
      await mark()
      // One that leaves it as it is renders the story in place
      await writeFile(join(root, 'src', 'When.stories.js'), stories(IN_SAO_PAULO.replace('23:30', '23:45')))
      await eventually(async () => expect(await looks()).toEqual(Array(2).fill(THERE.replace('23:30', '23:45'))))
      expect(await made('noon')).toEqual(Array(2).fill('2018-11-04T14:00:00.000Z'))
      await Bun.sleep(100) // Vite's watcher drops a second change to a file within 50 ms
      await writeFile(join(root, 'src', 'When.stories.js'), stories(", timeZone: 'UTC', now: '2018-11-03T23:30:00'"))
      await eventually(async () => expect(await looks()).toEqual(Array(2).fill('4 Nov 03:30, 3h, now 23:30:00 (loaded again)')))
      expect(await made('noon')).toEqual(Array(2).fill('2018-11-04T12:00:00.000Z'))
      await Bun.sleep(100)
      await writeFile(join(root, 'src', 'When.stories.js'), stories(''))
      await eventually(async () => expect(await looks()).toEqual(['4 Nov 12:30, 12h, now 21:00:00 (loaded again)', '3 Nov 20:30, 20h, now 04:00:00 (loaded again)']))
      expect(await made('noon')).toEqual(['2018-11-04T03:00:00.000Z', '2018-11-04T20:00:00.000Z'])
      expect(await frames[0]!.evaluate(() => window.__melzin.timeZone)).toBeUndefined()
    })

    test('one worked out in code holds once the files have run, and a save renders the story in place, its files as they first ran', async () => {
      expect(await open('src/WorkedOut.stories.js', 'Typical')).toEqual([THERE, THERE])
      const first = [await made('noon'), await made('ran')]
      expect(first).toEqual([
        ['2018-11-04T03:00:00.000Z', '2018-11-04T20:00:00.000Z'], // the machines'
        ['2026-01-15T12:00:00.000Z', '2026-01-15T12:00:00.000Z'],
      ])
      await mark()
      await writeFile(join(root, 'src', 'WorkedOut.stories.js'), stories(WORKED_OUT.replace('23:30', '23:45')))
      await eventually(async () => expect(await looks()).toEqual(Array(2).fill(THERE.replace('23:30', '23:45'))))
      expect([await made('noon'), await made('ran')]).toEqual(first)
    })

    test("the preview file's is every story's that sets none, whose files run in it too", async () => {
      await writeFile(join(root, 'melzin.preview.js'), "export default { timeZone: 'Asia/Kathmandu' }\n")
      // Until the server hears of it, a frame's page starts without it
      await eventually(async () => {
        expect(await open('src/Machine.stories.js', 'Typical')).toEqual(Array(2).fill('4 Nov 09:15, 9h, now 17:45:00'))
        expect(await made('noon')).toEqual(Array(2).fill('2018-11-04T06:15:00.000Z'))
      })
      expect(await open('src/Machine.stories.js', 'InKolkata')).toEqual(Array(2).fill('4 Nov 09:00, 9h, now 17:30:00'))
    })

    test('a page asked for as the server hears of a save, of its story file or of the preview file, waits for it to be read', async () => {
      /** The page of the story, asked for in the same breath as the watcher tells of a file, as no frame could: through the server's own handlers. */
      const pageAsHeardOf = (event: 'add' | 'change', path: string) => {
        server.vite.watcher.emit(event, join(root, path))
        return new Promise<string>((resolve, reject) => {
          const response = { statusCode: 0, getHeader() {}, setHeader() {}, end: (body: string) => resolve(`${response.statusCode} ${body}`) }
          server.vite.middlewares.handle({ method: 'GET', url: '/__melzin/frame?file=src/Added.stories.js&story=Typical', headers: { host: 'localhost' } } as never, response as never, reject)
        })
      }
      await writeFile(join(root, 'src', 'Added.stories.js'), stories(", timeZone: 'Asia/Tokyo'"))
      const page = await pageAsHeardOf('add', 'src/Added.stories.js')
      expect(page).toStartWith('200 ')
      expect(page).toContain('(globalThis, "Asia/Tokyo");')

      await writeFile(join(root, 'src', 'Added.stories.js'), stories(''))
      await pageAsHeardOf('change', 'src/Added.stories.js')
      await writeFile(join(root, 'melzin.preview.js'), "export default { timeZone: 'Asia/Seoul' }\n")
      expect(await pageAsHeardOf('change', 'melzin.preview.js')).toContain('(globalThis, "Asia/Seoul");')
    })
  })

  describe('where an element is written', () => {
    // A view that uses a package's component and shows HTML it's given, and a story of the package's
    // component on its own
    const PROJECT = {
      'melzin.config.js': 'export default {}\n',
      'src/Card.svelte': [
        '<script>',
        "  import Badge from '../node_modules/ui-kit/Badge.svelte'",
        '  let { title, note } = $props()',
        '</script>',
        '',
        '<article class="card">',
        '  <h2 class="title">{title}</h2>',
        '  <Badge label="New" />',
        '  <div class="note">{@html note}</div>',
        '</article>',
        '',
      ].join('\n'),
      'src/Card.stories.js': `import Card from './Card.svelte'\n\nexport default { component: Card, args: { title: 'Lunch', note: '<p class="said">On <b>Friday</b></p>' } }\n\nexport const Typical = {}\n`,
      'src/Badge.stories.js': "import Badge from '../node_modules/ui-kit/Badge.svelte'\n\nexport default { component: Badge, args: { label: 'New' } }\n\nexport const Typical = {}\n",
      'node_modules/ui-kit/package.json': '{ "name": "ui-kit", "type": "module" }\n',
      'node_modules/ui-kit/Badge.svelte': '<script>\n  let { label } = $props()\n</script>\n\n<span class="badge"><b>{label}</b></span>\n',
    }
    let root: string
    let server: MelzinServer
    beforeAll(async () => {
      root = await makeProject(PROJECT)
      server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    }, HOOK_TIMEOUT)
    afterAll(async () => {
      await server?.close()
      if (root !== undefined) await rm(root, { recursive: true, force: true })
    }, HOOK_TIMEOUT)

    /** Where the frame says the first element a selector matches is written, as `file:line:column`. */
    const writtenAt = (selector: string) =>
      page.evaluate((selector) => {
        const place = window.__melzin.sourceOf?.(document.querySelector(selector)!)
        return place == null ? null : `${place.file}:${place.line}:${place.column}`
      }, selector)

    test("an element's own line, from the root; one from a package's component, where the view uses it; one from {@html}, where that is", async () => {
      expect((await openFrame(page, server, 'src/Card.stories.js', 'Typical')).status).toBe('ready')
      expect(await writtenAt('article.card')).toBe('src/Card.svelte:6:1')
      expect(await writtenAt('h2.title')).toBe('src/Card.svelte:7:3')
      expect(await writtenAt('.badge')).toBe('src/Card.svelte:8:3')
      expect(await writtenAt('.badge b')).toBe('src/Card.svelte:8:3')
      // Svelte marks the top of what {@html} adds with its place, and nothing deeper: the nearest mark counts
      expect(await writtenAt('p.said')).toBe('src/Card.svelte:9:21')
      expect(await writtenAt('p.said b')).toBe('src/Card.svelte:9:21')
      // Outside the story, nothing wrote it
      expect(await writtenAt('#melzin-root')).toBeNull()
    })

    test("a package's component shown on its own is written nowhere in the project, nor in Melzin's own components that show it", async () => {
      expect((await openFrame(page, server, 'src/Badge.stories.js', 'Typical')).status).toBe('ready')
      expect(await writtenAt('.badge')).toBeNull()
    })
  })
})

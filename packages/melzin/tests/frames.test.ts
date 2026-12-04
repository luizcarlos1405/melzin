// Frames in a real browser: each story from its URL, built from the fixture's own component files
// with its preview file, on Melzin's own Vite server.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { Browser, Page } from 'playwright-core'
import type { MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, launchBrowser, openFrame, readFrame, serve, styleOf } from './helpers.ts'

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
      expect(frame.events).toEqual([{ name: 'vote', prop: 'onvote', args: [{ optionId: 'tacos' }] }])
    })

    test('clicking in a ready frame logs too', async () => {
      const logs: string[] = []
      const listener = (message: { text(): string }) => void logs.push(message.text())
      page.on('console', listener)
      await openFrame(page, server, 'src/Poll.stories.ts', 'AsDesigned')
      await page.getByRole('button', { name: 'Vote for Pizza' }).click()
      page.off('console', listener)
      expect((await readFrame(page)).events).toEqual([{ name: 'vote', prop: 'onvote', args: [{ optionId: 'pizza' }] }])
      expect(logs).toContain('[melzin] vote {optionId: pizza}')
    })

    test('step labels parts of play, and a callback the story sets gets no logger', async () => {
      const filled = await openFrame(page, server, 'src/Form.stories.ts', 'Filled')
      expect(filled.text).toEndWith('Subscribed ana@example.com')
      expect(filled.events).toEqual([{ name: 'submit', prop: 'onsubmit', args: [{ email: 'ana@example.com' }] }])
      const own = await openFrame(page, server, 'src/Form.stories.ts', 'OwnCallback')
      expect(own.events).toEqual([])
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
      expect((await readFrame(page)).events).toEqual([{ name: 'follow', prop: 'onfollow', args: [{ handle: 'maria' }] }])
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
})

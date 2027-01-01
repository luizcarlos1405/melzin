// What the commands share: their words, their arguments, their exit codes, the names they take for
// stories, and how they find the Melzin running for the project, or start one out of sight. And the
// server's side: the health route, and the commands' routes, which answer only this machine, and
// take a POST only as JSON, from no page or one of the server's own.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { networkInterfaces, tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { KINDS, problemOrder } from '../src/canvas/core/checks.ts'
import type { Design } from '../src/canvas/core/types.ts'
import { EVENTS_PATH, PICTURES_PATH, STATE_PATH } from '../src/canvas/paths.ts'
import { COMMANDS } from '../src/cli.ts'
import { addressOf, frameName, htmlFileOf, knownOf, pathsNamed, resolveTargets, storyOf, suggestions, type IndexStory, type Known } from '../src/commands/addresses.ts'
import { listOption, namesOption, parseCommand, portOption, SHARED } from '../src/commands/args.ts'
import { getJson, HttpError, postJson, postLines, Unreachable } from '../src/commands/http.ts'
import { chooseServers, findServers, projectRoot, readKnown, runningServers, withServer, type Health, type UsedServer } from '../src/commands/project.ts'
import { count, cut, list, slug, wrap } from '../src/commands/text.ts'
import { CommandError, exitCode, UsageError, type CommandContext } from '../src/commands/types.ts'
import { frameUrl, pageUrl } from '../src/html.ts'
import { VERSION } from '../src/package.ts'
import { lines, readJson, sendJson } from '../src/routes/http.ts'
import { commandRoutes, fromItsPages, fromThisMachine, sendsJson, type RoutesContext } from '../src/routes/index.ts'
import { CATALOG_PATH, CHECK_PATH, HEALTH_PATH, INSPECT_PATH, SHOT_PATH, TAKES_PATH } from '../src/routes/paths.ts'
import { startServer, type MelzinServer } from '../src/server.ts'
import { HOOK_TIMEOUT, TEST_TIMEOUT, eventually, makeProject, runCli } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

/** A command's context, with what it prints. */
function contextFor(cwd: string, signal = new AbortController().signal) {
  const printed = { out: [] as string[], err: [] as string[] }
  const context: CommandContext = {
    out: (text) => void printed.out.push(text),
    err: (text) => void printed.err.push(text),
    cwd,
    env: {},
    signal,
    tty: false,
  }
  return { context, printed }
}

describe('words', () => {
  test('counts and lists', () => {
    expect([count(1, 'story', 'stories'), count(3, 'story', 'stories'), count(2, 'frame'), count(0, 'frame')]).toEqual(['1 story', '3 stories', '2 frames', '0 frames'])
    expect([list([]), list(['mobile']), list(['mobile', 'desktop']), list(['mobile', 'tablet', 'desktop'], 'or')]).toEqual([
      '',
      'mobile',
      'mobile and desktop',
      'mobile, tablet or desktop',
    ])
  })

  test("wrap breaks at spaces, keeps a line's start, and indents the lines it makes", () => {
    expect(wrap('aaa bbb ccc', 7, '  ')).toBe('aaa bbb\n  ccc')
    const words = 'renders every story out of sight '.repeat(3).trim()
    const wrapped = wrap(`  check     ${words}`, 40, ' '.repeat(12)).split('\n')
    expect(wrapped[0]).toBe('  check     renders every story out of')
    for (const line of wrapped) expect(line.length).toBeLessThanOrEqual(40)
    for (const line of wrapped.slice(1)) expect(line).toMatch(/^ {12}\S/)
    expect(wrapped.join(' ').replace(/\s+/g, ' ').trim()).toBe(`check ${words}`)
    expect(wrap('short\n\nlines stay', 40)).toBe('short\n\nlines stay')
    expect(wrap(`a ${'x'.repeat(50)} b`, 20)).toBe(`a\n${'x'.repeat(50)}\nb`)
  })

  test('cut puts text on one line, cut with an ellipsis; slug makes a file name', () => {
    expect(cut('Results  show\nafter you vote', 16)).toBe('Results show af…')
    expect(cut('Short', 16)).toBe('Short')
    expect([slug('Pizza 42%'), slug('Café au lait!'), slug('--Poll · AsDesigned--')]).toEqual(['pizza-42', 'cafe-au-lait', 'poll-asdesigned'])
    expect(slug('ab '.repeat(50), 10)).toBe('ab-ab-ab-a')
    expect(slug('ab '.repeat(50), 9)).toBe('ab-ab-ab')
  })
})

describe('arguments', () => {
  test("an option a command doesn't take, or one without its value, is a usage error", () => {
    expect(parseCommand(['src', '--port', '4400', '--json'], SHARED)).toMatchObject({ values: { port: '4400', json: true }, positionals: ['src'] })
    expect(() => parseCommand(['--bogus'], SHARED)).toThrow(new UsageError("Unknown option '--bogus'"))
    expect(() => parseCommand(['--port'], SHARED)).toThrow(new UsageError("Option '--port <value>' argument missing"))
  })

  test('--port is a port number, and a list option drops blanks and repeats', () => {
    expect([portOption(undefined), portOption('4400'), portOption('65535')]).toEqual([undefined, 4400, 65535])
    for (const value of ['eighty', '0', '65536', '43.5', ' ']) {
      expect(() => portOption(value)).toThrow(new UsageError(`--port must be a port number, like 4321, and '${value}' isn't one`))
    }
    expect(listOption('mobile, desktop,,mobile ')).toEqual(['mobile', 'desktop'])
    expect(listOption(undefined)).toBeUndefined()
  })

  test('--size and --theme can be given more than once, and their names add up', () => {
    expect(namesOption(['mobile', 'desktop, mobile'], '--size', 'mobile,desktop')).toEqual(['mobile', 'desktop'])
    expect(namesOption(undefined, '--size', 'mobile,desktop')).toBeUndefined()
    expect(() => namesOption([' ', ','], '--size', 'mobile,desktop')).toThrow(new UsageError('--size takes names, like --size mobile,desktop'))
  })
})

describe('exit codes', () => {
  test("a command's mistakes go on stderr, with their codes", async () => {
    const run = async (work: () => Promise<number>, signal?: AbortSignal) => {
      const { context, printed } = contextFor('/', signal)
      return { code: await exitCode('check', context, work), err: printed.err.join('\n') }
    }
    expect(await run(async () => 1)).toEqual({ code: 1, err: '' })
    expect(await run(async () => Promise.reject(new UsageError('name a story')))).toEqual({ code: 2, err: 'melzin check: name a story (melzin check --help)' })
    expect(await run(async () => Promise.reject(new CommandError('there is no story x', 1)))).toEqual({ code: 1, err: 'melzin check: there is no story x' })
    expect(await run(async () => Promise.reject(new Unreachable('nothing answers')))).toEqual({ code: 2, err: 'melzin check: nothing answers' })
    const crash = await run(async () => Promise.reject(new TypeError('boom')))
    expect(crash.code).toBe(2)
    expect(crash.err).toStartWith('melzin check: TypeError: boom\n    at ')
    // Interrupted: 130, quietly, whatever the work did
    const controller = new AbortController()
    controller.abort()
    expect(await run(async () => Promise.reject(new Error('aborted')), controller.signal)).toEqual({ code: 130, err: '' })
    expect(await run(async () => 0, controller.signal)).toEqual({ code: 130, err: '' })
  })

  test('each command is in the table, prints its help, and takes only its options', async () => {
    for (const [name, { summary, load }] of Object.entries(COMMANDS)) {
      const { command } = await load()
      expect(command.name).toBe(name)
      expect(command.summary).toBe(summary)
      expect(await runCli([name, '--help'])).toEqual({ code: 0, out: command.help, err: '' })
      expect(await runCli([name, '-h'])).toEqual({ code: 0, out: command.help, err: '' })
      expect(await runCli([name, '--bogus'])).toEqual({ code: 2, out: '', err: `melzin ${name}: Unknown option '--bogus' (melzin ${name} --help)` })
    }
    expect((await runCli(['state', '--config', 'x.ts'])).err).toBe("melzin state: Unknown option '--config' (melzin state --help)")
    expect(await runCli(['nope'])).toEqual({ code: 2, out: '', err: "melzin: there's no command 'nope'. The commands are check, shot, inspect, state, catalog and skills (melzin --help)." })
  })
})

test('problems sort by level, then by kind, with kinds not known yet last in their level', () => {
  const problems = [
    { level: 'note', kind: 'contrast' },
    { level: 'later', kind: 'file' },
    { level: 'error', kind: 'missing' },
    { level: 'layout', kind: 'drift' },
    { level: 'error', kind: 'file' },
    { level: 'layout', kind: 'beyond' },
    { level: 'error', kind: 'isolation' },
  ]
  expect(problems.toSorted((a, b) => problemOrder(a) - problemOrder(b))).toEqual([
    { level: 'error', kind: 'file' },
    { level: 'error', kind: 'missing' },
    { level: 'error', kind: 'isolation' },
    { level: 'layout', kind: 'beyond' },
    { level: 'layout', kind: 'drift' },
    { level: 'note', kind: 'contrast' },
    { level: 'later', kind: 'file' },
  ])
  expect(new Set(KINDS).size).toBe(KINDS.length)
})

describe('names of stories', () => {
  const ROOT = resolve('/home/someone/app')
  const SIZES = ['mobile', 'desktop']
  const THEMES = ['light', 'dark']

  const story = (file: string, name: string, id: string): IndexStory => ({ id, file, story: name, name, title: id.split('--')[0]!, url: frameUrl(file, name) })
  const POLL = story('src/Poll.stories.ts', 'AsDesigned', 'src-poll--as-designed')
  const CLOSED = story('src/Poll.stories.ts', 'Closed', 'src-poll--closed')
  const SMALL = story('src/Poll.stories.ts', 'Small', 'src-poll--small')
  const EMPTY = story('src/forms/Form.stories.ts', 'Empty', 'src-forms-form--empty')

  /** A story's designs as the board makes them: each size, then each theme. */
  const designsOf = (each: IndexStory, sizes = SIZES): Design[] =>
    sizes.flatMap((size) =>
      THEMES.map((theme) => ({ id: `${each.id}:${size}:${theme}`, url: frameUrl(each.file, each.story, theme), name: each.name, section: `stories:${each.file}`, width: 390, column: each.id, size, theme })),
    )
  const HOME: Design = { id: 'home', url: '/design/home.html', name: 'Home', section: 'html:design', width: 390 }
  const ABOUT: Design = { id: 'about-us', url: encodeURI('/design/pages/about us.html'), name: 'About us', section: 'html:design', width: 390 }
  const DESIGNS = [...designsOf(POLL), ...designsOf(CLOSED), ...designsOf(SMALL, ['mobile']), ...designsOf(EMPTY), HOME, ABOUT]

  const known: Known = knownOf(
    ROOT,
    {
      stories: [POLL, CLOSED, SMALL, EMPTY],
      problems: [{ file: 'src/Broken.stories.ts' }, { file: 'melzin.preview.ts' }],
      preview: 'melzin.preview.ts',
      sizes: [{ name: 'mobile' }, { name: 'desktop' }],
      themes: { values: THEMES },
    },
    { designs: DESIGNS },
  )

  const ids = (args: string[], wanted = {}, cwd = ROOT) => {
    const resolution = resolveTargets(args, known, cwd, wanted)
    if ('error' in resolution) throw new Error(resolution.error)
    return resolution.designs.map((design) => design.id)
  }
  const error = (args: string[], wanted = {}, cwd = ROOT) => resolveTargets(args, known, cwd, wanted)

  test("what's known: the story files, those with problems too, but not the preview", () => {
    expect(known.storyFiles).toEqual(['src/Broken.stories.ts', 'src/Poll.stories.ts', 'src/forms/Form.stories.ts'])
    expect(known.sizes).toEqual(SIZES)
    expect(known.themes).toEqual(THEMES)
  })

  test('no name: every design, and every story file for its problems', () => {
    expect(resolveTargets([], known, ROOT)).toEqual({ designs: DESIGNS, files: known.storyFiles as string[] })
  })

  test('file:Export, from the root or from the cwd', () => {
    expect(ids(['src/Poll.stories.ts:AsDesigned'])).toEqual(designsOf(POLL).map((design) => design.id))
    expect(ids(['./src/Poll.stories.ts:Closed'])).toEqual(designsOf(CLOSED).map((design) => design.id))
    expect(ids(['Poll.stories.ts:Closed'], {}, join(ROOT, 'src'))).toEqual(designsOf(CLOSED).map((design) => design.id))
    expect(ids(['../Poll.stories.ts:Closed'], {}, join(ROOT, 'src', 'forms'))).toEqual(designsOf(CLOSED).map((design) => design.id))
    // From the root, even from a folder below it
    expect(ids(['src/forms/Form.stories.ts:Empty'], {}, join(ROOT, 'src'))).toEqual(designsOf(EMPTY).map((design) => design.id))
    expect(ids([join(ROOT, 'src', 'Poll.stories.ts:Closed')])).toEqual(designsOf(CLOSED).map((design) => design.id))
  })

  test("a design's id, a Storybook id, a story file, a folder", () => {
    expect(ids(['src-poll--closed:mobile:dark'])).toEqual(['src-poll--closed:mobile:dark'])
    expect(ids(['src-forms-form--empty'])).toEqual(designsOf(EMPTY).map((design) => design.id))
    expect(resolveTargets(['src/Poll.stories.ts'], known, ROOT)).toEqual({ designs: [...designsOf(POLL), ...designsOf(CLOSED), ...designsOf(SMALL, ['mobile'])], files: ['src/Poll.stories.ts'] })
    expect(resolveTargets(['src/forms/'], known, ROOT)).toEqual({ designs: designsOf(EMPTY), files: ['src/forms/Form.stories.ts'] })
    expect(resolveTargets(['.'], known, join(ROOT, 'src'))).toEqual({ designs: DESIGNS.slice(0, -2), files: known.storyFiles as string[] })
    expect(resolveTargets(['.'], known, ROOT)).toEqual({ designs: DESIGNS, files: known.storyFiles as string[] })
    expect(resolveTargets(['design'], known, ROOT)).toEqual({ designs: [HOME, ABOUT], files: [] })
    // A file Melzin can't read: no designs, but the file, for its problems
    expect(resolveTargets(['src/Broken.stories.ts'], known, ROOT)).toEqual({ designs: [], files: ['src/Broken.stories.ts'] })
  })

  test("an HTML design's file, with or without .html, or the end of its path", () => {
    for (const name of ['design/home.html', 'design/home', 'home', 'home.html']) expect(ids([name])).toEqual(['home'])
    for (const name of ['design/pages/about us.html', 'pages/about us', 'about us']) expect(ids([name])).toEqual(['about-us'])
  })

  test('the designs come in the board\'s order, once each, narrowed by size and theme', () => {
    expect(ids(['src-forms-form--empty', 'src/Poll.stories.ts:Small', 'src-forms-form--empty:mobile:light'])).toEqual([
      ...designsOf(SMALL, ['mobile']).map((design) => design.id),
      ...designsOf(EMPTY).map((design) => design.id),
    ])
    expect(ids([], { sizes: ['desktop'], themes: ['dark'] })).toEqual(['src-poll--as-designed:desktop:dark', 'src-poll--closed:desktop:dark', 'src-forms-form--empty:desktop:dark', 'home', 'about-us'])
  })

  test("a size or a theme that isn't there is a usage error", () => {
    expect(error([], { sizes: ['phone'] })).toEqual({ error: 'there\'s no size "phone": the sizes are mobile and desktop', exit: 2 })
    expect(error(['src/Poll.stories.ts'], { themes: ['sepia'] })).toEqual({ error: 'there\'s no theme "sepia": the themes are light and dark', exit: 2 })
    const plain = knownOf(ROOT, { stories: [POLL], sizes: [{ name: 'mobile' }], themes: { values: [] } }, { designs: designsOf(POLL) })
    expect(resolveTargets([], plain, ROOT, { themes: ['dark'] })).toEqual({ error: 'there\'s no theme "dark": stories have no themes', exit: 2 })
    // Without index.json's sizes and themes, the designs'
    const bare = knownOf(ROOT, { stories: [POLL] }, { designs: designsOf(POLL) })
    expect(resolveTargets([], bare, ROOT, { sizes: ['tablet'] })).toEqual({ error: 'there\'s no size "tablet": the sizes are mobile and desktop', exit: 2 })
  })

  test('one story, for inspect: its first frame, at the size and in the theme asked', () => {
    const one = { one: true }
    expect(ids(['src/Poll.stories.ts:AsDesigned'], one)).toEqual(['src-poll--as-designed:mobile:light'])
    expect(ids(['src/Poll.stories.ts:AsDesigned'], { one: true, sizes: ['desktop'], themes: ['dark'] })).toEqual(['src-poll--as-designed:desktop:dark'])
    expect(ids(['src/forms/Form.stories.ts'], one)).toEqual(['src-forms-form--empty:mobile:light'])
    expect(ids(['src-poll--closed:desktop:dark'], one)).toEqual(['src-poll--closed:desktop:dark'])
    expect(ids(['home'], { one: true, sizes: ['desktop'] })).toEqual(['home'])

    expect(error([], one)).toEqual({ error: 'name a story, like src/Poll.stories.ts:AsDesigned', exit: 2 })
    expect(error(['home', 'about'], one)).toEqual({ error: 'name one story, not 2', exit: 2 })
    expect(error(['src/Poll.stories.ts'], one)).toEqual({ error: 'src/Poll.stories.ts has 3 stories: name one, like src/Poll.stories.ts:AsDesigned', exit: 1 })
    expect(error(['src/forms'], one)).toEqual({ error: 'src/forms is a folder: name one story in it, like src/forms/Form.stories.ts:Empty', exit: 1 })
    expect(error(['src/Broken.stories.ts'], one)).toEqual({ error: 'src/Broken.stories.ts has no stories', exit: 1 })
    expect(error(['src/Poll.stories.ts:Small'], { one: true, sizes: ['desktop'] })).toEqual({
      error: "src/Poll.stories.ts:Small doesn't show at desktop: it shows at mobile, in light and dark",
      exit: 1,
    })
  })

  test('several, for shot: each story at each size and in each theme asked, and at its first of those not asked', () => {
    const first = { first: true }
    const poll = 'src-poll--as-designed'
    expect(ids(['src/Poll.stories.ts:AsDesigned'], first)).toEqual([`${poll}:mobile:light`])
    expect(ids(['src/Poll.stories.ts:AsDesigned'], { ...first, sizes: ['desktop', 'mobile'] })).toEqual([`${poll}:mobile:light`, `${poll}:desktop:light`])
    expect(ids(['src/Poll.stories.ts:AsDesigned'], { ...first, themes: THEMES })).toEqual([`${poll}:mobile:light`, `${poll}:mobile:dark`])
    expect(ids(['src/Poll.stories.ts:AsDesigned'], { ...first, sizes: SIZES, themes: ['dark'] })).toEqual([`${poll}:mobile:dark`, `${poll}:desktop:dark`])
    // Each once, however many times it's named
    expect(ids(['src/Poll.stories.ts:Closed', 'src/Poll.stories.ts:AsDesigned', 'src-poll--closed'], first)).toEqual([`${poll}:mobile:light`, 'src-poll--closed:mobile:light'])
    // A stories file, a folder and an HTML design, as check takes them
    const ofPoll = [`${poll}:mobile:light`, 'src-poll--closed:mobile:light', 'src-poll--small:mobile:light']
    expect(ids(['src/Poll.stories.ts'], first)).toEqual(ofPoll)
    expect(ids(['src', 'home'], first)).toEqual([...ofPoll, 'src-forms-form--empty:mobile:light', 'home'])
    // A story that isn't at each size asked is at those it has, and named by its file or folder, one at none of them is left out
    expect(ids(['src/Poll.stories.ts:Closed', 'src/Poll.stories.ts:Small'], { ...first, sizes: SIZES })).toEqual(['src-poll--closed:mobile:light', 'src-poll--closed:desktop:light', 'src-poll--small:mobile:light'])
    for (const name of ['src/Poll.stories.ts', 'src']) expect(ids([name], { ...first, sizes: ['desktop'] }).slice(0, 2)).toEqual([`${poll}:desktop:light`, 'src-poll--closed:desktop:light'])
  })

  test("a design's id names its size and theme, beside its story's first", () => {
    expect(ids(['src-poll--closed:desktop:dark'], { first: true })).toEqual(['src-poll--closed:desktop:dark'])
    expect(ids(['src-poll--closed:desktop:dark', 'src/Poll.stories.ts:Closed'], { first: true })).toEqual(['src-poll--closed:mobile:light', 'src-poll--closed:desktop:dark'])
  })

  test("what shot can't take, for any of the names, is an error before it takes one", () => {
    const first = { first: true }
    const closed = 'src/Poll.stories.ts:Closed'
    expect(error([], first)).toEqual({ error: 'name a story, like src/Poll.stories.ts:AsDesigned', exit: 2 })
    expect(error([closed, 'src/Poll.stories.ts:AsDesign'], first)).toEqual({ error: "there's no story src/Poll.stories.ts:AsDesign. Did you mean src/Poll.stories.ts:AsDesigned?", exit: 1 })
    expect(error([closed, 'src/form'], first)).toEqual({ error: "there's no story file or folder src/form. Did you mean src/forms or src/forms/Form.stories.ts?", exit: 1 })
    expect(error([closed, 'src/Broken.stories.ts'], first)).toEqual({ error: 'src/Broken.stories.ts has no stories', exit: 1 })
    expect(resolveTargets(['lib'], { ...known, storyFiles: ['lib/Broken.stories.ts'] }, ROOT, first)).toEqual({ error: 'lib has no stories', exit: 1 })
    expect(error([closed, 'src/Poll.stories.ts:Small'], { ...first, sizes: ['desktop'] })).toEqual({ error: "src/Poll.stories.ts:Small doesn't show at desktop: it shows at mobile, in light and dark", exit: 1 })
    // Nor a file with no story that is at the size
    const small = { ...known, stories: [SMALL], designs: designsOf(SMALL, ['mobile']) }
    expect(resolveTargets([SMALL.file], small, ROOT, { ...first, sizes: ['desktop'] })).toEqual({ error: "src/Poll.stories.ts doesn't show at desktop: it shows at mobile, in light and dark", exit: 1 })
    expect(error([closed], { ...first, sizes: ['phone'] })).toEqual({ error: 'there\'s no size "phone": the sizes are mobile and desktop', exit: 2 })
  })

  test("a name it doesn't know: what's close", () => {
    expect(error(['src/Poll.stories.ts:AsDesign'])).toEqual({ error: "there's no story src/Poll.stories.ts:AsDesign. Did you mean src/Poll.stories.ts:AsDesigned?", exit: 2 })
    expect(error(['src/Poll.stories.ts:AsDesign'], { one: true })).toEqual({ error: "there's no story src/Poll.stories.ts:AsDesign. Did you mean src/Poll.stories.ts:AsDesigned?", exit: 1 })
    expect(error(['Poll.stories.ts:closed'], {}, join(ROOT, 'src'))).toEqual({ error: "there's no story src/Poll.stories.ts:closed. Did you mean src/Poll.stories.ts:Closed?", exit: 2 })
    expect(error(['src/Pol.stories.ts'])).toEqual({ error: "there's no story file or folder src/Pol.stories.ts. Did you mean src/Poll.stories.ts?", exit: 2 })
    expect(error(['src/Pol.stories.ts'], { one: true })).toEqual({ error: "there's no story src/Pol.stories.ts. Did you mean src/Poll.stories.ts?", exit: 1 })
    expect(error(['src/form'])).toEqual({ error: "there's no story file or folder src/form. Did you mean src/forms or src/forms/Form.stories.ts?", exit: 2 })
    expect(error(['src-poll--as-designed:tablet:dark'])).toEqual({
      error: "there's no story src-poll--as-designed:tablet:dark. Did you mean src-poll--as-designed:mobile:dark?",
      exit: 2,
    })
    expect(error(['nothing-like-it'])).toEqual({ error: "there's no story file or folder nothing-like-it", exit: 2 })
    expect(suggestions('chek', Object.keys(COMMANDS))).toEqual(['check'])
    expect(suggestions('s', ['shot', 'state', 'sizes', 'styles'], 3)).toEqual(['shot', 'state', 'sizes'])
  })

  describe('with the views', () => {
    const ofPoll = { designs: [...designsOf(POLL), ...designsOf(CLOSED), ...designsOf(SMALL, ['mobile'])], files: ['src/Poll.stories.ts'] }
    const ofForm = { designs: designsOf(EMPTY), files: ['src/forms/Form.stories.ts'] }
    // The form's stories are in another folder
    const views = [
      { file: 'lib/ui/Form.svelte', stories: [addressOf(EMPTY)] },
      { file: 'src/Poll.svelte', stories: [POLL, CLOSED, SMALL].map(addressOf) },
    ]
    const named = (arg: string, cwd = ROOT, more: typeof views = [], wanted = {}) => resolveTargets([arg], { ...known, views: [...views, ...more] }, cwd, wanted)

    test("a view's file is its stories, wherever they are", () => {
      expect(named('src/Poll.svelte')).toEqual(ofPoll)
      expect(named('lib/ui/Form.svelte')).toEqual(ofForm)
      // For shot, each at its first size and in its first theme
      expect(named('src/Poll.svelte', ROOT, [], { first: true })).toEqual({ designs: [POLL, CLOSED, SMALL].map((story) => designsOf(story)[0]!), files: ofPoll.files })
    })

    test('for inspect, a view is the story it has, and of several or a folder, one is to be named', () => {
      const one = (arg: string) => named(arg, ROOT, [], { one: true })
      expect(one('lib/ui/Form.svelte')).toEqual({ designs: [designsOf(EMPTY)[0]!], files: ofForm.files })
      expect(one('src/Poll.svelte')).toEqual({ error: 'src/Poll.svelte has 3 stories: name one, like src/Poll.stories.ts:AsDesigned', exit: 1 })
      expect(one('lib')).toEqual({ error: 'lib is a folder: name one story in it, like src/forms/Form.stories.ts:Empty', exit: 1 })
    })

    test('a folder is the stories in it and those of the views in it, each once', () => {
      expect(named('lib')).toEqual(ofForm)
      expect(named('src')).toEqual({ designs: [...ofPoll.designs, ...ofForm.designs], files: known.storyFiles as string[] })
    })

    test('a path is from the cwd or, when no view is there, from the root', () => {
      expect(named('Form.svelte', join(ROOT, 'lib', 'ui'))).toEqual(ofForm)
      expect(named('src/Poll.svelte', join(ROOT, 'lib'))).toEqual(ofPoll)
      expect(named('src/Poll.svelte', join(ROOT, 'lib'), [{ file: 'lib/src/Poll.svelte', stories: [addressOf(EMPTY)] }])).toEqual(ofForm)
    })

    test('a view outside the root goes by its whole path, as the report names it, or by its path from the cwd', () => {
      const path = resolve(ROOT, '..', 'ui', 'Badge.svelte')
      const badge = { file: path.split(sep).join('/'), stories: [addressOf(EMPTY)] }
      expect(named(path, ROOT, [badge])).toEqual(ofForm)
      expect(named('../ui/Badge.svelte', ROOT, [badge])).toEqual(ofForm)
      // Its folder isn't one of the project's, and isn't suggested
      const near = resolve(ROOT, '..', 'iu')
      expect(named(near, ROOT, [badge])).toEqual({ error: `there's no story file, view or folder ${near}`, exit: 2 })
    })

    test("a file or folder that's there, and that no story shows, has none: a component's go beside it", () => {
      const there = (arg: string, cwd = ROOT, more = {}, wanted = {}) => resolveTargets([arg], { ...known, views, onDisk: pathsNamed([arg.replace(/:.*/, '')], ROOT, cwd), ...more }, cwd, wanted)
      const card = `src/Card.svelte has no stories. Write some in src/Card.stories.ts, or, if it takes no props, name it in the config's "views"`
      expect(there('src/Card.svelte')).toEqual({ error: card, exit: 2 })
      for (const wanted of [{ first: true }, { one: true }]) expect(there('src/Card.svelte', ROOT, {}, wanted)).toEqual({ error: card, exit: 1 })
      // It doesn't parse, so nothing says whose its stories are
      expect(there('Broken.svelte', join(ROOT, 'src'))).toEqual({ error: 'Broken.svelte has no stories. Did you mean src/Broken.stories.ts?', exit: 2 })
      for (const other of ['src/clock.ts', 'src/app.css', 'src/app.sass', 'src/app.less', 'src/app.styl', 'public', '.github']) expect(there(other)).toEqual({ error: `${other} has no stories`, exit: 2 })
      // Of a story of it, what's said is the file's
      expect(there('src/Card.svelte:AsDesigned')).toEqual(there('src/Card.svelte'))
      expect(there('src/Card.svelte:AsDesigned', ROOT, {}, { one: true })).toEqual({ error: card, exit: 1 })
      // A plain HTML page shows when views names it, or in an html folder
      expect(there('design/draft.html')).toEqual({ error: `design/draft.html isn't on the canvas: name it in the config's "views", or keep it in a folder that "html" names`, exit: 2 })
      // With the views unknown, it can have some
      expect(there('src/Card.svelte', ROOT, { views: undefined })).toEqual({ error: "there's no story file or folder src/Card.svelte", exit: 2 })
    })

    describe("a file or folder in explore/ that's there, and that shows nothing", () => {
      const LANDING: IndexStory = { id: 'pages-landing--as-designed', file: 'pages/landing.html', story: 'AsDesigned', name: 'As Designed', title: 'pages/landing', url: pageUrl('pages/landing.html', 'AsDesigned') }
      // None of these can be what's meant: one is outside the root, and the other is in a direction
      const others = [join(ROOT, '..', 'ui', 'Form.svelte'), 'explore/bold/src/Poll.svelte'].map((file) => ({ file, stories: [] }))
      /** What's said of an arg that's there. `places`: of the files it can stand in for, those that are there too. */
      const said = (arg: string, places: string[] = [], more = {}, cwd = ROOT) => {
        const onDisk = [arg.replace(/:.*|\/$/, ''), ...places]
        const shown = { stories: [...known.stories, LANDING], storyFiles: [...known.storyFiles, LANDING.file], views: [...others, ...views] }
        const resolution = resolveTargets([arg], { ...known, ...shown, onDisk, ...more }, cwd)
        return 'error' in resolution ? resolution.error : resolution
      }
      const own = (file: string, place: string) => `write some in ${file.replace('.svelte', '.stories.ts')}, or, if it takes no props, name ${place} in the config's "views"`

      test('at a path that nothing has: where it goes, and what it needs if it\'s new', () => {
        const path = (file: string, place: string, meant = '') => `${file} has no stories, as there's no ${place} for it to stand in for.${meant === '' ? '' : ` Did you mean ${meant}?`} If it's new, ${own(file, place)}`
        expect(said('explore/bold/Poll.svelte')).toBe(path('explore/bold/Poll.svelte', 'Poll.svelte', 'explore/bold/src/Poll.svelte'))
        expect(said('explore/bold/src/Form.svelte')).toBe(path('explore/bold/src/Form.svelte', 'src/Form.svelte', 'explore/bold/lib/ui/Form.svelte'))
        expect(said('explore/bold/src/Pol.svelte')).toBe(path('explore/bold/src/Pol.svelte', 'src/Pol.svelte', 'explore/bold/src/Poll.svelte'))
        expect(said('explore/bold/src/New.svelte')).toBe(path('explore/bold/src/New.svelte', 'src/New.svelte'))
        // Of a story of it, and from a folder in the direction, it's the same
        expect(said('explore/bold/src/New.svelte:AsDesigned')).toBe(path('explore/bold/src/New.svelte', 'src/New.svelte'))
        expect(said('New.svelte', ['explore/bold/src/New.svelte'], {}, join(ROOT, 'explore', 'bold', 'src'))).toBe(path('explore/bold/src/New.svelte', 'src/New.svelte'))
        expect(said('explore/bold/landing.html')).toBe(
          `explore/bold/landing.html isn't on the canvas, as there's no landing.html for it to stand in for. Did you mean explore/bold/pages/landing.html? If it's new, name landing.html in the config's "views"`,
        )
        // A page isn't meant by a component's path, however close
        expect(said('explore/bold/pages/landing.svelte')).toBe(path('explore/bold/pages/landing.svelte', 'pages/landing.svelte'))
      })

      test('of several views with the same name, the one meant has the most of the path, or is the closest to it', () => {
        const meant = (file: string) => /Did you mean (.*)\?/.exec(String(said(file, [], { views: ['App', 'src/routes/+page', 'src/routes/about/+page', 'src/routes/poll/+page', 'src/routes/votes/+page'].map((name) => ({ file: `${name}.svelte`, stories: [] })) })))?.[1]
        expect(meant('explore/bold/poll/+page.svelte')).toBe('explore/bold/src/routes/poll/+page.svelte')
        expect(meant('explore/bold/src/routes/pol/+page.svelte')).toBe('explore/bold/src/routes/poll/+page.svelte')
        expect(meant('explore/bold/+page.svelte')).toBe('explore/bold/src/routes/+page.svelte, explore/bold/src/routes/about/+page.svelte or explore/bold/src/routes/poll/+page.svelte')
        // One in the root has its name alone
        expect(meant('explore/bold/src/App.svelte')).toBe('explore/bold/App.svelte')
      })

      test('of a part, say, whose own has no stories to give: what it needs', () => {
        // Its path is right, so another close to it isn't meant
        expect(said('explore/bold/src/Polls.svelte', ['src/Polls.svelte'])).toBe(`explore/bold/src/Polls.svelte has no stories, and takes none from src/Polls.svelte, which it stands in for: ${own('explore/bold/src/Polls.svelte', 'src/Polls.svelte')}`)
        expect(said('explore/bold/pages/old.html', ['pages/old.html'])).toBe(`explore/bold/pages/old.html isn't on the canvas: name pages/old.html in the config's "views"`)
        // A stories file beside it can't be read, or shows another
        expect(said('explore/bold/src/New.svelte', [], { storyFiles: ['explore/bold/src/New.stories.ts'] })).toBe('explore/bold/src/New.svelte has no stories. Did you mean explore/bold/src/New.stories.ts?')
        // Or the one beside the view it stands in for does, which would lend it its stories
        expect(said('explore/bold/src/New.svelte', ['src/New.svelte'], { storyFiles: ['src/New.stories.js', 'src/Newer.stories.js'] })).toBe('explore/bold/src/New.svelte has no stories. Did you mean src/New.stories.js?')
      })

      test("in no direction: explore/'s folders are directions, and not the project's own folders", () => {
        for (const [file, meant] of [['src/Poll.svelte', 'src/Poll.svelte'], ['src/Pol.svelte', 'src/Poll.svelte'], ['Poll.svelte', 'src/Poll.svelte'], ['src/New.svelte', 'src/New.svelte'], ['New.svelte', 'New.svelte']]) {
          expect(said(`explore/${file}`, [meant!])).toBe(`explore/${file} is in no direction. Did you mean explore/<direction>/${meant}?`)
        }
      })

      test('with no view: what a direction shows', () => {
        const nothing = (path: string, like = ', like explore/<direction>/lib/ui/Form.svelte for lib/ui/Form.svelte') =>
          `${path} shows nothing: a direction shows the views it has a file for${like}. One with other colors has its own copy of the stylesheet, and of each view to show in it`
        for (const path of ['explore/warm', 'explore', 'explore/v1.2', 'explore/warm.v2', 'explore/warm/src/app.css', 'explore/warm/src/clock.ts', 'explore/warm/README.md']) expect(said(path)).toBe(nothing(path))
        expect(said('explore/warm/')).toBe(nothing('explore/warm'))
        expect(said('explore/warm', [], { views: [] })).toBe(nothing('explore/warm', ', like explore/<direction>/pages/landing.html for pages/landing.html'))
        // Another direction whose name starts the same isn't this one
        expect(said('explore/warm', [], { stories: [], storyFiles: ['explore/warmer/src/Poll.stories.ts'], views: [] })).toBe(nothing('explore/warm', ''))
      })

      test('in a folder that Melzin never looks in, or a stories file that the config\'s "stories" looks for nowhere', () => {
        const unnamed = (path: string, folder: string) => `${path} shows nothing: Melzin looks in no folder named ${folder}, so give that one another name`
        for (const path of ['explore/dist', 'explore/dist/src', 'explore/dist/src/Poll.svelte', 'explore/dist/pages/landing.html', 'explore/dist/src/Poll.stories.ts']) expect(said(path, [path.replace('explore/dist/', '')])).toBe(unnamed(path, 'dist'))
        expect(said('explore/.bold/src/Poll.svelte', ['src/Poll.svelte'])).toBe(unnamed('explore/.bold/src/Poll.svelte', '.bold'))
        expect(said('explore/bold/src/build/Poll.svelte')).toBe(unnamed('explore/bold/src/build/Poll.svelte', 'build'))
        expect(said('explore/bold/src/Poll.stories.js', ['src/Poll.stories.js'])).toBe(`explore/bold/src/Poll.stories.js shows nothing: the config's "stories" leaves it out`)
        // Not for a file of that name, nor for a folder of the project's
        for (const name of ['build', '.env']) expect(said(`explore/bold/${name}`)).toStartWith(`explore/bold/${name} shows nothing: a direction shows the views it has a file for`)
        expect(said('src/dist/Poll.svelte')).toStartWith('src/dist/Poll.svelte has no stories. Write some in src/dist/Poll.stories.ts')
      })

      test('one in an explore/ below the root is as any other', () => {
        expect(said('explore/Map.svelte', ['src/explore/Map.svelte'], { onDisk: ['src/explore/Map.svelte'] }, join(ROOT, 'src'))).toBe(`explore/Map.svelte has no stories. Write some in explore/Map.stories.ts, or, if it takes no props, name it in the config's "views"`)
      })
    })

    test('the paths to look for on disk: those an arg can name, and that of what one in a direction stands in for', () => {
      expect(pathsNamed(['src/Card.svelte:Nope', 'explore/bold/Poll.svelte'], ROOT, ROOT)).toEqual(expect.arrayContaining(['src/Card.svelte', 'explore/bold/Poll.svelte', 'Poll.svelte']))
      expect(pathsNamed(['Card.svelte'], ROOT, join(ROOT, 'src'))).toEqual(expect.arrayContaining(['src/Card.svelte', 'Card.svelte']))
      expect(pathsNamed(['../ui/Badge.svelte'], ROOT, ROOT)).toEqual([resolve(ROOT, '..', 'ui', 'Badge.svelte').split(sep).join('/')])
    })

    test("a story named by its view's file is an error that says the name it goes by", () => {
      const meant = (arg: string) => resolveTargets([arg], { ...known, views, onDisk: pathsNamed([arg.replace(/:.*/, '')], ROOT, ROOT) }, ROOT)
      expect(meant('src/Poll.svelte:AsDesigned')).toEqual({ error: "there's no story src/Poll.svelte:AsDesigned. Did you mean src/Poll.stories.ts:AsDesigned?", exit: 2 })
      expect(meant('lib/ui/Form.svelte:Empt')).toEqual({ error: "there's no story lib/ui/Form.svelte:Empt. Did you mean src/forms/Form.stories.ts:Empty?", exit: 2 })
    })

    test("what's close to a name it doesn't know can be a view or its folder", () => {
      expect(named('src/Pol.svelte')).toEqual({ error: "there's no story file, view or folder src/Pol.svelte. Did you mean src/Poll.svelte?", exit: 2 })
      expect(named('lib/iu')).toEqual({ error: "there's no story file, view or folder lib/iu. Did you mean lib/ui?", exit: 2 })
    })
  })

  test("a view with no stories file goes by its file, as a story file does, and a page's frames are a story's", () => {
    const HEADER: IndexStory = { id: 'src-header--as-designed', file: 'src/Header.svelte', story: 'AsDesigned', name: 'As Designed', title: 'src/Header', url: frameUrl('src/Header.svelte', 'AsDesigned') }
    const LANDING: IndexStory = { id: 'design-landing--as-designed', file: 'design/landing.html', story: 'AsDesigned', name: 'As Designed', title: 'design/landing', url: pageUrl('design/landing.html', 'AsDesigned') }
    const landing = SIZES.flatMap((size) =>
      THEMES.map((theme) => ({ id: `${LANDING.id}:${size}:${theme}`, url: pageUrl(LANDING.file, LANDING.story, theme), name: LANDING.name, section: `stories:${LANDING.file}`, width: 390, column: LANDING.id, size, theme })),
    )
    const views = knownOf(
      ROOT,
      { stories: [POLL, HEADER, LANDING], problems: [{ file: 'design/piece.html' }], sizes: [{ name: 'mobile' }, { name: 'desktop' }], themes: { values: THEMES } },
      { designs: [...designsOf(POLL), ...designsOf(HEADER), ...landing, HOME] },
    )
    expect(views.storyFiles).toEqual(['design/landing.html', 'design/piece.html', 'src/Header.svelte', 'src/Poll.stories.ts'])
    expect(landing.map((design) => storyOf(design, views))).toEqual([LANDING, LANDING, LANDING, LANDING])
    expect(landing.map(htmlFileOf)).toEqual([undefined, undefined, undefined, undefined])
    const named = (args: string[], wanted = {}) => resolveTargets(args, views, ROOT, wanted)
    expect(named(['src/Header.svelte'])).toEqual({ designs: designsOf(HEADER), files: ['src/Header.svelte'] })
    expect(named(['design/landing.html'])).toEqual({ designs: landing, files: ['design/landing.html'] })
    expect(named(['design/landing.html:AsDesigned'], { one: true, themes: ['dark'] })).toEqual({ designs: [landing[1]!], files: [] })
    // Narrowed by size and theme, as a story's are, where an HTML design stays
    expect(named(['design'], { sizes: ['desktop'] })).toEqual({ designs: [...landing.slice(2), HOME], files: ['design/landing.html', 'design/piece.html'] })
    // A piece of a page shows nothing, but has its problem
    expect(named(['design/piece.html'])).toEqual({ designs: [], files: ['design/piece.html'] })
  })

  test("a design's story, file and name", () => {
    expect(designsOf(CLOSED).map((design) => storyOf(design, known))).toEqual([CLOSED, CLOSED, CLOSED, CLOSED])
    expect(storyOf(HOME, known)).toBeUndefined()
    expect(addressOf(POLL)).toBe('src/Poll.stories.ts:AsDesigned')
    expect([htmlFileOf(HOME), htmlFileOf(ABOUT), htmlFileOf(designsOf(POLL)[0]!)]).toEqual(['design/home.html', 'design/pages/about us.html', undefined])
    expect([frameName(designsOf(POLL)[1]!), frameName({ ...HOME, size: 'mobile' }), frameName(HOME)]).toEqual(['mobile · dark', 'mobile', ''])
  })
})

describe('choosing a server', () => {
  const health = (root: string, more: Partial<Health> = {}): Health => ({ melzin: VERSION, root, config: null, pid: 1, ...more })
  const at = (port: number, answer: Health) => ({ url: `http://127.0.0.1:${port}/`, health: answer })
  const want = { cwd: '/home/someone/app/src', version: VERSION }

  test("every one whose root holds the cwd, when it's for no project, as melzin state asks", () => {
    const [app, above] = [at(4322, health('/home/someone/app')), at(4321, health('/home/someone'))]
    expect(chooseServers([], want)).toEqual({ none: true })
    expect(chooseServers([above, app], want)).toEqual({ found: [above, app] })
    expect(chooseServers([at(4321, health('/home/someone/app/src'))], want)).toEqual({ found: [at(4321, health('/home/someone/app/src'))] })
    expect(chooseServers([at(4321, health('/'))], want)).toEqual({ found: [at(4321, health('/'))] })
    expect(chooseServers([at(4321, health('/home/someone/app/src/forms')), at(4322, health('/home/someone/ap'))], want)).toEqual({ none: true })
    // One of another version is left out, and says so only when there's no other: the deepest
    const old = [at(4323, health('/home/someone', { melzin: '0.1.0' })), at(4324, health('/home/someone/app', { melzin: '0.1.0' }))]
    expect(chooseServers([...old, above], want)).toEqual({ found: [above] })
    expect(chooseServers(old, want)).toEqual({ mismatch: old[1]! })
  })

  test('each once, in their order: one can answer on 127.0.0.1 and ::1', () => {
    const app = health('/home/someone/app')
    const again = { url: 'http://[::1]:4321/', health: app }
    const other = health('/home/someone/app', { pid: 2 })
    expect(chooseServers([at(4321, app), again, at(4322, other), at(4323, health('/home/someone/shop'))], want)).toEqual({ found: [at(4321, app), at(4322, other)] })
    // One process can run two, each on its port
    expect(chooseServers([at(4321, app), at(4322, app)], want)).toEqual({ found: [at(4321, app), at(4322, app)] })
    // Not one of another version
    expect(chooseServers([at(4321, health('/home/someone/app', { melzin: '0.1.0' })), at(4322, other)], want)).toEqual({ found: [at(4322, other)] })
  })

  test('with the config asked for, and of the same version', () => {
    const config = '/home/someone/app/melzin.config.ts'
    expect(chooseServers([at(4321, health('/home/someone/app', { config }))], { ...want, config })).toEqual({ found: [at(4321, health('/home/someone/app', { config }))] })
    expect(chooseServers([at(4321, health('/home/someone/app'))], { ...want, config })).toEqual({ none: true })
    expect(chooseServers([at(4321, health('/home/someone/app', { melzin: '0.1.0' }))], want)).toEqual({ mismatch: at(4321, health('/home/someone/app', { melzin: '0.1.0' })) })
    expect(chooseServers([at(4321, health('/home/someone/app', { melzin: '0.1.0' })), at(4322, health('/home/someone/app'))], want)).toEqual({ found: [at(4322, health('/home/someone/app'))] })
  })

  test("for a project, none above it: it shows another's files, like the checkout that a worktree is in", () => {
    const app = at(4321, health('/home/someone/app'))
    const project = '/home/someone/app/.claude/worktrees/task'
    const own = at(4322, health(project))
    const task = { ...want, cwd: `${project}/src`, project }
    // It's named, for a command told to use it to say why it can't
    expect(chooseServers([app], task)).toEqual({ none: true, above: app })
    expect(chooseServers([app, own], task)).toEqual({ found: [own] })
    // Another version above doesn't count against it either
    const old = at(4321, health('/home/someone/app', { melzin: '0.1.0' }))
    expect(chooseServers([old], task)).toEqual({ none: true, above: old })
    // One started in a folder of the project's shows its files, and the deepest wins
    const inside = at(4323, health(`${project}/src`))
    expect(chooseServers([inside], task)).toEqual({ found: [inside] })
    expect(chooseServers([own, inside], task)).toEqual({ found: [inside] })
    // For none, as melzin state asks: the canvas in use can be the checkout's, even with one of the worktree's
    expect(chooseServers([app, own], { ...want, cwd: `${project}/src` })).toEqual({ found: [app, own] })
  })

  test('on Windows, whose paths ignore letter case, without it', () => {
    const windows = { cwd: 'C:\\Users\\Ana\\Shop\\src', version: VERSION }
    const shop = at(4321, health('c:\\users\\ana\\shop', { config: 'c:\\users\\ana\\shop\\melzin.config.ts' }))
    expect(chooseServers([shop], windows, 'win32')).toEqual({ found: [shop] })
    expect(chooseServers([shop], { ...windows, config: 'C:\\Users\\Ana\\Shop\\melzin.config.ts' }, 'win32')).toEqual({ found: [shop] })
    expect(chooseServers([at(4321, health('C:\\Users\\Ana\\Shopping')), at(4322, health('D:\\Users\\Ana\\Shop'))], windows, 'win32')).toEqual({ none: true })
    expect(chooseServers([shop], { ...windows, project: 'C:\\Users\\Ana\\Shop' }, 'win32')).toEqual({ found: [shop] })
    expect(chooseServers([shop], { ...windows, project: 'C:\\Users\\Ana\\Shop\\src' }, 'win32')).toEqual({ none: true, above: shop })
    // Elsewhere, it counts
    expect(chooseServers([at(4321, health('/home/someone/App'))], want, 'linux')).toEqual({ none: true })
  })

  test("the project's root: the nearest folder up with a config or a package.json", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'melzin-root-')))
    try {
      await mkdir(join(root, 'site', 'src', 'views'), { recursive: true })
      await writeFile(join(root, 'package.json'), '{}\n')
      expect(projectRoot(join(root, 'site', 'src', 'views'))).toBe(root)
      await writeFile(join(root, 'site', 'melzin.config.mjs'), 'export default {}\n')
      expect(projectRoot(join(root, 'site', 'src', 'views'))).toBe(join(root, 'site'))
      expect(projectRoot(root)).toBe(root)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe("the commands' requests", () => {
  let server: Server
  let base: string
  let gone: AbortSignal | undefined

  beforeAll(async () => {
    server = createServer((request, response) => {
      const path = request.url ?? '/'
      if (path === '/lines') {
        readJson(request).then((body) => {
          const answer = lines(response)
          for (const value of body.values as unknown[]) answer.send(value)
          answer.end()
        })
      } else if (path === '/endless') {
        const answer = lines(response)
        gone = answer.signal
        answer.send({ n: 1 })
      } else if (path === '/gone') {
        sendJson(response, 404, { error: 'there is no design src-poll--as-designed:mobile' })
      } else if (path === '/text') {
        response.end('not JSON')
      } else {
        sendJson(response, 200, { method: request.method, path })
      }
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(() => {
    server.closeAllConnections()
    return new Promise<void>((done) => server.close(() => done()))
  })

  const signal = () => new AbortController().signal

  test('JSON asked for and answered, whatever the status', async () => {
    expect(await getJson(`${base}/thing?x=1`, signal())).toEqual({ status: 200, body: { method: 'GET', path: '/thing?x=1' } })
    expect(await postJson(`${base}/gone`, {}, signal())).toEqual({ status: 404, body: { error: 'there is no design src-poll--as-designed:mobile' } })
    await expect(getJson(`${base}/text`, signal())).rejects.toThrow(new HttpError(`${base}/text answered 200 with no JSON`, 200, 'not JSON'))
  })

  test('lines of JSON, as they come', async () => {
    const values: unknown[] = []
    for await (const value of postLines(`${base}/lines`, { values: [1, { design: 'home' }, 'three'] }, signal())) values.push(value)
    expect(values).toEqual([1, { design: 'home' }, 'three'])
    const failed = postLines(`${base}/gone`, {}, signal()).next()
    await expect(failed).rejects.toBeInstanceOf(HttpError)
    await expect(failed).rejects.toThrow('there is no design src-poll--as-designed:mobile')
  })

  test('stopping early tells the server, which stops', async () => {
    for await (const value of postLines(`${base}/endless`, {}, signal())) {
      expect(value).toEqual({ n: 1 })
      break
    }
    await eventually(async () => expect(gone?.aborted).toBe(true))
  })

  test("a port where nothing answers is Unreachable; an abort is just that", async () => {
    const free = createServer()
    await new Promise<void>((done) => free.listen(0, '127.0.0.1', done))
    const port = (free.address() as AddressInfo).port
    await new Promise<void>((done) => free.close(() => done()))
    const unreachable = await getJson(`http://127.0.0.1:${port}/x?y=1`, signal()).catch((error: unknown) => error)
    expect(unreachable).toBeInstanceOf(Unreachable)
    expect((unreachable as Error).message).toStartWith(`nothing answers at http://127.0.0.1:${port}/x: `)

    const controller = new AbortController()
    const asking = postLines(`${base}/endless`, {}, controller.signal)
    expect(await asking.next()).toEqual({ value: { n: 1 }, done: false })
    controller.abort()
    const aborted = await asking.next().catch((error: unknown) => error)
    expect(aborted).not.toBeInstanceOf(Unreachable)
    expect((aborted as Error).name).toBe('AbortError')
  })
})

describe("the commands' routes", () => {
  test('answer only this machine', () => {
    const from = (remoteAddress: string | undefined) => fromThisMachine({ socket: { remoteAddress } } as IncomingMessage)
    expect(['127.0.0.1', '127.1.2.3', '::1', '::ffff:127.0.0.1'].map(from)).toEqual([true, true, true, true])
    expect(['192.168.1.5', '::ffff:192.168.1.5', '10.0.0.1', 'fe80::1', undefined].map(from)).toEqual([false, false, false, false, false])
  })

  test("take a POST only from no page, as a command sends it, or from one of the server's own", () => {
    const from = (headers: Record<string, string>) => fromItsPages({ headers } as unknown as IncomingMessage)
    expect(from({ host: '127.0.0.1:4321' })).toBe(true)
    expect(from({ host: '127.0.0.1:4321', origin: 'http://127.0.0.1:4321' })).toBe(true)
    expect(from({ host: 'LocalHost:4321', origin: 'http://localhost:4321' })).toBe(true)
    expect(from({ host: '[::1]:4321', origin: 'http://[::1]:4321' })).toBe(true)
    // Another site's: another port, another name, a page with no origin
    expect(from({ host: '127.0.0.1:4321', origin: 'http://127.0.0.1:5173' })).toBe(false)
    expect(from({ host: '127.0.0.1:4321', origin: 'http://localhost:4321' })).toBe(false)
    expect(from({ host: '127.0.0.1:4321', origin: 'https://example.com' })).toBe(false)
    expect(from({ host: '127.0.0.1:4321', origin: 'null' })).toBe(false)
    expect(from({ origin: 'http://127.0.0.1:4321' })).toBe(false)
  })

  test("and only as JSON, which a page of another site can't send without asking first", () => {
    const sends = (type?: string) => sendsJson({ headers: type === undefined ? {} : { 'content-type': type } } as unknown as IncomingMessage)
    expect([sends('application/json'), sends('application/json; charset=utf-8'), sends('Application/JSON')]).toEqual([true, true, true])
    expect([sends(), sends('text/plain;charset=UTF-8'), sends('application/x-www-form-urlencoded'), sends('multipart/form-data; boundary=x')]).toEqual([false, false, false, false])
  })

  // Through an address of this machine on its network, when it has one
  const lan = Object.values(networkInterfaces())
    .flat()
    .find((each) => each?.family === 'IPv4' && !each.internal)?.address
  test.skipIf(lan === undefined)("and refuse the network, but for the frames' own", async () => {
    const routes = commandRoutes({ version: VERSION, root: '/app', configFile: () => undefined, index: new Map() } as unknown as RoutesContext)
    const server = createServer((request, response) => {
      if (!routes.handle(request, response)) sendJson(response, 404, {})
    })
    await new Promise<void>((done) => server.listen(0, '0.0.0.0', done))
    const port = (server.address() as AddressInfo).port
    try {
      const local = await fetch(`http://127.0.0.1:${port}${HEALTH_PATH}`)
      expect(local.status).toBe(200)
      const network = await fetch(`http://${lan}:${port}${HEALTH_PATH}`)
      expect(network.status).toBe(403)
      expect(await network.json()).toEqual({ error: "Melzin's commands answer only requests from this machine" })
      const frame = await fetch(`http://${lan}:${port}${TAKES_PATH}?file=src/Note.stories.js`)
      expect([frame.status, await frame.json()]).toEqual([404, { error: '"src/Note.stories.js" isn\'t a story file' }])
    } finally {
      await routes.close()
      await new Promise<void>((done) => server.close(() => done()))
    }
  })
})

describe('a Melzin for the commands', () => {
  const PROJECT = {
    'melzin.config.js': 'export default {}\n',
    'src/Note.svelte': '<script>let { text } = $props()</script>\n<p>{text}</p>\n',
    'src/Note.stories.js': "import Note from './Note.svelte'\nexport default { component: Note, args: { text: 'Hi' } }\nexport const Typical = {}\n",
  }
  let root: string
  /** A project no Melzin runs for. */
  let other: string
  let server: MelzinServer
  let port: number

  beforeAll(async () => {
    root = await makeProject(PROJECT)
    other = await makeProject(PROJECT)
    server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    port = Number(new URL(server.url).port)
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    for (const folder of [root, other]) if (folder !== undefined) await rm(folder, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('says which Melzin it is', async () => {
    const answer = await fetch(new URL(HEALTH_PATH, server.url))
    expect(answer.status).toBe(200)
    expect(answer.headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(await answer.json()).toEqual({ melzin: VERSION, root, config: join(root, 'melzin.config.js'), pid: process.pid })
    const head = await fetch(new URL(HEALTH_PATH, server.url), { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')
  })

  test("answers the commands' routes, each with its own method", async () => {
    for (const path of [CHECK_PATH, SHOT_PATH, INSPECT_PATH]) {
      const wrong = await fetch(new URL(path, server.url))
      expect([wrong.status, wrong.headers.get('allow'), await wrong.json()]).toEqual([405, 'POST', { error: `${path} takes POST` }])
      // The route's own answer, whatever it is once built: no browser here, and nothing asked
      const answer = await fetch(new URL(path, server.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      await answer.arrayBuffer()
      expect([403, 404, 405, 415]).not.toContain(answer.status)
    }
    const wrong = await fetch(new URL(CATALOG_PATH, server.url), { method: 'POST' })
    expect([wrong.status, wrong.headers.get('allow'), await wrong.json()]).toEqual([405, 'GET, HEAD', { error: `${CATALOG_PATH} takes GET and HEAD` }])
    const catalog = await fetch(new URL(CATALOG_PATH, server.url))
    await catalog.arrayBuffer()
    expect([404, 405]).not.toContain(catalog.status)
  })

  test("takes the commands' POSTs as JSON, from no page or its own, and the canvas's as it did", async () => {
    const own = new URL(server.url).origin
    const post = (path: string, headers: Record<string, string>, body = '{}') => fetch(new URL(path, server.url), { method: 'POST', headers, body })
    const json = { 'Content-Type': 'application/json' }
    // A page of another site can send text, or a form, without asking first: they aren't JSON
    const notJson: Record<string, string>[] = [{}, { 'Content-Type': 'text/plain' }, { 'Content-Type': 'application/x-www-form-urlencoded' }]
    for (const path of [CHECK_PATH, SHOT_PATH, INSPECT_PATH]) {
      for (const headers of notJson) {
        const text = await post(path, headers)
        expect([text.status, await text.json()]).toEqual([415, { error: `${path} takes JSON (Content-Type: application/json)` }])
      }
      // Once a preflight lets it send JSON, its Origin names it
      for (const origin of ['http://localhost:5173', 'null']) {
        const foreign = await post(path, { ...json, Origin: origin })
        expect([foreign.status, await foreign.json()]).toEqual([403, { error: "Melzin's commands don't answer other sites' pages" }])
      }
      const fromOwn = await post(path, { 'Content-Type': 'application/json; charset=utf-8', Origin: own })
      await fromOwn.arrayBuffer()
      expect([403, 404, 405, 415]).not.toContain(fromOwn.status)
    }
    // The canvas's POSTs, which name its page's origin, aren't the commands': what it shows, and the pictures it wants
    const tab = new AbortController()
    try {
      const events = await fetch(new URL(`${EVENTS_PATH}?tab=own`, server.url), { signal: tab.signal })
      await events.body!.getReader().read() // connected
      const report = { selected: null, element: null, search: 'own', hidden: { sizes: [], themes: [], sections: [] } }
      expect((await post(`${STATE_PATH}?tab=own&used`, { ...json, Origin: own }, JSON.stringify(report))).status).toBe(204)
      const wanted = await post(`${PICTURES_PATH}/wanted`, { ...json, Origin: own }, JSON.stringify({ designs: [] }))
      expect([wanted.status, await wanted.json()]).toEqual([200, { maker: false, queued: 0 }])
    } finally {
      tab.abort()
    }
  })

  test('is found from below its root, on its port, and is what it knows', async () => {
    const want = { cwd: join(root, 'src'), version: VERSION, port, signal: new AbortController().signal }
    const choice = await findServers(want)
    if (!('found' in choice)) throw new Error(`not found: ${JSON.stringify(choice)}`)
    expect(choice.found).toHaveLength(1)
    const [found] = choice.found
    expect(found!.health.root).toBe(root)
    expect(found!.url).toMatch(new RegExp(`^http://(127\\.0\\.0\\.1|\\[::1\\]):${port}/$`))
    expect(await findServers({ ...want, version: '0.0.1' })).toMatchObject({ mismatch: { health: { melzin: VERSION } } })
    expect(await findServers({ ...want, config: join(root, 'other.config.js') })).toEqual({ none: true })
    expect(await findServers({ ...want, cwd: other })).toEqual({ none: true })

    const { context } = contextFor(join(root, 'src'))
    const used = await withServer(context, { port, start: false, browser: false }, async (each) => each)
    expect(used).toEqual({ url: found!.url, root, own: false })
    const known = await readKnown(used, context.signal)
    expect(known.stories.map(addressOf)).toEqual(['src/Note.stories.js:Typical'])
    expect(known.storyFiles).toEqual(['src/Note.stories.js'])
    expect(known.designs.map((design) => design.size)).toEqual(['mobile', 'tablet', 'desktop'])
    expect(known.sizes).toEqual(['mobile', 'tablet', 'desktop'])
    expect(designIds(resolveTargets(['Note.stories.js:Typical'], known, join(root, 'src'), { one: true }))).toEqual(['src-note--typical:mobile'])
  })

  test('a project inside its root, as a worktree can be, gets one of its own, though what the canvas shows is still found from there', async () => {
    const worktree = join(root, '.claude', 'worktrees', 'task')
    for (const [path, content] of Object.entries({ ...PROJECT, 'package.json': '{ "name": "project" }\n', 'src/Note.stories.js': PROJECT['src/Note.stories.js'].replace('Typical', 'InTheWorktree') })) {
      await mkdir(dirname(join(worktree, path)), { recursive: true })
      await writeFile(join(worktree, path), content)
    }
    const { context, printed } = contextFor(join(worktree, 'src'))
    const stories = (used: UsedServer) => readKnown(used, context.signal).then((known) => known.stories.map(addressOf))
    await expect(withServer(context, { port, start: true, browser: false }, stories)).rejects.toThrow(
      new CommandError(`the Melzin on port ${port} runs for ${root}, and this project is ${worktree}`, 2),
    )
    const work = () => withServer(context, { start: true, browser: false }, async (used) => [used.root, used.own, await stories(used)])
    expect(await work()).toEqual([worktree, true, ['src/Note.stories.js:InTheWorktree']])
    expect((await runningServers(context, { port })).map((used) => used.root)).toEqual([root])
    expect(printed.err).toEqual([])
    // It says so when it finds the one above, on a port a canvas lands on
    const canvas = await startServer({ root, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'canvas'), browser: null })
    try {
      expect(await work()).toEqual([worktree, true, ['src/Note.stories.js:InTheWorktree']])
      const [note = '', ...others] = printed.err
      expect(others).toEqual([])
      expect(note).toMatch(new RegExp(`^melzin: note: the Melzin at http://(127\\.0\\.0\\.1|\\[::1\\]):${new URL(canvas.url).port}/ runs for `))
      expect(note).toEndWith(` runs for ${root}, and this project is ${worktree}, so one starts for it`)
    } finally {
      await canvas.close()
    }
  })

  test("says why it can't use one", async () => {
    const free = createServer()
    await new Promise<void>((done) => free.listen(0, '127.0.0.1', done))
    const nothing = (free.address() as AddressInfo).port
    await new Promise<void>((done) => free.close(() => done()))
    const use = async () => 'used'
    await expect(withServer(contextFor(root).context, { port: nothing, start: true, browser: false }, use)).rejects.toThrow(
      new CommandError(`nothing answers as Melzin for this project on port ${nothing}`, 2),
    )
    await expect(withServer(contextFor(other).context, { port, start: true, browser: false }, use)).rejects.toThrow(
      new CommandError(`nothing answers as Melzin for this project on port ${port}`, 2),
    )
    await expect(withServer(contextFor(other).context, { start: false, browser: false }, use)).rejects.toThrow(
      new CommandError('no Melzin is running for this project: start it with melzin', 2),
    )
  })

  test('starts one out of sight when none runs, and stops it after', async () => {
    const { context } = contextFor(join(other, 'src'))
    let url = ''
    const stories = await withServer(context, { start: true, browser: false }, async (used) => {
      expect(used).toMatchObject({ root: other, own: true })
      expect(used.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/)
      url = used.url
      return (await readKnown(used, context.signal)).stories.map(addressOf)
    })
    expect(stories).toEqual(['src/Note.stories.js:Typical'])
    await expect(fetch(new URL(HEALTH_PATH, url))).rejects.toThrow()
  })

  test('an interrupted command ends with 130', async () => {
    const controller = new AbortController()
    controller.abort()
    const { context, printed } = contextFor(other, controller.signal)
    expect(await exitCode('check', context, () => withServer(context, { start: true, browser: false }, async () => 0))).toBe(130)
    expect(printed.err).toEqual([])
  })
})

function designIds(resolution: ReturnType<typeof resolveTargets>): string[] {
  if ('error' in resolution) throw new Error(resolution.error)
  return resolution.designs.map((design) => design.id)
}

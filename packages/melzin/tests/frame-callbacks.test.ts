// What the frames of a story file leave out, as the server reads it from the view's file, and the frames
// a change outdates. The page takes such a change in place in live.test.ts.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { frameCallbacks, type FrameCallbacks } from '../src/frame-callbacks.ts'
import { startServer, type MelzinServer } from '../src/server.ts'
import { HOOK_TIMEOUT, TEST_TIMEOUT, eventually, makeProject } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

/** A view that asks about these callbacks. */
const ASKING = (...names: string[]) =>
  `<script>\n  let { ondelete, onsave } = $props()\n</script>\n\n${names.map((name) => `{#if ${name}}<button onclick={${name}}>${name}</button>{/if}`).join('')}\n`
const STORIES = (component: string, from: string) => `import { ${component} } from '${from}'\nexport default { component: ${component === 'default as Card' ? 'Card' : component} }\nexport const Typical = {}\n`

const PROJECT = {
  'melzin.config.js': "export default { views: ['src/Plain.svelte'] }\n",
  'src/Card.svelte': ASKING('ondelete'),
  'src/Other.svelte': ASKING('onsave'),
  'src/Broken.svelte': '{#if ondelete}Delete\n',
  'src/Plain.svelte': '<p>No props</p>\n',
  'src/index.js': "export { default as Card } from './Card.svelte'\n",
  'src/Card.stories.js': STORIES('default as Card', './Card.svelte'),
  'src/Folder.stories.js': STORIES('Card', './index.js'),
  'src/Broken.stories.js': STORIES('default as Card', './Broken.svelte'),
  'src/Late.stories.js': STORIES('default as Card', './Late.svelte'),
  'src/Later.stories.js': STORIES('Later', './late.js'),
  'src/late.js': "export { default as Later } from './Later.svelte'\n",
  'src/Cards.stories.js': STORIES('Card', './cards'),
  'src/Round.stories.js': STORIES('Card', './round.js'),
  'src/round.js': "export { Card } from './about.js'\n",
  'src/about.js': "export { Card } from './round.js'\n",
  'src/Made.stories.js': "import { Card } from './index.js'\nexport default { component: Object.assign(Card, {}) }\nexport const Typical = {}\n",
}

describe('what the frames of a story file leave out', () => {
  let root: string
  let server: MelzinServer
  let callbacks: FrameCallbacks
  beforeAll(async () => {
    root = await makeProject(PROJECT)
    server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.cache', 'melzin'), browser: null })
    callbacks = frameCallbacks([root], () => server.vite)
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  /** For the story file's own module, which goes by its name here. */
  const leftOut = (file: string) => callbacks.leftOut(file, server.index.get(`src/${file}`))
  const outdated = (type: 'create' | 'update' | 'delete', file: string, read: () => string | Promise<string> = () => '') => callbacks.outdated({ type, file: join(root, 'src', file), read })
  const write = (file: string, content: string) => writeFile(join(root, 'src', file), content)

  test("comes from the view's file, through the modules that export it again, and is read once while the file stays as it is", async () => {
    const names = await leftOut('Card.stories.js')
    expect(names).toEqual(['ondelete'])
    expect(await leftOut('Folder.stories.js')).toBe(names)
    expect(await leftOut('Card.stories.js')).toBe(names)
  })

  test("is nothing when it can't be told: the view doesn't parse, isn't there, or can't be traced to a file, or has no stories file", async () => {
    for (const file of ['Broken.stories.js', 'Late.stories.js', 'Made.stories.js', 'Round.stories.js', 'Plain.svelte']) expect([file, await leftOut(file)]).toEqual([file, []])
    expect(server.index.get('src/Plain.svelte')?.view).toBe('component')
    // A story file removed, before the index hears of it and after
    expect(await callbacks.leftOut('Gone.stories.js', { ...server.index.get('src/Card.stories.js')!, file: 'src/Gone.stories.js' })).toEqual([])
    expect(await callbacks.leftOut('Gone.stories.js', undefined)).toEqual([])
  })

  test('is outdated by a save of a file it comes from that changes it, and by no other', async () => {
    await Promise.all(['Card.stories.js', 'Folder.stories.js', 'Late.stories.js'].map(leftOut))
    await write('Card.svelte', `${ASKING('ondelete')}\n<p>More</p>\n`)
    expect(await outdated('update', 'Card.svelte')).toEqual([])
    await write('Card.svelte', ASKING('ondelete', 'onsave'))
    expect(await outdated('update', 'Other.svelte')).toEqual([])
    expect((await outdated('update', 'Card.svelte')).sort()).toEqual(['Card.stories.js', 'Folder.stories.js'])

    // As Vite asks for each module again
    expect(await leftOut('Card.stories.js')).toEqual(['ondelete', 'onsave'])
    expect(await outdated('update', 'Card.svelte')).toEqual(['Folder.stories.js'])
    await leftOut('Folder.stories.js')

    await write('index.js', "export { default as Card } from './Other.svelte'\n")
    expect(await outdated('update', 'index.js')).toEqual(['Folder.stories.js'])
    await write('Card.stories.js', STORIES('default as Card', './Other.svelte'))
    expect(await outdated('update', 'Card.stories.js')).toEqual(['Card.stories.js'])
  })

  test("isn't outdated by a save that only orders the view's props another way", async () => {
    await write('Card.stories.js', PROJECT['src/Card.stories.js'])
    await write('Card.svelte', ASKING('ondelete', 'onsave'))
    expect(await leftOut('Card.stories.js')).toEqual(['ondelete', 'onsave'])
    await write('Card.svelte', ASKING('ondelete', 'onsave').replace('{ ondelete, onsave }', '{ onsave, ondelete }'))
    expect(await outdated('update', 'Card.svelte')).not.toContain('Card.stories.js')
    expect(await leftOut('Card.stories.js')).toEqual(['onsave', 'ondelete'])
  })

  test("stays while the view can't be read, and is outdated once a view that wasn't there is written", async () => {
    await write('Card.stories.js', STORIES('default as Card', './Other.svelte'))
    expect(await leftOut('Card.stories.js')).toEqual(['onsave'])
    await write('Other.svelte', '{#if ondelete}Delete\n')
    expect(await outdated('update', 'Other.svelte')).toEqual([])
    await rm(join(root, 'src', 'Other.svelte'))
    expect(await outdated('delete', 'Other.svelte')).toEqual([])

    expect(await leftOut('Late.stories.js')).toEqual([])
    await write('Late.svelte', ASKING('ondelete'))
    // Vite finds it once its watcher has
    await eventually(async () => expect(await outdated('create', 'Late.svelte')).toEqual(['Late.stories.js']))

    // Through a module that exports it again, and from a folder
    expect([await leftOut('Later.stories.js'), await leftOut('Cards.stories.js')]).toEqual([[], []])
    await write('Later.svelte', ASKING('onsave'))
    await eventually(async () => expect(await outdated('create', 'Later.svelte')).toEqual(['Later.stories.js']))
    await mkdir(join(root, 'src', 'cards'))
    await write('cards/index.js', "export { default as Card } from '../Late.svelte'\n")
    await eventually(async () => expect(await outdated('create', 'cards/index.js')).toContain('Cards.stories.js'))
  })

  test("is read again for a new file only where it can be the view that wasn't there, by its name", async () => {
    await write('Missing.stories.js', STORIES('default as Card', './Missing.svelte'))
    expect(await callbacks.leftOut('Missing.stories.js', { ...server.index.get('src/Card.stories.js')!, file: 'src/Missing.stories.js' })).toEqual([])
    // Read again, it would say so
    await write('Missing.stories.js', STORIES('default as Card', './Late.svelte'))
    expect(await outdated('create', 'Another.svelte')).toEqual([])
    expect(await outdated('create', 'Missing.svelte')).toEqual(['Missing.stories.js'])
  })

  test("is of the props' types too, through the files they come from", async () => {
    const TYPED = (script: string) => `<script lang="ts">\n  ${script}\n</script>\n\n<p>{name}</p>\n`
    await write('props.ts', "export type { CardProps } from './typed.ts'\n")
    await write(
      'typed.ts',
      `import type { EventHandler } from 'svelte/elements'
export type Status = 'on' | 'off'
export interface Handler { (id: string): void }
export interface CardProps {
  name: string
  online?: boolean
  onboarding?: { step: number }
  onlyFor: string[] | null
  onvote?: (id: string) => void
  onpick(id: string): void
  onsave: Handler
  onsubmit?: EventHandler<SubmitEvent>
  onother?: Missing
}
`,
    )
    await write('Typed.stories.js', STORIES('default as Card', './Typed.svelte'))
    const typed = (script: string) => write('Typed.svelte', TYPED(script)).then(() => callbacks.leftOut('Typed.stories.js', { ...server.index.get('src/Card.stories.js')!, file: 'src/Typed.stories.js' }))
    const ofData = ['online', 'onboarding', 'onlyFor']
    // Whether it takes them one by one or not, and by a type of its own made of the other's
    expect(await typed("import type { CardProps } from './props.ts'\n  let { name }: CardProps = $props()")).toEqual(ofData)
    expect(await typed("import type { CardProps } from './typed.ts'\n  let { name, online, onvote, ...rest }: CardProps = $props()")).toEqual(ofData)
    expect(await typed("import type { CardProps } from './typed.ts'\n  interface Props extends CardProps { onlyStep?: number }\n  let { name, onlyStep }: Props = $props()")).toEqual(['onlyStep', ...ofData])
    expect(await typed("import type { CardProps } from './typed.ts'\n  let { name }: Pick<CardProps, 'name' | 'online' | 'onvote'> = $props()")).toEqual(['online'])
    // One prop of an imported type, beside those that its own file says
    expect(await typed("import type { Status, Handler } from './typed.ts'\n  let { name, online, onsave, onlyStep }: { name: string; online: Status; onsave: Handler; onlyStep: number } = $props()")).toEqual(['onlyStep', 'online'])
    expect(await typed("import type { Status } from './typed.ts'\n  let { name, online, onopen }: { name: string; online: Status; onopen: () => void } = $props()")).toEqual(['online'])
    // With a package's there too
    expect(await typed("import type { EventHandler } from 'svelte/elements'\n  import type { Status } from './nowhere.ts'\n  let { name, online, onclick }: { name: string; online: Status; onclick: EventHandler } = $props()")).toEqual([])

    // A save of a file that only its types come from
    expect(await outdated('update', 'typed.ts')).toEqual([])
    await write('nowhere.ts', "export type { Status } from './typed.ts'\n")
    await eventually(async () => expect(await outdated('create', 'nowhere.ts')).toEqual(['Typed.stories.js']))
    expect(await typed("import type { Status } from './nowhere.ts'\n  let { name, online }: { name: string; online: Status } = $props()")).toEqual(['online'])
    await write('typed.ts', 'export type Status = () => string\n')
    expect(await outdated('update', 'typed.ts')).toEqual(['Typed.stories.js'])
    expect(await outdated('update', 'props.ts')).toEqual([])
  })

  test("is outdated in a direction by a file that comes in place of the project's, its view or a type's", async () => {
    const inBold = (file: string, content: string) => mkdir(join(root, 'explore/bold/src'), { recursive: true }).then(() => writeFile(join(root, 'explore/bold/src', file), content))
    const bolds = (file: string) => callbacks.leftOut(`bold ${file}`, { ...server.index.get('src/Card.stories.js')!, file: `explore/bold/src/${file}` })
    await write('Near.svelte', ASKING('ondelete'))
    await write('near.ts', 'export interface NearProps { online?: boolean }\n')
    await write('Near.stories.js', STORIES('default as Card', './Near.svelte'))
    await inBold('Near.stories.js', STORIES('default as Card', './Near.svelte'))
    expect(await bolds('Near.stories.js')).toEqual(['ondelete'])
    await callbacks.leftOut('Near.stories.js', { ...server.index.get('src/Card.stories.js')!, file: 'src/Near.stories.js' })

    await inBold('Near.svelte', `<script lang="ts">\n  import type { NearProps } from './near.ts'\n  let { online }: NearProps = $props()\n</script>\n\n{online}\n`)
    const comes = (file: string) => callbacks.outdated({ type: 'create', file: join(root, 'explore/bold/src', file), read: () => '' })
    await eventually(async () => expect(await comes('Near.svelte')).toEqual(['bold Near.stories.js']))
    expect(await bolds('Near.stories.js')).toEqual(['online'])
    await inBold('near.ts', 'export interface NearProps { online?: () => void }\n')
    await eventually(async () => expect(await comes('near.ts')).toEqual(['bold Near.stories.js']))
    expect(await bolds('Near.stories.js')).toEqual([])
    // One that says the same, or that another direction has, is no news to it
    expect(await comes('near.ts')).toEqual([])
    expect(await callbacks.outdated({ type: 'create', file: join(root, 'explore/calm/src/near.ts'), read: () => '' })).toEqual([])
  })

  test('waits for a file that its editor empties before it writes it', async () => {
    await write('Card.svelte', ASKING('ondelete'))
    await write('Card.stories.js', PROJECT['src/Card.stories.js'])
    expect(await leftOut('Card.stories.js')).toEqual(['ondelete'])
    await write('Card.svelte', '')
    const read = async () => {
      await write('Card.svelte', ASKING('onsave'))
      return ''
    }
    expect(await outdated('update', 'Card.svelte', read)).toContain('Card.stories.js')
    expect(await leftOut('Card.stories.js')).toEqual(['onsave'])
  })
})

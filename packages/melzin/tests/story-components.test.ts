// The component that each story file shows, as files change: which of them are looked for again, each by itself, however
// long one takes and whatever changes meanwhile.

import { describe, expect, test } from 'bun:test'
import { StoryComponents, type Change, type ComponentPath } from '../src/story-components.ts'

/** Story files that each show a component through the files named, and the looks for them, which end at once but for those held. */
function project(ways: Record<string, string[]>) {
  const looks: string[] = []
  const held = new Map<string, () => void>()
  const isHeld = new Set<string>()
  const find = async (storyFile: string): Promise<ComponentPath | undefined> => {
    looks.push(storyFile)
    const files = ways[storyFile]
    if (isHeld.has(storyFile)) await new Promise<void>((done) => held.set(storyFile, done))
    return files === undefined ? undefined : { files, specifiers: files.map((file) => `./${file.split('/').at(-1)}`) }
  }
  const components = new StoryComponents(find)
  return {
    ways,
    components,
    known: () => Object.fromEntries(components.known),
    /** The looks since this was last called. */
    looks: () => looks.splice(0),
    hold: (storyFile: string) => void isHeld.add(storyFile),
    release(storyFile: string) {
      isHeld.delete(storyFile)
      held.get(storyFile)!()
      held.delete(storyFile)
    },
  }
}

const saved = (file: string): Change => ({ file, comes: false, isStoryFile: file.includes('.stories.') })
const came = (file: string): Change => ({ ...saved(file), comes: true })
/** Lets all that can go on without the test go on. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

const CARD = 'src/Card.stories.js'
const LIST = 'src/list/List.stories.js'
const WAYS = { [CARD]: ['src/Card.svelte'], [LIST]: ['src/list/index.js', 'src/list/List.svelte'] }

describe('the component each story file shows', () => {
  test('is known once all are, and looked for again once what its import goes through changes, or comes', async () => {
    const { ways, components, known, looks } = project({ ...WAYS })
    expect(components.areKept).toBe(false)
    await components.start(Object.keys(ways))
    expect([components.areKept, known(), looks()]).toEqual([true, { [CARD]: 'src/Card.svelte', [LIST]: 'src/list/List.svelte' }, [CARD, LIST]])

    for (const [change, outdated] of [
      [saved('src/list/index.js'), [LIST]],
      [saved('src/Card.svelte'), [CARD]],
      [came('src/list/List.ts'), [LIST]],
      [saved('src/list/List.ts'), []],
      [came('src/other/List.ts'), []],
      [saved(CARD), [CARD]],
      [saved('src/other.js'), []],
    ] as const) {
      expect([change, await components.update(change), looks()]).toEqual([change, outdated.length > 0, [...outdated]])
    }

    ways[CARD] = ['src/Other.svelte']
    await components.update(saved(CARD))
    expect(known()[CARD]).toBe('src/Other.svelte')
  })

  test("is known of a story file that comes, and no more of one that's gone", async () => {
    const { ways, components, known, looks } = project({ [CARD]: WAYS[CARD]! })
    await components.start([CARD])
    ways[LIST] = WAYS[LIST]!
    expect(await components.update(came(LIST))).toBe(true)
    expect(known()).toEqual({ [CARD]: 'src/Card.svelte', [LIST]: 'src/list/List.svelte' })
    delete ways[CARD]
    expect(await components.update(saved(CARD))).toBe(true)
    expect(known()).toEqual({ [LIST]: 'src/list/List.svelte' })
    looks()
    expect([await components.update(saved('src/Card.svelte')), looks()]).toEqual([false, []])
  })

  test('holds no other back while one look takes long, but until all were looked for at first', async () => {
    const { ways, components, known, hold, release } = project({ ...WAYS })
    const log: string[] = []
    hold(LIST)
    const all = components.start(Object.keys(ways)).then(() => log.push('all'))
    const during = components.update(saved(CARD)).then(() => log.push('a change meanwhile'))
    await settle()
    expect(log).toEqual([])
    release(LIST)
    await Promise.all([all, during])
    expect(log.toSorted()).toEqual(['a change meanwhile', 'all'])

    hold(LIST)
    const slow = components.update(saved(LIST)).then(() => log.push('the slow one'))
    ways[CARD] = ['src/Other.svelte']
    await components.update(saved(CARD))
    expect([log.length, known()]).toEqual([2, { [CARD]: 'src/Other.svelte', [LIST]: 'src/list/List.svelte' }])
    release(LIST)
    await slow
  })

  test('is looked for again by a look that hears of a change to what it went through, and by no other', async () => {
    const { ways, components, known, looks, hold, release } = project({ ...WAYS })
    await components.start(Object.keys(ways))
    looks()
    hold(LIST)
    const slow = components.update(saved(LIST))
    await settle()
    // It has read the index.js from before, which leads to another view since
    ways[LIST] = ['src/list/index.js', 'src/list/Rows.svelte']
    expect(await Promise.race([components.update(saved('src/other.js')), settle()])).toBe(false)
    const since = components.update(saved('src/list/index.js'))
    release(LIST)
    await Promise.all([slow, since])
    expect([looks(), known()[LIST]]).toEqual([[LIST, LIST], 'src/list/Rows.svelte'])

    hold(LIST)
    const another = components.update(saved(LIST))
    await settle()
    await components.update(saved('src/other.js'))
    release(LIST)
    await another
    expect(looks()).toEqual([LIST])

    // And it's gone for good, though the look had begun before
    hold(LIST)
    const last = components.update(saved(LIST))
    await settle()
    delete ways[LIST]
    const gone = components.update(saved(LIST))
    release(LIST)
    await Promise.all([last, gone])
    expect(known()).toEqual({ [CARD]: 'src/Card.svelte' })
  })

  test('is forgotten as nothing goes by it any more, by a look under way too, and found anew after', async () => {
    const { ways, components, known, hold, release } = project({ ...WAYS })
    await components.start(Object.keys(ways))
    hold(LIST)
    const before = components.update(saved(LIST))
    await settle()
    components.stop()
    expect([components.areKept, known()]).toEqual([false, {}])
    release(LIST)
    await before
    expect(known()).toEqual({})
    ways[LIST] = ['src/list/Rows.svelte']
    await components.start(Object.keys(ways))
    expect(known()).toEqual({ [CARD]: 'src/Card.svelte', [LIST]: 'src/list/Rows.svelte' })
  })
})

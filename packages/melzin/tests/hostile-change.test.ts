// The changes that make a story's args hostile, with no browser: longer texts, lists with fewer items, and
// with copies of them. hostile.test.ts has the states made of them, and the search for what breaks a view.

import { describe, expect, test } from 'bun:test'
import { renderChanged } from '../src/client/hostile.ts'
import { changed, pathText, resized, sizeOf, valueAt, type Change } from '../src/hostile/change.ts'
import { isId, itemsOf, namesOfKey } from '../src/hostile/copies.ts'
import { isAddress, longestWord, textOf, wordOf } from '../src/hostile/texts.ts'

describe('a change to the args', () => {
  const at = new Date('2026-01-15T12:00:00Z')
  const args = { title: 'Lunch', at, options: [{ id: 'a', label: 'Pizza' }, { id: 'b', label: 'Tacos' }], author: { name: 'Ana', email: 'ana@example.com' } }

  test('makes a text longer, at its path, and leaves the args as they were', () => {
    const next = changed(args, [{ at: ['title'], text: 12 }, { at: ['options', 1, 'label'], text: 8 }])
    expect(next).toEqual({ ...args, title: 'Lunch LunchL', options: [args.options[0]!, { id: 'b', label: 'Tacos Ta' }] })
    expect(args.title).toBe('Lunch')
    expect(next.at).toBe(at)
    expect(next.author).toBe(args.author)
    expect((next.options as unknown[])[0]).toBe(args.options[0])
  })

  test('leaves a member out, in one item or in every one', () => {
    expect(changed(args, [{ at: ['options', null, 'label'], without: true }]).options).toEqual([{ id: 'a' }, { id: 'b' }])
    expect(changed(args, [{ at: ['options', 0, 'label'], without: true }]).options).toEqual([{ id: 'a' }, args.options[1]!])
    expect(Object.keys(changed(args, [{ at: ['title'], without: true }]))).toEqual(['at', 'options', 'author'])
  })

  test('sets a value, one the story leaves out too', () => {
    expect(changed(args, [{ at: ['kind'], is: 'refund' }]).kind).toBe('refund')
    expect(changed(args, [{ at: ['author', 'name'], is: null }]).author).toEqual({ name: null, email: 'ana@example.com' })
  })

  test('does nothing where its path leads nowhere, or to a value of another kind', () => {
    const changes: Change[] = [
      { at: ['nothing'], text: 9 },
      { at: ['nothing', 'here'], is: 1 },
      { at: ['title', 'length'], text: 9 },
      { at: ['options', 'label'], text: 9 },
      { at: ['options', 7, 'label'], text: 9 },
      { at: ['at'], text: 9 },
      { at: ['title'], items: 3 },
      { at: ['at', 'time'], is: 1 },
    ]
    expect(changed(args, changes)).toStrictEqual(args)
    expect(changed(args, [{ at: ['nothing'], without: true }])).toStrictEqual(args)
  })

  test('is made at a path that leads to a value', () => {
    expect(['title', 'options', 'nothing'].map((name) => valueAt(args, [name]))).toEqual(['Lunch', args.options, undefined])
    expect([valueAt(args, ['options', 1, 'label']), valueAt(args, ['options', 'label']), valueAt(args, ['options', null]), valueAt(args, ['at', 'getTime'])]).toEqual(['Tacos', undefined, undefined, undefined])
  })

  test('says how far it goes, and goes another way', () => {
    expect([{ at: [], text: 3 }, { at: [], word: 4 }, { at: [], items: 5 }, { at: [], without: true as const }, { at: [], is: 6 }].map(sizeOf)).toEqual([3, 4, 5, undefined, undefined])
    expect(resized({ at: ['a'], word: 4 }, 2)).toEqual({ at: ['a'], word: 2 })
    expect(resized({ at: ['a'], is: 4 }, 2)).toEqual({ at: ['a'], is: 4 })
  })

  test("names its path as a stories file's limits do", () => {
    expect(pathText(['title'])).toBe('title')
    expect(pathText(['options', 1, 'label'])).toBe('options[].label')
    expect(pathText(['options', null, 'tags', 0])).toBe('options[].tags[]')
    expect(pathText(['rows', 'a b', 'c'])).toBe('rows["a b"].c')
  })
})

describe('a text', () => {
  test('grows out of its own words, and never ends in a space', () => {
    expect(textOf('Lunch', 8)).toBe('Lunch Lu')
    expect(textOf('Lunch', 6)).toBe('LunchL')
    expect(textOf('Where do  we eat?', 9)).toBe('Where doW')
    expect(textOf('Where do  we eat?', 20)).toBe('Where do we eat? Whe')
    expect(Array.from(textOf('Olá, você', 40))).toHaveLength(40)
    expect(textOf('  Lunch \n', 8)).toBe('Lunch Lu')
    // An emoji is one character
    expect(textOf('🍕🌮', 3)).toBe('🍕🌮🍕')
    expect(textOf('', 9)).toBe('')
  })

  test('grows by lines when it has them, as a page can keep them', () => {
    expect(textOf('Rua A, 12\n  São Paulo\n', 30)).toBe('Rua A, 12\nSão Paulo\nRua A, 12R')
    expect(textOf('Rua A, 12\r\n\r\nSão Paulo', 12)).toBe('Rua A, 12\nSã')
    expect(textOf('Oi\nBom dia', 3)).toBe('OiO')
  })

  test('is one long word, of its own letters', () => {
    expect(wordOf('Checkout design', 20)).toBe('Checkoutdesignchecko')
    expect(wordOf('R$ 12', 6)).toBe('Rrrrrr')
    expect(wordOf('12:30', 6)).toBe('12:30')
  })

  test('is a longer name, for an email', () => {
    expect(textOf('ana@example.com', 20)).toBe('anaanaan@example.com')
    expect(textOf('ana@example.com', 20)).toHaveLength(20)
    expect(textOf('Write to ana@example.com', 32)).toBe('Write to ana@example.com Write t')
  })

  test('is an address when it leads somewhere', () => {
    expect(['https://example.com/a.png', '/polls', './ana.png', '../b', 'data:image/png;base64,AA', 'blob:http://a/1', 'team/ana.JPG', 'capacitor://localhost/a'].filter((each) => !isAddress(each))).toEqual([])
    expect(['ana', 'user:42', 'Lunch / dinner', '/ month', '12/2026', 'see https://example.com', 'a.b'].filter(isAddress)).toEqual([])
  })

  test('has a longest word, by its letters', () => {
    expect(longestWord(' Lunch at\nthe office ')).toBe(6)
    expect(longestWord('𝐋𝐮𝐧𝐜𝐡 now')).toBe(5)
    expect(longestWord('')).toBe(0)
  })
})

describe('a list', () => {
  const options = [{ id: 'a', label: 'Pizza', votes: 3 }, { id: 7, label: 'Tacos', votes: 1 }]

  test('has its first items, or copies of them with ids of their own', () => {
    expect(itemsOf(options, 1)).toEqual([options[0]!])
    expect(itemsOf(options, 0)).toEqual([])
    expect(itemsOf(options, 5)).toEqual([...options, { id: '2', label: 'Pizza', votes: 3 }, { id: 8, label: 'Tacos', votes: 1 }, { id: '3', label: 'Pizza', votes: 3 }])
    expect(itemsOf([], 5)).toEqual([])
  })

  test('has copies whose ids are as long as its own, while there is room', () => {
    const ids = (from: (string | number)[], count: number) => itemsOf(from.map((id) => ({ id })), count).slice(from.length).map((each) => (each as { id: string }).id)
    // It goes on from the numbers they end in, past those that are there
    expect(ids(['INV-0042', 'INV-0043', 'INV-0044'], 6)).toEqual(['INV-0045', 'INV-0046', 'INV-0047'])
    expect(ids(['INV-0099'], 3)).toEqual(['INV-0100', 'INV-0101'])
    expect(ids(['pizza', 'pizz2'], 5)).toEqual(['pizz3', 'pizz4', 'pizz5'])
    expect(ids(['pizza'], 11).slice(-2)).toEqual(['piz10', 'piz11'])
    expect(ids(['3f2504e0-4f89-11d3-9a0c-0305e82c3301'], 2)).toEqual(['3f2504e0-4f89-11d3-9a0c-0305e82c3302'])
    expect(ids(['99'], 2)).toEqual(['100'])
    expect(ids(['🍕🌮'], 2)).toEqual(['🍕2'])
    // An email is another name's, a day the next one, and an address leads to the same place
    expect(ids(['ana@example.com'], 3)).toEqual(['an2@example.com', 'an3@example.com'])
    expect(ids(['2026-01-30', '2026-01-31'], 4)).toEqual(['2026-02-01', '2026-02-02'])
    expect(ids(['2026-12-31T09:00:00Z'], 2)).toEqual(['2027-01-01T09:00:00Z'])
    expect(ids(['/photos/ana.jpg'], 3)).toEqual(['/photos/ana.jpg#2', '/photos/ana.jpg#3'])
  })

  test('has numbers for ids that never end up the same, however large', () => {
    const last = (id: number) => (itemsOf([{ id }], 40) as { id: number }[]).map((each) => each.id)
    for (const id of [2 ** 53, 1.7e15, 1e300, -1e300]) expect(new Set(last(id)).size).toBe(40)
    expect(last(1.7e15).every(Number.isInteger)).toBe(true)
    expect(new Set(last(Infinity))).toEqual(new Set([Infinity]))
  })

  test('has copies that share the rest with their items, but for what points to them', () => {
    const post = { id: 'p1', title: 'p1', authorId: 'u1', author: { id: 'u1', name: 'Ana' }, parentId: 'p0', comments: [{ id: 'c1', postId: 'p1', text: 'p1' }] }
    expect(itemsOf([post], 2)[1]).toEqual({ ...post, id: 'p2', comments: [{ id: 'c1', postId: 'p2', text: 'p1' }] })
    expect(itemsOf([{ _id: 'a1', key: 'b1', uuid: 'c1', slug: 'd1', ID: 'e1', optionId: 'f1' }], 2)[1]).toEqual({ _id: 'a2', key: 'b2', uuid: 'c2', slug: 'd2', ID: 'e2', optionId: 'f1' })
    // A number can be the same by chance, and the item's own is there to be found
    expect(itemsOf([{ id: 1, authorId: 1 }], 2)[1]).toEqual({ id: 2, authorId: 1 })
    // Unless the view was found to tell apart what's in them too, as in one list of all their rows
    const groups = [{ id: 'a', rows: [{ id: 'r1' }, { id: 'r2' }] }, { id: 'b', rows: [{ id: 'r3' }] }]
    expect(itemsOf(groups, 4, new Set(['id'])).slice(2)).toEqual([{ id: '2', rows: [{ id: 'r4' }, { id: 'r5' }] }, { id: '3', rows: [{ id: 'r6' }] }])
  })

  test('has ids that nothing else in the args has', () => {
    expect(itemsOf([{ label: 'Pizza' }, { label: 'Pizz2' }], 3, new Set(['label']))[2]).toEqual({ label: 'Pizz3' })
    const menus = { lunch: [{ label: 'Pizza' }], dinner: [{ label: 'Pizz2' }] }
    expect(changed(menus, [{ at: ['lunch'], items: 2 }], new Map([['lunch', new Set(['label'])]])).lunch).toEqual([{ label: 'Pizza' }, { label: 'Pizz3' }])
    const groups = [{ id: 'g1', rows: [{ id: 'r1' }] }, { id: 'g2', rows: [{ id: 'r2' }] }]
    const next = changed({ groups, tags: ['r3'] }, [{ at: ['groups', 0, 'rows'], items: 2 }, { at: ['groups'], items: 3 }, { at: ['tags'], items: 2 }], new Map([['groups', new Set(['id'])]]))
    expect(next).toEqual({ groups: [{ id: 'g1', rows: [{ id: 'r1' }, { id: 'r4' }] }, groups[1]!, { id: 'g3', rows: [{ id: 'r5' }, { id: 'r6' }] }], tags: ['r3', 'r7'] })
  })

  test('has copies of what leads back to itself', () => {
    const node: Record<string, unknown> = { id: 'a' }
    node.self = node
    const copy = itemsOf([node], 2)[1] as typeof node
    expect(copy.id).toBe('2')
    expect(copy.self).toBe(copy)

    // One that leads to the list it's in, or to its neighbours, shares them
    const group: { name: string; members: Record<string, unknown>[] } = { name: 'Team', members: [] }
    group.members.push({ id: 'ana', group }, { id: 'bia', group })
    group.members[0]!.next = group.members[1]!
    const { group: grown } = changed({ group }, [{ at: ['group', 'members'], items: 4 }]) as { group: typeof group }
    expect(grown.members.map(({ id }) => id)).toEqual(['ana', 'bia', 'an2', 'bi2'])
    expect(grown.members[2]!.group).toBe(group)
    expect(grown.members[2]!.next).toBe(group.members[1])

    // Everyone knows everyone, which takes a look at each one, and not at each way there
    const people: { id: string; knows?: object[] }[] = Array.from({ length: 300 }, (_, index) => ({ id: `u${index}` }))
    for (const person of people) person.knows = people
    expect(changed({ rows: [{ id: 'r1' }], people }, [{ at: ['rows'], items: 2 }]).rows).toEqual([{ id: 'r1' }, { id: 'r2' }])
  })

  test('has ids by the names of its members', () => {
    expect(['id', '_id', 'optionId', 'userID', 'key', 'uuid', 'slug'].filter(isId)).toHaveLength(7)
    expect(['idea', 'paid', 'valid', 'keys', 'keyword', 'title'].filter(isId)).toEqual([])
  })

  test('of texts has other texts, and of numbers the same ones, unless they tell its items apart', () => {
    expect(itemsOf(['red', 'blue'], 4)).toEqual(['red', 'blue', 're2', 'blu2'])
    expect(itemsOf([3, 9], 4)).toEqual([3, 9, 3, 9])
    expect(itemsOf([3, 9], 4, new Set(['']))).toEqual([3, 9, 10, 16])
  })

  test('has copies whose numbers go on from its own', () => {
    const tries = [{ id: 1, code: 500 }, { id: 2, code: 200 }, { id: 3, code: 200 }]
    expect(itemsOf(tries, 8).map((each) => (each as { id: number }).id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    // The latest first, as a log has them
    expect(itemsOf([{ id: 3 }, { id: 2 }, { id: 1 }], 6).map((each) => (each as { id: number }).id)).toEqual([3, 2, 1, 6, 5, 4])
    expect(itemsOf([{ id: -2.5 }, { id: 4 }], 6).map((each) => (each as { id: number }).id)).toEqual([-2.5, 4, 4.5, 11, 11.5, 18])
  })

  test('has copies with a member of their own, when the view tells its items apart by it', () => {
    expect(itemsOf(options, 3, new Set(['label']))[2]).toEqual({ id: '2', label: 'Pizz2', votes: 3 })
    const keys = new Map([['options', new Set(['label'])]])
    expect((changed({ options }, [{ at: ['options'], items: 3 }], keys).options as { label: string }[])[2]!.label).toBe('Pizz2')
  })

  test('says by which members a view tells its items apart, from the key it says twice', () => {
    const rows = [{ name: 'Ana', city: 'Rio', links: [{ href: '/ana' }] }, { name: 'Bia', city: 'Rio', links: [{ href: '/bia' }] }]
    expect(namesOfKey(rows, 'Ana')).toEqual(new Set(['name']))
    expect(namesOfKey(rows, '/bia')).toEqual(new Set(['href']))
    expect(namesOfKey(rows, 'Rio-Ana')).toEqual(new Set(['name', 'city']))
    expect(namesOfKey(['x', 'y'], 'x')).toEqual(new Set(['']))
    expect(namesOfKey(rows, 'nobody')).toEqual(new Set())
    // The one that is the key, when another's value is part of it; and an empty text is part of none
    expect(namesOfKey([{ initial: 'A', name: 'Ana', note: '' }], 'Ana')).toEqual(new Set(['name']))
    expect(namesOfKey([{ initial: 'A', name: 'Ana', note: '' }], 'Ana-1')).toEqual(new Set(['initial', 'name']))
  })
})

describe('a story rendered with more items', () => {
  const story = { items: [{ id: 'a', label: 'Copy', href: '/a' }, { id: 'b', label: 'Move it', href: '/b' }] }
  /** Renders it with four items in a view, or with a play, that says an error of what it finds twice; and says the labels and addresses it had each time. */
  async function render(twice: (items: { label: string; href: string }[]) => string | undefined, changes: Change[] = [{ at: ['items'], items: 4 }]) {
    const rendered: string[] = []
    const isData = await renderChanged(story, changes, async (change) => {
      const { items } = change(story) as typeof story
      rendered.push(items.map(({ label, href }) => `${label} ${href}`).join(', '))
      return twice(items)
    })
    return { isData, rendered }
  }
  const same = (values: string[]) => values.find((value, index) => values.indexOf(value) !== index)
  const key = (value: string | undefined) => (value === undefined ? value : `Error: each_key_duplicate\nKeyed each block has duplicate key \`${value}\` at indexes 0 and 2`)

  test('renders again with keys of their own for the copies, by what the view says is there twice', async () => {
    const first = 'Copy /a, Move it /b, Copy /a, Move it /b'
    expect(await render((items) => key(same(items.map(({ href }) => href))))).toEqual({ isData: true, rendered: [first, 'Copy /a, Move it /b, Copy /a#2, Move it /b#2'] })
    // And by both, one after the other
    expect((await render((items) => key(same(items.map(({ href }) => href)) ?? same(items.map(({ label }) => label))))).rendered.at(-1)).toBe('Copy /a, Move it /b, Cop2 /a#2, Move i2 /b#2')
    expect(await render(() => undefined)).toEqual({ isData: true, rendered: [first] })
  })

  test('and by what its play looks for one of', async () => {
    const renamed = ['Copy /a, Move it /b, Copy /a, Move it /b', 'Copy /a, Move it /b, Cop2 /a, Move i2 /b']
    for (const says of ['with the role "menuitem" and name "Move it"', 'with the text: Move it', 'with the text of: Move it', 'with the title: Move it.', 'with the role "button" and name "Vote for Move it"']) {
      const { isData, rendered } = await render((items) => (same(items.map(({ label }) => label)) === undefined ? undefined : `TestingLibraryElementError: Found multiple elements ${says}\n\nHere are the matching elements:`))
      expect([says, isData, rendered]).toEqual([says, true, renamed])
    }
    // Something else of the view's, twice: what the play lost is said as it is
    const toasts = await render(() => 'TestingLibraryElementError: Found multiple elements with the text: Done')
    expect(toasts).toEqual({ isData: true, rendered: renamed.slice(0, 1) })
    expect((await render(() => 'Found multiple elements with the text: Copy', [{ at: ['title'], text: 9 }])).rendered).toHaveLength(1)
  })

  test("says that it's data no app has when two still have the same key", async () => {
    expect(await render(() => key('Copy'))).toMatchObject({ isData: false, rendered: { length: 2 } })
    expect(await render(() => 'Error: each_key_duplicate')).toMatchObject({ isData: false, rendered: { length: 1 } })
  })
})

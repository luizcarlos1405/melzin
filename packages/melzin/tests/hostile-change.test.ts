// The changes that make a story's args hostile, with no browser: longer texts, lists with fewer items, and
// with copies of them. hostile.test.ts has the states made of them, and the search for what breaks a view.

import { describe, expect, test } from 'bun:test'
import { renderChanged } from '../src/client/hostile.ts'
import { changed, isInside, isSamePath, pathText, resized, sizeOf, valueAt, type Change } from '../src/hostile/change.ts'
import { itemsOf, namesOfKey } from '../src/hostile/copies.ts'
import { longestWord, textOf, wordOf } from '../src/hostile/texts.ts'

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
    // Every item of a list gets it where it has one: another of a union's objects can't have it
    const rows = [{ kind: 'card', note: 'Tip' }, { kind: 'cash' }]
    expect(changed({ rows }, [{ at: ['rows', null, 'note'], is: null }]).rows).toEqual([{ kind: 'card', note: null }, { kind: 'cash' }])
    expect(changed({ rows }, [{ at: ['rows', 1, 'note'], is: 'Change' }]).rows).toEqual([rows[0]!, { kind: 'cash', note: 'Change' }])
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

  test('says what its path is, and is in', () => {
    const path = ['rows', 0, 'id']
    expect([isSamePath(path, ['rows', 0, 'id']), isSamePath(path, ['rows', 1, 'id']), isSamePath(path, ['rows', 0]), isSamePath(['rows', 0], path)]).toEqual([true, false, false, false])
    expect([isInside(path, ['rows']), isInside(path, ['rows', 0]), isInside(path, path), isInside(path, ['rows', 1]), isInside(['rows'], path), isInside(path, ['cells', 0])]).toEqual([true, true, false, false, false, false])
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

  test('is one long word, of its own letters and digits', () => {
    expect(wordOf('Checkout design', 20)).toBe('Checkoutdesignchecko')
    expect(wordOf('R$ 12', 6)).toBe('R12r12')
    expect(wordOf('12:30', 6)).toBe('12:30')
    expect(Array.from(wordOf('İzmir', 24))).toHaveLength(24)
    // From one of them on, for two that begin alike to differ
    expect([wordOf('How do I pay?', 8, 6), wordOf('How do I leave?', 8, 6)]).toEqual(['payhowdo', 'leavehow'])
    expect(changed({ title: 'How do I pay?' }, [{ at: ['title'], word: 5, from: 6 }])).toEqual({ title: 'payho' })
  })

  test('is a longer name, for an email', () => {
    expect(textOf('ana@example.com', 20)).toBe('anaanaan@example.com')
    expect(textOf('ana@example.com', 20)).toHaveLength(20)
    expect(textOf('Write to ana@example.com', 32)).toBe('Write to ana@example.com Write t')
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
    expect(ids(['2026-11'], 4)).toEqual(['2026-12', '2027-01', '2027-02'])
    expect(ids(['/photos/ana.jpg'], 3)).toEqual(['/photos/ana.jpg#2', '/photos/ana.jpg#3'])
  })

  test('has copies that say so, for someone who reads them', () => {
    const rows = [{ id: 'a', name: 'Ana', page: '/ana', day: '2026-01-15' }, { id: 'b', name: 'Bia', page: '/bia', day: '2026-01-16' }]
    const { rows: many } = changed({ rows }, [{ at: ['rows'], items: 5 }], new Map([['rows', new Set(['name', 'page', 'day'])]]), true) as { rows: typeof rows }
    expect(many.slice(2)).toEqual([
      { id: 'a 2', name: 'Ana 2', page: '/ana#2', day: '2026-01-17' },
      { id: 'b 2', name: 'Bia 2', page: '/bia#2', day: '2026-01-18' },
      { id: 'a 3', name: 'Ana 3', page: '/ana#3', day: '2026-01-19' },
    ])
  })

  test('has copies with a day of their own, when the view tells its items apart by a Date', () => {
    const day = (text: string) => new Date(`${text}T09:00:00Z`)
    const [first, second] = [{ at: day('2026-01-30'), by: 'Ana', until: day('2026-01-30') }, { at: day('2026-01-31'), by: 'Bia', until: day('2026-02-05') }]
    const copies = itemsOf([first, second], 5, new Set(['at'])).slice(2) as (typeof first)[]
    // Past those that are there, in every copy; and not what says when something else is
    expect(copies.map(({ at }) => at)).toEqual([day('2026-02-01'), day('2026-02-02'), day('2026-02-03')])
    expect(copies.map(({ until }) => until)).toEqual([first.until, second.until, first.until])
    expect(first.at).toEqual(day('2026-01-30'))
    // Dates themselves, only when they are what tells them apart
    expect(itemsOf([day('2026-01-30')], 3, new Set(['']))).toEqual([day('2026-01-30'), day('2026-01-31'), day('2026-02-01')])
    expect(itemsOf([day('2026-01-30')], 2)).toEqual([day('2026-01-30'), day('2026-01-30')])
    // One that's there twice is the same day in the copy too
    const shown = (at: string) => ({ at: day(at), day: { at: day(at) } })
    expect(itemsOf([shown('2026-01-30')], 3, new Set(['at'])).slice(1)).toEqual([shown('2026-01-31'), shown('2026-02-01')])
    // And the copies of two items with the same day have each their own
    const same = [{ at: day('2026-01-30') }, { at: day('2026-01-30') }]
    expect(itemsOf(same, 4, new Set(['at']))).toEqual([...same, { at: day('2026-01-31') }, { at: day('2026-02-01') }])
    // One that says no instant stays, and so does one in a year that a day has no text for
    const [never, far] = [new Date(Number.NaN), new Date(Date.UTC(20_000, 0, 1))]
    expect(itemsOf([{ at: never }, { at: far }], 4, new Set(['at'])).slice(2)).toEqual([{ at: never }, { at: far }])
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
    // Nor is it the text that says the same
    expect(itemsOf([{ code: 1, key: '1' }], 2, new Set(['code']))[1]).toEqual({ code: 2, key: '3' })
    // Unless the view was found to tell apart what's in them too, as in one list of all their rows
    const groups = [{ id: 'a', rows: [{ id: 'r1' }, { id: 'r2' }] }, { id: 'b', rows: [{ id: 'r3' }] }]
    expect(itemsOf(groups, 4, new Set(['id'])).slice(2)).toEqual([{ id: '2', rows: [{ id: 'r4' }, { id: 'r5' }] }, { id: '3', rows: [{ id: 'r6' }] }])
  })

  test('has the items’ own where it is deep in them, and new ones as deep as ids are looked for', () => {
    const idIn = (value: unknown): unknown => (Array.isArray(value) ? idIn(value[0]) : 'in' in (value as object) ? idIn((value as { in: unknown }).in) : (value as { id: unknown }).id)
    for (const around of [(value: unknown) => ({ in: value }), (value: unknown) => [value]]) {
      const nested = (levels: number): unknown => (levels === 0 ? { id: 'x1' } : around(nested(levels - 1)))
      const copy = itemsOf([{ near: nested(5), far: nested(20) }], 2, new Set(['id']))[1] as { near: unknown; far: unknown }
      expect([idIn(copy.near), idIn(copy.far)]).toEqual(['x2', 'x1'])
    }
  })

  test('has ids that nothing else in the args has', () => {
    expect(itemsOf([{ label: 'Pizza' }, { label: 'Pizz2' }], 3, new Set(['label']))[2]).toEqual({ label: 'Pizz3' })
    const menus = { lunch: [{ label: 'Pizza' }], dinner: [{ label: 'Pizz2' }] }
    expect(changed(menus, [{ at: ['lunch'], items: 2 }], new Map([['lunch', new Set(['label'])]])).lunch).toEqual([{ label: 'Pizza' }, { label: 'Pizz3' }])
    // Nor any text, though a number that tells nothing apart can be the same
    const second = (args: Record<string, unknown>, ...keys: string[]) => (changed(args, [{ at: ['rows'], items: 2 }], new Map([['rows', new Set(keys)]])).rows as unknown[])[1]
    expect([second({ rows: [{ id: 'r1' }], title: 'r2' }), second({ rows: [{ id: 1 }], price: 2 }), second({ rows: [{ id: 1 }], sizes: [2] })]).toEqual([{ id: 'r3' }, { id: 2 }, { id: 3 }])
    expect([second({ rows: [{ id: 1 }], others: [{ id: 2 }] }), second({ rows: [{ place: 1 }], others: [{ place: 2 }] }, 'place')]).toEqual([{ id: 3 }, { place: 3 }])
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
    // A Date by itself, by its getTime() or by its ISO text, whole or in part
    const at = new Date('2026-01-30T09:00:00Z')
    const entries = [{ at, by: 'Ana' }, { at: new Date(0), by: 'Bia' }]
    for (const key of [String(at), String(at.getTime()), at.toISOString()]) expect(namesOfKey(entries, key)).toEqual(new Set(['at']))
    expect(namesOfKey(entries, `${at.toISOString()}-Ana`)).toEqual(new Set(['at', 'by']))
    // The one that is the key, when another's value is part of it; and an empty text is part of none
    expect(namesOfKey([{ initial: 'A', name: 'Ana', note: '' }], 'Ana')).toEqual(new Set(['name']))
    expect(namesOfKey([{ initial: 'A', name: 'Ana', note: '' }], 'Ana-1')).toEqual(new Set(['initial', 'name']))
  })
})

describe('what goes by a list’s items, for someone who reads the copies', () => {
  const options = [{ id: 'a', label: 'Pizza' }, { id: 'b', label: 'Sushi' }]
  const read = (args: Record<string, unknown>, ...changes: Change[]) => changed(args, changes, new Map(), true)

  test('has one for each copy, with what it says of the item it’s a copy of', () => {
    const poll = { options, votes: { a: 3, b: 1 }, by: [{ votes: {} }, { votes: { b: ['Ana'], a: [] } }] }
    const next = read(poll, { at: ['options'], items: 5 })
    expect(next.options).toEqual([...options, { id: 'a 2', label: 'Pizza' }, { id: 'b 2', label: 'Sushi' }, { id: 'a 3', label: 'Pizza' }])
    expect([next.votes, next.by]).toEqual([{ a: 3, b: 1, 'a 2': 3, 'b 2': 1, 'a 3': 3 }, [{ votes: {} }, { votes: { b: ['Ana'], a: [], 'a 2': [], 'b 2': ['Ana'], 'a 3': [] } }]])
    // The args stay as they were, and the check's changes leave what goes by the items too
    expect(poll.votes).toEqual({ a: 3, b: 1 })
    // One that's there twice has them in both places
    const { votes, again } = read({ options, votes: poll.votes, again: poll.votes }, { at: ['options'], items: 3 })
    expect([votes, again]).toEqual([{ a: 3, b: 1, 'a 2': 3 }, { a: 3, b: 1, 'a 2': 3 }])
    expect(changed(poll, [{ at: ['options'], items: 5 }]).votes).toBe(poll.votes)
    // By a number, as a record has it
    expect(read({ rows: [{ id: 1 }, { id: 2 }], open: { 1: true, 2: false } }, { at: ['rows'], items: 4 }).open).toEqual({ 1: true, 2: false, 3: true, 4: false })
  })

  test('is by two lists, one in the other', () => {
    const table = { rows: [{ id: 'r1' }, { id: 'r2' }], columns: [{ id: 'c1' }, { id: 'c2' }], cells: { r1: { c1: 1, c2: 2 }, r2: { c1: 3, c2: 4 } } }
    const next = read(table, { at: ['rows'], items: 3 }, { at: ['columns'], items: 3 })
    expect(next.cells).toEqual({ r1: { c1: 1, c2: 2, c3: 1 }, r2: { c1: 3, c2: 4, c3: 3 }, r3: { c1: 1, c2: 2, c3: 1 } })
  })

  test('is by the items of a list in another’s, and by those of its copies', () => {
    const args = { groups: [{ id: 'g1', rows: [{ id: 'r1' }, { id: 'r2' }] }], done: { r1: true, r2: false } }
    const next = changed(args, [{ at: ['groups', 0, 'rows'], items: 3 }, { at: ['groups'], items: 2 }], new Map([['groups', new Set(['.id', '.rows[].id'])]]), true)
    const ids = (next.groups as typeof args.groups).map(({ rows }) => rows.map(({ id }) => id))
    expect(ids).toEqual([['r1', 'r2', 'r3'], ['r4', 'r5', 'r6']])
    expect(next.done).toEqual({ r1: true, r2: false, r3: true, r4: true, r5: false, r6: true })
  })

  test('stays as it is when it has none for one of the items, is by what they share, or isn’t plain data', () => {
    class Votes {
      a = 3
      b = 1
    }
    const args: Record<string, unknown> = { options, picked: { a: true }, a: 1, b: 2, votes: new Votes(), shown: new Map([['a', 3], ['b', 1]]), author: { name: 'Ana' }, rows: [{ a: 1 }], icons: { Pizza: 'P', Sushi: 'S' } }
    args.self = args
    const next = read(args, { at: ['options'], items: 3 })
    expect(Object.keys(next)).toEqual(Object.keys(args))
    for (const name of ['picked', 'votes', 'shown', 'author', 'rows', 'icons']) expect([name, next[name] === args[name]]).toEqual([name, true])
    // It can say something of a copy already
    expect(read({ options, votes: { a: 3, b: 1, 'a 2': 9 } }, { at: ['options'], items: 4 }).votes).toEqual({ a: 3, b: 1, 'a 2': 9, 'b 2': 1 })
    // One that leads back to itself leads to what it was, and an item can too
    const votes: Record<string, unknown> = { a: 3, b: 1 }
    votes.all = votes
    const [first, second] = options.map((option): Record<string, unknown> => ({ ...option, note: null }))
    first!.next = second
    second!.next = first
    expect(read({ options: [first, second], votes }, { at: ['options'], items: 3 }).votes).toEqual({ a: 3, b: 1, all: votes, 'a 2': 3 })
  })

  test('is there under the longer texts, when it’s by those', () => {
    const args = { tabs: ['Overview', 'Members'], words: { Overview: 'What it does', Members: 'Who is in', more: 'Read on' }, active: 'Members', author: { name: 'Ana' } }
    const next = read(args, { at: ['tabs', 0], text: 12 })
    expect(next.words).toEqual({ 'Overview Ove': 'What it does', Members: 'Who is in', more: 'Read on' })
    expect(next.author).toBe(args.author)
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

// What a new item of a list has of its own (canvas/core/another.ts): what tells a list's items apart, by what they
// are and by what the view keys them by, and another id, name, day or address like the ones there are. The panel's
// lists are in canvas-args.test.ts, and the copies that the check and the panel's buttons try a view with in
// hostile-change.test.ts and tries.test.ts.

import { describe, expect, test } from 'bun:test'
import { anotherText, areIds, dayAfter, isAddress, isId, isOwnId, keysSaid, newItems, tellingOf, valueIn, type List, type ListKey } from '../src/canvas/core/another.ts'
import type { Json } from '../src/canvas/core/json.ts'
import type { ArgField, ArgShape } from '../src/canvas/core/shapes.ts'

const text = { is: 'text' } as const
const unknown = { is: 'unknown' } as const
const choice = (...of: (string | number | boolean)[]): ArgShape => ({ is: 'choice', of })
const object = (has: Record<string, ArgField>): ArgShape => ({ is: 'object', has })

const listOf = (items: readonly Json[], of: ArgShape = unknown, name?: string): List => ({ items, of, name })
/** A block that keys whatever list it's given by this. */
const by = (...paths: string[]): ListKey => ({ by: paths })

/** The first items to add to a list. */
function added(list: List, keys: readonly ListKey[], most: number): Json[] {
  const items: Json[] = []
  for (const item of newItems(list, keys)) if (items.push(item) === most) break
  return items
}

test('what a frame says its view keys its lists by is read as that, and anything else is none', () => {
  const keys = [{ list: 'steps', by: ['id'] }, { by: ['day', 'slot'] }, { list: 'days', by: [] }]
  expect(keysSaid(JSON.parse(JSON.stringify(keys)))).toEqual(keys)
  expect(keysSaid([{ list: 3, by: ['id', 3, null] }, { list: 'steps' }, { list: 'steps', by: 'id' }, 'id', null])).toEqual([{ by: ['id'] }])
  for (const nothing of [undefined, null, 'id', { by: ['id'] }]) expect(keysSaid(nothing)).toEqual([])
  const many = Array.from({ length: 1000 }, (_, index) => `id${index}`)
  expect([keysSaid(many.map((id) => by(id))).length, keysSaid([by(...many)])[0]!.by.length]).toEqual([200, 200])
})

describe('a new item', () => {
  const another = (keys: readonly ListKey[], ...items: Json[]) => added(listOf(items), keys, 1)[0]
  const rows = [
    { id: 7, name: 'Ana', city: 'Rio', state: 'late', page: '/ana', due: '2026-01-31', step: 'Step 3', price: 12, total: 'R$ 12,90' },
    { id: 9, name: 'Bia', city: 'Rio', state: 'paid', page: '/bia', due: '2026-02-28', step: 'Step 4', price: 9, total: 'R$ 9,00' },
  ]
  // What they share, a state, an amount and an address are as good twice
  const third = { ...rows[1]!, id: 11, name: 'Bia 2', due: '2026-03-01', step: 'Step 5' }

  test('is like the last, but for its own id and name', () => {
    expect(another([], ...rows)).toEqual(third)
    expect(another([], { id: 'a', done: true }, { id: 'a', done: false })).toEqual({ id: 'a 2', done: false })
    // The day of a Date as that of a text
    expect(another([], { title: 'Trip', at: { $date: '2026-01-31T09:00:00.000Z' } }, { title: 'Trip', at: { $date: '2026-02-28T09:00:00.000Z' } })).toEqual({ title: 'Trip', at: { $date: '2026-03-01T09:00:00.000Z' } })
  })

  test('goes on from the one before it', () => {
    expect(added(listOf([{ id: 'a', due: '2026-02-27' }]), [], 3)).toEqual([{ id: 'a 2', due: '2026-02-28' }, { id: 'a 3', due: '2026-03-01' }, { id: 'a 4', due: '2026-03-02' }])
    expect(added(listOf([1, 2, 3]), [by('')], 3)).toEqual([4, 5, 6])
    expect(added(listOf([{ id: 'a' }, { id: 1 }, { id: 3 }]), [], 2)).toEqual([{ id: 5 }, { id: 7 }])
    expect(added(listOf([]), [], 1)).toEqual([])
  })

  test('has its own of what the view keys them by, when none of it is theirs already', () => {
    const orders = [{ page: '/ana', total: 5 }, { page: '/bia', total: 7 }]
    expect(another([], ...orders)).toEqual({ page: '/bia', total: 7 })
    expect(another([by('page')], ...orders)).toEqual({ page: '/bia#2', total: 7 })
    // One part of a key is enough, and the id is
    expect(another([by('page', 'total')], ...orders)).toEqual({ page: '/bia#2', total: 7 })
    expect(another([by('id')], ...rows)).toEqual(third)
    expect(another([by('state', 'id')], ...rows)).toEqual(third)
    // Two blocks that key them each by another
    expect(another([by('page'), by('total')], ...orders)).toEqual({ page: '/bia#2', total: 9 })
    // One of them has nothing where the key looks
    const people: Json[] = [{ person: { page: '/ana' } }, {}, { person: { page: '/bia' } }]
    expect(another([by('person.page')], ...people)).toEqual({ person: { page: '/bia#2' } })
  })

  test('has its own wherever it is in it, one for each', () => {
    const shares = [{ item: { _id: 'food', name: 'Food' }, share: 0.5 }, { item: { _id: 'home', name: 'Home' }, share: 0.2 }]
    expect(another([by('item._id')], ...shares)).toEqual({ item: { _id: 'home 2', name: 'Home' }, share: 0.2 })
    expect(another([], ...shares)).toEqual(shares[1]!)
    expect(another([], { days: [{ id: 'd1' }] }, { days: [{ id: 'd2' }, { id: 'd3' }] })).toEqual({ days: [{ id: 'd4' }, { id: 'd5' }] })
  })

  test('has a name of its own though not all of them have one', () => {
    const person = object({ id: { shape: { is: 'number' } }, name: { shape: text, optional: true } })
    expect(added(listOf([{ id: 1 }, { id: 2, name: 'Ana' }], person), [], 1)).toEqual([{ id: 3, name: 'Ana 2' }])
  })

  test('is the last again when nothing tells them apart', () => {
    for (const same of ['home', 5, null, ['home'], { state: 'late' }]) expect(another([], same)).toEqual(same)
    // Nor can one that isn't set be another
    expect(another([by('at')], { at: null })).toEqual({ at: null })
    // By themselves, when the view keys them by what they are
    expect([another([by('')], 'home'), another([by('')], 1, 2, 3), another([by('')], 10, 25, 50), another([by('')], 3, 9, 1), another([by('')], 4)]).toEqual(['home 2', 4, 75, 15, 5])
    expect(another([], 'Tea', 'Coffee')).toBe('Coffee 2')
  })
})

describe('a new item of a list whose type names a few values', () => {
  const size = object({ size: { shape: choice('S', 'M', 'L') } })
  const sizes: ListKey = { list: 'sizes', by: ['size'] }

  test('has one that no other has, and there are no more once the view keys the list by it and each is there', () => {
    expect(added(listOf([{ size: 'M' }], size, 'sizes'), [sizes], 5)).toEqual([{ size: 'S' }, { size: 'L' }])
    expect(added(listOf(['mon'], choice('mon', 'tue'), 'days'), [{ list: 'days', by: [''] }], 5)).toEqual(['tue'])
    expect(added(listOf([{ done: false }], unknown, 'rows'), [{ list: 'rows', by: ['done'] }], 5)).toEqual([{ done: true }])
    // An id is always a key
    expect(added(listOf([{ id: 'mon' }], object({ id: { shape: choice('mon', 'tue') } })), [], 5)).toEqual([{ id: 'tue' }])
  })

  test('goes on with those there are when it may be another list that the view keys by it', () => {
    expect(added(listOf([{ size: 'M' }], size), [by('size')], 4)).toEqual([{ size: 'S' }, { size: 'L' }, { size: 'L' }, { size: 'L' }])
    expect(added(listOf(['mon'], choice('mon', 'tue')), [], 3)).toEqual(['tue', 'tue', 'tue'])
    // Keyed by what they are, one of them twice is an error in the view
    expect(added(listOf(['mon'], choice('mon', 'tue')), [by('')], 3)).toEqual(['tue'])
    // Told apart by another already, it's left as it is
    const priced = object({ page: { shape: text }, size: { shape: choice('S', 'M', 'L') } })
    expect(added(listOf([{ page: '/ana', size: 'M' }], priced), [by('page'), by('size')], 1)).toEqual([{ page: '/ana#2', size: 'M' }])
    expect(added(listOf([true]), [], 2)).toEqual([false, false])
    // With no key to say it, they're what they are
    expect(added(listOf([{ size: 'M' }], size, 'sizes'), [], 2)).toEqual([{ size: 'M' }, { size: 'M' }])
  })

  test('has another pair, when the view keys them by two', () => {
    const slot = object({ day: { shape: choice('mon', 'tue') }, at: { shape: choice('am', 'pm') } })
    const made = added(listOf([{ day: 'tue', at: 'am' }], slot, 'slots'), [{ list: 'slots', by: ['day', 'at'] }], 9)
    expect(made).toEqual([{ day: 'mon', at: 'am' }, { day: 'mon', at: 'pm' }, { day: 'tue', at: 'pm' }])
    // With one that it can have any of, that one is another
    const named = object({ day: { shape: choice('mon', 'tue') }, room: { shape: text } })
    expect(added(listOf([{ day: 'tue', room: 'blue' }], named, 'slots'), [{ list: 'slots', by: ['day', 'room'] }], 2)).toEqual([{ day: 'tue', room: 'blue 2' }, { day: 'tue', room: 'blue 3' }])
  })

  test('has another of each key, when several blocks of the view key them', () => {
    const day = { shape: choice('mon', 'tue', 'wed') }
    const slots = (...keys: string[][]): ListKey[] => keys.map((by) => ({ list: 'slots', by }))
    // An id of its own isn't all that it needs then
    const withId = object({ id: { shape: text }, day })
    expect(added(listOf([{ id: 'a', day: 'tue' }], withId, 'slots'), slots(['id'], ['day']), 5)).toEqual([{ id: 'a 2', day: 'mon' }, { id: 'a 3', day: 'wed' }])
    // What one of them made another is another for the next one too
    const half = object({ day, at: { shape: choice('am', 'pm') } })
    expect(added(listOf([{ day: 'wed', at: 'am' }], half, 'slots'), slots(['at'], ['day', 'at']), 5)).toEqual([{ day: 'wed', at: 'pm' }])
  })

  test('stays the kind of object it is, in a union', () => {
    const kinds = [object({ kind: { shape: choice('card') }, last4: { shape: text } }), object({ kind: { shape: choice('cash') }, change: { shape: text } })]
    const payment: ArgShape = { is: 'either', of: kinds }
    const paid: { [name: string]: Json }[] = [{ kind: 'cash', change: '5' }, { kind: 'card', last4: '1234' }]
    // There can't be another with a key of its own
    expect(added(listOf(paid, payment, 'paid'), [{ list: 'paid', by: ['kind'] }], 2)).toEqual([])
    expect(added(listOf(paid, payment, 'paid'), [], 1)).toEqual([paid[1]!])
    // Nor one of a kind that isn't there, which has members of its own
    const withTransfer: ArgShape = { is: 'either', of: [...kinds, object({ kind: { shape: choice('transfer') }, code: { shape: text } })] }
    expect(added(listOf(paid, withTransfer, 'paid'), [{ list: 'paid', by: ['kind'] }], 2)).toEqual([])
    const withId = paid.map((item, index) => ({ ...item, id: `p${index}` }))
    expect(added(listOf(withId, payment, 'paid'), [{ list: 'paid', by: ['kind', 'id'] }], 1)).toEqual([{ ...withId[1]!, id: 'p2' }])
  })

  test('has one of the few values that its own kind has, and any where its kind has any', () => {
    const method: ArgShape = { is: 'either', of: [object({ kind: { shape: choice('card') }, id: { shape: choice('visa', 'amex') } }), object({ kind: { shape: choice('custom') }, id: { shape: text } })] }
    const [card, custom] = [{ kind: 'card', id: 'visa' }, { kind: 'custom', id: 'c1' }]
    expect(added(listOf([card, custom], method), [], 2)).toEqual([{ kind: 'custom', id: 'c2' }, { kind: 'custom', id: 'c3' }])
    expect(added(listOf([custom, card], method), [], 2)).toEqual([{ kind: 'card', id: 'amex' }])
  })
})

describe("a new item of a list, among the story's other args", () => {
  const products = [{ id: 'p1', name: 'Coffee' }, { id: 'p2', name: 'Filters' }, { id: 'p3', name: 'Cups' }]
  /** The first items to add to a list of one of the args. */
  const more = (args: Record<string, Json>, name: string, keys: readonly ListKey[], most = 3) => added({ items: args[name] as Json[], of: unknown, name, among: args }, keys, most)

  test('that points to what is in another has one that no other does, while there is one', () => {
    const cart = { products, lines: [{ productId: 'p1', quantity: 2 }, { productId: 'p2', quantity: 1 }] }
    const third = [{ productId: 'p3', quantity: 1 }]
    expect(more(cart, 'lines', [{ list: 'lines', by: ['productId'] }])).toEqual(third)
    // Also when the view shows the list by another name, beside another that it keys by what these have too
    expect(more(cart, 'lines', [{ list: 'rows', by: ['line.productId'] }])).toEqual(third)
    expect(more(cart, 'lines', [by('productId')])).toEqual(third)
    // With all it can be of two there, another's key ends it too
    const gifts = { products: products.slice(0, 2), lines: [{ productId: 'p1', gift: false }, { productId: 'p2', gift: false }] }
    expect(more(gifts, 'lines', [by('productId', 'gift')])).toEqual([{ productId: 'p2', gift: true }, { productId: 'p1', gift: true }])
    // What's there may be one alone, beside others with no id, and nulls
    expect(more({ ...cart, products: [products[0]!], lines: [{ productId: 'p1' }] }, 'lines', [by('productId')])).toEqual([])
    expect(more({ ...cart, products: [null, products[0]!, { name: 'Soon' }], note: null, lines: [{ productId: 'p1' }] }, 'lines', [by('productId')])).toEqual([])
    // With no key to say so, two can be of one
    expect(more(cart, 'lines', [], 2)).toEqual([cart.lines[1]!, cart.lines[1]!])
    expect(more({ ...cart, lines: [{ productId: 'p1' }, { productId: 'p1' }] }, 'lines', [by('productId')], 1)).toEqual([{ productId: 'p1' }])
    // By an id and a half: another part of the key can be another
    const sized = { products, lines: [{ productId: 'p3', size: 'big' }] }
    expect(more(sized, 'lines', [{ list: 'lines', by: ['productId', 'size'] }], 3)).toEqual([{ productId: 'p3', size: 'big 2' }, { productId: 'p3', size: 'big 3' }, { productId: 'p3', size: 'big 4' }])
  })

  test('that is an id has one that is there, when all of them are', () => {
    const rows = { rows: [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }], selected: ['r3', 'r1'] }
    expect(more(rows, 'selected', [by('')])).toEqual(['r2'])
    expect(more(rows, 'selected', [{ list: 'selected', by: [''] }])).toEqual(['r2'])
    // Numbers, by the list's name
    const people = [{ id: 1 }, { id: 2 }, { id: 5 }]
    expect(more({ people, selectedIds: [2] }, 'selectedIds', [by('')])).toEqual([1, 5])
    expect(more({ people, counts: [2] }, 'counts', [by('')])).toEqual([3, 4, 5])
    // Of two lists that have it, the one that has the most to point to
    const [few, many] = [[{ _id: 'a' }, { _id: 'b' }], [{ by: { all: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] } }]]
    expect([more({ few, many, picked: ['a'] }, 'picked', [by('')]), more({ many, few, picked: ['a'] }, 'picked', [by('')])]).toEqual([['b', 'c'], ['b', 'c']])
    // Once each, though no key says so, unless one is there twice already
    expect([more({ few, picked: ['a'] }, 'picked', []), more({ few, visited: ['a', 'b', 'a'] }, 'visited', [], 2)]).toEqual([['b'], ['a', 'a']])
    // Those that its type names are there, more of them than the other list has
    const plans = [{ id: 'free' }, { id: 'pro' }]
    const chosen: List = { items: [{ planId: 'pro' }], of: object({ planId: { shape: choice('free', 'pro', 'team') } }), name: 'chosen', among: { plans } }
    expect(added(chosen, [{ list: 'chosen', by: ['planId'] }], 3)).toEqual([{ planId: 'free' }, { planId: 'team' }])
    expect(['ids', 'selectedIds', 'optionIDs', 'slugs', 'id', 'idx', 'options', 'kids', 'address'].filter(areIds)).toEqual(['ids', 'selectedIds', 'optionIDs', 'slugs'])
  })

  test('that points to nothing there has another of its own', () => {
    expect(more({ products, lines: [{ productId: 'p1' }, { productId: 'p9' }] }, 'lines', [by('productId')], 2)).toEqual([{ productId: 'p10' }, { productId: 'p11' }])
    expect(more({ products, tags: ['p1', 'new'] }, 'tags', [by('')], 1)).toEqual(['new 2'])
    // The name of what's there isn't an id
    expect(more({ products, picked: ['Coffee'] }, 'picked', [by('')], 1)).toEqual(['Coffee 2'])
  })

  test('has none that another list has, as a view can show the two in one', () => {
    const notes = { pinned: [{ id: 1, text: 'Milk', votes: 1 }, { id: 2, text: 'Rice', votes: 2 }], notes: [{ id: 3, text: 'Rice 2', votes: 3, on: '2026-02-02' }] }
    expect(more(notes, 'pinned', [by('id')], 2)).toEqual([{ id: 4, text: 'Rice 3', votes: 2 }, { id: 5, text: 'Rice 4', votes: 2 }])
    // How many there are can be the same, whatever tells them apart
    expect(more(notes, 'pinned', [{ list: 'pinned', by: ['votes'] }], 1)).toEqual([{ id: 4, text: 'Rice 3', votes: 3 }])
    expect(more({ ...notes, days: [{ on: '2026-02-01' }] }, 'days', [by('on')], 1)).toEqual([{ on: '2026-02-03' }])
    // Nor is an id one that's elsewhere, but for a number that only says how many
    expect([more({ rows: [{ id: 1 }], price: 2 }, 'rows', [], 1), more({ rows: [{ id: 1 }], shown: { id: 2 } }, 'rows', [], 1)]).toEqual([[{ id: 2 }], [{ id: 3 }]])
  })
})

describe("what tells a list's items apart", () => {
  const telling = (keys: readonly ListKey[], ...items: Json[]) => [...tellingOf(listOf(items), keys).own]

  test("is an id of their own, though two of them have the same, and not another's", () => {
    expect(telling([], { id: 'a', total: '12' }, { id: 'a', total: '9' })).toEqual(['id'])
    expect(telling([], { _id: 'm1', authorId: 'ana' }, { _id: 'm2', authorId: 'bia' })).toEqual(['_id'])
    const names = ['id', '_id', 'optionId', 'userID', 'key', 'uuid', 'slug', 'ID', 'idea', 'paid', 'valid', 'keys', 'keyword', 'title']
    expect(names.filter(isId)).toEqual(['id', '_id', 'optionId', 'userID', 'key', 'uuid', 'slug', 'ID'])
    expect(names.filter(isOwnId)).toEqual(['id', '_id', 'key', 'uuid', 'slug', 'ID'])
  })

  test('is what the view keys them by, wherever it is in them, unless two of them have it', () => {
    const orders = [{ order: { _id: 'o1', by: { id: 'ana' } }, total: 1.5 }, { order: { _id: 'o2', by: { id: 'ana' } }, total: 2.5 }]
    expect([telling([], ...orders), telling([by('order._id')], ...orders), telling([by('order.by.id'), by('total')], ...orders)]).toEqual([[], ['order._id'], ['total']])
    // It can be made of two, neither of which is their own
    expect(telling([by('size', 'color')], { size: 's', color: 'red' }, { size: 's', color: 'blue' }, { size: 'm', color: 'red' })).toEqual(['size'])
    // Though not of what they don't have, which another list's have
    expect(telling([by('size', 'color')], { size: 's' }, { size: 'm' })).toEqual([])
    // Rather than another's id, which would lead to nothing
    expect(telling([by('userId', 'at')], { userId: 'ana', at: 'noon' }, { userId: 'ana', at: 'night' })).toEqual(['at'])
    expect(telling([by('user.id', 'at')], { user: { id: 'ana' }, at: 'noon' }, { user: { id: 'ana' }, at: 'night' })).toEqual(['at'])
    expect(telling([by('userId')], { userId: 'ana' }, { userId: 'bia' })).toEqual(['userId'])
    expect([telling([by('')], 'a', 'b'), telling([by('')], 1, 2)]).toEqual([[''], ['']])
  })

  test('is not what the view keys another list by, whose name is another', () => {
    const keys: ListKey[] = [{ list: 'tasks', by: ['task.id'] }, { list: 'chips', by: ['chip.status'] }]
    const own = (name: string | undefined, ...items: Json[]) => [...tellingOf(listOf(items, unknown, name), keys).own]
    // The `chips` of a view that shows a legend of the states
    const tasks = [{ id: 't1', status: 'done' }, { id: 't2', status: 'open' }]
    expect(own('tasks', ...tasks)).toEqual(['id'])
    expect(own('chips', { status: 'done' })).toEqual(['status'])
    // A list that no block shows by its name can be any of them, by a name of its own, or made from another
    expect([own('shown', { status: 'done' }), own(undefined, { status: 'done' }), own('shown', ...tasks)]).toEqual([['status'], ['status'], ['id']])
    // A block with no key says that nothing tells its items apart, and so does one of a list with the same name that they aren't of
    expect([...tellingOf(listOf([{ status: 'done' }], unknown, 'days'), [{ list: 'days', by: [] }, ...keys]).own]).toEqual([])
    expect([...tellingOf(listOf([{ status: 'done' }], unknown, 'tasks'), [{ list: 'tasks', by: ['page'] }, { by: ['status'] }]).own]).toEqual(['status'])
    // Each block that shows it by its name needs its own
    expect([...tellingOf(listOf(tasks, unknown, 'tasks'), [{ list: 'tasks', by: ['id'] }, { list: 'tasks', by: ['status'] }]).own]).toEqual(['id', 'status'])
    // But not of all that a key is made of, some of which only a few items have, or none
    const made = (...by: string[]) => [...tellingOf(listOf(tasks, unknown, 'tasks'), [{ list: 'tasks', by }]).own]
    expect([made('id', 'status'), made('note', 'status')]).toEqual([['id'], ['id', 'status']])
    // One item says nothing against a block with no key, and there can be more of it
    expect(added(listOf([{ status: 'done' }], unknown, 'days'), [{ list: 'days', by: [] }], 1)).toEqual([{ status: 'done' }])
  })

  test('is said beside what points to another list, when no two do to the same', () => {
    const points = (...lines: Json[]) => tellingOf({ items: lines, of: unknown, name: 'lines', among: { users: [{ id: 'ana' }, { id: 'bia' }], lines } }, []).points
    expect(points({ userId: 'ana', by: { ownerId: 'bia' } }, { userId: 'bia', by: { ownerId: 'ana' } })).toEqual(['userId', 'by.ownerId'])
    expect([points({ userId: 'ana' }, { userId: 'ana' }), points({ userId: 'ana' }, {}), points({ userId: 'caio' }), points({ name: 'ana' }), points({ id: 'ana' })]).toEqual([[], [], [], [], []])
    // Nor what's in the lists of each
    expect(points({ votes: [{ userId: 'ana' }, { userId: 'bia' }] })).toEqual([])
    expect([valueIn({ by: { ownerId: 'bia' } }, 'by.ownerId'), valueIn('bia', ''), valueIn({ by: null }, 'by.ownerId')]).toEqual(['bia', 'bia', undefined])
  })

  test('is what is at the end of a key’s path, when the view makes its rows of them', () => {
    // {#each people.map((person) => ({ person, … })) as row (row.person.email)}
    const people = [{ email: 'ana@example.com', team: 'blue' }, { email: 'bia@example.com', team: 'blue' }]
    expect(telling([{ list: 'rows', by: ['person.email'] }], ...people)).toEqual(['email'])
    expect(telling([{ list: 'rows', by: ['person.phone'] }], ...people)).toEqual([])
  })

  test('is the ids in their own lists too, which a view can show in one, but for one that two of them have, and texts, like tags', () => {
    const months = [{ name: 'Jan', days: [{ id: 'd1', at: 1 }, { id: 'd2', at: 2 }], tags: ['New', 'Big'], also: [{ id: 'x' }] }, { name: 'Feb', days: [{ id: 'd3', at: 3 }], tags: ['Old'], also: [{ id: 'x' }] }]
    expect(telling([], ...months)).toEqual(['name', 'days[].id'])
    expect(telling([by(''), by('at'), by('days')], ...months)).toEqual(['name', 'days[].id'])
    expect(telling([], { weeks: [{ days: [{ id: 'd1' }] }, { days: [{ id: 'd2' }] }] })).toEqual(['weeks[].days[].id'])
    // Which their type may name a few of
    const month = object({ days: { shape: { is: 'list', of: object({ id: { shape: choice('mon', 'tue') } }) } } })
    expect([...tellingOf(listOf([{ days: [{ id: 'mon' }] }], month), []).own]).toEqual([])
  })

  test('is a name, when no two of them share it: a day, or words that start with a capital, with a number at their end at most', () => {
    const isName = (text: Json) => telling([], { text }).length === 1
    const names = ['Sushi', 'Step 3', 'INV-0042', 'Q3', 'Água com gás', 'Balcony first (twice)', 'Don’t forget!', 'Ana, Bia & co.', '寿司', '2026-01', '2026-01-15', '2026-01-15T12:00:00.000Z', { $date: '2026-01-15T12:00:00.000Z' }]
    expect(names.filter((name) => !isName(name))).toEqual([])
    // An amount, a time, how many there are, a code, a word that code knows, an address, a color
    const others = ['', '12', 'R$ 9,00', '09:30', '12 votes', '48%', 'USD', 'pt-BR', 'America/New_York', 'sent', 'oneTime', 'FreePlan', '/ana', 'https://example.com', '#fff', 'M12 2L2 7', 3, null]
    expect(others.filter(isName)).toEqual([])
    // One that two of them share says what kind they are, and one that isn't there in all of them is still theirs
    expect(telling([], { kind: 'Sale', note: 'Late' }, { kind: 'Sale' })).toEqual(['note'])
    expect(telling([], { at: 'Lunch' }, { at: 'noon' }, { at: null })).toEqual([])
    // Nor is one that their type names a few of
    expect([...tellingOf(listOf([{ size: 'Small' }], object({ size: { shape: choice('Small', 'Large') } })), []).own]).toEqual([])
  })
})

describe('another text', () => {
  const after = (text: string, ...others: string[]) => anotherText(text, (each) => each === text || others.includes(each))

  test('has a number no other has, in as many characters', () => {
    expect([after('Sushi'), after('Sushi', 'Sushi 2'), after('Sushi 2', 'Sushi'), after('step-09'), after('INV-0042')]).toEqual(['Sushi 2', 'Sushi 3', 'Sushi 3', 'step-10', 'INV-0043'])
    expect([after('ana@example.com'), after('ana2@example.com')]).toEqual(['ana2@example.com', 'ana3@example.com'])
    expect(after('')).toBe('2')
  })

  test('is the next day or month, with its time', () => {
    expect([after('2026-02-28'), after('2026-12-31T09:30:00.000Z'), after('2026-12-31 09:30'), after('2026-11', '2026-12'), after('2026-01-31', '2026-02-01')]).toEqual(['2026-03-01', '2027-01-01T09:30:00.000Z', '2027-01-01 09:30', '2027-01', '2026-02-02'])
    expect([dayAfter('2026-01-15', 0), dayAfter('2026-13', 1), dayAfter('Lunch', 1), dayAfter('2026-01-15-a', 1)]).toEqual(['2026-01-15', undefined, undefined, undefined])
    expect(dayAfter('2026-01-01', 364)).toBe('2026-12-31')
  })

  test('leads to the same place, when it is an address', () => {
    expect([after('/ana'), after('https://example.com/ana.png', 'https://example.com/ana.png#2'), after('./ana.png')]).toEqual(['/ana#2', 'https://example.com/ana.png#3', './ana.png#2'])
    const addresses = ['https://example.com/a.png', '/polls', './ana.png', '../b', 'data:image/png;base64,AA', 'blob:http://a/1', 'team/ana.JPG', 'capacitor://localhost/a']
    expect([...addresses, 'ana', 'user:42', 'Lunch / dinner', '/ month', '12/2026', 'see https://example.com', 'a.b'].filter(isAddress)).toEqual(addresses)
  })
})

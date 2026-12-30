// What there is to try a view with by hand (src/hostile/tries.ts): the hostile states of its story, by
// name, with each of a list's items changed and copies that can be told apart. No browser: in one,
// tests/frame-use.test.ts.

import { describe, expect, test } from 'bun:test'
import type { ListKey } from '../src/analyzer/each-keys.ts'
import type { Field, Fields, Shape } from '../src/analyzer/shape.ts'
import { triesWith } from '../src/client/hostile.ts'
import { changed } from '../src/hostile/change.ts'
import { outlineOfArgs, type StoryOutline } from '../src/hostile/outline.ts'
import { triesOf } from '../src/hostile/tries.ts'

/** Every text in the args, as a page that shows them all has them. */
const textsIn = (value: unknown): string[] => (typeof value === 'string' ? [value] : value !== null && typeof value === 'object' ? Object.values(value).flatMap(textsIn) : [])

/** What each try makes of the args; `now`: the args the page shows, with edits over them; `keys`: what the view keys its lists by. */
function tried(args: Record<string, unknown>, takes?: Fields, story: Partial<StoryOutline> = {}, now = args, keys: ListKey[] = []): Record<string, Record<string, unknown>> {
  const outline: StoryOutline = { args: outlineOfArgs(args), others: [], shown: textsIn(now).join('\n'), limits: {}, nowhere: [], ...story }
  return Object.fromEntries(triesOf(outline, takes, keys, outlineOfArgs(now)).map(({ label, changes, keys }) => [label, changed(args, changes, keys, true)]))
}

const text = { shape: { is: 'text' } } as const
const number = { shape: { is: 'number' } } as const
const date = { shape: { is: 'date' } } as const
const choice = (...of: string[]): Field => ({ shape: { is: 'choice', of } })
const object = (has: Fields): Shape => ({ is: 'object', has })
const list = (of: Shape): Field => ({ shape: { is: 'list', of } })
const by = (...paths: string[]): ListKey => ({ by: paths })

describe('what to try a view with', () => {
  const args = { title: 'Lunch today', note: 'Bring drinks', options: [{ id: 'a', label: 'Pizza' }, { id: 'b', label: 'Tacos' }] }
  const takes: Fields = { title: text, note: { ...text, optional: true }, options: { shape: { is: 'list', of: { is: 'object', has: { id: text, label: { ...text, optional: true } } } } } }

  test('is each hostile state, by its name, with every item of a list changed', () => {
    const tries = tried(args, takes)
    expect(Object.keys(tries)).toEqual(['Long texts', 'Long words', 'No items', 'One item', 'Many items', 'Nothing optional'])
    expect(tries['Long texts']).toEqual({
      title: 'Lunch today Lunch today Lunch tod',
      note: 'Bring drinks Bring drinks Bring drin',
      options: [{ id: 'a', label: 'Pizza Pizza Piz' }, { id: 'b', label: 'Tacos Tacos Tac' }],
    })
    expect(tries['Long words']!.options).toEqual([{ id: 'a', label: 'Pizzapizzapi' }, { id: 'b', label: 'Tacostacosta' }])
    expect(tries['No items']!.options).toEqual([])
    expect(tries['One item']!.options).toEqual([args.options[0]!])
    expect(tries['Nothing optional']).toEqual({ title: 'Lunch today', options: [{ id: 'a' }, { id: 'b' }] })
  })

  test('is only what the story has, and not a value that a type names, which its own control picks', () => {
    expect(tried({ kind: 'sale', price: 3 }, { kind: { shape: { is: 'choice', of: ['sale', 'refund'] } } })).toEqual({})
    expect(Object.keys(tried({ title: 'Lunch' }))).toEqual(['Long texts', 'Long words'])
  })

  test('goes as far as the limits say, and says when no items is the fewest there are', () => {
    const fewest = tried(args, takes, { limits: { title: 14, options: [1, 3] } })
    expect(fewest['Long texts']!.title).toBe('Lunch today Lu')
    expect(fewest['Fewest items']!.options).toHaveLength(1)
    expect(fewest['Many items']!.options).toHaveLength(3)
    expect(Object.keys(fewest)).not.toContain('No items')
  })

  test('has one name for what the limits say and for the rest', () => {
    const lists = { rows: ['a', 'b'], tabs: [{ id: 'home' }, { id: 'team' }, { id: 'plan' }], active: 'team' }
    const tries = tried(lists, undefined, { limits: { rows: [1, 4] }, shown: '' })
    expect(Object.keys(tries)).toEqual(['No items', 'One item', 'Many items'])
    expect([tries['No items']!.rows, tries['No items']!.tabs]).toEqual([['a'], []])
    expect(Object.values(tries['Many items']!).map((list) => (list as unknown[]).length)).toEqual([4, 12, 4])
    // And what points at one that goes points at what's left
    expect([tries['No items']!.active, tries['One item']!.active]).toEqual(['team', 'home'])
  })

  test('has the same text long the same way wherever it is, and as it was where it can’t be in all', () => {
    const tabs = { tabs: ['Overview', 'Members'], active: 'Members', title: 'Members of the team' }
    const long = tried(tabs)['Long texts']!
    expect(long.tabs).toEqual(['Overview Overview Overvi', 'Members Members Membe'])
    expect(long.active).toBe('Members Members Membe')
    expect(tried(tabs)['Long words']).toMatchObject({ tabs: ['Overviewoverview', 'Membersmembers'], active: 'Membersmembers' })
    // The least that the limits say, for all that say it
    expect(tried(tabs, undefined, { limits: { 'tabs[]': 14, active: 10 } })['Long texts']).toMatchObject({ tabs: ['Overview Overv', 'Members Me'], active: 'Members Me' })
    expect(tried(tabs, undefined, { limits: { 'tabs[]': 10, active: 14 } })['Long texts']).toMatchObject({ tabs: ['Overview O', 'Members Me'], active: 'Members Me' })
    // The open one is one of those that its type names, or that the stories file says stay
    const kept = [tried(tabs, { active: choice('Overview', 'Members') }), tried(tabs, undefined, { limits: { active: 'fixed' } })]
    for (const tries of kept) expect(tries['Long texts']).toMatchObject({ tabs: ['Overview Overview Overvi', 'Members'], active: 'Members', title: 'Members of the team Members of the team Members of the te' })
  })

  test('has texts that differ long in ways that still do, as they were in none', () => {
    const words = (...texts: string[]) => tried({ texts })['Long words']?.texts
    expect(words('How do I change my plan?', 'How do I change my card?', 'Can I leave?')).toEqual(['planhowdoich', 'cardhowdoich', 'CanIleavecan'])
    // Of three, only the two that begin alike for as long
    expect(words('Plan A of the house with a yard', 'Plan A of the house with a roof', 'Plan B of the house with a yard')).toEqual(['yardplanaoft', 'roofplanaoft', 'PlanBoftheho'])
    expect(words('Look at the first 10 rows now', 'Look at the first 20 rows now')).toEqual(['10rowsnowloo', '20rowsnowloo'])
    // From where any two of them differ
    expect(words('How do I change my plan now', 'How do I change my plan later', 'How do I change my card')).toEqual(['plannowhowdo', 'planlaterhow', 'cardhowdoich'])
    // The same letters, however long: those stay, and one that isn't theirs doesn't
    expect(words('Go', 'Go go', 'Stop')).toEqual(['Go', 'Go go', 'Stopstopstop'])
    const names = tried({ names: ['Ana', 'Ana ana'] }, undefined, { limits: { 'names[]': 9 } })
    expect(names['Long texts']!.names).toEqual(['Ana Ana A', 'Ana ana A'])
    expect(tried({ names: ['Ana', 'Ana Ana'] }, undefined, { limits: { 'names[]': 11 } })['Long texts']).toBeUndefined()
    // Two that go on alike for longer than either is
    expect(tried({ names: ['abaab', 'abaababa'] }, undefined, { limits: { 'names[]': 9 } })['Long words']!.names).toEqual(['baababaab', 'ababaabaa'])
  })

  test('leaves a text that a type names a member by, and has the others by their texts still', () => {
    const votes = { options: ['Pizza', 'Sushi'], votes: { Pizza: 3, Sushi: 5 }, notes: [{ of: { Pizza: 'Again?', Sushi: 'Never had it' } }] }
    expect(tried(votes)['Long texts']).toEqual({
      options: ['Pizza Pizza Piz', 'Sushi Sushi Sus'],
      votes: { 'Pizza Pizza Piz': 3, 'Sushi Sushi Sus': 5 },
      notes: [{ of: { 'Pizza Pizza Piz': 'Again? Again? Agai', 'Sushi Sushi Sus': 'Never had it Never had it Never hadN' } }],
    })
    const named = { votes: { shape: object({ Pizza: number, Sushi: number }) } }
    expect(tried({ options: votes.options, votes: votes.votes, title: 'What for lunch' }, named)['Long texts']).toEqual({ options: votes.options, votes: votes.votes, title: 'What for lunch What for lunch What for lun' })
    // What an arg is called isn't data
    expect(tried({ tone: 'Good', Good: 1 }, { tone: text, Good: number })['Long texts']).toEqual({ tone: 'Good Good Go', Good: 1 })
  })

  test('leaves what a type names as it is, among what else it can be', () => {
    const price: Field = { shape: { is: 'either', of: [{ is: 'choice', of: ['Free'] }, { is: 'number' }, { is: 'text' }] } }
    const plans = { plans: [{ name: 'Basic', price: 'Free' }, { name: 'Team', price: 'Ask the team' }, { name: 'Large', price: 30 }] }
    const long = tried(plans, { plans: list(object({ name: text, price })) })['Long texts']!.plans as { price: unknown }[]
    expect(long.map((plan) => plan.price)).toEqual(['Free', 'Ask the team Ask the team Ask the te', 30])
  })

  test('leaves out what can be missing where it can, by the kind of thing each item is', () => {
    const entries = { entries: [{ kind: 'note', at: '9:00' }, { kind: 'meeting', at: '10:00' }, { kind: 'note' }] }
    const kinds: Shape = { is: 'either', of: [object({ kind: choice('note'), at: { ...text, optional: true } }), object({ kind: choice('meeting'), at: text })] }
    expect(tried(entries, { entries: list(kinds) })['Nothing optional']).toEqual({ entries: [{ kind: 'note' }, { kind: 'meeting', at: '10:00' }, { kind: 'note' }] })
  })

  describe('with fewer items', () => {
    const team = [{ id: 'ana', name: 'Ana' }, { id: 'bia', name: 'Bia' }]
    const fewer = (more: Record<string, unknown>, takes?: Fields, limits = {}) => {
      const tries = tried({ team, ...more }, takes, { limits })
      const rest = (label: string) => Object.fromEntries(Object.entries(tries[label] ?? {}).filter(([name]) => name !== 'team'))
      return [rest('No items'), rest('One item')]
    }

    test('leaves every other arg as it is, whatever number or text it has', () => {
      const trip = { price: 2, stars: 1, guests: 2, title: 'Ana', by: 'Rio', columns: 2, tags: ['new', 'big', 'red'].slice(0, 2), range: [new Date(0), new Date(1)] }
      const takes = { tags: { shape: { is: 'list', of: { is: 'text' }, least: 2, most: 2 } }, range: { shape: { is: 'list', of: { is: 'date' }, least: 2, most: 2 } } } as Fields
      expect(fewer(trip, takes)).toEqual([trip, trip])
      // Each list as few as the stories file says it can be
      const rows = tried({ rows: ['a', 'b', 'c'], tabs: ['x', 'y', 'z'] }, undefined, { limits: { rows: [1, 5], tabs: [2, 5] } })
      expect(rows['Fewest items']).toEqual({ rows: ['a'], tabs: ['x', 'y'] })
    })

    test('points what has the id of one that goes at the first that’s left, or at nothing where it can', () => {
      const optional = { ...text, optional: true } as const
      expect(fewer({ selected: 'bia' }, { selected: optional })).toEqual([{}, { selected: 'ana' }])
      expect(fewer({ selected: 'bia' }, { selected: { ...text, null: true } })).toEqual([{ selected: null }, { selected: 'ana' }])
      expect(fewer({ selected: 'bia' }, { selected: text })).toEqual([{ selected: 'bia' }, { selected: 'ana' }])
      // The first one stays
      expect(fewer({ selected: 'ana' }, { selected: optional })).toEqual([{}, { selected: 'ana' }])
      // An arg called an id is one, and not its own as an item's is
      expect(fewer({ id: 'bia' }, { id: text })).toEqual([{ id: 'bia' }, { id: 'ana' }])
      // Nor is one that an object has, which is all of it
      expect(fewer({ open: team[1] })).toEqual([{ open: team[1] }, { open: team[1] }])
      // Of two lists that it goes from, the first says who's left
      const guests = [{ id: 'caio' }, { id: 'bia' }]
      expect(tried({ team, guests, selected: 'bia' })['One item']!.selected).toBe('ana')
      // One of those that its type names is another only if it can be
      expect(fewer({ selected: 'bia' }, { selected: choice('bia', 'ana') })[1]).toEqual({ selected: 'ana' })
      expect(fewer({ selected: 'bia' }, { selected: { ...choice('bia', 'caio'), optional: true } })[1]).toEqual({})
      // What the stories file says stays
      expect(fewer({ selected: 'bia' }, { selected: optional }, { selected: 'fixed' })).toEqual([{ selected: 'bia' }, { selected: 'bia' }])
    })

    test('takes a number for an id only by its name, and another list’s own id for no pointer', () => {
      const people = [{ id: 1, name: 'Ana' }, { id: 2, name: 'Bia' }]
      const one = tried({ people, ownerId: 2, count: 2, pets: [{ id: 2, ownerId: 2 }] }, undefined, { limits: { pets: 'fixed' } })['One item']
      expect(one).toMatchObject({ people: [people[0]!], ownerId: 1, count: 2, pets: [{ id: 2, ownerId: 2 }] })
      expect(tried({ people, counts: [2, 4, 6] })['One item']!.counts).toEqual([2])
      expect(tried({ people, selectedIds: [2, 1] })['One item']!.selectedIds).toEqual([1])
      const pets = tried({ people, pets: [{ id: 2, ownerId: 2 }, { id: 3, ownerId: 1 }, { id: 4, ownerId: 2 }] }, undefined, { limits: { people: [1, 5], pets: [3, 9] } })['Fewest items']
      expect(pets).toEqual({ people: [people[0]!], pets: [{ id: 2, ownerId: 1 }, { id: 3, ownerId: 1 }, { id: 4, ownerId: 1 }] })
    })

    test('keeps a step from pointing to itself, and leaves out where it says the next, if it can', () => {
      const steps = [{ id: 'fill', next: 'water' }, { id: 'water', next: 'rest' }, { id: 'rest' }]
      const one = (next: Field) => tried({ steps }, { steps: list(object({ id: text, next })) })['One item']!.steps
      expect(one({ ...text, optional: true })).toEqual([{ id: 'fill' }])
      expect(one({ ...text, null: true })).toEqual([{ id: 'fill', next: null }])
      expect(one(text)).toEqual([{ id: 'fill', next: 'water' }])
      // One that points to a step that stays goes on doing so
      const round = { steps: [{ id: 'fill', next: 'fill' }, { id: 'water', next: 'fill' }] }
      expect(tried(round, { steps: list(object({ id: text, next: { ...text, optional: true } })) })['One item']!.steps).toEqual([round.steps[0]!])
    })

    test('keeps, of a list of pointers, those before the first that goes, or the first that’s left', () => {
      expect(fewer({ picked: ['ana', 'bia', 'ana'] })[1]).toEqual({ picked: ['ana'] })
      expect(fewer({ picked: ['bia', 'ana', 'bia'] })[1]).toEqual({ picked: ['ana'] })
      // With none left, its own try empties it
      expect(fewer({ picked: ['bia', 'ana', 'bia'] })[0]).toEqual({ picked: [] })
      expect(fewer({ picked: ['ana', 'bia', 'bia'] }, undefined, { picked: 'fixed' })[1]).toEqual({ picked: ['ana', 'bia', 'bia'] })
      // Those that its type says it has at least
      const some = (least: number): Fields => ({ picked: { shape: { is: 'list', of: { is: 'text' }, least } } })
      expect(fewer({ picked: ['bia', 'ana'] }, some(1))).toEqual([{ picked: ['bia'] }, { picked: ['ana'] }])
      expect(fewer({ picked: ['ana', 'bia', 'bia'] }, some(2))[1]).toEqual({ picked: ['ana', 'bia', 'bia'] })
      // Those from elsewhere are left as they are, up to the first that goes
      expect(fewer({ picked: ['dani', 'bia'] }, some(1))[1]).toEqual({ picked: ['dani'] })
      expect(fewer({ picked: ['ana', 'dani', 'bia'] })[1]).toEqual({ picked: ['ana'] })
      // And only one that its type names
      expect(fewer({ picked: ['bia', 'caio'] }, { picked: list(choice('bia', 'caio').shape) })[1]).toEqual({ picked: [] })
      expect(fewer({ picked: ['bia', 'ana'] }, { picked: list(choice('bia', 'ana').shape) })[1]).toEqual({ picked: ['ana'] })
    })

    test('goes by a list’s own texts, or a code of its items with no id, and never by a name', () => {
      const one = (args: Record<string, unknown>) => tried(args)['One item']!
      expect(one({ tabs: ['Overview', 'Members'], active: 'Members' }).active).toBe('Overview')
      expect(one({ tabs: [{ value: 'home', label: 'Home' }, { value: 'team', label: 'Team' }], active: 'team' }).active).toBe('home')
      expect(one({ tabs: [{ value: 'home', label: 'Home' }, { value: 'team', label: 'Team' }], title: 'Team' }).title).toBe('Team')
      expect(one({ tabs: [{ id: 't1', value: 'home' }, { id: 't2', value: 'team' }], active: 'team' }).active).toBe('team')
      // One that two of them have tells nothing apart
      expect(one({ tabs: [{ kind: 'home' }, { kind: 'team' }, { kind: 'team' }], active: 'team' }).active).toBe('team')
      // Nor does one that reads as a name in some, nothing, or a number that nothing says is an id
      expect(one({ tabs: [{ of: 'home' }, { of: 'Our team' }, { of: 'plan' }], active: 'plan' }).active).toBe('plan')
      expect(one({ tabs: ['home', ''], active: '' }).active).toBe('')
      expect(one({ sizes: [1, 2], sizeId: 2 }).sizeId).toBe(2)
      expect(one({ tabs: [{ id: 'home' }, { label: 'Our team' }, { id: 'plan' }], active: 'plan' }).active).toBe('plan')
      // One item alone tells nothing of what it's told by, but for a list's own texts
      const none = (args: Record<string, unknown>) => tried(args, { active: { ...text, optional: true } })['No items']!
      expect(none({ tabs: [{ value: 'home' }], active: 'home' })).toEqual({ tabs: [], active: 'home' })
      expect(none({ tabs: ['home'], active: 'home' })).toEqual({ tabs: [] })
    })
  })

  test('is the same with edits over the story, which change what its page shows', () => {
    const plain = tried(args, takes)
    for (const edited of [...Object.values(plain), { title: 'Dinner' }]) expect(tried(args, takes, {}, edited)).toEqual(plain)
    // Emptied, nothing says that it shows
    expect(tried({ title: 'Lunch', note: 'Bring drinks' }, undefined, {}, { title: 'Lunch', note: '' })['Long texts']).toEqual({ title: 'Lunch Lunch Lun', note: 'Bring drinks' })
    // What went with its item is taken for a text when it reads as one, and a key the page never showed is left alone
    const menu = { title: 'Lunch', icon: 'leaf', rows: [{ id: 'Row A', name: 'Ana Souza', icon: 'sun', note: 'no rice' }] }
    expect(tried(menu, undefined, { shown: 'Lunch' }, { ...menu, rows: [] })['Long texts']).toEqual({
      title: 'Lunch Lunch Lun',
      icon: 'leaf',
      rows: [{ id: 'Row A', name: 'Ana Souza Ana Souza Ana Sou', icon: 'sun', note: 'no rice no rice no ri' }],
    })
  })

  test('has copies that can be told apart by what the items have of their own', () => {
    const rows = [
      { id: 7, name: 'Ana', city: 'Rio', state: 'Open', page: '/ana', photo: 'https://example.com/ana.png', due: '2026-01-15', total: 'R$ 12' },
      { id: 8, name: 'Bia', city: 'Rio', state: 'Late', page: '/bia', photo: 'https://example.com/bia.png', due: '2026-01-16', total: 'R$ 9' },
    ]
    const people = { rows: { shape: { is: 'list', of: { is: 'object', has: { state: { shape: { is: 'choice', of: ['Open', 'Late'] } } } } } } } as Fields
    const many = tried({ rows }, people)['Many items']!.rows as Record<string, unknown>[]
    expect(many).toHaveLength(12)
    // Not what they share, nor a value its type names, nor an address or an amount, which is as good twice
    const third = { id: 9, name: 'Ana 2', city: 'Rio', state: 'Open', page: '/ana', photo: 'https://example.com/ana.png', due: '2026-01-17', total: 'R$ 12' }
    expect(many[2]).toEqual(third)
    // But for one that the view keys them by
    expect((tried({ rows }, people, {}, { rows }, [{ list: 'rows', by: ['page'] }])['Many items']!.rows as unknown[])[2]).toEqual({ ...third, page: '/ana#2' })
    // One that an item leaves out is the others' own still
    const some = tried({ rows: [{ name: 'Ana', note: 'Late again' }, { name: 'Bia' }] })['Many items']!.rows as unknown[]
    expect(some.slice(2, 4)).toEqual([{ name: 'Ana 2', note: 'Late again 2' }, { name: 'Bia 2' }])
  })

  test('has copies with their own of what the view keys them by, wherever it is in them, and that go on counting', () => {
    const rows = [{ item: { _id: 'food' }, n: 2, month: '2026-11', by: 'food' }, { item: { _id: 'home' }, n: 1, month: '2026-12', by: 'food' }]
    const many = (args: Record<string, unknown>, keys: ListKey[], name: string) => (tried(args, undefined, {}, args, keys)['Many items']![name] as unknown[]).slice(2, 5)
    expect(many({ rows }, [by('item._id'), { list: 'rows', by: ['n'] }, { list: 'rows', by: ['item._id'] }], 'rows')).toEqual([
      { item: { _id: 'food 2' }, n: 4, month: '2027-01', by: 'food' },
      { item: { _id: 'home 2' }, n: 3, month: '2027-02', by: 'food' },
      { item: { _id: 'food 3' }, n: 6, month: '2027-03', by: 'food' },
    ])
    expect(many({ rows }, [], 'rows')[0]).toEqual({ item: { _id: 'food' }, n: 2, month: '2027-01', by: 'food' })
    expect(many({ days: ['Day 9', 'Day 10'] }, [], 'days')).toEqual(['Day 11', 'Day 12', 'Day 13'])
    expect(many({ days: ['Day 01', 'Day 02'] }, [], 'days')).toEqual(['Day 03', 'Day 04', 'Day 05'])
    // Texts and numbers by themselves
    const [tags, sizes] = [['home', 'plants'], [1, 2]]
    expect([many({ tags }, [by('')], 'tags'), many({ tags }, [], 'tags')]).toEqual([['home 2', 'plants 2', 'home 3'], ['home', 'plants', 'home']])
    expect([many({ sizes }, [by('')], 'sizes'), many({ sizes }, [], 'sizes')]).toEqual([[3, 4, 5], [1, 2, 1]])
    // Each list's own, and not another's
    expect(many({ sizes, rows }, [{ list: 'sizes', by: ['n'] }], 'rows')[0]).toMatchObject({ n: 4 })
    expect(many({ sizes, rows }, [{ list: 'sizes', by: ['n'] }, { list: 'rows', by: [] }], 'rows')[0]).toMatchObject({ n: 2 })
    // And not another member that has the same name
    const lines = [{ of: { sku: 'x' }, sku: 'x' }, { of: { sku: 'y' }, sku: 'x' }]
    expect(many({ lines }, [by('of.sku')], 'lines')[0]).toEqual({ of: { sku: 'x 2' }, sku: 'x' })
    // Of a long list too, whose last items aren't all looked into
    const pages = Array.from({ length: 150 }, (_, index) => ({ page: `/p${index}` }))
    const long = tried({ pages }, undefined, {}, { pages }, [{ list: 'pages', by: ['page'] }])['Many items']!.pages as typeof pages
    expect([long.length, new Set(long.map(({ page }) => page)).size]).toEqual([210, 210])
    // Days that are Dates go on too
    const days = [{ at: new Date('2026-01-30T09:00:00Z') }, { at: new Date('2026-01-31T09:00:00Z') }]
    expect(many({ days }, [by('at')], 'days')).toEqual([{ at: new Date('2026-02-01T09:00:00Z') }, { at: new Date('2026-02-02T09:00:00Z') }, { at: new Date('2026-02-03T09:00:00Z') }])
  })

  test('has no copies of what its type names a few of, once the view keys them by it', () => {
    const days = { days: [{ day: 'mon', open: '9' }, { day: 'tue', open: '10' }] }
    const week = { days: list(object({ day: choice('mon', 'tue', 'wed'), open: text })) }
    expect(Object.keys(tried(days, week, {}, days, [{ list: 'days', by: ['day'] }]))).not.toContain('Many items')
    expect(tried(days, week, {}, days, [{ list: 'days', by: [] }])['Many items']!.days).toHaveLength(12)
    // Nor does the key of what may be another list end it
    expect(tried(days, week, {}, days, [{ list: 'week', by: ['day'] }])['Many items']!.days).toHaveLength(12)
    // A key that it's only a part of can be another by the rest
    expect(tried(days, week, {}, days, [{ list: 'days', by: ['day', 'open'] }])['Many items']!.days).toHaveLength(12)
  })

  test('has as many in the list of each item, with copies that no other has', () => {
    const groups = [{ name: 'Mains', dishes: [{ id: 1 }, { id: 2 }] }, { name: 'Sides', dishes: [{ id: 3 }] }]
    const many = tried({ groups })['Many items']!.groups as typeof groups
    expect(many.map(({ dishes }) => dishes.length)).toEqual(Array(12).fill(12))
    expect(many.slice(0, 3).map(({ name, dishes }) => [name, ...dishes.slice(0, 4).map(({ id }) => id)])).toEqual([['Mains', 1, 2, 5, 4], ['Sides', 3, 14, 15, 16], ['Mains 2', 25, 26, 29, 28]])
    // A view can show them all in one list
    const ids = many.flatMap((group) => group.dishes.map(({ id }) => id))
    expect(new Set(ids).size).toBe(144)
    // As what each plan has goes with the features, by its place, and fewer of those leaves them as they are
    const table = { features: ['Polls', 'Domain', 'Help'], plans: [{ id: 'free', has: ['3', 'no', 'no'] }, { id: 'pro', has: ['50', 'yes', 'no'] }] }
    const tries = tried(table)
    expect((tries['Many items']!.plans as typeof table.plans).map(({ id, has }) => `${id}, ${has.length}`).slice(0, 4)).toEqual(['free, 12', 'pro, 12', 'free 2, 12', 'pro 2, 12'])
    expect(tries['One item']).toEqual({ features: ['Polls'], plans: [table.plans[0]!] })
    // Each told apart by what those of any one are
    const menus = [{ rows: [{ label: 'Pizza' }] }, { rows: [{ name: 'Ana' }] }]
    expect((tried({ menus })['Many items']!.menus as { rows: object[] }[]).slice(0, 2).map(({ rows }) => rows[1])).toEqual([{ label: 'Pizza 2' }, { name: 'Ana 2' }])
    // Unless the stories file says how few there can be, in each then
    const limits = { groups: [2, 3], 'groups[].dishes': [1, 4] } as const
    expect(tried({ groups }, undefined, { limits })['Fewest items']).toEqual({ groups: [{ name: 'Mains', dishes: [{ id: 1 }] }, groups[1]!] })
    expect((tried({ groups }, undefined, { limits })['Many items']!.groups as typeof groups).map(({ dishes }) => dishes.length)).toEqual([4, 4, 4])
  })

  describe('with many items that point to those of another list', () => {
    const products = [{ id: 'p1', name: 'Coffee' }, { id: 'p2', name: 'Filters' }]
    const lines = [{ productId: 'p1', quantity: 2 }, { productId: 'p2', quantity: 1 }]
    const byProduct: ListKey[] = [{ list: 'products', by: ['id'] }, { list: 'lines', by: ['productId'] }]
    /** The products' ids, and those that the lines point to. */
    const many = (args: { products: { id: string }[]; lines: { productId?: string }[] }, limits = {}, keys = byProduct) => {
      const made = tried(args, undefined, { limits }, args, keys)['Many items'] as typeof args | undefined
      return made && [made.products.map(({ id }) => id).join(' '), made.lines.map(({ productId }) => productId).join(' ')]
    }

    test('has as many as that one has, each to one of its own', () => {
      const twelve = 'p1 p2 p3 p4 p5 p6 p7 p8 p9 p10 p11 p12'
      expect(many({ products, lines })).toEqual([twelve, twelve])
      // Named or not, a list that points to another's only has them once
      expect(many({ products, lines }, {}, [])).toEqual([twelve, twelve])
      expect(many({ products, lines }, { products: [0, 5] })).toEqual(['p1 p2 p3 p4 p5', 'p1 p2 p3 p4 p5'])
      // By that and by what there are two of
      const gifts = lines.map((line) => ({ ...line, gift: false }))
      expect(many({ products, lines: gifts }, {}, [{ list: 'lines', by: ['gift', 'productId'] }])).toEqual([twelve, twelve])
      // To the copies of what they point to
      expect(many({ products: [...products, { id: 'p3' }], lines })).toEqual([twelve, 'p1 p2 p4 p5 p7 p8 p10 p11'])
      // As many as any, two to one of them, when the view doesn't key the list by it
      expect(many({ products: [...products, { id: 'p3' }], lines }, {}, [])).toEqual([twelve, Array(6).fill('p1 p2').join(' ')])
      expect(many({ products: products.toReversed(), lines: lines.slice(0, 1) })).toEqual(['p2 p1 p3 p4 p5 p6 p7 p8 p9 p10 p11 p12', 'p1 p4 p6 p8 p10 p12'])
      // Or no more, when that one has none to add
      expect(many({ products, lines }, { products: 'fixed' })).toBeUndefined()
      expect(many({ products: [...products, { id: 'p3' }], lines }, { products: 'fixed' })).toBeUndefined()
      // Whatever else says the same as its ids and grows
      const codes = { products, lines, codes: [{ text: 'p1' }, { text: 'p2' }] }
      expect(Object.values(tried(codes, undefined, { limits: { products: 'fixed' } }, codes, byProduct)['Many items']!).map((list) => (list as unknown[]).length)).toEqual([2, 2, 12])
    })

    test('has as many as any, when two can point to the same, or to nothing there', () => {
      const [first, second] = lines
      const same = [first!, second!, { productId: 'p1', quantity: 5 }]
      expect(many({ products, lines: same }, {}, [])![1]).toBe(Array(4).fill('p1 p2 p1').join(' '))
      expect(many({ products, lines: [first!, { productId: 'p9' }] }, {}, [])![1]).toBe(Array(6).fill('p1 p9').join(' '))
    })

    test('has the same new ids in each that has them, a record of them too', () => {
      const poll = { options: [{ id: 'a', label: 'Pizza' }, { id: 'b', label: 'Sushi' }], results: [{ optionId: 'a', votes: 3 }, { optionId: 'b', votes: 1 }], votes: { a: 3, b: 1 }, open: 'b' }
      const made = tried(poll)['Many items'] as typeof poll
      const ids = made.options.map(({ id }) => id)
      expect(ids.slice(0, 5)).toEqual(['a', 'b', 'a 2', 'b 2', 'a 3'])
      expect([made.results.map(({ optionId }) => optionId), Object.keys(made.votes), made.open]).toEqual([ids, ids, 'b'])
      // Also with one of the lists in an object
      const apart = tried({ poll: { options: poll.options }, results: poll.results })['Many items'] as { poll: typeof poll; results: typeof poll.results }
      expect([apart.poll.options.map(({ id }) => id), apart.results.map(({ optionId }) => optionId)]).toEqual([ids, ids])
      // Ids by themselves, like the ones picked
      const picked = { rows: [{ id: 'r1' }, { id: 'r2' }], picked: ['r2', 'r1'] }
      expect((tried(picked)['Many items'] as typeof picked).picked.slice(0, 6)).toEqual(['r2', 'r1', 'r4', 'r3', 'r6', 'r5'])
      expect(tried(picked, undefined, { limits: { rows: 'fixed' } })['Many items']).toBeUndefined()
    })

    test('has as few as they have in the items of another, whose copies have the same', () => {
      const users = [{ id: 'ana' }, { id: 'bia' }]
      const teams = [{ id: 't1', members: [{ userId: 'ana' }, { userId: 'bia' }] }, { id: 't2', members: [{ userId: 'ana' }] }]
      const args = { users, teams }
      const made = tried(args, undefined, {}, args, [{ list: 'members', by: ['userId'] }])['Many items'] as typeof args
      expect([made.users.length, made.teams.length]).toEqual([12, 12])
      expect(made.teams.slice(0, 4).map(({ members }) => members.map(({ userId }) => userId).join(' '))).toEqual(['ana bia', 'ana', 'ana bia', 'ana'])
      // Though each has one alone, which no other has
      const alone = { users, teams: [{ id: 't1', members: [{ userId: 'ana' }] }, { id: 't2', members: [{ userId: 'bia' }] }] }
      const copies = tried(alone, undefined, { limits: { 'teams[].members': 'fixed' } })['Many items'] as typeof alone
      expect(copies.teams.slice(0, 4).map(({ members }) => members[0]!.userId)).toEqual(['ana', 'bia', 'ana', 'bia'])
    })
  })
})

describe('the edits that try a view', () => {
  /** What each button edits, by its name: what's `undefined` is left out. */
  function edits(args: Record<string, unknown>, props?: Fields): Record<string, Record<string, unknown>> {
    const outline: StoryOutline = { args: outlineOfArgs(args), others: [], shown: textsIn(args).join('\n'), limits: {}, nowhere: [] }
    return Object.fromEntries(triesWith({ args }, outline, { props, keys: [] }, args).map(({ label, edits }) => [label, edits]))
  }

  test('are those of the args that change, as JSON, with what is left out', () => {
    const at = new Date('2026-02-01T18:30:00Z')
    const optional: Fields = { note: { ...text, optional: true }, online: { shape: { is: 'boolean' }, optional: true }, onpick: { shape: { is: 'unknown' }, optional: true } }
    const tries = edits({ title: 'Lunch', note: 'Bring drinks', visits: [{ at, by: 'Ana' }, { at: new Date(0), by: 'Bia' }], online: true, onpick: () => {} }, optional)
    expect(Object.keys(tries)).toEqual(['Long texts', 'Long words', 'No items', 'One item', 'Many items', 'Nothing optional'])
    expect(tries['One item']).toEqual({ visits: [{ at: { $date: at.toISOString() }, by: 'Ana' }] })
    expect((tries['Many items']!.visits as { by: string }[]).slice(0, 4).map(({ by }) => by)).toEqual(['Ana', 'Bia', 'Ana 2', 'Bia 2'])
    // A callback is no data, and stays
    expect(Object.entries(tries['Nothing optional']!)).toEqual([['note', undefined], ['online', undefined]])
    expect(Object.keys(tries['Long texts']!)).toEqual(['title', 'note', 'visits'])
    // With nothing else that can be missing, there's nothing to try
    expect(edits({ count: 3, onpick: () => {} }, optional)).toEqual({})
    // A function that the view gets its words from isn't one
    expect(Object.entries(edits({ count: 3, format: String }, { format: { shape: { is: 'unknown' }, optional: true } })['Nothing optional']!)).toEqual([['format', undefined]])
  })

  test('leave what JSON can’t hold as it is, and with it what goes by it', () => {
    const icon = () => {}
    const tabs = [{ id: 'home', label: 'Home', icon }, { id: 'team', label: 'Team', icon }]
    const views = { home: 'What is new', team: 'Who is in' }
    // The open tab stays open, as the tabs stay, and nothing has one item then. An empty list can be held
    const tries = edits({ tabs, active: 'team', views }, { active: { ...text, optional: true } })
    expect(Object.keys(tries)).toEqual(['Long texts', 'Long words', 'No items', 'Nothing optional'])
    expect(Object.keys(tries['Long texts']!)).toEqual(['views'])
    expect(tries['No items']).toEqual({ tabs: [], active: undefined })
    // Another list still has one, with what points to its own items
    const rows = [{ id: 'r1' }, { id: 'r2' }]
    expect(edits({ tabs, active: 'team', rows, picked: 'r2' })['One item']).toEqual({ rows: [rows[0]], picked: 'r1' })
  })
})

// The contract between the backend and the poll view, both ways (decision 4): what toPollData sends is
// what the view shows, the stories show states it can send, and what the view sends is what readVote
// takes. And the revision that orders the API's answers for the page. All of it pure, so tested
// without a server or a browser.

import { describe, expect, mock, test } from 'bun:test'
import { countVote, definePoll, MEETUP_POLL, readVote, toPollData, type Counts, type PollDefinition } from '../poll.ts'
import type { PollData, PollProps } from '../src/contract.ts'
import { formatRevision, isAtLeastAsNew, readRevision } from '../src/revision.ts'

// A stories file imports its component, which bun test can't compile. The stories' args are all this
// test reads, so the component is a stand-in.
mock.module('../src/Poll.svelte', () => ({ default: {} }))
const { default: meta, ...stories } = await import('../src/Poll.stories.ts')

const TEA_OR_COFFEE: PollDefinition = {
  question: 'Tea or coffee?',
  options: [
    { id: 'tea', label: 'Tea', emoji: '🍵' },
    { id: 'coffee', label: 'Coffee', emoji: '☕' },
  ],
}

const votes = (data: PollData) => data.options.map((option) => option.votes)
const percents = (data: PollData) => data.options.map((option) => option.percent)
/** The counts behind what the view shows, read back from its votes. */
const countsOf = (data: PollData): Counts => Object.fromEntries(data.options.map(({ id, votes }) => [id, Number(votes.replaceAll(',', ''))]))

/** A story's args: what the server sends, and maybe the host's mark. */
type StoryArgs = PollData & Pick<PollProps, 'votedId'>

describe('toPollData', () => {
  test('zero votes: 0% everywhere, and a friendly total', () => {
    expect(toPollData(MEETUP_POLL, {})).toEqual({
      question: 'What should we eat at the next team meetup?',
      options: [
        { id: 'pizza', label: 'Pizza', emoji: '🍕', votes: '0', percent: '0%' },
        { id: 'tacos', label: 'Tacos', emoji: '🌮', votes: '0', percent: '0%' },
        { id: 'sushi', label: 'Sushi', emoji: '🍣', votes: '0', percent: '0%' },
      ],
      totalLabel: 'No votes yet',
    })
  })

  test('one vote: 100% for it, and a singular total', () => {
    const data = toPollData(MEETUP_POLL, { tacos: 1 })
    expect(votes(data)).toEqual(['0', '1', '0'])
    expect(percents(data)).toEqual(['0%', '100%', '0%'])
    expect(data.totalLabel).toBe('1 vote')
  })

  test('a tie: the same share for each, rounded', () => {
    const data = toPollData(MEETUP_POLL, { pizza: 5, tacos: 5, sushi: 5 })
    expect(percents(data)).toEqual(['33%', '33%', '33%'])
    expect(data.totalLabel).toBe('15 votes')
  })

  test('huge numbers are grouped, the votes as the total', () => {
    const data = toPollData(MEETUP_POLL, { pizza: 1284031, tacos: 987654, sushi: 2345678 })
    expect(votes(data)).toEqual(['1,284,031', '987,654', '2,345,678'])
    expect(percents(data)).toEqual(['28%', '21%', '51%'])
    expect(data.totalLabel).toBe('4,617,363 votes')
    expect(toPollData(MEETUP_POLL, { pizza: 1000, tacos: 234 }).totalLabel).toBe('1,234 votes')
  })

  test('shares are rounded to the nearest percent, half up', () => {
    expect(percents(toPollData(MEETUP_POLL, { pizza: 2, tacos: 1 }))).toEqual(['67%', '33%', '0%'])
    // 57.5% and 42.5%, which floating point can land on either side of.
    expect(percents(toPollData(MEETUP_POLL, { pizza: 23, tacos: 17 }))).toEqual(['58%', '43%', '0%'])
    expect(percents(toPollData(MEETUP_POLL, { pizza: 1, tacos: 7 }))).toEqual(['13%', '88%', '0%'])
    expect(percents(toPollData(MEETUP_POLL, { pizza: 1, sushi: 199 }))).toEqual(['1%', '0%', '100%'])
    // A vote can be less than half a percent: its votes still show it.
    const data = toPollData(MEETUP_POLL, { pizza: 1, sushi: 999 })
    expect(percents(data)).toEqual(['0%', '0%', '100%'])
    expect(votes(data)).toEqual(['1', '0', '999'])
  })

  test("the options keep the poll's order, whatever the votes", () => {
    const data = toPollData(MEETUP_POLL, { pizza: 0, tacos: 1, sushi: 99 })
    expect(data.options.map((option) => option.id)).toEqual(['pizza', 'tacos', 'sushi'])
  })

  test("only the poll's own options count: a missing one has no votes, an unknown or inherited id none", () => {
    const data = toPollData(MEETUP_POLL, { tacos: 2, burgers: 5, toString: 7 })
    expect(votes(data)).toEqual(['0', '2', '0'])
    expect(data.totalLabel).toBe('2 votes')
    expect(toPollData(MEETUP_POLL, Object.create({ pizza: 3 }) as Counts).totalLabel).toBe('No votes yet')
    expect(toPollData(MEETUP_POLL, JSON.parse('{"__proto__": 4, "constructor": 1}') as Counts).totalLabel).toBe('No votes yet')
  })

  test('a poll with no options yet: an empty list, and no votes', () => {
    expect(toPollData({ question: 'Lunch?', options: [] }, { pizza: 3 })).toEqual({ question: 'Lunch?', options: [], totalLabel: 'No votes yet' })
  })

  test('a poll with one option: 100% once it has votes', () => {
    const lonely: PollDefinition = { question: 'Pizza?', options: [{ id: 'pizza', label: 'Pizza', emoji: '🍕' }] }
    expect(toPollData(lonely, {}).options).toEqual([{ id: 'pizza', label: 'Pizza', emoji: '🍕', votes: '0', percent: '0%' }])
    expect(toPollData(lonely, { pizza: 12 })).toEqual({
      question: 'Pizza?',
      options: [{ id: 'pizza', label: 'Pizza', emoji: '🍕', votes: '12', percent: '100%' }],
      totalLabel: '12 votes',
    })
  })

  test('another poll gets its own question and options, in its order', () => {
    const data = toPollData(TEA_OR_COFFEE, { coffee: 3, pizza: 9 })
    expect(data.question).toBe('Tea or coffee?')
    expect(data.options.map((option) => [option.id, option.votes, option.percent])).toEqual([
      ['tea', '0', '0%'],
      ['coffee', '3', '100%'],
    ])
  })
})

describe('definePoll', () => {
  test('two options with one id are an error, since the view keys its rows by id', () => {
    const twice: PollDefinition = { question: 'Lunch?', options: [...MEETUP_POLL.options, { id: 'tacos', label: 'More tacos', emoji: '🌮' }] }
    expect(() => definePoll(twice)).toThrow('Two of the poll\'s options have the id "tacos"')
  })

  test('returns a poll whose ids are unique as it is', () => {
    expect(definePoll(TEA_OR_COFFEE)).toBe(TEA_OR_COFFEE)
    expect(definePoll({ question: 'Lunch?', options: [] }).options).toEqual([])
  })
})

describe('the stories', () => {
  // Each story's args are what toPollData sends for some poll and its counts, the poll from the
  // story's question and options, the counts from their votes, with maybe the host's mark on one of
  // the options.
  test('show states the adapter and the host can produce', () => {
    // The states #7 asks for: empty, one option, long text, many votes, after voting.
    expect(Object.keys(stories)).toEqual(expect.arrayContaining(['Empty', 'OneOption', 'LongQuestion', 'LongLabels', 'ManyVotes', 'AfterVoting']))
    // As Melzin does, the default export's args first, then the story's.
    const shared = (meta as { args?: Partial<StoryArgs> }).args
    for (const [name, story] of Object.entries(stories)) {
      const { votedId, ...data } = { ...shared, ...story.args } as StoryArgs
      const poll = definePoll({ question: data.question, options: data.options.map(({ id, label, emoji }) => ({ id, label, emoji })) })
      expect({ name, data }).toEqual({ name, data: toPollData(poll, countsOf(data)) })
      if (votedId !== undefined) expect({ name, votedId: data.options.some((option) => option.id === votedId) }).toEqual({ name, votedId: true })
    }
  })

  test('AfterVoting is AsDesigned once a vote for Tacos has counted: one more vote for it, and marked', () => {
    const before = stories.AsDesigned.args as StoryArgs
    const after = stories.AfterVoting.args as StoryArgs
    expect(countsOf(after)).toEqual(countVote(countsOf(before), { optionId: 'tacos' }))
    expect([before.votedId, after.votedId]).toEqual([undefined, 'tacos'])
  })

  test('AsDesigned shows the meetup poll', () => {
    const { question, options } = stories.AsDesigned.args as PollData
    const shown: PollDefinition = { question, options: options.map(({ id, label, emoji }) => ({ id, label, emoji })) }
    expect(shown).toEqual(MEETUP_POLL)
  })
})

describe('readVote', () => {
  const json = (body: unknown) => readVote(MEETUP_POLL, 'application/json', JSON.stringify(body))

  test("takes the view's vote payload as it is", () => {
    expect(json({ optionId: 'tacos' })).toEqual({ ok: true, vote: { optionId: 'tacos' } })
    expect(readVote(MEETUP_POLL, 'application/json; charset=utf-8', '{"optionId":"sushi"}')).toEqual({ ok: true, vote: { optionId: 'sushi' } })
    expect(readVote(MEETUP_POLL, 'Application/JSON', '{"optionId":"pizza"}').ok).toBe(true)
  })

  test('only JSON: a cross-site form or a no-cors fetch would be text/plain or a form', () => {
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', 'application/jsonp', 'application/json-patch+json', '', null]) {
      expect({ type, read: readVote(MEETUP_POLL, type, '{"optionId":"pizza"}') }).toEqual({
        type,
        read: { ok: false, status: 415, error: 'send JSON with Content-Type: application/json' },
      })
    }
  })

  test("a body that isn't JSON, or names no option of the poll, is a 400", () => {
    for (const body of ['not json', '', '{"optionId":', JSON.stringify({ option: 'pizza' }), JSON.stringify({}), JSON.stringify(null), JSON.stringify(['pizza']), JSON.stringify('pizza')]) {
      const read = readVote(MEETUP_POLL, 'application/json', body)
      expect({ body, ok: read.ok, status: read.ok ? 200 : read.status }).toEqual({ body, ok: false, status: 400 })
    }
  })

  test('an id the poll lacks is a 400 that names its options, whatever it looks like', () => {
    for (const optionId of ['burgers', 'Pizza', ' pizza', '__proto__', 'toString', 'constructor', 1, true, null, ['pizza'], { id: 'pizza' }]) {
      expect({ optionId, read: json({ optionId }) }).toEqual({
        optionId,
        read: { ok: false, status: 400, error: 'optionId must be one of pizza, tacos, sushi' },
      })
    }
  })

  test('a poll with no options takes no vote', () => {
    expect(readVote({ question: 'Lunch?', options: [] }, 'application/json', '{"optionId":"pizza"}')).toEqual({
      ok: false,
      status: 400,
      error: 'the poll has no options to vote for yet',
    })
  })
})

describe('countVote', () => {
  test('adds one vote, and leaves the counts it got as they were', () => {
    const before = { pizza: 2, tacos: 1 }
    expect(countVote(before, { optionId: 'pizza' })).toEqual({ pizza: 3, tacos: 1 })
    expect(countVote({}, { optionId: 'sushi' })).toEqual({ sushi: 1 })
    expect(before).toEqual({ pizza: 2, tacos: 1 })
  })

  test('counts only its own keys, so an option can have any id', () => {
    expect(countVote(Object.create({ pizza: 3 }) as Counts, { optionId: 'pizza' })).toEqual({ pizza: 1 })
    const odd = definePoll({ question: 'Odd?', options: [{ id: '__proto__', label: 'Proto', emoji: '🧪' }] })
    const read = readVote(odd, 'application/json', '{"optionId":"__proto__"}')
    if (!read.ok) throw new Error(read.error)
    const counts = countVote(countVote({}, read.vote), read.vote)
    expect(Object.getPrototypeOf(counts)).toBe(Object.prototype)
    expect(toPollData(odd, counts).options[0]?.votes).toBe('2')
  })
})

describe('revisions', () => {
  test('a header gives when the server started and the votes it has counted, and nothing else is one', () => {
    expect(formatRevision({ started: 1796391925874, counted: 3 })).toBe('1796391925874-3')
    expect(readRevision('1796391925874-3')).toEqual({ started: 1796391925874, counted: 3 })
    for (const value of [null, '', '3', '1796391925874', '1796391925874-', '-3', '1796391925874-3-1', '1796391925874.3', '1796391925874 - 3', 'a-b']) {
      expect({ value, revision: readRevision(value) }).toEqual({ value, revision: undefined })
    }
  })

  test('newer is more votes counted by the same server, or any count from a server that started later', () => {
    const at = (started: number, counted: number) => ({ started, counted })
    expect(isAtLeastAsNew(at(100, 3), at(100, 2))).toBe(true)
    expect(isAtLeastAsNew(at(100, 2), at(100, 2))).toBe(true)
    expect(isAtLeastAsNew(at(100, 1), at(100, 2))).toBe(false)
    // A server that started again has counted fewer votes, and is newer all the same.
    expect(isAtLeastAsNew(at(200, 0), at(100, 9))).toBe(true)
    expect(isAtLeastAsNew(at(100, 9), at(200, 0))).toBe(false)
  })
})

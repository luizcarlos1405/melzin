// The panel's states. What it shows is what the core makes of what a design's frame said and of what
// was done on the canvas (boards.ts, core/panel.ts), so the stories show what the canvas would. Each
// shows the panel as the canvas's page holds it, at the right of a canvas with nothing on it
// (InPage.svelte): on a phone, as a sheet over the canvas's lower part.

import type { Meta, StoryObj } from 'melzin'
import { NO_PANEL, type FrameEvent } from '../core/panel.ts'
import type { ArgFields } from '../core/shapes.ts'
import type { CanvasEvent } from '../core/state.ts'
import type { Board } from '../core/types.ts'
import { argsSaying, at, boardOf, designOf, panelAfter, POLL, POLL_ARGS, POLL_OFFERS, pollVote } from './boards.ts'
import DesignPanel from './DesignPanel.svelte'
import InPage from './InPage.svelte'

const DESIGN = designOf(POLL, 'src/Poll.stories.ts', 'As Designed · mobile · light')
const REF = DESIGN.ref!

/** What happened in its frame: its play's vote, then the person's, a link, a form and an error, then a save. */
const EVENTS: FrameEvent[] = [
  pollVote(1, '14:03:09', 'pizza', true),
  pollVote(2, '14:03:12', 'sushi'),
  { type: 'link', seq: 3, time: at('14:03:20'), play: false, url: '/polls', label: 'All polls' },
  { type: 'form', seq: 4, time: at('14:03:31'), play: false, url: '/api/suggestions', method: 'POST', fields: [['option', 'Ramen']] },
  { type: 'error', seq: 5, time: at('14:03:31'), play: false, message: "TypeError: Cannot read properties of undefined (reading 'id')" },
  { type: 'render', seq: 6, time: at('14:05:40'), play: false },
  pollVote(7, '14:05:52', 'tacos'),
]

/** The poll's design selected and in use, its args said, one of them edited, and what happened in its frame. */
const USED: CanvasEvent[] = [
  { type: 'use', id: DESIGN.id, now: 0 },
  { type: 'args', id: DESIGN.id, args: POLL_ARGS, now: 0 },
  { type: 'offers', id: DESIGN.id, offers: POLL_OFFERS, now: 0 },
  { type: 'edit', ref: REF, name: 'totalLabel', value: '1,284,031 votes', now: 0 },
  { type: 'frame-events', id: DESIGN.id, events: EVENTS, fresh: true, time: at('14:03:00'), now: 0 },
]

const meta = {
  component: DesignPanel,
  decorators: [() => ({ Component: InPage, props: { side: 'right' } })],
  // With its Use button, as on the canvas: a design opened alone has none (Opened.stories.ts)
  args: { ...panelAfter(POLL, USED), onUse: () => {} },
} satisfies Meta<typeof DesignPanel>
export default meta
type Story = StoryObj<typeof meta>

/** The poll's story in use: its args, the total edited, and every kind of event its frame logs. */
export const AsDesigned: Story = {}

/** Nothing selected: the panel says what it would show. */
export const NothingSelected: Story = {
  args: NO_PANEL,
}

/** Selected while its page loads: its args show once its frame says them, and nothing has happened yet. */
export const ItsPageLoading: Story = {
  args: panelAfter(POLL, [{ type: 'select', id: DESIGN.id, fit: false, now: 0 }]),
}

/** A view that takes nothing, once its frame has said so. */
export const NoArgs: Story = {
  args: panelAfter(POLL, [
    { type: 'select', id: DESIGN.id, fit: false, now: 0 },
    { type: 'args', id: DESIGN.id, args: [], now: 0 },
  ]),
}

/** The poll tried with long texts, in all its frames: the button stays pressed while they show. */
export const Tried: Story = {
  args: panelAfter(POLL, [...USED.slice(0, 3), { type: 'try', id: DESIGN.id, label: 'Long texts', now: 0 }]),
}

const CHORE = boardOf('chores', { 'src/ChoreCard.stories.ts': ['As Designed'] })
const CHORE_CARD = CHORE.designs[0]!
const text = { shape: { is: 'text' } } as const
const CHORE_TAKES: ArgFields = {
  title: text,
  priority: { shape: { is: 'choice', of: ['low', 'normal', 'high'] } },
  repeats: { shape: { is: 'choice', of: ['never', 'every day', 'every week', 'every two weeks', 'every month'] } },
  done: { shape: { is: 'boolean' } },
  minutes: { shape: { is: 'number' }, optional: true },
  due: { shape: { is: 'date' }, optional: true },
  note: { ...text, optional: true },
  steps: { shape: { is: 'list', of: { is: 'object', has: { id: text, label: text, done: { shape: { is: 'boolean' } } } } } },
  tags: { shape: { is: 'list', of: { is: 'text' } } },
  owner: { shape: { is: 'object', has: { name: text, photo: { ...text, optional: true } } }, null: true },
  place: { shape: { is: 'object', has: { street: text } }, optional: true },
  urgent: { shape: { is: 'boolean' }, optional: true },
}
const CHORE_ARGS = {
  title: 'Water the plants on the balcony and in the kitchen',
  priority: 'normal',
  repeats: 'every week',
  done: true,
  minutes: 15,
  due: { $date: '2026-02-01T18:30:00.000Z' },
  note: 'The orchid only on Sundays',
  steps: [
    { id: 'can', label: 'Fill the watering can', done: true },
    { id: 'balcony', label: 'Balcony first', done: false },
    { id: 'kitchen', label: 'Then the kitchen', done: false },
  ],
  tags: ['home', 'plants'],
  owner: { name: 'Ana' },
}

/** A chore card's args, with a control of each kind: its note left out, its owner edited, and one of its steps open. */
export const EveryControl: Story = {
  args: panelAfter(CHORE, [
    { type: 'select', id: CHORE_CARD.id, fit: false, now: 0 },
    { type: 'args', id: CHORE_CARD.id, args: argsSaying(CHORE_ARGS, ['ontoggle', 'onrename']), now: 0 },
    { type: 'offers', id: CHORE_CARD.id, offers: { takes: CHORE_TAKES, keys: [{ list: 'steps', by: ['id'] }], tries: ['Long texts', 'Long words', 'No items', 'One item', 'Many items', 'Nothing optional'].map((label) => ({ label, edits: { title: label } })) }, now: 0 },
    { type: 'leave-out', id: CHORE_CARD.id, name: 'note', now: 0 },
    { type: 'edit', ref: CHORE_CARD.ref!, name: 'owner', value: { name: 'Ana Souza' }, now: 0 },
  ]),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Balcony first' }))
  },
}

/** The args as JSON, for what has no control: one's text isn't JSON, so it says why, and the frames keep the last that was. */
export const NotJson: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'JSON' }))
    const field = canvas.getByLabelText('totalLabel')
    await userEvent.clear(field)
    await userEvent.type(field, '"1,284,031 votes')
    await canvas.findByText(/^Not JSON:/)
  },
}

/** A page, which has no args: only what happened in it. */
export const APage: Story = {
  args: (() => {
    const site: Board = {
      title: 'site',
      sections: [{ id: 'html:design', name: 'design' }],
      designs: [{ id: 'design/landing.html', url: '/design/landing.html', name: 'landing', ref: 'design/landing.html', section: 'html:design', width: 1280, height: 800 }],
    }
    const id = 'design/landing.html'
    return panelAfter(site, [
      { type: 'select', id, fit: false, now: 0 },
      { type: 'args', id, args: null, now: 0 },
      {
        type: 'frame-events',
        id,
        events: [
          { type: 'link', seq: 1, time: at('09:41:02'), play: false, url: '/pricing', label: 'See pricing' },
          { type: 'link', seq: 2, time: at('09:41:05'), play: false, url: 'https://example.com/docs', label: 'Docs', target: '_blank' },
          { type: 'form', seq: 3, time: at('09:41:17'), play: false, url: '', method: 'GET', fields: [['q', 'svelte']] },
          { type: 'navigation', seq: 4, time: at('09:41:30'), play: false, url: '/thanks' },
        ],
        fresh: true,
        time: at('09:41:00'),
        now: 0,
      },
    ])
  })(),
}

/** A long log, followed at its end: the newest show, as a log does. */
export const LongLog: Story = {
  args: panelAfter(POLL, [
    ...USED.slice(0, 2),
    {
      type: 'frame-events',
      id: DESIGN.id,
      events: Array.from({ length: 40 }, (_, index) => pollVote(index + 1, `14:${String(10 + Math.floor(index / 6)).padStart(2, '0')}:${String((index * 7) % 60).padStart(2, '0')}`, ['pizza', 'tacos', 'sushi'][index % 3]!)),
      fresh: true,
      time: at('14:10:00'),
      now: 0,
    },
  ]),
}

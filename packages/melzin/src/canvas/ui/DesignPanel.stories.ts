// The panel's states. What it shows is what the core makes of what a design's frame said and of what
// was done on the canvas (boards.ts, core/panel.ts), so the stories show what the canvas would. Each
// shows the panel as the canvas's page holds it, at the right of a canvas with nothing on it
// (InPage.svelte): on a phone, as a sheet over the canvas's lower part.

import type { Meta, StoryObj } from 'melzin'
import { NO_PANEL, type FrameEvent, type StoryArg } from '../core/panel.ts'
import type { CanvasEvent } from '../core/state.ts'
import type { Board } from '../core/types.ts'
import { designOf, panelAfter, POLL } from './boards.ts'
import DesignPanel from './DesignPanel.svelte'
import InPage from './InPage.svelte'

const DESIGN = designOf(POLL, 'src/Poll.stories.ts', 'As Designed · mobile · light')
const REF = DESIGN.ref!

/** A time of the day the stories show, in ms since 1970. */
const at = (clock: string) => Date.parse(`2026-12-15T${clock}Z`)

/** The poll's args, as its frame says them. */
const ARGS: StoryArg[] = [
  { name: 'question', json: JSON.stringify('What should we eat at the next team meetup?') },
  {
    name: 'options',
    json: JSON.stringify(
      [
        { id: 'pizza', label: 'Pizza', emoji: '🍕', votes: '12', percent: '48%' },
        { id: 'tacos', label: 'Tacos', emoji: '🌮', votes: '9', percent: '36%' },
        { id: 'sushi', label: 'Sushi', emoji: '🍣', votes: '4', percent: '16%' },
      ],
      null,
      2,
    ),
  },
  { name: 'totalLabel', json: JSON.stringify('1,284,031 votes') },
  { name: 'onvote', fixed: 'a function' },
]

const vote = (seq: number, clock: string, optionId: string, play = false): FrameEvent => ({
  type: 'call',
  seq,
  time: at(clock),
  play,
  prop: 'onvote',
  shown: `{ optionId: "${optionId}" }`,
})

/** What happened in its frame: its play's vote, then the person's, a link, a form and an error, then a save. */
const EVENTS: FrameEvent[] = [
  vote(1, '14:03:09', 'pizza', true),
  vote(2, '14:03:12', 'sushi'),
  { type: 'link', seq: 3, time: at('14:03:20'), play: false, url: '/polls', label: 'All polls' },
  { type: 'form', seq: 4, time: at('14:03:31'), play: false, url: '/api/suggestions', method: 'POST', fields: [['option', 'Ramen']] },
  { type: 'error', seq: 5, time: at('14:03:31'), play: false, message: "TypeError: Cannot read properties of undefined (reading 'id')" },
  { type: 'render', seq: 6, time: at('14:05:40'), play: false },
  vote(7, '14:05:52', 'tacos'),
]

/** The poll's design selected and in use, its args said, one of them edited, and what happened in its frame. */
const USED: CanvasEvent[] = [
  { type: 'use', id: DESIGN.id, now: 0 },
  { type: 'args', id: DESIGN.id, args: ARGS, now: 0 },
  { type: 'edit', ref: REF, name: 'totalLabel', value: '1,284,031 votes', now: 0 },
  { type: 'frame-events', id: DESIGN.id, events: EVENTS, fresh: true, time: at('14:03:00'), now: 0 },
]

const meta = {
  component: DesignPanel,
  decorators: [() => ({ Component: InPage, props: { side: 'right' } })],
  args: panelAfter(POLL, USED),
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

/** What's typed in an arg's field isn't JSON: it says why, and the frames keep the last that was. */
export const NotJson: Story = {
  play: async ({ canvas, userEvent }) => {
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
      events: Array.from({ length: 40 }, (_, index) => vote(index + 1, `14:${String(10 + Math.floor(index / 6)).padStart(2, '0')}:${String((index * 7) % 60).padStart(2, '0')}`, ['pizza', 'tacos', 'sushi'][index % 3]!)),
      fresh: true,
      time: at('14:10:00'),
      now: 0,
    },
  ]),
}

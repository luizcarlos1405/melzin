// The canvas's page, with its list, its controls and its panel, over a stage with nothing on it: the
// stage is the shell's (client/stage.ts), which only the canvas fills with designs. What the list,
// with its filters, the toolbar and the panel show is what the core makes of a board (boards.ts,
// core/list.ts, core/panel.ts), so the stories show what the canvas would.

import type { Meta, StoryObj } from 'melzin'
import { hashOf } from '../core/links.ts'
import { LOADING_LIST, listShownAtStart } from '../core/list.ts'
import { NO_PANEL } from '../core/panel.ts'
import { CHORES, designOf, listAfter, panelAfter } from './boards.ts'
import Canvas from './Canvas.svelte'

const SELECTED = designOf(CHORES, 'src/Chores.stories.ts', 'Many Chores · desktop · dark')

const meta = {
  component: Canvas,
  // As the canvas opens at each size: on a phone, with the list put away
  decorators: [(story, { args }) => story({ args: { ...args, listShown: args.listShown && listShownAtStart(null, innerWidth) } })],
  args: {
    list: listAfter(CHORES, [{ type: 'select', id: SELECTED.id, fit: false, now: 0 }]),
    listShown: true,
    zoom: 100,
    open: `/__melzin/design${hashOf(SELECTED.id)}`,
    pictures: null,
    help: false,
    toast: { text: '', shown: false },
    notice: null,
    panelShown: false,
    panel: NO_PANEL,
    inUse: false,
  },
} satisfies Meta<typeof Canvas>
export default meta
type Story = StoryObj<typeof meta>

/** A project's designs in the list, one of them selected, and the toolbar under the canvas. */
export const AsDesigned: Story = {}

/** The panel at the canvas's right, for the design selected: its story's args, and what happened in its frame. */
export const PanelShown: Story = {
  args: {
    panelShown: true,
    panel: panelAfter(CHORES, [
      { type: 'select', id: SELECTED.id, fit: false, now: 0 },
      {
        type: 'args',
        id: SELECTED.id,
        args: [
          { name: 'chores', json: JSON.stringify([{ id: 1, title: 'Water the plants', done: false }], null, 2) },
          { name: 'ontoggle', fixed: 'a function' },
        ],
        now: 0,
      },
      {
        type: 'frame-events',
        id: SELECTED.id,
        events: [{ type: 'call', seq: 1, time: Date.parse('2026-12-15T10:12:04Z'), play: false, prop: 'ontoggle', shown: '{ id: 1, done: true }' }],
        fresh: true,
        time: Date.parse('2026-12-15T10:12:00Z'),
        now: 0,
      },
    ]),
  },
}

/** The shortcuts, which ? shows above the toolbar's right end. */
export const ShortcutsShown: Story = {
  args: { help: true },
}

/** What was just done, said for a moment over the toolbar. */
export const Toast: Story = {
  args: { toast: { text: `Copied ${SELECTED.name} (1280 × 800)`, shown: true } },
}

/** Every section hidden: the canvas says why it shows nothing, with the way back. */
export const EverySectionHidden: Story = {
  args: {
    list: listAfter(CHORES, [{ type: 'hide', ids: CHORES.sections.map((section) => section.id), hidden: true, now: 0 }]),
    open: null,
  },
}

/** The list put away, as a phone opens the canvas: the canvas takes its place. */
export const ListHidden: Story = {
  args: { listShown: false },
}

/** Before the designs come: an empty list, with nothing to filter, and the toolbar at 100%. */
export const Loading: Story = {
  args: { list: LOADING_LIST, open: null },
}

/** The designs couldn't load: the canvas says why. */
export const NotLoaded: Story = {
  args: { ...Loading.args, notice: "The designs couldn't load: /__melzin/board.json answered 503. Is Melzin still running?" },
}

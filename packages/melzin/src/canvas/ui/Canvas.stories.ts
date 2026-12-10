// The canvas's page, with its list and its controls, over a stage with nothing on it: the stage is
// the shell's (client/stage.ts), which only the canvas fills with designs. What the list and the
// toolbar show is what the core makes of a board (boards.ts, core/toolbar.ts), so the stories show
// what the canvas would.

import type { Meta, StoryObj } from 'melzin'
import { NO_FILTERS } from '../core/filters.ts'
import { LOADING_LIST, listShownAtStart } from '../core/list.ts'
import { filterMenuOf } from '../core/toolbar.ts'
import { CHORES, designOf, listAfter } from './boards.ts'
import Canvas from './Canvas.svelte'

const SELECTED = designOf(CHORES, 'src/Chores.stories.ts', 'Many Chores · desktop · dark')

const meta = {
  component: Canvas,
  // As the canvas opens at each size: on a phone, with the list put away
  decorators: [(story, { args }) => story({ args: { ...args, listShown: args.listShown && listShownAtStart(null, innerWidth) } })],
  args: {
    list: listAfter(CHORES, [{ type: 'select', id: SELECTED.id, fit: false, now: 0 }]),
    listShown: true,
    sizes: filterMenuOf(CHORES, NO_FILTERS, 'sizes'),
    themes: filterMenuOf(CHORES, NO_FILTERS, 'themes'),
    zoom: 100,
    open: SELECTED.url,
    pictures: null,
    help: false,
    toast: { text: '', shown: false },
    notice: null,
  },
} satisfies Meta<typeof Canvas>
export default meta
type Story = StoryObj<typeof meta>

/** A project's designs in the list, one of them selected, and the toolbar under the canvas. */
export const AsDesigned: Story = {}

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

/** Before the designs come: an empty list, and a toolbar with nothing to filter or open. */
export const Loading: Story = {
  args: { list: LOADING_LIST, sizes: null, themes: null, open: null },
}

/** The designs couldn't load: the canvas says why. */
export const NotLoaded: Story = {
  args: { ...Loading.args, notice: "The designs couldn't load: /__melzin/board.json answered 503. Is Melzin still running?" },
}

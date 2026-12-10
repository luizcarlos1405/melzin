// The toolbar's states. Its menus and its note on the pictures are what the core makes of a board
// (core/toolbar.ts), so the stories show what the canvas would.

import type { Meta, StoryObj } from 'melzin'
import { NO_FILTERS, type Filters } from '../core/filters.ts'
import { filterMenuOf, picturesNote } from '../core/toolbar.ts'
import type { Board } from '../core/types.ts'
import Toolbar from './Toolbar.svelte'

/** A project's stories at Melzin's three sizes, in a light and a dark theme: the toolbar needs no more of its board. */
const BOARD: Board = {
  title: 'Poll',
  sections: [],
  designs: [],
  sizes: [
    { name: 'mobile', width: 390, height: 844 },
    { name: 'tablet', width: 768, height: 1024 },
    { name: 'desktop', width: 1280, height: 800 },
  ],
  themes: ['light', 'dark'],
}

const FILTERED: Filters = { sizes: ['tablet'], themes: ['dark'] }

const meta = {
  component: Toolbar,
  args: {
    listShown: true,
    sizes: filterMenuOf(BOARD, NO_FILTERS, 'sizes'),
    themes: filterMenuOf(BOARD, NO_FILTERS, 'themes'),
    zoom: 100,
    open: '/__melzin/frame?file=src%2FPoll.stories.ts&story=AsDesigned&theme=light',
    pictures: null,
    help: false,
  },
} satisfies Meta<typeof Toolbar>
export default meta
type Story = StoryObj<typeof meta>

/** A design selected, at actual size, with every size and theme shown. */
export const AsDesigned: Story = {}

/** A size and a theme hidden: their buttons say how many show, in the accent. */
export const Filtered: Story = {
  args: { sizes: filterMenuOf(BOARD, FILTERED, 'sizes'), themes: filterMenuOf(BOARD, FILTERED, 'themes') },
}

/** The sizes' menu open, above its button, with tablet hidden. */
export const SizesMenu: Story = {
  args: Filtered.args,
  play: async ({ canvas, userEvent }) => {
    // Its label hides on a phone, where the button goes by its title
    await userEvent.click(canvas.getByRole('button', { name: /^Sizes/ }))
    await canvas.findByRole('checkbox', { name: /^tablet/, checked: false })
  },
}

/** The themes' menu open with one theme shown, which stays shown: its checkbox can't be unchecked. */
export const LastThemeShown: Story = {
  args: Filtered.args,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /^Themes/ }))
    await canvas.findByRole('checkbox', { name: 'light', checked: true })
  },
}

/** A board with one size and one theme: nothing to filter, so no filter buttons. */
export const NothingToFilter: Story = {
  args: { sizes: null, themes: null },
}

/** Zoomed out, with nothing selected, so Open is dimmed, while pictures are made out of sight. */
export const MakingPictures: Story = {
  args: { zoom: 25, open: null, pictures: picturesNote({ done: 3, total: 8 }) },
}

/** The list put away: its button is no longer pressed. */
export const ListHidden: Story = {
  args: { listShown: false },
}

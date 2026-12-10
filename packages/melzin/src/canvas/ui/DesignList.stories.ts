// The list's states. What it shows is what the core makes of a board after what was done on the
// canvas (boards.ts), so the stories show what the canvas would. Each shows the list as the canvas's
// page holds it, as tall as the window (InPage.svelte).

import type { Meta, StoryObj } from 'melzin'
import { LOADING_LIST } from '../core/list.ts'
import { boardOf, CHORES, designOf, listAfter } from './boards.ts'
import DesignList from './DesignList.svelte'
import InPage from './InPage.svelte'

const MANY_CHORES = designOf(CHORES, 'src/Chores.stories.ts', 'Many Chores · desktop · dark').id
const SENDING = designOf(CHORES, 'src/AddChore.stories.ts', 'Sending · mobile · light').id

const meta = {
  component: DesignList,
  decorators: [() => InPage],
  args: { list: listAfter(CHORES, [{ type: 'select', id: MANY_CHORES, fit: false, now: 0 }]) },
} satisfies Meta<typeof DesignList>
export default meta
type Story = StoryObj<typeof meta>

/** Every section open, and a design selected far down: the list scrolls to it. */
export const AsDesigned: Story = {}

/** A search, in the field that has the focus: what it finds is listed, and counted against every design. */
export const Searching: Story = {
  args: { list: listAfter(CHORES, [{ type: 'search', text: 'sending dark', now: 0 }]) },
  play: ({ canvas }) => canvas.getByRole('searchbox', { name: 'Search the designs' }).focus(),
}

/** A search that finds nothing. */
export const NoMatch: Story = {
  args: { list: listAfter(CHORES, [{ type: 'search', text: 'zebra', now: 0 }]) },
}

/** A size and a theme hidden: their buttons say how many show, in the accent, and the count what's left on the canvas. */
export const Filtered: Story = {
  args: {
    list: listAfter(CHORES, [
      { type: 'filter', kind: 'sizes', name: 'mobile', shown: false, now: 0 },
      { type: 'filter', kind: 'themes', name: 'light', shown: false, now: 0 },
    ]),
  },
}

/** The sizes' menu open below its button, with mobile hidden; desktop, the last size shown, can't be unchecked. */
export const SizesMenu: Story = {
  args: Filtered.args,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /^Sizes/ }))
    await canvas.findByRole('checkbox', { name: /^mobile/, checked: false })
  },
}

/**
 * A section folded, with the design selected in it, so its title stands out, and a section hidden
 * from the canvas: faded, with its eye crossed out.
 */
export const FoldedAndHidden: Story = {
  args: {
    list: listAfter(CHORES, [
      { type: 'select', id: SENDING, fit: false, now: 0 },
      { type: 'fold', ids: ['stories:src/AddChore.stories.ts'], folded: true, now: 0 },
      { type: 'hide', ids: ['stories:src/ChoreRow.stories.ts'], hidden: true, now: 0 },
    ]),
  },
}

/** Every section hidden: nothing is on the canvas, and every section can only be shown again. */
export const EverySectionHidden: Story = {
  args: { list: listAfter(CHORES, [{ type: 'hide', ids: CHORES.sections.map((section) => section.id), hidden: true, now: 0 }]) },
}

const POLL = { 'src/Poll.stories.ts': ['As Designed', 'No Votes Yet', 'Close Race', 'After Voting'] }

/** A project of one story file: no sections to fold or hide, so no buttons for them. */
export const OneStoryFile: Story = {
  args: { list: listAfter(boardOf('poll', POLL)) },
}

/** A project at one size, in one theme: nothing to filter, so no filters. */
export const NothingToFilter: Story = {
  args: { list: listAfter(boardOf('poll', POLL, [{ name: 'desktop', width: 1280, height: 800 }], ['light'])) },
}

/** Long names wrap: the project's, a file's, and a design's. */
export const LongNames: Story = {
  args: {
    list: listAfter(
      boardOf('neighbourhood-chores-and-shared-errands-planner', {
        'src/components/settings/NotificationPreferences.stories.ts': ['Every Notification Turned Off But The Weekly Summary', 'As Designed'],
        'src/Chores.stories.ts': ['As Designed'],
      }),
    ),
  },
}

/** Before the designs come. */
export const Loading: Story = {
  args: { list: LOADING_LIST },
}

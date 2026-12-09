import type { Meta, StoryObj } from 'melzin'
import Chores from './Chores.svelte'

const meta = { component: Chores } satisfies Meta<typeof Chores>
export default meta
type Story = StoryObj<typeof meta>

/** The approved design's sample content. */
export const AsDesigned: Story = {
  args: {
    chores: [
      { id: 'plants', title: 'Water the plants', done: true, priority: 'normal' },
      { id: 'bins', title: 'Take the bins out', done: false, priority: 'high' },
      { id: 'laundry', title: 'Do the laundry', done: true, priority: 'normal' },
      { id: 'bathroom', title: 'Clean the bathroom', done: false, priority: 'normal' },
      { id: 'groceries', title: 'Buy groceries', done: false, priority: 'low' },
    ],
  },
}

// Which chores show is the view's own state, kept in a prop with a default, so a story can start with
// any of them.

export const OnlyOpen: Story = { args: { ...AsDesigned.args, show: 'open' } }

export const OnlyDone: Story = { args: { ...AsDesigned.args, show: 'done' } }

export const AllDone: Story = {
  args: { chores: AsDesigned.args.chores.map((chore) => ({ ...chore, done: true })) },
}

export const NothingLeft: Story = { args: { ...AllDone.args, show: 'open' } }

export const NothingDone: Story = {
  args: { chores: AsDesigned.args.chores.map((chore) => ({ ...chore, done: false })), show: 'done' },
}

/** A new week: no dots, and the list says where to start. */
export const NoChores: Story = { args: { chores: [] } }

/** The form, opened as the reader opens it. Its own states are in AddChore.stories.ts. */
export const Adding: Story = {
  args: { ...AsDesigned.args },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Add a chore' }))
    await canvas.findByLabelText('What needs doing?')
  },
}

/** A tick on its way to the host: a promise that never settles keeps the story here. */
export const Saving: Story = {
  args: { ...AsDesigned.args, ontoggle: () => new Promise(() => {}) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Take the bins out' }))
    await canvas.findByRole('button', { name: 'Take the bins out', busy: true })
  },
}

/** A tick the host couldn't save: the row stays as it was, and says so. */
export const NotSaved: Story = {
  args: { ...AsDesigned.args, ontoggle: () => Promise.reject(new Error('HTTP 500')) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Take the bins out' }))
    await canvas.findByText("That didn't save. Try again.")
  },
}

/** More dots than fit on a phone's line. */
export const ManyChores: Story = {
  args: {
    chores: [
      'Water the plants',
      'Take the bins out',
      'Do the laundry',
      'Clean the bathroom',
      'Buy groceries',
      'Change the sheets',
      'Mop the kitchen',
      'Empty the dishwasher',
      'Vacuum the stairs',
      'Dust the shelves',
      'Feed the neighbour’s cat',
      'Descale the kettle',
      'Sort the recycling',
      'Iron the shirts',
      'Wipe the windows',
      'Defrost the freezer',
      'Sweep the balcony',
      'Fix the squeaky door',
      'Wash the car',
      'Oil the chopping boards',
      'Clean the oven',
      'Mend the curtain',
      'Pay the window cleaner',
      'Clear the gutters',
    ].map((title, index) => ({ id: `chore-${index}`, title, done: index % 3 === 0, priority: index % 5 === 1 ? 'high' : index % 4 === 2 ? 'low' : 'normal' })),
  },
}

export const LongTitles: Story = {
  args: {
    chores: [
      { id: 'cupboard', title: 'Sort out the cupboard under the stairs, including the box of cables nobody remembers buying', done: true, priority: 'low' },
      { id: 'tap', title: 'Call the landlord about the dripping kitchen tap before it floods the neighbours again', done: false, priority: 'high' },
      { id: 'bins', title: 'Take the bins out', done: false, priority: 'normal' },
    ],
  },
}

/** A title with no place to break, like a pasted link, wraps anywhere instead of widening the row. */
export const UnbrokenTitle: Story = {
  args: {
    chores: [
      { id: 'filter', title: 'Order https://parts.example.com/vacuum-cleaners/filters/hepa-replacement-filter-2-pack?size=large', done: false, priority: 'normal' },
      { id: 'bins', title: 'Take the bins out', done: false, priority: 'high' },
    ],
  },
}

import type { Meta, StoryObj } from 'melzin'
import AddChore from './AddChore.svelte'

// Only at a phone's width: the page's column is never much wider.
const meta = { component: AddChore, sizes: ['mobile'] } satisfies Meta<typeof AddChore>
export default meta
type Story = StoryObj<typeof meta>

/** The approved design: the form as it opens. */
export const AsDesigned: Story = { args: { open: true } }

/** How it starts in the app. */
export const Closed: Story = {}

// What the reader typed and chose lives in the form's own controls, and so does what comes of it, so
// the stories get there as a reader does.

export const FilledIn: Story = {
  args: { open: true },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText('What needs doing?'), 'Call the landlord about the dripping kitchen tap')
    await userEvent.click(canvas.getByLabelText('Today'))
  },
}

export const MissingTitle: Story = {
  args: { open: true },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Add chore' }))
  },
}

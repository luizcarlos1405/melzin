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

// What the reader typed and picked lives in the form's own controls, and so does what comes of it, so
// these stories get there as a reader does. Each ends by finding what it's named after: `melzin check`
// fails the story if that never shows.

export const FilledIn: Story = {
  args: { open: true },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText('What needs doing?'), 'Call the landlord about the dripping kitchen tap')
    await userEvent.click(canvas.getByLabelText('Today'))
    await canvas.findByDisplayValue('Call the landlord about the dripping kitchen tap')
  },
}

export const NoTitle: Story = {
  args: { open: true },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Add chore' }))
    await canvas.findByText('Say what needs doing first.')
  },
}

/** While the host adds it: a promise that never settles keeps the story here. */
export const Sending: Story = {
  args: { open: true, onadd: () => new Promise(() => {}) },
  play: async (context) => {
    await FilledIn.play?.(context)
    await context.userEvent.click(context.canvas.getByRole('button', { name: 'Add chore' }))
    await context.canvas.findByRole('button', { name: 'Adding…' })
  },
}

/** The host couldn't add it. What was typed is still there, to try again. */
export const NotAdded: Story = {
  args: { open: true, onadd: () => Promise.reject(new Error('HTTP 500')) },
  play: async (context) => {
    await FilledIn.play?.(context)
    await context.userEvent.click(context.canvas.getByRole('button', { name: 'Add chore' }))
    await context.canvas.findByText("That didn't get added. Try again.")
  },
}

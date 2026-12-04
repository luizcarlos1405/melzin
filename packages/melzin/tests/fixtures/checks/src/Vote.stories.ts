import type { Meta, StoryObj } from 'melzin'
import Vote from './Vote.svelte'

const meta = { component: Vote } satisfies Meta<typeof Vote>
export default meta
type Story = StoryObj<typeof meta>

/** Its play passes. */
export const Voted: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Vote' }))
  },
}

/** Its play looks for a button that isn't there. */
export const FailingPlay: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Unvote' }))
  },
}

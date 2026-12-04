import type { Meta, StoryObj } from 'melzin'
import Poll from './Poll.svelte'

// A page: it fills each size's height
const meta = {
  component: Poll,
  parameters: { layout: 'fullscreen' },
  args: {
    question: 'What should we eat at the next team meetup?',
    options: [
      { id: 'pizza', label: 'Pizza', votes: 3 },
      { id: 'tacos', label: 'Tacos', votes: 1 },
    ],
  },
} satisfies Meta<typeof Poll>

export default meta
type Story = StoryObj<typeof meta>

export const AsDesigned: Story = {}

export const Empty: Story = { args: { options: [] } }

export const LongQuestion: Story = {
  name: 'Very long question',
  args: { ...AsDesigned.args, question: 'What should we eat, keeping in mind that half the team is vegetarian?' },
}

export const AfterVoting: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Vote for Tacos' }))
  },
}

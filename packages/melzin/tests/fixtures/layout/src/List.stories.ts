import type { Meta, StoryObj } from 'melzin'
import List from './List.svelte'

const meta = {
  component: List,
  args: {
    options: [
      { initial: 'P', label: 'Pizza' },
      { initial: 'T', label: 'Tacos' },
      { initial: 'S', label: 'Sushi' },
    ],
  },
} satisfies Meta<typeof List>
export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

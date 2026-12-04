import type { Meta, StoryObj } from 'melzin'
import Noisy from './Noisy.svelte'

const meta = { component: Noisy, args: { label: 'Pizza' } } satisfies Meta<typeof Noisy>
export default meta
type Story = StoryObj<typeof meta>

// It renders, but calls console.error in dark.
export const Default: Story = {}

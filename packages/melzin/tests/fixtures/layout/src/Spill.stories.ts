import type { Meta, StoryObj } from 'melzin'
import Spill from './Spill.svelte'

const meta = { component: Spill } satisfies Meta<typeof Spill>
export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

import type { Meta, StoryObj } from 'melzin'
import Clock from './Clock.svelte'

const meta = { component: Clock } satisfies Meta<typeof Clock>
export default meta
type Story = StoryObj<typeof meta>

export const Frozen: Story = {}
export const Other: Story = {}
export const Moved: Story = { parameters: { melzin: { now: '2030-05-01T08:00:00Z' } } }

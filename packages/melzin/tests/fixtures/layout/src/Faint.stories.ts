import type { Meta, StoryObj } from 'melzin'
import Faint from './Faint.svelte'

const meta = { component: Faint } satisfies Meta<typeof Faint>
export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

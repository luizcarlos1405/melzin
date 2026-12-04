import type { Meta, StoryObj } from 'melzin'
import Beyond from './Beyond.svelte'

const meta = { component: Beyond } satisfies Meta<typeof Beyond>
export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

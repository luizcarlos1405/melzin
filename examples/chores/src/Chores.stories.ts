import type { Meta, StoryObj } from 'melzin'
import Chores from './Chores.svelte'

const meta = { component: Chores } satisfies Meta<typeof Chores>
export default meta
type Story = StoryObj<typeof meta>

/** The design as drawn, with its sample content in the markup. */
export const AsDesigned: Story = {}

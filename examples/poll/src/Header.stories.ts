import type { Meta, StoryObj } from 'melzin'
import Header from './Header.svelte'

// A static view: it takes no props and ships as it is.
const meta = { component: Header } satisfies Meta<typeof Header>
export default meta
type Story = StoryObj<typeof meta>

export const AsDesigned: Story = {}

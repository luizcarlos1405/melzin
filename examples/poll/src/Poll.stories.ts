import type { Meta, StoryObj } from 'melzin'
import Poll from './Poll.svelte'

const meta = { component: Poll } satisfies Meta<typeof Poll>
export default meta
type Story = StoryObj<typeof meta>

/** The design as drawn, with its sample content in the markup. */
export const AsDesigned: Story = {}

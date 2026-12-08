import type { Meta, StoryObj } from 'melzin'
import AddChore from './AddChore.svelte'

const meta = { component: AddChore } satisfies Meta<typeof AddChore>
export default meta
type Story = StoryObj<typeof meta>

/** The design as drawn: the form as it opens. */
export const AsDesigned: Story = {}

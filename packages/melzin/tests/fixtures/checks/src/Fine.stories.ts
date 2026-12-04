import type { Meta, StoryObj } from 'melzin'
import Fine from './Fine.svelte'

// Nothing wrong: check says nothing about it.
const meta = { component: Fine, args: { title: 'All is well' } } satisfies Meta<typeof Fine>
export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

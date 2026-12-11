import type { Meta, StoryObj } from 'melzin'
import Meant from './Meant.svelte'

// Content that goes past its box on purpose: the page checks find nothing wrong in any of these.
const meta = { component: Meant } satisfies Meta<typeof Meant>
export default meta
type Story = StoryObj<typeof meta>

export const Badge: Story = { args: { pattern: 'badge' } }
export const Dropdown: Story = { args: { pattern: 'dropdown' } }
export const Tooltip: Story = { args: { pattern: 'tooltip' } }
export const Carousel: Story = { args: { pattern: 'carousel' } }
export const Chips: Story = { args: { pattern: 'chips' } }
export const Tucked: Story = { args: { pattern: 'tucked' } }

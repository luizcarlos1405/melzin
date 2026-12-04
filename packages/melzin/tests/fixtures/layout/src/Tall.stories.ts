import type { Meta, StoryObj } from 'melzin'
import Tall from './Tall.svelte'

const meta = { component: Tall, parameters: { layout: 'fullscreen' } } satisfies Meta<typeof Tall>
export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

import type { Meta, StoryObj } from 'melzin'
import Picture from './Picture.svelte'

const meta = { component: Picture, args: { src: '/missing.png', alt: 'A picture that isn\'t there' } } satisfies Meta<typeof Picture>
export default meta
type Story = StoryObj<typeof meta>

// The server has no /missing.png.
export const MissingImage: Story = {}

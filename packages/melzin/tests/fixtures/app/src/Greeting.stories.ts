import type { Meta, StoryObj } from 'melzin'
import Greeting from './Greeting.svelte'

const meta = { component: Greeting, args: { name: 'Ana' } } satisfies Meta<typeof Greeting>
export default meta
type Story = StoryObj<typeof meta>

export const FromPreview: Story = {}
/** Only in the light theme: in the dark rows, its place stays empty. */
export const FromParameters: Story = { parameters: { greeting: 'Olá' }, themes: ['light'] }

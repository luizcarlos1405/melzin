import type { Meta, StoryObj } from 'melzin'
import Vote from './Vote.svelte'

const meta = { component: Vote, args: { votes: 3 } } satisfies Meta<typeof Vote>
export default meta

export const Default: StoryObj<typeof meta> = {}

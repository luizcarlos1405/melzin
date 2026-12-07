import type { Meta, StoryObj } from 'melzin'
import Fine from './Fine.svelte'

const meta = { component: Fine, args: { votes: 3 } } satisfies Meta<typeof Fine>
export default meta

export const Default: StoryObj<typeof meta> = {}

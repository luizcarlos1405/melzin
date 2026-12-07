import type { Meta, StoryObj } from 'melzin'
import Back from './Back.svelte'

const meta = { component: Back, args: { label: 'Back' } } satisfies Meta<typeof Back>
export default meta

export const Default: StoryObj<typeof meta> = {}

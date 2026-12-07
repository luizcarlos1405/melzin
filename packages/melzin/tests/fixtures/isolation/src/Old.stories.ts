import type { Meta, StoryObj } from 'melzin'
import Old from './Old.svelte'

const meta = { component: Old, args: { count: 3 } } satisfies Meta<typeof Old>
export default meta

export const Default: StoryObj<typeof meta> = {}

import type { Meta, StoryObj } from 'melzin'
import Menu from './Menu.svelte'

const meta = { component: Menu, args: { label: 'Menu' } } satisfies Meta<typeof Menu>
export default meta

export const Default: StoryObj<typeof meta> = {}

// The toolbar's states. Its note on the pictures is what the core makes of how far they've got
// (core/toolbar.ts), so the stories show what the canvas would.

import type { Meta, StoryObj } from 'melzin'
import { picturesNote } from '../core/toolbar.ts'
import Toolbar from './Toolbar.svelte'

const meta = {
  component: Toolbar,
  args: {
    listShown: true,
    zoom: 100,
    pictures: null,
    help: false,
  },
} satisfies Meta<typeof Toolbar>
export default meta
type Story = StoryObj<typeof meta>

/** At actual size, with the list shown. */
export const AsDesigned: Story = {}

/** Zoomed out, while pictures are made out of sight. */
export const MakingPictures: Story = {
  args: { zoom: 25, pictures: picturesNote({ done: 3, total: 8 }) },
}

/** The list put away: its button is no longer pressed. */
export const ListHidden: Story = {
  args: { listShown: false },
}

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
    panelShown: false,
  },
} satisfies Meta<typeof Toolbar>
export default meta
type Story = StoryObj<typeof meta>

/** At actual size, with the list shown. */
export const AsDesigned: Story = {}

/** The zoom clicked, to type another: it's selected as it's clicked, and typed over. */
export const TypingAZoom: Story = {
  args: { zoom: 37 },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('textbox', { name: 'Zoom' }))
    await userEvent.keyboard('150')
    await canvas.findByDisplayValue('150')
  },
}

/** Zoomed out, while pictures are made out of sight. */
export const MakingPictures: Story = {
  args: { zoom: 25, pictures: picturesNote({ done: 3, total: 8 }) },
}

/** The list put away: its button is no longer pressed. */
export const ListHidden: Story = {
  args: { listShown: false },
}

/** The panel shown, at the canvas's right: its button is pressed. */
export const PanelShown: Story = {
  args: { panelShown: true },
}

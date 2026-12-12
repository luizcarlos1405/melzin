import type { Meta, StoryObj } from 'melzin'
import Open from './Open.svelte'

// Stories that open something in play, as an author writes them: no wrapper and no fullscreen. Each
// clicks what opens it, as a person would.
const meta = { component: Open } satisfies Meta<typeof Open>
export default meta
type Story = StoryObj<typeof meta>

export const Picker: Story = {
  args: { pattern: 'picker' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Color' }))
  },
}

export const BarePicker: Story = {
  args: { pattern: 'bare-picker' },
  play: Picker.play,
}

export const PopoverList: Story = {
  args: { pattern: 'popover-list' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Country' }))
  },
}

export const FloatingList: Story = {
  args: { pattern: 'floating-list' },
  play: PopoverList.play,
}

export const Dialog: Story = {
  args: { pattern: 'dialog' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Delete poll' }))
  },
}

export const Sheet: Story = {
  args: { pattern: 'sheet' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Share' }))
  },
}

export const CutMenu: Story = {
  args: { pattern: 'cut-menu' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Sort by' }))
  },
}

export const SpillingMenu: Story = {
  args: { pattern: 'spilling-menu' },
  play: CutMenu.play,
}

export const ScriptedList: Story = {
  args: { pattern: 'scripted-list' },
  play: PopoverList.play,
}

export const FixedMenu: Story = {
  args: { pattern: 'fixed-menu' },
  play: CutMenu.play,
}

export const FixedDialog: Story = {
  args: { pattern: 'fixed-dialog' },
  play: Dialog.play,
}

export const SideSheet: Story = {
  args: { pattern: 'side-sheet' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Filters' }))
  },
}

export const WindowHeader: Story = {
  args: { pattern: 'window-header' },
}

export const MountHeight: Story = {
  args: { pattern: 'mount-height' },
}

export const LowPicker: Story = {
  args: { pattern: 'low-picker' },
  play: Picker.play,
}

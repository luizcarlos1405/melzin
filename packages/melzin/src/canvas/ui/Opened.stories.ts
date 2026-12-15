// A design opened on its own: its page at its size, beside the panel. The page is the shell's, which
// puts it in the screen the view leaves for it, so the stories show its place, empty. What the panel
// shows is what the core makes of what the design's frame said (boards.ts, core/panel.ts), so the
// stories show what the page would.

import type { Meta, StoryObj } from 'melzin'
import { NO_PANEL, panelShownAtStart } from '../core/panel.ts'
import type { Design } from '../core/types.ts'
import { at, designOf, panelAfter, POLL, POLL_ARGS, pollVote } from './boards.ts'
import Opened from './Opened.svelte'

const MOBILE = designOf(POLL, 'src/Poll.stories.ts', 'As Designed · mobile · light')
const DESKTOP = designOf(POLL, 'src/Poll.stories.ts', 'As Designed · desktop · light')

/** The page's props for a design of the poll's, its frame having said its args and two votes. */
function opened(design: Design) {
  return {
    design: { name: design.name, width: design.width, height: design.height! }, // the poll's designs all have one
    canvas: `/#${design.id}`,
    page: design.url,
    panel: panelAfter(POLL, [
      { type: 'select', id: design.id, fit: false, now: 0 },
      { type: 'args', id: design.id, args: POLL_ARGS, now: 0 },
      { type: 'frame-events', id: design.id, events: [pollVote(1, '14:03:09', 'pizza'), pollVote(2, '14:03:12', 'sushi')], fresh: true, time: at('14:03:00'), now: 0 },
    ]),
  }
}

const meta = {
  component: Opened,
  // As the page opens at each size: on a phone, without the panel
  decorators: [(story, { args }) => story({ args: { ...args, panelShown: args.panelShown && panelShownAtStart(null, innerWidth) } })],
  args: { ...opened(MOBILE), notice: null, panelShown: true },
} satisfies Meta<typeof Opened>
export default meta
type Story = StoryObj<typeof meta>

/** The poll at its mobile size, beside the panel: its args, and the votes cast in it. */
export const AsDesigned: Story = {}

/** At its desktop size, which the window has no room for: scaled down to fit, as the size under it says. */
export const ScaledDown: Story = {
  args: opened(DESKTOP),
}

/** The panel hidden: the design has the window. */
export const PanelHidden: Story = {
  args: { panelShown: false },
}

/** An address that names no design on the board, as after its story was renamed: the way back is the canvas. */
export const NoSuchDesign: Story = {
  args: {
    design: null,
    canvas: '/',
    page: null,
    notice: 'The canvas has no design “src-poll--as-designd:mobile:light”. Its story may have been renamed or removed.',
    panel: NO_PANEL,
  },
}

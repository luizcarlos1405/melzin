// A design opened on its own: its page at its size, beside the panel. The page is the shell's, which
// puts it in the screen the view leaves for it, so the stories show its place, empty. What the page
// and its panel show is what the core makes of a board and of what the design's frame said
// (boards.ts, core/opened.ts), so the stories show what the page would.

import type { Meta, StoryObj } from 'melzin'
import { openedState, openedUpdate, openedView, type OpenedEvent } from '../core/opened.ts'
import { panelShownAtStart } from '../core/panel.ts'
import { at, designOf, POLL, POLL_ARGS, POLL_OFFERS, pollVote } from './boards.ts'
import Opened from './Opened.svelte'

const MOBILE = designOf(POLL, 'src/Poll.stories.ts', 'As Designed · mobile · light')
const DESKTOP = designOf(POLL, 'src/Poll.stories.ts', 'As Designed · desktop · light')

/** The page's props on the design a hash names on the poll's board, after what its frame said: its args and two votes. */
function opened(name: string, events: OpenedEvent[] = []) {
  let state = openedState(POLL, name, new Map())
  for (const event of events) state = openedUpdate(state, event)
  const { title, ...view } = openedView(state, (time) => new Date(time).toISOString().slice(11, 19))
  return view
}

const VOTED: OpenedEvent[] = [
  { type: 'args', args: POLL_ARGS },
  { type: 'offers', offers: POLL_OFFERS },
  { type: 'frame-events', events: [pollVote(1, '14:03:09', 'pizza'), pollVote(2, '14:03:12', 'sushi')], fresh: true, time: at('14:03:00') },
]

const meta = {
  component: Opened,
  // As the page opens at each size: on a phone, without the panel
  decorators: [(story, { args }) => story({ args: { ...args, panelShown: args.panelShown && panelShownAtStart(null, innerWidth) } })],
  args: { ...opened(MOBILE.id, VOTED), panelShown: true },
} satisfies Meta<typeof Opened>
export default meta
type Story = StoryObj<typeof meta>

/** The poll at its mobile size, beside the panel: its args, and the votes cast in it. */
export const AsDesigned: Story = {}

/** At its desktop size, which the window has no room for: scaled down to fit, as the size under it says. */
export const ScaledDown: Story = {
  args: opened(DESKTOP.id, VOTED),
}

/** The panel hidden: the design has the window. */
export const PanelHidden: Story = {
  args: { panelShown: false },
}

/** An address that names no design on the board, as after its story was renamed: the way back is the canvas. */
export const NoSuchDesign: Story = {
  args: opened('src-poll--as-designd:mobile:light'),
}

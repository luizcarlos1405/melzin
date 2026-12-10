// The list's states. What it shows is what the core makes of a board after what was done on the
// canvas (core/list.ts), so the stories show what the canvas would. Each shows the list as the
// canvas's page holds it, as tall as the window (InPage.svelte).

import type { Meta, StoryObj } from 'melzin'
import { LOADING_LIST, listOf, type List } from '../core/list.ts'
import { initialState, update, type CanvasEvent } from '../core/state.ts'
import type { Board, Design, NamedSize, Section } from '../core/types.ts'
import DesignList from './DesignList.svelte'
import InPage from './InPage.svelte'

const SIZES: NamedSize[] = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
]
const THEMES = ['light', 'dark']

/**
 * A project's story files, as Melzin makes designs of them: a section for each file, and each story
 * at each size, in a light and a dark theme, in rows by size and theme.
 */
function boardOf(title: string, files: Record<string, string[]>): Board {
  const sections: Section[] = []
  const designs: Design[] = []
  const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  for (const [file, stories] of Object.entries(files)) {
    const section = `stories:${file}`
    const name = file.replace(/\.stories\.ts$/, '')
    const rows = SIZES.flatMap((size) => THEMES.map((theme) => ({ id: `${size.name}:${theme}`, name: `${size.name} · ${theme}` })))
    sections.push({ id: section, name, description: file, rows })
    for (const story of stories) {
      const id = `${slug(name)}--${slug(story)}`
      for (const size of SIZES) {
        for (const theme of THEMES) {
          designs.push({
            id: `${id}:${size.name}:${theme}`,
            url: `/__melzin/frame?file=${encodeURIComponent(file)}&story=${story.replaceAll(' ', '')}&theme=${theme}`,
            name: `${story} · ${size.name} · ${theme}`,
            section,
            width: size.width,
            height: size.height,
            row: `${size.name}:${theme}`,
            column: id,
            size: size.name,
            theme,
          })
        }
      }
    }
  }
  return { title, sections, designs, sizes: SIZES, themes: THEMES }
}

/** The id of a board's design, by its file and its name. */
function designOf(board: Board, file: string, name: string): string {
  const design = board.designs.find((each) => each.section === `stories:${file}` && each.name === name)
  if (design === undefined) throw new Error(`${file} has no design named ${name}`)
  return design.id
}

/** What the list shows of a board on a desktop's screen, after what was done on the canvas. */
function listAfter(board: Board, events: CanvasEvent[] = []): List {
  let state = update(initialState({ width: 1280, height: 800 }), { type: 'board', board, now: 0 })
  for (const event of events) state = update(state, event)
  return listOf(state)
}

/** A small app's three story files. */
const CHORES = boardOf('chores', {
  'src/AddChore.stories.ts': ['As Designed', 'Closed', 'Filled In', 'Sending', 'Not Added'],
  'src/ChoreRow.stories.ts': ['As Designed', 'Done', 'High Priority'],
  'src/Chores.stories.ts': ['As Designed', 'All Done', 'No Chores', 'Many Chores', 'Long Titles'],
})

const MANY_CHORES = designOf(CHORES, 'src/Chores.stories.ts', 'Many Chores · desktop · dark')
const SENDING = designOf(CHORES, 'src/AddChore.stories.ts', 'Sending · mobile · light')

const meta = {
  component: DesignList,
  decorators: [() => InPage],
  args: { list: listAfter(CHORES, [{ type: 'select', id: MANY_CHORES, fit: false, now: 0 }]) },
} satisfies Meta<typeof DesignList>
export default meta
type Story = StoryObj<typeof meta>

/** Every section open, and a design selected far down: the list scrolls to it. */
export const AsDesigned: Story = {}

/** A search, in the field that has the focus: what it finds is listed, and counted against every design. */
export const Searching: Story = {
  args: { list: listAfter(CHORES, [{ type: 'search', text: 'sending dark', now: 0 }]) },
  play: ({ canvas }) => canvas.getByRole('searchbox', { name: 'Search the designs' }).focus(),
}

/** A search that finds nothing. */
export const NoMatch: Story = {
  args: { list: listAfter(CHORES, [{ type: 'search', text: 'zebra', now: 0 }]) },
}

/**
 * A section folded, with the design selected in it, so its title stands out, and a section hidden
 * from the canvas: faded, with its eye crossed out.
 */
export const FoldedAndHidden: Story = {
  args: {
    list: listAfter(CHORES, [
      { type: 'select', id: SENDING, fit: false, now: 0 },
      { type: 'fold', ids: ['stories:src/AddChore.stories.ts'], folded: true, now: 0 },
      { type: 'hide', ids: ['stories:src/ChoreRow.stories.ts'], hidden: true, now: 0 },
    ]),
  },
}

/** Every section hidden: nothing is on the canvas, and every section can only be shown again. */
export const EverySectionHidden: Story = {
  args: { list: listAfter(CHORES, [{ type: 'hide', ids: CHORES.sections.map((section) => section.id), hidden: true, now: 0 }]) },
}

/** A project of one story file: no sections to fold or hide, so no buttons for them. */
export const OneStoryFile: Story = {
  args: { list: listAfter(boardOf('poll', { 'src/Poll.stories.ts': ['As Designed', 'No Votes Yet', 'Close Race', 'After Voting'] })) },
}

/** Long names wrap: the project's, a file's, and a design's. */
export const LongNames: Story = {
  args: {
    list: listAfter(
      boardOf('neighbourhood-chores-and-shared-errands-planner', {
        'src/components/settings/NotificationPreferences.stories.ts': ['Every Notification Turned Off But The Weekly Summary', 'As Designed'],
        'src/Chores.stories.ts': ['As Designed'],
      }),
    ),
  },
}

/** Before the designs come. */
export const Loading: Story = {
  args: { list: LOADING_LIST },
}

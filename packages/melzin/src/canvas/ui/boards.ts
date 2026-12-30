// Boards for the stories of the canvas's views: a project's story files as Melzin makes designs of
// them, and the list and the panel the core makes of a board after what was done on the canvas, so
// the stories show what the canvas would.

import type { Json } from '../core/json.ts'
import { listOf, type List } from '../core/list.ts'
import type { FrameEvent, Offers, PanelView, StoryArg } from '../core/panel.ts'
import type { ArgFields } from '../core/shapes.ts'
import { initialState, panelOf, update, type CanvasEvent } from '../core/state.ts'
import type { Board, Design, NamedSize, Section } from '../core/types.ts'

const SIZES: NamedSize[] = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
]
const THEMES = ['light', 'dark']

/**
 * A project's story files, as Melzin makes designs of them: a section for each file, and each story
 * at each size, in each theme (a mobile and a desktop size, a light and a dark theme, unless it says
 * others), in rows by size and theme.
 */
export function boardOf(title: string, files: Record<string, string[]>, sizes: NamedSize[] = SIZES, themes: string[] = THEMES): Board {
  const sections: Section[] = []
  const designs: Design[] = []
  const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  for (const [file, stories] of Object.entries(files)) {
    const section = `stories:${file}`
    const name = file.replace(/\.stories\.ts$/, '')
    const rows = sizes.flatMap((size) => themes.map((theme) => ({ id: `${size.name}:${theme}`, name: `${size.name} · ${theme}` })))
    sections.push({ id: section, name, description: file, rows })
    for (const story of stories) {
      const id = `${slug(name)}--${slug(story)}`
      for (const size of sizes) {
        for (const theme of themes) {
          designs.push({
            id: `${id}:${size.name}:${theme}`,
            url: `/__melzin/frame?file=${encodeURIComponent(file)}&story=${story.replaceAll(' ', '')}&theme=${theme}`,
            name: `${story} · ${size.name} · ${theme}`,
            ref: `${file}:${story.replaceAll(' ', '')}`,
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
  return { title, sections, designs, sizes, themes }
}

/** A board's design, by its file and its name. */
export function designOf(board: Board, file: string, name: string): Design {
  const design = board.designs.find((each) => each.section === `stories:${file}` && each.name === name)
  if (design === undefined) throw new Error(`${file} has no design named ${name}`)
  return design
}

/** What the list shows of a board on a desktop's screen, after what was done on the canvas. */
export function listAfter(board: Board, events: CanvasEvent[] = []): List {
  return listOf(stateAfter(board, events))
}

/**
 * What the panel shows of a board's design selected on a desktop's screen, after what was done on the
 * canvas and what its frame said: its times as a clock in UTC says them, as in any time zone.
 */
export function panelAfter(board: Board, events: CanvasEvent[] = []): PanelView {
  return panelOf(stateAfter(board, events), (time) => new Date(time).toISOString().slice(11, 19))
}

function stateAfter(board: Board, events: CanvasEvent[]) {
  let state = update(initialState({ width: 1280, height: 800 }), { type: 'board', board, now: 0 })
  for (const event of events) state = update(state, event)
  return state
}

/** A poll's story file. */
export const POLL = boardOf('poll', { 'src/Poll.stories.ts': ['As Designed', 'Empty'] })

/** A time of the day the stories show, in ms since 1970. */
export const at = (clock: string) => Date.parse(`2026-12-15T${clock}Z`)

/** Args as a story's frame says them: as JSON, but for its callbacks. */
export function argsSaying(args: Record<string, Json>, callbacks: string[] = []): StoryArg[] {
  const values = Object.entries(args).map(([name, value]) => ({ name, json: JSON.stringify(value, null, 2) }))
  return [...values, ...callbacks.map((name) => ({ name, fixed: 'a function' }))]
}

const QUESTION = 'What should we eat at the next team meetup?'
const OPTIONS = [
  { id: 'pizza', label: 'Pizza', emoji: '🍕', votes: '12', percent: '48%' },
  { id: 'tacos', label: 'Tacos', emoji: '🌮', votes: '9', percent: '36%' },
  { id: 'sushi', label: 'Sushi', emoji: '🍣', votes: '4', percent: '16%' },
]

/** The poll's args, as its frame says them. */
export const POLL_ARGS = argsSaying({ question: QUESTION, options: OPTIONS, totalLabel: '1,284,031 votes' }, ['onvote'])

const text = { shape: { is: 'text' } } as const
const POLL_TAKES: ArgFields = {
  question: text,
  options: { shape: { is: 'list', of: { is: 'object', has: { id: text, label: text, emoji: text, votes: text, percent: text } } } },
  totalLabel: text,
  votedId: { ...text, optional: true },
  onvote: { shape: { is: 'unknown' }, optional: true },
}

/** What the poll's frame offers the panel: what its view takes, and what to try it with. */
export const POLL_OFFERS: Offers = {
  takes: POLL_TAKES,
  keys: [{ list: 'options', by: ['id'] }],
  tries: [
    {
      label: 'Long texts',
      edits: {
        question: `${QUESTION} ${QUESTION} What should we eat at the next team me`,
        options: OPTIONS.map((option) => ({ ...option, label: `${option.label} ${option.label} ${option.label}`.slice(0, 15) })),
        totalLabel: '1,284,031 votes 1,284,031 votes 1,284,031 vot',
      },
    },
    { label: 'Long words', edits: { question: `${QUESTION.slice(0, 11)}meetupmeetupmeetup?` } },
    { label: 'No items', edits: { options: [] } },
    { label: 'One item', edits: { options: OPTIONS.slice(0, 1) } },
    { label: 'Many items', edits: { options: Array.from({ length: 12 }, (_, index) => ({ ...OPTIONS[index % 3]!, id: `${OPTIONS[index % 3]!.id}${index}`, label: `${OPTIONS[index % 3]!.label} ${index + 1}` })) } },
  ],
}

/** A vote in the poll's frame: its `seq`th event, at a time of the day, by its play or by the person. */
export function pollVote(seq: number, clock: string, optionId: string, play = false): FrameEvent {
  return { type: 'call', seq, time: at(clock), play, prop: 'onvote', shown: `{ optionId: "${optionId}" }` }
}

/** A small app's three story files. */
export const CHORES = boardOf('chores', {
  'src/AddChore.stories.ts': ['As Designed', 'Closed', 'Filled In', 'Sending', 'Not Added'],
  'src/ChoreRow.stories.ts': ['As Designed', 'Done', 'High Priority'],
  'src/Chores.stories.ts': ['As Designed', 'All Done', 'No Chores', 'Many Chores', 'Long Titles'],
})

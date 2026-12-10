// Boards for the stories of the canvas's views: a project's story files as Melzin makes designs of
// them, and the list the core makes of a board after what was done on the canvas, so the stories show
// what the canvas would.

import { listOf, type List } from '../core/list.ts'
import { initialState, update, type CanvasEvent } from '../core/state.ts'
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
  let state = update(initialState({ width: 1280, height: 800 }), { type: 'board', board, now: 0 })
  for (const event of events) state = update(state, event)
  return listOf(state)
}

/** A small app's three story files. */
export const CHORES = boardOf('chores', {
  'src/AddChore.stories.ts': ['As Designed', 'Closed', 'Filled In', 'Sending', 'Not Added'],
  'src/ChoreRow.stories.ts': ['As Designed', 'Done', 'High Priority'],
  'src/Chores.stories.ts': ['As Designed', 'All Done', 'No Chores', 'Many Chores', 'Long Titles'],
})

// Stories as designs on the canvas: a section per story file, and in it a design for each story at
// each of its sizes, in each of its themes, whose page is its frame in that theme. A view with no
// stories file has a section of its own too, with its AsDesigned (view-index.ts).
//
// A section has a row for each size and theme, grouped by size, so a story's frame in one theme sits
// right above the same frame in the next. Its stories go left to right in every row, each in a column
// of its own, so a story that skips a size or a theme leaves its place empty and the columns line up.
// The alternatives to its view, in explore/, show in the same section (directions.ts): each has a story in
// the column right after the current version's, or after the direction's before it.
//
// A story with parameters.layout 'fullscreen' fills each size's height; any other is as tall as it
// renders at that width. A plain HTML page starts as tall as its size and grows with what it shows:
// the preview file's settings are a component's, and a page loads its own styles.

import type { Design, Row, Section } from '../canvas/core/types.ts'
import type { NamedSize } from '../config.ts'
import { sectionsOf, type Components, type Version, type VersionedSection } from '../directions.ts'
import { frameUrl, pageUrl } from '../html.ts'
import type { StoryEntry, StoryFile } from '../stories.ts'
import { SCHEMES } from '../themes.ts'
import { unique } from './html.ts'

/** A story's frame starts this short, and grows to what it renders. */
const START_HEIGHT = 100

export interface StorySettings {
  /** The sizes, in order. */
  sizes: readonly NamedSize[]
  /** The themes, in order. None: each story shows once at each size, in its own look. */
  themes: readonly string[]
  /** The preview file's parameters.layout. */
  layout?: string | undefined
  /** The component each story file shows, for its alternatives to go beside it. */
  components?: Components
}

export interface StoryDesigns {
  sections: Section[]
  designs: Design[]
  /** The sizes and themes the designs are at and in, in order, for the canvas's filters. */
  sizes: NamedSize[]
  themes: string[]
  /** Sizes and themes that story files name and there aren't, by file. */
  problems: { file: string; message: string }[]
}

/** The stories of the files, in order. Their ids don't take the ones in `taken`, which gets theirs. */
export function storyDesigns(files: readonly StoryFile[], settings: StorySettings, taken: Set<string> = new Set()): StoryDesigns {
  const sections: Section[] = []
  const designs: Design[] = []
  const problems: StoryDesigns['problems'] = []
  const sizeNames = settings.sizes.map((size) => size.name)
  const themed = settings.themes.length > 0
  // Sizes and themes go in a design's name only when stories show in more than one
  const named = { size: settings.sizes.length > 1, theme: settings.themes.length > 1 }

  for (const each of sectionsOf(files, settings.components ?? new Map())) {
    if (each.versions.every(({ file }) => file.stories.length === 0)) continue
    const section = `stories:${each.file}`
    const placed: Design[] = []
    const told = new Set<string>()
    for (const { story, file, direction } of columnsOf(each)) {
      const tell = (message: string) => {
        // One in another file's stories leaves that file to tell it
        if (file.borrows === undefined && !told.has(`${file.file}: ${message}`)) problems.push({ file: file.file, message })
        told.add(`${file.file}: ${message}`)
      }
      const sizes = narrowed(story.sizes, sizeNames, (name) => tell(`there's no size "${name}": the sizes are ${sizeNames.join(', ')}`))
      const themes = narrowed(story.themes, settings.themes, (name) =>
        tell(`there's no theme "${name}": ${themed ? `the themes are ${settings.themes.join(', ')}` : "stories have none, as the preview's CSS has none and the config names none"}`),
      )
      const page = file.view === 'page'
      const fullscreen = !page && (story.layout ?? settings.layout) === 'fullscreen'
      for (const size of settings.sizes.filter((each) => sizes.includes(each.name))) {
        for (const theme of themed ? settings.themes.filter((each) => themes.includes(each)) : [undefined]) {
          const design: Design = {
            id: unique([story.id, size.name, ...(theme === undefined ? [] : [theme])].join(':'), taken),
            url: page ? pageUrl(story.file, story.story, theme) : frameUrl(story.file, story.story, theme),
            name: [story.name, ...(direction === undefined ? [] : [direction]), ...(named.size ? [size.name] : []), ...(named.theme && theme !== undefined ? [theme] : [])].join(' · '),
            ref: `${story.file}:${story.story}`,
            section,
            width: size.width,
            row: rowOf(size.name, theme),
            column: story.id,
            size: size.name,
          }
          // Vite's hot reload renders a story again when its modules are saved (client/frame.ts). A page
          // is loaded again, as it's served as written
          if (!page) design.updatesItself = true
          if (fullscreen) design.height = size.height
          else design.startHeight = page ? size.height : START_HEIGHT
          // A story renders and plays in a window as tall as its size, so a popover it opens has a
          // screen's room, then its frame fits it (canvas/core/fit.ts)
          if (!fullscreen && !page) design.buildHeight = size.height
          if (theme !== undefined) {
            design.theme = theme
            if (SCHEMES.includes(theme)) design.scheme = theme as 'light' | 'dark'
          }
          placed.push(design)
        }
      }
    }
    // The rows its designs are in, grouped by size, in the order of the sizes and themes
    const used = new Set(placed.map((design) => design.row))
    const rows: Row[] = []
    for (const size of settings.sizes) {
      for (const theme of themed ? settings.themes : [undefined]) {
        const id = rowOf(size.name, theme)
        if (used.has(id)) rows.push({ id, name: theme === undefined ? size.name : `${size.name} · ${theme}` })
      }
    }
    sections.push({ id: section, name: each.title, description: each.where, rows })
    designs.push(...placed)
  }
  const sizes = new Set(designs.map((design) => design.size))
  const themes = new Set(designs.map((design) => design.theme))
  return {
    sections,
    designs,
    sizes: settings.sizes.filter((size) => sizes.has(size.name)).map(({ name, width, height }) => ({ name, width, height })),
    themes: settings.themes.filter((theme) => themes.has(theme)),
    problems,
  }
}

/**
 * A section's stories, in the order of its columns: each of the current version's with the same one of every
 * direction after it, then the stories that only directions have, side by side too.
 */
function columnsOf({ versions }: VersionedSection): (Version & { story: StoryEntry })[] {
  const names = new Set(versions.flatMap(({ file }) => file.stories.map(({ story }) => story)))
  return [...names].flatMap((name) => versions.flatMap((version) => version.file.stories.filter(({ story }) => story === name).map((story) => ({ ...version, story }))))
}

/** A size and theme's row in a section. */
function rowOf(size: string, theme: string | undefined): string {
  return theme === undefined ? size : `${size}:${theme}`
}

/** The names a story narrows to that there are, telling of each one there isn't; all of them when it doesn't narrow. */
function narrowed(own: readonly string[] | undefined, all: readonly string[], unknown: (name: string) => void): string[] {
  if (own === undefined) return [...all]
  for (const name of own) if (!all.includes(name)) unknown(name)
  return own.filter((name) => all.includes(name))
}

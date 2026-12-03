// Stories as designs on the canvas: a section per story file, and each story a design whose page is
// its frame. For now each story shows once, as wide as a desktop and as tall as what it renders.

import type { Design, Section } from '../canvas/core/types.ts'
import { frameUrl } from '../html.ts'
import type { StoryFile } from '../stories.ts'
import { unique } from './html.ts'

/** How wide a story's frame is. */
export const STORY_WIDTH = 1280
/** A story's frame starts this short, and grows to what it renders. */
const START_HEIGHT = 100

export interface StoryDesigns {
  sections: Section[]
  designs: Design[]
}

/** The stories of the files, in order. Their ids don't take the ones in `taken`, which gets theirs. */
export function storyDesigns(files: readonly StoryFile[], taken: Set<string> = new Set()): StoryDesigns {
  const sections: Section[] = []
  const designs: Design[] = []
  for (const file of files) {
    if (file.stories.length === 0) continue
    const section = `stories:${file.file}`
    sections.push({ id: section, name: file.title, description: file.file })
    for (const story of file.stories) {
      designs.push({
        id: unique(story.id, taken),
        url: frameUrl(story.file, story.story),
        name: story.name,
        section,
        width: STORY_WIDTH,
        startHeight: START_HEIGHT,
      })
    }
  }
  return { sections, designs }
}

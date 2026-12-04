// The search, in the list beside the canvas: it finds the designs that have each of its words in
// their name, id, size or theme, their description, or their section's name or description (a story
// file's path, say), whatever the case and the accents. The designs it doesn't find fade on the
// canvas, where they stay.

import type { Design, Section } from './types.ts'

/** Text as the search compares it: in lower case, without accents. */
export function folded(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** The words a search looks for. */
export function searchWords(text: string): string[] {
  return folded(text).split(/\s+/).filter(Boolean)
}

/** What the search looks in for a design, folded. */
export function searchText(design: Design, section: Section | undefined): string {
  return folded([design.name, design.id, design.size, design.theme, design.description, section?.name, section?.description].filter(Boolean).join('\n'))
}

/** Whether a design's text has every word. */
export function found(words: readonly string[], text: string): boolean {
  return words.every((word) => text.includes(word))
}

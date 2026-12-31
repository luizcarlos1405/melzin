// Component Story Format rules that the story index (in Node) and the frames (in the browser) share,
// so both agree on which exports are stories and what they're called. They follow Storybook's.

import { placeIn } from './explore.ts'

/** `includeStories` or `excludeStories` in a default export: export names, or a pattern. */
export type StoryFilter = readonly string[] | RegExp

export interface StoryFilters {
  includeStories?: StoryFilter
  excludeStories?: StoryFilter
}

/** True when a named export is a story: not `default`, not `__`-prefixed, and let through by the filters. */
export function isExportStory(name: string, filters: StoryFilters): boolean {
  if (name === 'default' || name.startsWith('__')) return false
  if (filters.includeStories !== undefined && !matches(name, filters.includeStories)) return false
  if (filters.excludeStories !== undefined && matches(name, filters.excludeStories)) return false
  return true
}

function matches(name: string, filter: StoryFilter): boolean {
  if (filter instanceof RegExp) {
    filter.lastIndex = 0
    return filter.test(name)
  }
  return Array.isArray(filter) && filter.includes(name)
}

/** A story's name from its export, as Storybook words it: `AsDesigned` → "As Designed". */
export function storyNameFromExport(exportName: string): string {
  return exportName
    .replace(/[_.-]/g, ' ')
    .replace(/([^\n])([A-Z])([a-z])/g, '$1 $2$3')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([a-z])([0-9])/gi, '$1 $2')
    .replace(/([0-9])([a-z])/gi, '$1 $2')
    .replace(/(\s|^)(\w)/g, (_, space: string, letter: string) => space + letter.toUpperCase())
    .replace(/ +/g, ' ')
    .trim()
}

/** Storybook's id text: lowercase, with each run of punctuation and spaces turned into one dash. */
export function sanitize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[ ’–—―′¿'`~!@#$%^&*()_|+\-=?;:'",.<>{}[\]\\/]/gi, '-')
    .replace(/-+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '')
}

/** A story's id, as Storybook makes it: `components/Poll` and `AsDesigned` → `components-poll--as-designed`. */
export function toId(title: string, exportName: string): string {
  return `${sanitize(title)}--${sanitize(storyNameFromExport(exportName))}`
}

/**
 * What the ids of a story file's stories start from: its own `id`, else its title. A file in a direction is often a
 * copy of the one it stands in for, and has its `id` and `title` for when it's in its place: until then its
 * path tells its stories from that one's.
 */
export function idBaseOf(file: string, id: string | undefined, title: string): string {
  return placeIn(file) === undefined ? (id ?? title) : autoTitle(file)
}

/**
 * The title of a story file without one of its own: its path from the project's root, minus the
 * `.stories.ts` part. Like Storybook, `Poll/Poll.stories.ts` and `Poll/index.stories.ts` are just `Poll`.
 */
export function autoTitle(file: string): string {
  const parts = file.split('/').filter((part) => part !== '' && part !== '.')
  const last = parts.pop() ?? ''
  const dot = last.indexOf('.')
  const name = dot > 0 ? last.slice(0, dot) : last
  const previous = parts.at(-1)
  if (!(previous !== undefined && (name.toLowerCase() === previous.toLowerCase() || name.toLowerCase() === 'index'))) parts.push(name)
  return parts.join('/')
}

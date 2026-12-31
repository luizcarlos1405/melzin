// Directions: alternatives to a project's views, in `explore/<direction>/`, where each file stands in for the
// one at the same path from the project's root (decisions 9 and 21). `explore/bold/src/Poll.svelte` is another
// `src/Poll.svelte`: the canvas shows it beside that one, in the same stories, and moving it there ships it.
//
// Pure: which views show, from what the server has read (viewsShown), and the canvas's sections, each with the
// versions of what it shows side by side (sectionsOf).

import { autoTitle, toId } from './csf.ts'
import { pathIn, placeIn, type Place } from './explore.ts'
import { AS_DESIGNED, isItsView, type StoryFile } from './stories.ts'
import { ownViews, type OwnViews, type ViewRead } from './view-index.ts'

/** The component each stories file shows, from the root, by the file's path: undefined when it names none that's found. */
export type Components = ReadonlyMap<string, string | undefined>

/** What the server has read of the files. */
export interface ViewsRead {
  /** The views, by path from the root: those that the config's `views` names, and every one in a direction. */
  views: ReadonlyMap<string, ViewRead>
  /** Whether `views` names a file, or the one it stands in for. */
  isNamed(file: string): boolean
  /** The stories files, by path. */
  storyFiles: readonly StoryFile[]
  components: Components
}

/**
 * The views that show though no stories file names them, by path: an alternative in the stories of what it
 * stands in for, and any other as its own AsDesigned when the config's `views` names it (view-index.ts).
 */
export function viewsShown({ views, isNamed, storyFiles, components }: ViewsRead): OwnViews {
  // A direction's stories file that shows the current version leaves it its place
  const storied = new Set([...components].flatMap(([file, view]) => (view === undefined || (placeIn(file) !== undefined && placeIn(view) === undefined) ? [] : [view])))
  const lenders = lendersOf(storyFiles, components)
  const borrowing: StoryFile[] = []
  const others = new Map<string, ViewRead>()
  for (const [file, view] of views) {
    const place = placeIn(file)
    const from = place === undefined || storied.has(file) ? undefined : lenders.get(place.path)
    if (from !== undefined && view.kind === 'component') borrowing.push(borrowed(file, from, view.takesProps))
    else if (isNamed(file)) others.set(file, view)
  }
  const own = ownViews(others, storied)
  return { stories: [...own.stories, ...borrowing].sort(byFile), problems: own.problems }
}

/**
 * An alternative in the stories of the file that shows what it stands in for: in all of them, or, when it takes
 * no props and so looks the same in each, in the one that shows the design.
 */
function borrowed(file: string, from: StoryFile, takesProps: boolean): StoryFile {
  const title = autoTitle(file)
  const design = from.stories.find(({ story }) => story === AS_DESIGNED) ?? from.stories[0]!
  return {
    file,
    title,
    ...(takesProps ? {} : { view: 'component' as const }),
    borrows: from.file,
    stories: (takesProps ? from.stories : [design]).map((story) => ({ ...story, id: toId(title, story.story), file, title })),
    problems: [],
  }
}

/**
 * The stories file that lends its stories to the alternatives of the view it shows, by the view's path: the
 * one beside the view, else the first with any. One in a direction has them for that direction alone.
 */
function lendersOf(storyFiles: readonly StoryFile[], components: Components): Map<string, StoryFile> {
  const lenders = new Map<string, StoryFile>()
  for (const file of storyFiles) {
    const view = components.get(file.file)
    if (view === undefined || file.stories.length === 0 || placeIn(file.file) !== undefined) continue
    const isBeside = file.file.startsWith(`${view.replace(/\.[^./]+$/, '')}.stories.`)
    if (isBeside || !lenders.has(view)) lenders.set(view, file)
  }
  return lenders
}

/** A section of the canvas, with the versions of what it shows. */
export interface VersionedSection {
  /** The file it's named after: the current version's, or, without one, where it would be. */
  file: string
  title: string
  /** Where its files are, said under its title. */
  where: string
  /** The current version first, when there is one, then the others by direction. */
  versions: Version[]
}

export interface Version {
  file: StoryFile
  /** The direction it's of, in a section that shows others too. */
  direction?: string
}

/**
 * The canvas's sections, by path: one for each of the `files` that show, but for those in directions, which go
 * in the section of what they stand in for. Directions of a view that has no current version share a section
 * of their own, and one alone has its own, as it would have outside `explore/`.
 */
export function sectionsOf(files: readonly StoryFile[], components: Components): VersionedSection[] {
  const sections = new Map<string, VersionedSection>()
  const alternatives: Alternative[] = []
  for (const file of files) {
    const place = placeIn(file.file)
    if (place === undefined) sections.set(file.file, alone(file))
    else alternatives.push({ file, place })
  }
  if (alternatives.length === 0) return [...sections.values()]

  const lenders = lendersOf(files, components)
  /** The alternatives without a current version, by the view they stand in for. */
  const unplaced = new Map<string, Alternative[]>()
  for (const alternative of alternatives) {
    const { file, place } = alternative
    const view = isItsView(file) ? file.file : components.get(file.file)
    const standsFor = view === undefined ? place.path : (placeIn(view)?.path ?? view)
    const current = [place.path, lenders.get(standsFor)?.file, standsFor].flatMap((each) => sections.get(each ?? '') ?? [])[0]
    if (current !== undefined) current.versions.push({ file, direction: place.direction })
    else unplaced.set(standsFor, [...(unplaced.get(standsFor) ?? []), alternative])
  }
  for (const [view, versions] of unplaced) {
    if (new Set(versions.map(({ place }) => place.direction)).size === 1) for (const { file } of versions) sections.set(file.file, alone(file))
    else sections.set(view, { file: view, title: autoTitle(view), where: pathIn('*', view), versions: versions.map(({ file, place }) => ({ file, direction: place.direction })) })
  }
  return [...sections.values()].sort(byFile)
}

/** A file in a direction. */
interface Alternative {
  file: StoryFile
  place: Place
}

/** A section with one file, named after it. */
function alone(file: StoryFile): VersionedSection {
  return { file: file.file, title: file.title, where: file.file, versions: [{ file }] }
}

function byFile(a: { file: string }, b: { file: string }): number {
  return a.file < b.file ? -1 : a.file > b.file ? 1 : 0
}

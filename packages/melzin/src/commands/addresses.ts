// Names of stories, as the commands take and print them, and the board's designs they stand for. A
// story is named by its file from the project's root and its export, `src/Poll.stories.ts:AsDesigned`,
// as an editor shows it. The commands also take a canvas design's id (which names a size and theme),
// a Storybook id, a story file, a view's file, a folder, and an HTML design's file. Pure: a command reads
// what's known from the server (index.json, board.json and views.json) and from the disk, and asks here
// what a name stands for.

import { extname, isAbsolute, posix, relative, resolve, sep } from 'node:path'
import type { Design } from '../canvas/core/types.ts'
import { pathIn, placeIn } from '../explore.ts'
import { storyAt } from '../html.ts'
import { UNSEARCHED } from '../package.ts'
import { list } from './text.ts'

/** A story as GET /__melzin/index.json gives it. */
export interface IndexStory {
  id: string
  file: string
  story: string
  name: string
  title: string
  url: string
}

/** A view as GET /__melzin/views.json gives it, with its stories as `file:Export`. */
export interface KnownView {
  file: string
  stories: readonly string[]
}

export interface Known {
  /** The server's root: absolute, real path. */
  root: string
  /** GET /__melzin/index.json .stories */
  stories: readonly IndexStory[]
  /** GET /__melzin/board.json .designs: the frames, story designs first, then HTML designs */
  designs: readonly Design[]
  /** The story files from the root, those with problems too (index.json .problems' files). */
  storyFiles: readonly string[]
  /** The views; without them, a view's file names nothing. */
  views?: readonly KnownView[]
  /** Those of the args' paths (pathsNamed) that are a file or folder on disk. */
  onDisk?: readonly string[]
  /** The config's sizes, in order (index.json .sizes' names); without it, the designs'. */
  sizes?: readonly string[]
  /** The themes found, in order (index.json .themes.values); without it, the designs'. */
  themes?: readonly string[]
}

export interface Wanted {
  sizes?: readonly string[]
  themes?: readonly string[]
  /** inspect: exactly one frame (the story's first, narrowed by size and theme). */
  one?: boolean
  /** shot: each story at its first size when none is wanted, and in its first theme when none is. */
  first?: boolean
}

export type Resolution =
  | { designs: Design[]; files: string[] } // files: the story files named, and those of the views named, for their problems
  | { error: string; exit: 1 | 2 } // a name it doesn't know, for check: 2 (it can't check as asked); for shot and inspect: 1

/** What a target names: designs, and the story files whose problems go with them. */
type Target = { designs: readonly Design[]; files: readonly string[] } | { error: string; exit: 1 | 2 }

/** What index.json says that's known here. */
export interface IndexJson {
  stories: readonly IndexStory[]
  problems?: readonly { file: string }[]
  preview?: string | null
  sizes?: readonly { name: string }[]
  themes?: { values: readonly string[] }
}

/** What's known, from the server's root and its answers to index.json and board.json. */
export function knownOf(root: string, index: IndexJson, board: { designs: readonly Design[] }): Known {
  const files = new Set(index.stories.map((story) => story.file))
  for (const problem of index.problems ?? []) if (problem.file !== index.preview) files.add(problem.file)
  return {
    root,
    stories: index.stories,
    designs: board.designs,
    storyFiles: [...files].sort(),
    ...(index.sizes === undefined ? {} : { sizes: index.sizes.map((size) => size.name) }),
    ...(index.themes === undefined ? {} : { themes: index.themes.values }),
  }
}

/**
 * The designs that `args` name, in the board's order, narrowed to the sizes and themes wanted (an
 * HTML design has neither, and stays). Each arg is tried as, in order: `file:Export`, with the file
 * from the cwd or the root; a design's id; a Storybook id; a story file; a view's file, when the views
 * are known; a folder (not for one); an HTML design's file, with or without .html. No args: every
 * design, for check. A name it doesn't know is an error that says what's close, and so is one with
 * nothing to show as wanted, for shot and inspect; a size or theme it doesn't know is a usage error (2).
 */
export function resolveTargets(args: readonly string[], known: Known, cwd: string, wanted: Wanted = {}): Resolution {
  const one = wanted.one === true
  const shows = one || wanted.first === true
  const sizes = known.sizes ?? namesOf(known.designs, 'size')
  const themes = known.themes ?? namesOf(known.designs, 'theme')
  for (const size of wanted.sizes ?? []) if (!sizes.includes(size)) return { error: unknownName('size', size, sizes), exit: 2 }
  for (const theme of wanted.themes ?? []) if (!themes.includes(theme)) return { error: unknownName('theme', theme, themes), exit: 2 }
  if (shows && args.length === 0) return { error: `name a story${known.stories[0] === undefined ? '' : `, like ${addressOf(known.stories[0])}`}`, exit: 2 }
  if (one && args.length > 1) return { error: `name one story, not ${args.length}`, exit: 2 }

  const ids = new Set<string>()
  const files = new Set<string>()
  if (args.length === 0) {
    for (const design of known.designs) ids.add(design.id)
    for (const file of known.storyFiles) files.add(file)
  }
  for (const arg of args) {
    const target = resolveTarget(arg, known, cwd, { one, shows })
    if ('error' in target) return target
    const narrowed = target.designs.filter((design) => shown(design, wanted))
    if (shows && narrowed.length === 0) return { error: notShown(arg, target.designs, wanted), exit: 1 }
    for (const design of one ? narrowed.slice(0, 1) : shows ? firstOf(narrowed, wanted) : narrowed) ids.add(design.id)
    for (const file of target.files) files.add(file)
  }
  return { designs: known.designs.filter((design) => ids.has(design.id) && shown(design, wanted)), files: [...files] }
}

/** Each story's designs at its first size, unless some are wanted, and in its first theme, unless some are. */
function firstOf(designs: readonly Design[], wanted: Wanted): Design[] {
  const firsts = new Map<string, Design>()
  return designs.filter((design) => {
    const story = design.column ?? design.id
    const first = firsts.get(story) ?? design
    firsts.set(story, first)
    return (wanted.sizes !== undefined || design.size === first.size) && (wanted.themes !== undefined || design.theme === first.theme)
  })
}

/**
 * What a change touches of what's named, for check --changed: the designs of the story files and the HTML
 * designs it touches (`touched`, as the server says), in order, and the story files whose problems go with
 * them, those touched and those `changed` (from the root).
 */
export function touchedOf(
  named: { designs: readonly Design[]; files: readonly string[] },
  touched: { storyFiles: readonly string[]; designs: readonly string[] },
  changed: ReadonlySet<string>,
  known: Pick<Known, 'stories'>,
): { designs: Design[]; files: string[] } {
  const storyFiles = new Set(touched.storyFiles)
  const htmlDesigns = new Set(touched.designs)
  return {
    designs: named.designs.filter((design) => {
      const story = storyOf(design, known)
      return story === undefined ? htmlDesigns.has(design.id) : storyFiles.has(story.file)
    }),
    files: named.files.filter((file) => storyFiles.has(file) || changed.has(file)),
  }
}

/**
 * What's named, for check --staged, without the designs of a direction whose own file the commit doesn't have
 * (`committed`, from the root). They load the project's files, its stories too, so a commit of those touches them, and
 * a direction being tried, which git ignores or doesn't have yet, would stop it. Any other file the commit doesn't have
 * stays, and stops the check, as it may have been forgotten: so does the stories file of a direction's view that the
 * commit has.
 */
export function withoutDrafts(
  named: { designs: readonly Design[]; files: readonly string[] },
  committed: ReadonlySet<string>,
  known: Pick<Known, 'stories' | 'views'>,
): { designs: Design[]; files: string[] } {
  const ofCommitted = new Set((known.views ?? []).flatMap(({ file, stories }) => (committed.has(file) ? stories.map((story) => story.slice(0, story.lastIndexOf(':'))) : [])))
  const stays = (file: string | undefined) => file === undefined || placeIn(file) === undefined || committed.has(file) || ofCommitted.has(file)
  return { designs: named.designs.filter((design) => stays(storyOf(design, known)?.file)), files: named.files.filter(stays) }
}

/** A story design's story, from its frame's address (sources/stories.ts); undefined for another design. */
export function storyOf(design: Design, known: Pick<Known, 'stories'>): IndexStory | undefined {
  const frame = frameOf(design)
  if (frame === undefined) return undefined
  return known.stories.find((story) => story.file === frame.file && story.story === frame.story) ?? known.stories.find((story) => story.id === design.column)
}

/** 'src/Poll.stories.ts:AsDesigned' */
export function addressOf(story: Pick<IndexStory, 'file' | 'story'>): string {
  return `${story.file}:${story.story}`
}

/** An HTML design's file, from its url (encodeURI('/' + file)); undefined for a story design, a page's that shows as a view too. */
export function htmlFileOf(design: Design): string | undefined {
  if (frameOf(design) !== undefined) return undefined
  let file: string
  try {
    file = decodeURI(design.url)
  } catch {
    file = design.url
  }
  file = file.replace(/^\/+/, '')
  return /\.html?(?=$|\?)/i.test(file) ? file : undefined
}

/** 'mobile · dark', 'mobile', or '' for an HTML design. */
export function frameName(design: Design): string {
  return [design.size, design.theme].filter((part): part is string => part !== undefined).join(' · ')
}

/**
 * At most `most` of the candidates close to what was asked, the closest first: by edit distance,
 * ignoring case, or starting with it.
 */
export function suggestions(asked: string, candidates: readonly string[], most = 3): string[] {
  return closest([asked], candidates, most)
}

/**
 * The paths that say what an arg names if they're on disk (Known.onDisk), from the root, or whole outside it: those it
 * can be, and for one in a direction, that of the file it stands in for. Of a `file:Export`, its file's too.
 */
export function pathsNamed(args: readonly string[], root: string, cwd: string): string[] {
  const paths = args.flatMap((arg) => [arg, arg.replace(/:[^:/\\]*$/, '')]).flatMap((arg) => pathsOf(arg, root, cwd))
  return [...new Set([...paths, ...paths.flatMap((path) => placeIn(path)?.path ?? [])])]
}

/** What one arg names, tried in resolveTargets' order. `shows`: it's to be shown, so it has to have a story. */
function resolveTarget(arg: string, known: Known, cwd: string, { one, shows }: { one: boolean; shows: boolean }): Target {
  const notFound = shows ? 1 : 2
  const storyFiles = new Set([...known.storyFiles, ...known.stories.map((story) => story.file)])

  // 1. file:Export
  const colon = arg.lastIndexOf(':')
  if (colon > 0) {
    const file = fromRoot(arg.slice(0, colon), known.root, cwd).find((path) => storyFiles.has(path))
    if (file !== undefined) {
      const name = arg.slice(colon + 1)
      const story = known.stories.find((each) => each.file === file && each.story === name)
      if (story === undefined) {
        const others = known.stories.filter((each) => each.file === file).map(addressOf)
        return { error: `there's no story ${file}:${name}${didYouMean(closest([`${file}:${name}`], others))}`, exit: notFound }
      }
      return { designs: designsOf([story], known), files: [] }
    }
  }
  // 2. a design's id, as the canvas's address shows it after #
  const design = known.designs.find((each) => each.id === arg)
  if (design !== undefined) return { designs: [design], files: [] }
  // 3. a Storybook id
  const stories = known.stories.filter((story) => story.id === arg)
  if (stories.length > 0) return { designs: designsOf(stories, known), files: [] }
  // 4. a story file
  const paths = fromRoot(arg, known.root, cwd)
  const file = paths.find((path) => storyFiles.has(path))
  if (file !== undefined) {
    const inFile = known.stories.filter((story) => story.file === file)
    if (shows && inFile.length === 0) return { error: `${file} has no stories`, exit: notFound }
    if (one && inFile.length > 1) return { error: `${file} has ${inFile.length} stories: name one, like ${addressOf(inFile[0]!)}`, exit: notFound }
    return { designs: designsOf(inFile, known), files: [file] }
  }
  // 5. a view: its stories, wherever they are. The server names one outside the root by its whole path
  const views = known.views ?? []
  const [view] = pathsOf(arg, known.root, cwd).flatMap((path) => views.filter((each) => each.file === path))
  if (view !== undefined) {
    const ofView = storiesOf([view], known)
    if (one && ofView.length > 1) return { error: `${view.file} has ${ofView.length} stories: name one, like ${addressOf(ofView[0]!)}`, exit: notFound }
    return { designs: designsOf(ofView, known), files: ofView.map((story) => story.file) }
  }
  // 6. a folder: every story file and HTML design in it, and the stories of the views in it
  const htmlFiles = known.designs.map((each) => ({ design: each, file: htmlFileOf(each) }))
  for (const folder of paths) {
    const inside = (path: string) => folder === '' || path.startsWith(`${folder}/`)
    const ofViews = storiesOf(views.filter((each) => inside(each.file)), known)
    const filesIn = [...[...storyFiles].filter(inside).sort(), ...ofViews.map((story) => story.file)]
    const htmlIn = htmlFiles.filter((each) => each.file !== undefined && inside(each.file)).map((each) => each.design)
    if (filesIn.length === 0 && htmlIn.length === 0) continue
    if (one) {
      const example = known.stories.find((story) => inside(story.file)) ?? ofViews[0]
      return { error: `${folder || '.'} is a folder: name one story in it${example === undefined ? '' : `, like ${addressOf(example)}`}`, exit: notFound }
    }
    const storiesIn = known.stories.filter((story) => inside(story.file))
    if (shows && storiesIn.length + ofViews.length + htmlIn.length === 0) return { error: `${folder || '.'} has no stories`, exit: notFound }
    return { designs: [...designsOf([...storiesIn, ...ofViews], known), ...htmlIn], files: filesIn }
  }
  // 7. an HTML design's file, with or without .html, from the cwd or the root, or the end of its path
  const wanted = paths.map(bare)
  const exact = htmlFiles.filter((each) => each.file !== undefined && wanted.includes(bare(each.file)))
  const ending = htmlFiles.filter((each) => each.file !== undefined && wanted.some((path) => path !== '' && bare(each.file!).endsWith(`/${path}`)))
  const html = exact.length > 0 ? exact : ending
  if (html.length > 0) return { designs: html.map((each) => each.design), files: [] }

  // Nothing: a file or folder that's there, and that no story shows, or what's close
  const onDisk = (name: string) => (known.views === undefined ? undefined : pathsOf(name, known.root, cwd).find((path) => known.onDisk?.includes(path)))
  const there = onDisk(arg)
  if (there !== undefined) return { error: withoutStories(arg, there, known), exit: notFound }
  const story = colon > 0
  const of = arg.slice(0, colon)
  // A story of a file that's there: of one that has none, or of a view, whose stories go by the files they're in
  const ofFile = story && onDisk(of) !== undefined ? resolveTarget(of, known, cwd, { one: false, shows }) : undefined
  if (ofFile !== undefined && 'error' in ofFile) return ofFile
  const asks = [arg, ...(story ? [...fromRoot(of, known.root, cwd), ...(ofFile?.files ?? [])].map((path) => `${path}${arg.slice(colon)}`) : paths)]
  const pages = htmlFiles.flatMap((each) => (each.file === undefined ? [] : [each.file]))
  const files = [...storyFiles, ...views.map((each) => each.file), ...pages]
  const folders = one ? [] : foldersOf(files.filter((each) => !isAbsolute(each))) // only in the root
  const candidates = story
    ? [...known.stories.map(addressOf), ...known.designs.map((each) => each.id)]
    : [...files, ...known.stories.map((each) => each.id), ...known.designs.map((each) => each.id), ...folders]
  const kinds = known.views === undefined ? ['story file', 'folder'] : ['story file', 'view', 'folder']
  const what = story || one ? 'story' : list(kinds, 'or')
  return { error: `there's no ${what} ${arg}${didYouMean(closest(asks, candidates))}`, exit: notFound }
}

/** The end of a component's path, or a page's. A module's, like clock.ts, a stylesheet's and a folder's don't match. */
const COMPONENT = /(?<=[^/])\.(?!(?:[cm]?[jt]s|\w*css|sass|less|styl\w*)$)[a-z]\w*$/i
const PAGE = /\.html?$/i
/** The end of the path of what a direction can show. A direction's own name can have a dot in it too. */
const VIEW = /(?<=[^/])\.(?:svelte|html?)$/i
const STORIES = /\.stories\.[jt]s$/

/**
 * What to say of a file or folder that's there, at this path, and that no story shows. A component's stories go in a file beside
 * it. When that file is there, they can't be read, or not whose they are. One that takes no props needs none, when the config's
 * views names it, and a plain HTML page shows when views names it, or when it's in a folder that html names.
 */
function withoutStories(arg: string, path: string, known: Known): string {
  const leftOut = whatIsLeftOut(path)
  if (leftOut !== undefined) return leftOut
  const isView = COMPONENT.test(path)
  // Beside the one it stands in for too, when it's in a direction
  const places = [path, placeIn(path)?.path ?? path]
  const beside = isView ? known.storyFiles.filter((file) => places.some((place) => file.startsWith(place.replace(COMPONENT, '.stories.')))) : []
  if (beside.length > 0) return `${arg} has no stories${didYouMean(beside)}`
  if (`${path}/`.startsWith('explore/')) return showsNothing(path, known)
  if (PAGE.test(path)) return `${arg} isn't on the canvas: name it in the config's "views", or keep it in a folder that "html" names`
  if (!isView) return `${arg} has no stories`
  return `${arg} has no stories. Write some in ${arg.replace(COMPONENT, '.stories.ts')}, or, if it takes no props, name it in the config's "views"`
}

/** Why a file or folder in explore/ isn't looked at, whatever is in it; undefined when it is. */
function whatIsLeftOut(path: string): string | undefined {
  const [top, direction = '', ...rest] = path.split('/')
  if (top !== 'explore') return undefined
  const folder = [direction, ...rest.slice(0, -1)].find((name) => name.startsWith('.') || UNSEARCHED.includes(name))
  if (folder !== undefined) return `${path} shows nothing: Melzin looks in no folder named ${folder}, so give that one another name`
  return placeIn(path) !== undefined && STORIES.test(path) ? `${path} shows nothing: the config's "stories" leaves it out` : undefined
}

/**
 * The same of one in explore/. A direction's view shows in the stories of the one at its place, so one that shows nowhere is most
 * often at a path that no view has. A new one needs what any view does, but it's its place that views names.
 */
function showsNothing(path: string, { views = [], storyFiles, onDisk = [] }: Known): string {
  const shown = [...views.map((view) => view.file), ...storyFiles.filter((file) => PAGE.test(file))]
  const current = shown.filter((file) => !isAbsolute(file) && !file.startsWith('explore/'))
  if (!VIEW.test(path)) {
    const like = current[0] === undefined ? '' : `, like ${pathIn('<direction>', current[0])} for ${current[0]}`
    return `${path} shows nothing: a direction shows the views it has a file for${like}. One with other colors has its own copy of the stylesheet, and of each view to show in it`
  }
  const alike = current.filter((file) => extname(file) === extname(path))
  const place = placeIn(path)
  if (place === undefined || alike.some((file) => file.startsWith(`${place.direction}/`))) {
    const file = path.slice('explore/'.length)
    const meant = meantFor(file, alike)
    return `${path} is in no direction${didYouMean((meant.length > 0 ? meant : [file]).map((each) => pathIn('<direction>', each)))}`
  }
  const isPage = PAGE.test(path)
  const none = `${path} ${isPage ? "isn't on the canvas" : 'has no stories'}`
  const needs = `${isPage ? '' : `write some in ${path.replace(COMPONENT, '.stories.ts')}, or, if it takes no props, `}name ${place.path} in the config's "views"`
  if (onDisk.includes(place.path)) return `${none}${isPage ? '' : `, and takes none from ${place.path}, which it stands in for`}: ${needs}`
  const meant = meantFor(place.path, alike).map((file) => pathIn(place.direction, file))
  return `${none}, as there's no ${place.path} for it to stand in for${didYouMean(meant) || '.'} If it's new, ${needs}`
}

/** The files that a wrong path can be meant for: those with the same end, as much of it as any has, or else those close to it. */
function meantFor(path: string, files: readonly string[]): string[] {
  const parts = path.split('/')
  for (const at of parts.keys()) {
    const ending = files.filter((file) => `/${file}`.endsWith(`/${parts.slice(at).join('/')}`))
    if (ending.length === 0) continue
    const near = closest([path], ending)
    return near.length > 0 ? near : ending.slice(0, 3)
  }
  return closest([path], files)
}

/** The stories of these views, wherever their files are. */
function storiesOf(views: readonly KnownView[], known: Known): IndexStory[] {
  const addresses = new Set(views.flatMap((view) => view.stories))
  return known.stories.filter((story) => addresses.has(addressOf(story)))
}

/** The designs of these stories, in the board's order. */
function designsOf(stories: readonly IndexStory[], known: Known): Design[] {
  const wanted = new Set(stories)
  return known.designs.filter((design) => {
    const story = storyOf(design, known)
    return story !== undefined && wanted.has(story)
  })
}

/** Whether a design is at the sizes and in the themes wanted. An HTML design has one frame, which always is. */
function shown(design: Design, wanted: Wanted): boolean {
  if (frameOf(design) === undefined) return true
  if (wanted.sizes !== undefined && !wanted.sizes.includes(design.size ?? '')) return false
  if (wanted.themes !== undefined && !wanted.themes.includes(design.theme ?? '')) return false
  return true
}

/** Why a story named for one frame has none at the size and theme wanted: where it does show. */
function notShown(arg: string, designs: readonly Design[], wanted: Wanted): string {
  if (designs.length === 0) return `${arg} has no frame on the canvas: the sizes or themes it names aren't there`
  const where = [
    ...(wanted.sizes === undefined ? [] : [`at ${list(wanted.sizes, 'or')}`]),
    ...(wanted.themes === undefined ? [] : [`in ${list(wanted.themes, 'or')}`]),
  ].join(' ')
  const sizes = namesOf(designs, 'size')
  const themes = namesOf(designs, 'theme')
  const shows = [...(sizes.length === 0 ? [] : [`at ${list(sizes)}`]), ...(themes.length === 0 ? [] : [`in ${list(themes)}`])].join(', ')
  return `${arg} doesn't show ${where}${shows === '' ? '' : `: it shows ${shows}`}`
}

function unknownName(kind: 'size' | 'theme', name: string, names: readonly string[]): string {
  if (names.length === 0) return `there's no ${kind} "${name}": stories have no ${kind}s`
  return `there's no ${kind} "${name}": the ${kind}s are ${list(names)}`
}

/** The sizes or the themes of designs, in the order they first come. */
function namesOf(designs: readonly Design[], kind: 'size' | 'theme'): string[] {
  return [...new Set(designs.flatMap((design) => (design[kind] === undefined ? [] : [design[kind]])))]
}

/** A story design's file and export, from its frame's address: a story's frame, or a page's that shows as a view. */
function frameOf(design: Design): { file: string; story: string } | undefined {
  return storyAt(design.url)
}

/** What a path as given can be: from the cwd or the root, as fromRoot says, and whole, as the server names a file outside the root. */
function pathsOf(path: string, root: string, cwd: string): string[] {
  return [...fromRoot(path, root, cwd), resolve(cwd, path).split(sep).join('/')]
}

/** A path as given, from the cwd and from the root: both from the root, with forward slashes ('' for the root). */
function fromRoot(path: string, root: string, cwd: string): string[] {
  const paths: string[] = []
  const fromCwd = relative(root, resolve(cwd, path))
  if (fromCwd === '' || (fromCwd !== '..' && !fromCwd.startsWith(`..${sep}`) && !isAbsolute(fromCwd))) paths.push(fromCwd.split(sep).join('/'))
  if (!isAbsolute(path)) {
    const normal = posix.normalize(path.replace(/\\/g, '/')).replace(/\/+$/, '')
    const plain = normal === '.' ? '' : normal.replace(/^\.\//, '')
    if (plain !== '..' && !plain.startsWith('../') && !paths.includes(plain)) paths.push(plain)
  }
  return paths
}

/** The folders these files are in, and the folders those are in. */
function foldersOf(files: Iterable<string>): string[] {
  const folders = new Set<string>()
  for (const file of files) for (let at = file.lastIndexOf('/'); at > 0; at = file.lastIndexOf('/', at - 1)) folders.add(file.slice(0, at))
  return [...folders]
}

/** A file without .html, and without a query after it. */
function bare(file: string): string {
  return file.replace(/\.html?(?=$|\?)/i, '')
}

function didYouMean(found: readonly string[]): string {
  return found.length === 0 ? '' : `. Did you mean ${list(found, 'or')}?`
}

/**
 * The candidates closest to any of the asks, ignoring case: within an edit distance of a quarter of
 * the ask (at least 2), or starting with it, which counts as 1. Only those as close as the closest,
 * or one more, so a near miss doesn't come with far ones; at the same distance, a near miss before
 * a longer name that starts with the ask.
 */
function closest(asks: readonly string[], candidates: readonly string[], most = 3): string[] {
  const scored: { candidate: string; distance: number; edits: number; order: number }[] = []
  const seen = new Set<string>()
  candidates.forEach((candidate, order) => {
    if (seen.has(candidate)) return
    seen.add(candidate)
    const lower = candidate.toLowerCase()
    let best: { distance: number; edits: number } | undefined
    for (const ask of asks) {
      const asked = ask.toLowerCase()
      if (asked === '') continue
      const edits = editDistance(asked, lower)
      const distance = lower.startsWith(asked) ? Math.min(1, edits) : edits
      if (distance > Math.max(2, Math.floor(asked.length / 4))) continue
      if (best === undefined || distance < best.distance || (distance === best.distance && edits < best.edits)) best = { distance, edits }
    }
    if (best !== undefined) scored.push({ candidate, ...best, order })
  })
  const nearest = Math.min(...scored.map((each) => each.distance))
  return scored
    .filter((each) => each.distance <= nearest + 1)
    .sort((a, b) => a.distance - b.distance || a.edits - b.edits || a.order - b.order)
    .slice(0, most)
    .map((each) => each.candidate)
}

/** Levenshtein's distance: the fewest characters added, removed or changed to turn one into the other. */
function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    previous = current
  }
  return previous[b.length]!
}

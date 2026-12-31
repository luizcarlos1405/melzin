// The views that need no stories file: the `.svelte` files and HTML pages that the config's `views`
// globs find. Each shows on the canvas as its own `AsDesigned` story (stories.ts' ownStories): a
// `.svelte` file while it takes no props and no stories file names its component, and a page while
// it's a whole page. They're read when the server starts and again as they change, as story files
// are. What decides is `ownViews`, from what's been read; the class only finds and reads the files.
// It finds those in directions too, whatever `views` names, for directions.ts to say which show.

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import picomatch from 'picomatch'
import { glob } from 'tinyglobby'
import { inDirections, pathIn, placeIn } from './explore.ts'
import { fromRoot, IGNORED, ownStories, type StoryFile } from './stories.ts'

/** The files `views` can name: Svelte components and HTML pages. */
const VIEW_FILE = /\.(svelte|html?)$/i
const PAGE_FILE = /\.html?$/i
/** Every one of them in a direction. */
const IN_DIRECTIONS = pathIn('*', '**/*.{svelte,html,htm}')

/** What a view's file is, as far as showing it with no stories file goes. */
export type ViewRead = { kind: 'component'; takesProps: boolean } | { kind: 'page'; whole: boolean }

/** Reads a view's file from its path from the root and its text. It leaves out whether a component takes props when it can't be told. */
export type ReadView = (file: string, source: string) => Promise<ViewRead | { kind: 'component' }>

export interface OwnViews {
  /** The views that show with no stories file, by path: as their own AsDesigned, and, in a direction, in the stories of another. */
  stories: StoryFile[]
  /** What keeps a view the config names off the canvas, by file. */
  problems: { file: string; message: string }[]
}

/**
 * The views that show as their own AsDesigned, by path: the components that take no props and that no
 * stories file shows (`storied`, the components' paths from the root), and the whole pages. A piece of
 * a page isn't one, so it's a problem. A component that takes props needs a stories file to have them.
 */
export function ownViews(read: ReadonlyMap<string, ViewRead>, storied: ReadonlySet<string>): OwnViews {
  const stories: StoryFile[] = []
  const problems: OwnViews['problems'] = []
  for (const [file, view] of [...read].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (view.kind === 'component') {
      if (!view.takesProps && !storied.has(file)) stories.push(ownStories(file, 'component'))
    } else if (view.whole) stories.push(ownStories(file, 'page'))
    else problems.push({ file, message: "it isn't a whole page, which starts with <!doctype html>, so the canvas doesn't show it: start it with one, or leave it out of views with a ! glob" })
  }
  return { stories, problems }
}

/** The files that `views` finds, and the views in directions, each as it was last read. */
export class ViewIndex {
  readonly root: string
  readonly #read: ReadView
  /** The globs that find the files, those of `views` and the one of every view in a direction, each with those of what's no view. */
  readonly #searches: readonly { globs: readonly string[]; ignore: readonly string[] }[]
  readonly #matches: (file: string) => boolean
  /** Whether `views` names a file, or, for one in a direction, the one it stands in for. */
  readonly isNamed: (file: string) => boolean
  readonly #files = new Map<string, ViewRead>()

  /**
   * `patterns` and `ignore`: the globs of the config's `views`, which name files in a direction as they do from the root. What a
   * ! glob leaves out from the root, in one folder or in any, is read in a direction all the same, where it can stand in for a
   * view that shows by its stories file. One that names it only there, as `!explore/old/**` does, leaves it out.
   */
  constructor(root: string, patterns: readonly string[], ignore: readonly string[], read: ReadView) {
    this.root = root
    this.#read = read
    this.#searches = [
      { globs: patterns, ignore },
      { globs: [IN_DIRECTIONS], ignore: IGNORED },
    ]
    const matcher = (globs: readonly string[], ignored: readonly string[]) => (globs.length === 0 ? () => false : picomatch([...globs], { ignore: [...ignored], dot: false }))
    const searches = this.#searches.map(({ globs, ignore }) => matcher(globs, ignore))
    const leaveOut = ignore.map((glob) => matcher([glob], []))
    const isLeftOut = (file: string) => leaveOut.some((matches) => matches(file) && !matches(placeIn(file)?.path ?? ''))
    this.#matches = (file) => VIEW_FILE.test(file) && searches.some((matches) => matches(file)) && !isLeftOut(file)
    this.isNamed = matcher(inDirections(patterns), inDirections(ignore))
  }

  /** Finds and reads every view file. */
  async build(): Promise<void> {
    this.#files.clear()
    const found = await Promise.all(this.#searches.map(({ globs, ignore }) => glob([...globs], { cwd: this.root, ignore: [...ignore], dot: false, onlyFiles: true, expandDirectories: false })))
    await Promise.all([...new Set(found.flat())].filter((file) => this.#matches(file)).map((file) => this.#readFile(file)))
  }

  /** Reads a file again after it was added, changed or removed (an absolute path). True when it's one of these. */
  async update(path: string, removed: boolean): Promise<boolean> {
    const file = fromRoot(this.root, path)
    if (file === undefined || !this.#matches(file)) return false
    if (removed) this.#files.delete(file)
    else await this.#readFile(file)
    return true
  }

  /** What each view file is, by its path from the root. */
  read(): ReadonlyMap<string, ViewRead> {
    return this.#files
  }

  async #readFile(file: string): Promise<void> {
    let source: string
    try {
      source = await readFile(join(this.root, file), 'utf8')
    } catch {
      this.#files.delete(file) // gone between the search and the read
      return
    }
    const read = await this.#read(file, source)
    const before = this.#files.get(file)
    // One that doesn't parse, as while it's being written, takes props if it did, and shows where it was
    this.#files.set(file, read.kind === 'page' || 'takesProps' in read ? read : { kind: 'component', takesProps: before?.kind === 'component' && before.takesProps })
  }
}

/** Whether a file `views` names is a page rather than a component. */
export function isPageFile(file: string): boolean {
  return PAGE_FILE.test(file)
}

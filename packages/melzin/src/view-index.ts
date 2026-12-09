// The views that need no stories file: the `.svelte` files and HTML pages that the config's `views`
// globs find. Each shows on the canvas as its own `AsDesigned` story (stories.ts' ownStories): a
// `.svelte` file while it takes no props and no stories file names its component, and a page while
// it's a whole page. They're read when the server starts and again as they change, as story files
// are. What decides is `ownViews`, from what's been read; the class only finds and reads the files.

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import picomatch from 'picomatch'
import { glob } from 'tinyglobby'
import { fromRoot, ownStories, type StoryFile } from './stories.ts'

/** The files `views` can name: Svelte components and HTML pages. */
const VIEW_FILE = /\.(svelte|html?)$/i
const PAGE_FILE = /\.html?$/i

/** What a view's file is, as far as showing it with no stories file goes. */
export type ViewRead = { kind: 'component'; takesProps: boolean } | { kind: 'page'; whole: boolean }

/** Reads a view's file from its path from the root and its text. */
export type ReadView = (file: string, source: string) => Promise<ViewRead>

export interface OwnViews {
  /** The views that show as their own AsDesigned, by path. */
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

/** The files that `views` finds, each as it was last read. */
export class ViewIndex {
  readonly root: string
  readonly #read: ReadView
  readonly #patterns: readonly string[]
  readonly #ignore: readonly string[]
  readonly #matches: (file: string) => boolean
  readonly #files = new Map<string, ViewRead>()

  constructor(root: string, patterns: readonly string[], ignore: readonly string[], read: ReadView) {
    this.root = root
    this.#read = read
    this.#patterns = patterns
    this.#ignore = ignore
    const isMatch = patterns.length === 0 ? () => false : picomatch([...patterns], { ignore: [...ignore], dot: false })
    this.#matches = (file) => VIEW_FILE.test(file) && isMatch(file)
  }

  /** Finds and reads every view file. */
  async build(): Promise<void> {
    this.#files.clear()
    if (this.#patterns.length === 0) return
    const files = await glob([...this.#patterns], { cwd: this.root, ignore: [...this.#ignore], dot: false, onlyFiles: true, expandDirectories: false })
    await Promise.all(files.filter((file) => this.#matches(file)).map((file) => this.#readFile(file)))
  }

  /** Reads a file again after it was added, changed or removed (an absolute path). True when `views` names it. */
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
    this.#files.set(file, await this.#read(file, source))
  }
}

/** Whether a file `views` names is a page rather than a component. */
export function isPageFile(file: string): boolean {
  return PAGE_FILE.test(file)
}

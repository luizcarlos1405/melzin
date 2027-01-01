// The component that each story file shows, as the server knows it: found as the frames find it (views.ts), and found again
// once a file on the way to it leads elsewhere, as an index.js that exports it again can. Each story file has a look of
// its own, which holds no other back however long it takes, and begins again when it hears of a change to what it went
// through. Files come and go by the hundred, as when a folder is copied into a direction or a branch is checked out, so a
// change has only those looked for that it can matter to.

import { canLeadTo, type ComponentFiles } from './views.ts'

/** A file that was saved, came or went, by its path from the root. */
export interface Change {
  file: string
  comes: boolean
  isStoryFile: boolean
}

/** How a story file's component is found (views.ts), with each file from the root: undefined for one outside it. */
export type ComponentPath = Pick<ComponentFiles, 'specifiers'> & { files: readonly (string | undefined)[] }

interface Look {
  /** What changed since it began. */
  heard: Change[]
  /** Resolves once it has found the component. */
  done: Promise<void>
}

export class StoryComponents {
  /** The component each story file shows, from the root: undefined when it names none that resolves. */
  readonly known = new Map<string, string | undefined>()
  /** The way to each of them. */
  readonly #paths = new Map<string, ComponentPath>()
  readonly #looks = new Map<string, Look>()
  /** The look for all that there were at first. Until it's done, a view can seem to be one that no story file shows. */
  #first: Promise<unknown> | undefined
  readonly #find: (storyFile: string) => Promise<ComponentPath | undefined>

  /** `find`: looks for the component of a story file as it is now, and resolves to undefined once the file has gone. */
  constructor(find: (storyFile: string) => Promise<ComponentPath | undefined>) {
    this.#find = find
  }

  /** Whether they're being kept up to date: they are once something goes by them. */
  get areKept(): boolean {
    return this.#first !== undefined
  }

  /** Finds the component of every story file that there is. */
  async start(storyFiles: readonly string[]): Promise<void> {
    await (this.#first = Promise.all(storyFiles.map((file) => this.#look(file))))
  }

  /** Forgets them all, as nothing goes by them any more. */
  stop(): void {
    for (const each of [this.known, this.#paths, this.#looks]) each.clear()
    this.#first = undefined
  }

  /** Finds those again that a change can matter to, and a story file's own. Resolves once they're known, to whether there were any. */
  async update(change: Change): Promise<boolean> {
    for (const look of this.#looks.values()) look.heard.push(change)
    const outdated = [...this.#paths].flatMap(([storyFile, path]) => (storyFile !== change.file && matters(change, storyFile, path) ? [storyFile] : []))
    if (change.isStoryFile) outdated.push(change.file)
    await Promise.all([this.#first, ...outdated.map((file) => this.#look(file))])
    return outdated.length > 0
  }

  #look(file: string): Promise<void> {
    const underWay = this.#looks.get(file)
    if (underWay !== undefined) return underWay.done
    const look: Look = { heard: [], done: Promise.resolve() }
    this.#looks.set(file, look)
    look.done = (async () => {
      let path: ComponentPath | undefined
      do {
        look.heard = []
        path = await this.#find(file)
      } while (look.heard.some((change) => matters(change, file, path)))
      if (this.#looks.get(file) !== look) return // all were forgotten meanwhile
      this.#looks.delete(file)
      if (path === undefined) {
        this.known.delete(file)
        this.#paths.delete(file)
      } else {
        this.known.set(file, path.files.at(-1))
        this.#paths.set(file, path)
      }
    })()
    return look.done
  }
}

/** Whether a story file can show another component since a change: it's the one that changed, or one on the way is, or a file came that the way can lead to. */
function matters({ file, comes }: Change, storyFile: string, path: ComponentPath | undefined): boolean {
  if (file === storyFile) return true
  if (path === undefined) return false
  const { files, specifiers } = path
  return files.includes(file) || (comes && specifiers.some((specifier, index) => canLeadTo(specifier, file, index === 0 ? storyFile : files[index - 1])))
}

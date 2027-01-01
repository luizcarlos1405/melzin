// Pictures of the designs, kept between visits in a folder of their own (in Melzin's cache, under
// node_modules): one per design, system mode (light or dark), scale and kind of scrollbars, with the
// files its page used. A picture whose files haven't changed since shows at once; a save makes again
// only the pictures of the designs that used the file. The browser the server opens out of sight makes
// them (makers.ts), a few at once.

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { designKeyOf, fileChanged, type PictureAsk } from '../core/pictures.ts'
import type { Design } from '../core/types.ts'

const INDEX_FILE = 'index.json'
/**
 * Pictures kept by a Melzin that made them another way are made again: 2 lays pages out with the
 * canvas's scrollbars, 3 leaves out what's beside a page (core/pictures.ts's pictureClip), 4 has
 * each page's styles as saved, where 3 could keep a page with those of the save before, and counts the
 * files of the public folder among those a page used, and 5 has the project's files in a page of
 * explore/ that hasn't its own, where 4 drew it without them, and counts the files in a page's
 * stylesheets and those outside the root too.
 */
const FORMAT = 5
const GITIGNORE = '# Melzin keeps pictures of the designs here, to show them at once. Nothing in it is to be committed.\n*\n'
export const IMAGE_TYPES: Readonly<Record<string, string>> = { 'image/webp': '.webp', 'image/png': '.png', 'image/jpeg': '.jpg' }
const IMAGE_NAME = /^[0-9a-f]{16}-[0-9a-z]+\.(webp|png|jpg)$/
/** A picture that couldn't be made this many times waits for its files to change. */
const TRIES = 2
/** A picture made while one of its files changed is made again, at most this many times in a row. */
const AGAIN = 3
/** A picture being made this long is given up on (its maker is gone), and tried again. */
const WORK_MS = 60_000
/** The pictures of a design no longer on the canvas are kept this long (a branch checked out and back). */
const GONE_MS = 7 * 24 * 60 * 60 * 1000

/** A file's [modification time, size] when a picture was made, or null when it wasn't there. */
type Stat = [number, number] | null

interface Entry {
  image: string
  height: number
  /** The files its page used, from the root, as they were when it was kept. */
  deps: Record<string, Stat>
  /** One of them had changed when its page may have had it already: it's out of date, whatever they are now. */
  changed?: boolean
  /** When it was kept. */
  at: number
}

/** A picture kept: its image's file name, the height its page had, and whether its files haven't changed since. */
export interface Kept {
  image: string
  height: number
  fresh: boolean
}

export interface PictureStore {
  folder: string
  /** The pictures kept for these keys. */
  find(keys: Iterable<string>): Map<string, Kept>
  /**
   * How tall the pages of these designs were last time, by design key: as the newest picture kept of
   * each says, in any system mode, scale and scrollbars, out of date or not. It's a first guess, and a
   * design with no picture kept has none. It writes nothing, as a command asks for the board too, beside
   * the server that keeps the pictures, or in a folder it can't write.
   */
  heights(designKeys: Iterable<string>): Map<string, number>
  /**
   * Keeps a picture: `image` (its bytes, of `type`), the height its page had, the files its page
   * used (from the root) and since when the page may lack a change, as from when it started loading
   * (`since`, ms since the epoch): a file written, moved into place or deleted after that makes it
   * out of date at once.
   */
  put(key: string, made: { height: number; files: readonly string[]; since: number }, image: Uint8Array, type?: string): Kept
  /** Forgets the pictures of the designs that are gone (`keep(designKey)` says which stay), once they're a week old. */
  prune(keep: (designKey: string) => boolean, now?: number): void
  /** The file of a kept image, by its name (null for any other name). */
  imageFile(name: string): string | null
  /** Writes the list now (the server stops). */
  flush(): void
}

/**
 * The pictures kept in `folder`, of pages whose files are under `root`. Nothing is written until a
 * picture is.
 */
export function openPictures(folder: string, root: string): PictureStore {
  const indexFile = join(folder, INDEX_FILE)
  let entries = new Map<string, Entry>()
  let loaded = false
  /** The list as it was when the heights were first asked for, until the pictures are too. */
  let peeked: ReadonlyMap<string, Entry> | undefined
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  let made = 0

  function readList(): Map<string, Entry> {
    try {
      const saved = JSON.parse(readFileSync(indexFile, 'utf8'))
      if (saved?.format === FORMAT && saved.pictures && typeof saved.pictures === 'object') {
        return new Map(Object.entries(saved.pictures as Record<string, Entry>).filter(([, entry]) => entry && IMAGE_NAME.test(entry.image)))
      }
    } catch {
      // None yet, or unreadable: they're made again
    }
    return new Map()
  }

  function load(): void {
    if (loaded) return
    loaded = true
    entries = readList()
    // Images no picture has any more (a crash between writing one and the list)
    let names: string[] = []
    try {
      names = readdirSync(folder)
    } catch {
      return
    }
    const kept = new Set([...entries.values()].map((entry) => entry.image))
    for (const name of names) if (IMAGE_NAME.test(name) && !kept.has(name)) rmSync(join(folder, name), { force: true })
  }

  // The folder, ignored by git wherever it is
  function prepare(): void {
    mkdirSync(folder, { recursive: true })
    const ignore = join(folder, '.gitignore')
    if (!existsSync(ignore)) writeFileSync(ignore, GITIGNORE)
  }

  function write(): void {
    if (saveTimer !== null) clearTimeout(saveTimer)
    saveTimer = null
    try {
      prepare()
      const temporary = `${indexFile}.${process.pid}.tmp`
      writeFileSync(temporary, JSON.stringify({ format: FORMAT, pictures: Object.fromEntries(entries) }))
      renameSync(temporary, indexFile)
    } catch {
      // A folder that can't be written: the pictures last as long as the server
    }
  }

  const save = () => {
    saveTimer ??= setTimeout(write, 250)
  }

  // A file's [mtime, size], or null when there's none: asked once per memo
  const statOf = (file: string, memo: Map<string, Stat>): Stat => {
    if (memo.has(file)) return memo.get(file)!
    let value: Stat = null
    try {
      const stat = statSync(join(root, file))
      if (stat.isFile()) value = [stat.mtimeMs, stat.size]
    } catch {
      // Not there
    }
    memo.set(file, value)
    return value
  }

  const isFresh = (entry: Entry, memo: Map<string, Stat>) => !entry.changed && Object.entries(entry.deps).every(([file, saved]) => !fileChanged(saved, statOf(file, memo)))

  return {
    folder,

    find(keys) {
      load()
      const memo = new Map<string, Stat>()
      const found = new Map<string, Kept>()
      for (const key of keys) {
        const entry = entries.get(key)
        if (entry === undefined || !existsSync(join(folder, entry.image))) continue
        found.set(key, { image: entry.image, height: entry.height, fresh: isFresh(entry, memo) })
      }
      return found
    },

    heights(designKeys) {
      const list = loaded ? entries : (peeked ??= readList())
      const wanted = new Set(designKeys)
      const newest = new Map<string, Entry>()
      for (const [key, entry] of list) {
        const design = designKeyOf(key)
        if (!wanted.has(design) || !(entry.height > 0)) continue
        const other = newest.get(design)
        if (other === undefined || entry.at >= other.at) newest.set(design, entry)
      }
      return new Map([...newest].map(([design, entry]) => [design, entry.height]))
    },

    put(key, { height, files, since }, image, type = 'image/webp') {
      load()
      const before = entries.get(key)
      const memo = new Map<string, Stat>()
      const deps = Object.fromEntries(files.map((file) => [file, statOf(file, memo)]))
      // One that wasn't there for the picture before, kept before `since`, and isn't now, is taken for one that didn't come
      // meanwhile: all there is to go by are its folder's times, which change as any other file comes or goes
      const known = before !== undefined && before.at <= since ? before.deps : {}
      const isStillMissing = (file: string) => known[file] === null && deps[file] === null
      // A time that's ahead says nothing: the clock was set back since, or it's another computer's
      const now = Date.now()
      const isMeanwhile = (time: number) => time > since && time < now + 1
      const moved = new Map<string, number>()
      const changed = files.some((file) => !isStillMissing(file) && isMeanwhile(changedAt(join(root, file), moved)))
      prepare()
      // A name of its own each time: the canvas keeps an image by its URL for good
      const hash = createHash('sha1').update(key).digest('hex').slice(0, 16)
      const name = `${hash}-${Date.now().toString(36)}${(++made).toString(36)}${IMAGE_TYPES[type] ?? '.webp'}`
      writeFileSync(join(folder, name), image)
      if (before !== undefined && before.image !== name) rmSync(join(folder, before.image), { force: true })
      const entry: Entry = { image: name, height: Math.round(Number(height)) || 0, deps, changed, at: Date.now() }
      entries.set(key, entry)
      save()
      return { image: name, height: entry.height, fresh: isFresh(entry, memo) }
    },

    prune(keep, now = Date.now()) {
      load()
      let removed = false
      const old = now - GONE_MS
      for (const [key, entry] of entries) {
        if (keep(designKeyOf(key)) || !(entry.at < old)) continue
        entries.delete(key)
        rmSync(join(folder, entry.image), { force: true })
        removed = true
      }
      if (removed) save()
    },

    imageFile(name) {
      return IMAGE_NAME.test(name) ? join(folder, name) : null
    },

    flush() {
      if (saveTimer !== null) write()
    },
  }
}

/**
 * When the file at a path was last written, or moved there, by itself or in a folder: a move leaves its mtime as it was.
 * With none there, when the nearest folder on the way to it last got or lost something, as it does when a file is deleted.
 * `moved`: what movedAt has said of each folder, as the files of a picture share most of theirs.
 */
function changedAt(path: string, moved: Map<string, number>): number {
  const folder = dirname(path)
  try {
    return Math.max(statSync(path).ctimeMs, movedAt(folder, moved))
  } catch {
    return folder === path ? 0 : changedAt(folder, moved)
  }
}

/** When a folder, or one it's in, was moved, which changes its ctime alone: what it gets or loses changes its mtime too. */
function movedAt(folder: string, moved: Map<string, number>): number {
  const known = moved.get(folder)
  if (known !== undefined) return known
  const { mtimeMs, ctimeMs } = statSync(folder)
  const outer = dirname(folder)
  const at = Math.max(ctimeMs > mtimeMs ? ctimeMs : 0, outer === folder ? 0 : movedAt(outer, moved))
  moved.set(folder, at)
  return at
}

/** A picture to make: of a design, in a system mode, at a scale, with a kind of scrollbars. */
export interface Job extends PictureAsk {
  id: string
  /** Its picture key (pictureKey). */
  key: string
  design: Design
  /** When a maker took it. */
  startedAt?: number
  /** It couldn't be made, and was given up on until its files change. */
  gaveUp?: boolean
}

export interface PictureQueue {
  /**
   * Pictures to make, first first: put before the ones already waiting. A picture being made, or
   * given up on, isn't asked again. Returns how many are new.
   */
  want(jobs: readonly Omit<Job, 'id'>[]): number
  /** The next picture to make, waiting `ms` for one (null when none came); `signal` stops the wait. */
  next(ms: number, signal?: AbortSignal): Promise<Job | null>
  /** A job being made (null when it isn't). */
  job(id: string): Job | null
  /**
   * A job made (ok) or that couldn't be made: returns it, or null when it wasn't being made. A picture
   * made while one of its files changed (`fresh`: false) is made again, unless that keeps happening.
   */
  done(id: string, ok: boolean, options?: { fresh?: boolean }): Job | null
  /** A job handed out that its maker couldn't take: waiting again, first. */
  giveBack(job: Job): void
  /** The makers are gone (their browser quit): the ones waiting get nothing, and what the others were making waits again, as a try that failed. */
  stopAll(): void
  /** Drops what's waiting (no browser can make it). */
  clear(): void
  /** Files changed: pictures given up on are tried again. */
  forgetFailures(): void
  idle(): boolean
  progress(): { done: number; total: number }
}

/**
 * The pictures to make, in order, and the ones being made. Makers (pages of the browser out of sight)
 * ask for the next one, then say it's done or couldn't be made. `onChange(progress)` hears every
 * change: `{ done, total }` of the pictures asked for since it was last idle.
 */
export function pictureQueue({ onChange = () => {} }: { onChange?: (progress: { done: number; total: number }) => void } = {}): PictureQueue {
  const pending: Job[] = [] // the first one next
  const working = new Map<string, Job>()
  const tries = new Map<string, number>() // picture key → pictures that couldn't be made
  const again = new Map<string, number>() // picture key → made again in a row, its files changing meanwhile
  const waiting = new Set<(job: Job | null) => void>() // makers waiting for a job
  let count = 0
  let done = 0
  let total = 0

  const changed = () => {
    if (pending.length === 0 && working.size === 0) {
      onChange({ done: total, total })
      done = 0
      total = 0
    } else {
      onChange({ done, total })
    }
  }

  function take(): Job | null {
    // A maker gone with its job: the job is tried again
    const now = Date.now()
    for (const job of [...working.values()]) if (now - (job.startedAt ?? now) > WORK_MS) finish(job.id, false, { quiet: true })
    const job = pending.shift()
    if (job === undefined) return null
    job.startedAt = Date.now()
    working.set(job.id, job)
    return job
  }

  function redo(job: Job): void {
    const times = (again.get(job.key) ?? 0) + 1
    again.set(job.key, times)
    if (times > AGAIN) return
    pending.push({ ...job, id: `${++count}` })
    total++
  }

  function serve(): void {
    for (const maker of [...waiting]) {
      if (pending.length === 0) break
      maker(take()!)
    }
  }

  function finish(id: string, ok: boolean, { quiet = false, fresh = true }: { quiet?: boolean; fresh?: boolean } = {}): Job | null {
    const job = working.get(id)
    if (job === undefined) return null
    working.delete(id)
    if (ok) {
      done++
      tries.delete(job.key)
      if (fresh) again.delete(job.key)
      else redo(job)
    } else {
      const failed = (tries.get(job.key) ?? 0) + 1
      tries.set(job.key, failed)
      if (failed < TRIES) pending.push(job)
      else {
        done++ // given up on until its files change
        job.gaveUp = true
      }
    }
    serve()
    if (!quiet) changed()
    return job
  }

  return {
    want(jobs) {
      const first: Job[] = []
      let added = 0
      for (const job of jobs) {
        if ((tries.get(job.key) ?? 0) >= TRIES || [...working.values()].some((other) => other.key === job.key)) continue
        const at = pending.findIndex((other) => other.key === job.key)
        if (at >= 0) first.push(...pending.splice(at, 1))
        else {
          first.push({ ...job, id: `${++count}` })
          added++
        }
      }
      if (first.length === 0) return 0
      pending.unshift(...first)
      total += added
      serve()
      changed()
      return added
    },

    next(ms, signal) {
      const job = take()
      if (job !== null) {
        changed()
        return Promise.resolve(job)
      }
      return new Promise((resolve) => {
        const maker = (found: Job | null) => {
          clearTimeout(timer)
          signal?.removeEventListener('abort', stop)
          waiting.delete(maker)
          if (found !== null) changed()
          resolve(found)
        }
        const stop = () => maker(null)
        const timer = setTimeout(stop, ms)
        signal?.addEventListener('abort', stop, { once: true })
        waiting.add(maker)
      })
    },

    job(id) {
      return working.get(String(id)) ?? null
    },

    done(id, ok, { fresh = true } = {}) {
      return finish(String(id), ok, { fresh })
    },

    giveBack(job) {
      if (!working.delete(job.id)) return
      pending.unshift(job)
      serve()
    },

    stopAll() {
      for (const maker of [...waiting]) maker(null)
      for (const id of [...working.keys()]) finish(id, false, { quiet: true })
    },

    clear() {
      pending.length = 0
      working.clear()
      changed()
    },

    forgetFailures() {
      tries.clear()
      again.clear()
    },

    idle() {
      return pending.length === 0 && working.size === 0
    },

    progress() {
      return { done, total }
    },
  }
}

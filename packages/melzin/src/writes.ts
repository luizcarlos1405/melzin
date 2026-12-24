// Files written more than once in a moment, as by a tool that empties a file and then writes it, or an
// editor that saves and then formats. Once Vite's watcher has told of a change to a file, it drops the
// changes of the next 50 ms. What read the file as it heard of it may have it half-written, and hears
// of nothing more: until the file is saved again, a stories file has no default export, and a frame
// shows an empty component.
//
// So the server follows each file it hears of to its last write. It notes what the file is as it hears
// of it, and looks at it again once the watcher no longer drops anything. A file that isn't as noted
// was written meanwhile, and the server tells of it again on the watcher itself, so everything that
// listens there hears of it: the story index, the canvas, and Vite's own module graph and hot updates.

import type { EventEmitter } from 'node:events'
import { readFileSync, statSync } from 'node:fs'

/** How long after it hears of a file the server looks at it again: a little longer than the watcher's 50 ms. */
const LOOK_MS = 60
/** How many times a look comes twice as long after as the one before: from the sixth, every 2 s or so. */
const MOST_DOUBLED = 5

/** A file the server heard of, until a look finds it as it was then. */
export interface Heard {
  /** What it was then (versionOf): undefined when it was gone. */
  version: string | undefined
  /** How many times in a row it has been told of again. */
  again: number
  /** What it said then, once it has been told of again. */
  text?: string | undefined
}

/**
 * How long after a file is heard of to look at it: twice as long each time it's told of again, up to
 * 2 s. The watcher then tells of a file still being written before the look comes, and puts it off, so
 * following it costs nothing until it's done.
 */
export function lookAfter(again: number): number {
  return LOOK_MS * 2 ** Math.min(again, MOST_DOUBLED)
}

/**
 * Whether a look finds a change to tell of. A file that's gone isn't one, as the watcher tells of a
 * file removed. Nor is one written again as it was, once it has been told of again: a plugin that
 * formats the file it hears of writes the same each time, and would otherwise be told of for good.
 */
export function isMissed(heard: Pick<Heard, 'version' | 'text'>, version: string | undefined, text: () => string | undefined): boolean {
  return version !== undefined && version !== heard.version && text() !== heard.text
}

/** Follows the files a watcher tells of to their last write, until it's closed. */
export function followWrites(watcher: EventEmitter): { close(): void } {
  const files = new Map<string, Heard & { timer: ReturnType<typeof setTimeout> }>()
  const hear = (path: string) => {
    const before = files.get(path)
    clearTimeout(before?.timer)
    const again = before?.again ?? 0
    files.set(path, { version: versionOf(path), again, text: again === 0 ? undefined : textOf(path), timer: setTimeout(look, lookAfter(again), path) })
  }
  const look = (path: string) => {
    const file = files.get(path)!
    if (!isMissed(file, versionOf(path), () => textOf(path))) {
      files.delete(path)
      return
    }
    file.again++
    // As the watcher tells of a change, but for its 50 ms. `hear` hears of it too, and looks again
    watcher.emit('change', path)
    watcher.emit('all', 'change', path)
  }
  // First of all that listen: a write that lands as one reads the file is then found, not noted
  watcher.prependListener('add', hear)
  watcher.prependListener('change', hear)
  return {
    close() {
      watcher.off('add', hear)
      watcher.off('change', hear)
      for (const { timer } of files.values()) clearTimeout(timer)
    },
  }
}

/** What tells a file's versions apart: when it was written, its size, and which file it is. Undefined when it's gone. */
function versionOf(path: string): string | undefined {
  try {
    const { mtimeMs, size, ino } = statSync(path)
    return `${mtimeMs} ${size} ${ino}`
  } catch {
    return undefined
  }
}

/** What a file says, a character for each byte. Undefined when it's gone. */
function textOf(path: string): string | undefined {
  try {
    return readFileSync(path, 'latin1')
  } catch {
    return undefined
  }
}

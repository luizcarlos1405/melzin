// `melzin shot`: saves a PNG of each story named, or of one element in it, for an AI agent to look at.
// The stories render afresh in Melzin's server, out of sight in headless Chrome (routes/shot.ts): this
// names them, asks for each picture, saves it and says where, with its size.

import { statSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import type { PageSaid } from '../canvas/core/inspector.ts'
import type { Design, Rect } from '../canvas/core/types.ts'
import { PAGE_TABS } from '../canvas/server/pages.ts'
import { SHOT_PATH } from '../routes/paths.ts'
import { addressOf, frameName, htmlFileOf, resolveTargets, storyOf } from './addresses.ts'
import { namesOption, parseCommand, portOption, SHARED, UsageError } from './args.ts'
import { postJson } from './http.ts'
import { CommandError, onDisk, readKnown, withServer } from './project.ts'
import { storyNote, type ModuleCause } from './said.ts'
import { shotNames, shotsFolder } from './shot-path.ts'
import { EXIT, exitCode, type Command } from './types.ts'

const HELP = `Usage: melzin shot <story…> [-s <selector>] [options]

Saves a PNG of a story, or of one element in it, and prints where, with its size: for an AI agent to
look at the design. The story renders afresh out of sight in headless Chrome, from the files as they
are now. Without -o, the PNG goes in the project's node_modules/.cache/melzin/shots, and a new shot of
the same story replaces it. -o names a .png file, or a folder for it to go in by that name: one that's
there, or a new one that ends with /.

It takes several in one call, which is faster than one at a time: each story named, at each size and
in each theme named, as in: melzin shot <story> <story> --size mobile,desktop --theme light,dark. A
stories file is each story in it, a view's file, like src/Poll.svelte, each story of it, and a folder
each one under it, but for those that show at none of the sizes and themes asked for. -o is then a
folder. One without the element asked for, or whose story fails, doesn't keep the others from being
saved. A name, a size or a theme that isn't there stops them all before any is taken, and so does a
name that shows at none of those sizes and themes.

The image is the frame's size: the size's width, and as tall as the story (the size's height for a
fullscreen story). An agent pays for an image by its area, so a part (-s) or a smaller image (--max)
costs less.

A story is its file and export: src/Poll.stories.ts:AsDesigned. Its id works too, and so does a
design's id from the canvas's address, which names the size and theme. An HTML design is its file.
To compare a direction with the current design, name both, the direction's by its view's file:
melzin shot src/Poll.stories.ts:AsDesigned explore/bold/src/Poll.svelte:AsDesigned.

Exits with 1 when it can't take a shot as asked (no such story, no element matches), 2 when it can't
reach Melzin, a browser or a story's page, or can't save a PNG: for several, with the worst of them.

Options:
  -s, --selector <css>  only this element: the first one the selector matches
      --size <names>    at these sizes: --size mobile,desktop (default: the story's first)
      --theme <names>   in these themes: --theme light,dark (default: the first)
      --max <px>        the image's longest side at most this many px (like --max 1000)
      --scale <n>       image px per CSS px (default 1; 2 for a sharper look at a detail)
  -o, --output <path>   where to save the PNG: a .png file, or a folder
      --port <n>        the running Melzin's port (default: found on 4321 to 4340)
      --config <file>   the config, for a Melzin started for the shot
      --json            where it went and its size, as JSON (a list for several)
  -h, --help            print this help`

const OPTIONS = {
  ...SHARED,
  selector: { type: 'string', short: 's' },
  size: { type: 'string', multiple: true },
  theme: { type: 'string', multiple: true },
  max: { type: 'string' },
  scale: { type: 'string' },
  output: { type: 'string', short: 'o' },
} as const

/** The sharpest a shot can be: more makes images too big to be worth it. */
const MAX_SCALE = 4

/** What the server answers for a shot (routes/shot.ts). */
interface Shot {
  png: string
  width: number
  height: number
  box: Rect
  scale: number
  matches: number
  said: PageSaid | null
  cause: ModuleCause | null
}

/** What came of a design's shot: what was saved and where, or why there's none. `note`: on a story that stopped, or wasn't done. */
type Outcome = { design: Design; note?: string | undefined } & ({ path: string; shot: Shot } | { error: string; exit: 1 | 2 })

export const command: Command = {
  name: 'shot',
  summary: 'saves a PNG of a story, or of one element in it',
  help: HELP,
  run: (argv, context) =>
    exitCode('shot', context, async () => {
      const { values, positionals } = parseCommand(argv, OPTIONS)
      if (values.help) {
        context.out(HELP)
        return EXIT.ok
      }
      // An empty name would be the folder it runs in, and so every story
      if (positionals.length === 0 || positionals.some((name) => name.trim() === '')) throw new UsageError('name a story to shoot, like src/Poll.stories.ts:AsDesigned')
      if (values.selector !== undefined && values.selector.trim() === '') throw new UsageError('--selector needs a CSS selector')
      const { selector } = values
      const sizes = namesOption(values.size, '--size', 'mobile,desktop')
      const themes = namesOption(values.theme, '--theme', 'dark')
      const output = outputOption(values.output, context.cwd)
      const max = maxOption(values.max)
      const scale = scaleOption(values.scale)
      const port = portOption(values.port)
      const where = { ...(values.config === undefined ? {} : { config: values.config }), ...(port === undefined ? {} : { port }) }

      return withServer(context, { ...where, start: true, browser: true }, async (server) => {
        const known = await readKnown(server, context.signal)
        const wanted = { first: true, ...(sizes === undefined ? {} : { sizes }), ...(themes === undefined ? {} : { themes }) }
        const resolution = resolveTargets(positionals, { ...known, onDisk: onDisk(positionals, server.root, context.cwd) }, context.cwd, wanted)
        if ('error' in resolution) throw resolution.exit === 2 ? new UsageError(resolution.error) : new CommandError(resolution.error, 1)
        const { designs } = resolution
        const several = designs.length > 1
        if (several && output !== undefined && !output.folder) throw new UsageError(`--output must be a folder for ${designs.length} shots, and '${values.output}' is a file (a new folder ends with /)`)

        const names = shotNames(designs.map((design) => ({ name: storyOf(design, known)?.id ?? htmlFileOf(design) ?? design.id, selector, size: design.size, theme: design.theme })))
        const shoot = async (design: Design, at: number): Promise<Outcome> => {
          const asked = { design: design.id, ...(selector === undefined ? {} : { selector }), ...(scale === undefined ? {} : { scale }), ...(max === undefined ? {} : { max }) }
          const { status, body } = await postJson<Partial<Shot>>(new URL(SHOT_PATH, server.url), asked, context.signal)
          if (status !== 200) {
            const error = errorOf(body) ?? `${server.url} answered ${status}`
            const exit = status === 404 || status === 422 ? 1 : 2
            // No browser, or worse: the others would go no better. One page that doesn't answer (504) says nothing of theirs
            if (exit === 2 && status !== 504) throw new CommandError(error, exit)
            // An element it couldn't shoot: in a story that didn't load, say
            return { design, error, exit, note: storyNote(body.said, body.cause) }
          }
          const shot = body as Shot
          const named = names[at]!
          const path = output === undefined ? join(shotsFolder(server.root), named) : output.folder ? join(output.path, named) : output.path
          const unsaved = await save(path, Buffer.from(shot.png, 'base64'), context.cwd)
          if (unsaved !== undefined) return { design, error: unsaved, exit: 2 }
          return { design, path, shot, note: storyNote(shot.said, shot.cause, 'the shot shows') }
        }
        const outcomes = await atMost(PAGE_TABS, designs, shoot)

        const saved: object[] = []
        for (const outcome of outcomes) {
          const { design, note } = outcome
          const story = storyOf(design, known)
          const file = htmlFileOf(design)
          const name = story === undefined ? (file ?? design.id) : addressOf(story)
          const frame = frameName(design)
          const title = `${name}${frame === '' ? '' : ` at ${frame}`}`
          // Among several, stderr's lines say which one they're on
          const on = several ? `${title}: ` : ''
          if (note !== undefined) context.err(`melzin shot: note: ${on}${note}`)
          if ('error' in outcome) {
            context.err(`melzin shot: ${on}${outcome.error}`)
            continue
          }
          const { path, shot } = outcome
          if (values.json) {
            saved.push({
              path,
              story: story === undefined ? null : name,
              file: story?.file ?? file ?? null,
              design: design.id,
              size: design.size ?? null,
              theme: design.theme ?? null,
              selector: selector ?? null,
              matches: shot.matches,
              width: shot.width,
              height: shot.height,
              box: shot.box,
              scale: shot.scale,
              status: shot.said?.status ?? null,
            })
          } else {
            const part = selector === undefined ? '' : `, ${selector}${shot.matches > 1 ? ` (the first of ${shot.matches} matches)` : ''}`
            context.out(`${title}${part}: ${shownPath(path, context.cwd)} (${shot.width} × ${shot.height})`)
          }
        }
        if (values.json && (several || saved.length > 0)) context.out(JSON.stringify(several ? saved : saved[0], null, 2))
        return Math.max(EXIT.ok, ...outcomes.map((outcome) => ('error' in outcome ? outcome.exit : EXIT.ok)))
      })
    }),
}

/**
 * Does the work on each item, `most` at once, and resolves to what came of each, in order. An error
 * stops it: no more are started. Asked for all at once, those at the end of many would wait in the
 * server's queue for longer than fetch waits for an answer, which is 5 minutes.
 */
async function atMost<T, R>(most: number, items: readonly T[], work: (item: T, at: number) => Promise<R>): Promise<R[]> {
  const results: R[] = []
  let next = 0
  const one = async () => {
    while (next < items.length) {
      const at = next++
      try {
        results[at] = await work(items[at]!, at)
      } catch (error) {
        next = items.length
        throw error
      }
    }
  }
  await Promise.all(Array.from({ length: most }, one))
  return results
}

/**
 * Where -o says to save the PNG: a .png file, or a folder for it, one that's there or a new one that
 * ends with a slash.
 */
function outputOption(value: string | undefined, cwd: string): { path: string; folder: boolean } | undefined {
  if (value === undefined) return undefined
  if (value.trim() === '') throw new UsageError('--output needs a .png file or a folder')
  const path = resolve(cwd, value)
  if (/[\\/]$/.test(value) || isFolder(path)) return { path, folder: true }
  if (extname(path).toLowerCase() !== '.png') throw new UsageError(`--output must be a .png file or a folder, and '${value}' is neither (a new folder ends with /)`)
  return { path, folder: false }
}

function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/**
 * Saves the PNG, and its folder when it isn't there, or resolves to why it can't be written, in a line.
 * A folder that can't be made stops them all, since the others go in it too, and the line names it:
 * "couldn't save shots/a.png: file already exists (shots)".
 */
async function save(path: string, png: Buffer, cwd: string): Promise<string | undefined> {
  try {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, png)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    // Node's "EACCES: permission denied, open '/a.png'", in its few words
    const why = /^[A-Z]+: ([^,\n]+)/.exec(message)?.[1] ?? message.split('\n')[0]
    const line = `couldn't save ${shownPath(path, cwd)}: ${why}`
    const at = (error as { path?: unknown }).path
    if (typeof at !== 'string' || resolve(cwd, at) === path) return line
    throw new CommandError(`${line} (${shownPath(resolve(cwd, at), cwd)})`, 2)
  }
}

/** --max's value: a whole number of px above 0. */
function maxOption(value: string | undefined): number | undefined {
  if (value === undefined) return undefined
  const max = Number(value)
  if (!/^\d+$/.test(value.trim()) || max < 1) throw new UsageError(`--max must be a whole number of px, like 1000, and '${value}' isn't one`)
  return max
}

/** --scale's value: a number above 0, at most MAX_SCALE. */
function scaleOption(value: string | undefined): number | undefined {
  if (value === undefined) return undefined
  const scale = Number(value)
  if (value.trim() === '' || !Number.isFinite(scale) || scale <= 0 || scale > MAX_SCALE) {
    throw new UsageError(`--scale must be a number above 0 and at most ${MAX_SCALE}, like 2, and '${value}' isn't one`)
  }
  return scale
}

/** The server's word on what went wrong: its answer's `error`. */
function errorOf(body: unknown): string | undefined {
  const error = body !== null && typeof body === 'object' ? (body as { error?: unknown }).error : undefined
  return typeof error === 'string' && error !== '' ? error : undefined
}

/** A path from the cwd when it's inside it, else as it is. */
function shownPath(path: string, cwd: string): string {
  const from = relative(cwd, path)
  return from === '' || from.startsWith('..') || isAbsolute(from) ? path : from
}

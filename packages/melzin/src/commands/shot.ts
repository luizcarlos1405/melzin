// `melzin shot`: saves a PNG of a story, or of one element in it, for an AI agent to look at. The story
// renders afresh in Melzin's server, out of sight in headless Chrome (routes/shot.ts): this names the
// story, asks for the picture, saves it and says where, with its size.

import { statSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import type { PageSaid } from '../canvas/core/inspector.ts'
import type { Rect } from '../canvas/core/types.ts'
import { SHOT_PATH } from '../routes/paths.ts'
import { addressOf, frameName, htmlFileOf, resolveTargets, storyOf } from './addresses.ts'
import { parseCommand, portOption, SHARED, UsageError } from './args.ts'
import { postJson } from './http.ts'
import { CommandError, readKnown, withServer } from './project.ts'
import { storyNote, type ModuleCause } from './said.ts'
import { shotName, shotsFolder } from './shot-path.ts'
import { EXIT, exitCode, type Command } from './types.ts'

const HELP = `Usage: melzin shot <story> [-s <selector>] [options]

Saves a PNG of a story, or of one element in it, and prints where, with its size: for an AI agent to
look at the design. The story renders afresh out of sight in headless Chrome, from the files as they
are now. Without -o, the PNG goes in the project's node_modules/.cache/melzin/shots, and a new shot of
the same story replaces it. -o names a .png file, or a folder for it to go in by that name: one that's
there, or a new one that ends with /.

The image is the frame's size: the size's width, and as tall as the story (the size's height for a
fullscreen story). An agent pays for an image by its area, so a part (-s) or a smaller image (--max)
costs less.

A story is its file and export: src/Poll.stories.ts:AsDesigned. Its id works too, and so does a
design's id from the canvas's address, which names the size and theme. An HTML design is its file.

Exits with 1 when it can't take the shot as asked (no such story, no element matches), 2 when it
can't reach Melzin, a browser or the story's page, or can't save the PNG.

Options:
  -s, --selector <css>  only this element: the first one the selector matches
      --size <name>     at this size (default: the story's first, like mobile)
      --theme <name>    in this theme (default: the first)
      --max <px>        the image's longest side at most this many px (like --max 1000)
      --scale <n>       image px per CSS px (default 1; 2 for a sharper look at a detail)
  -o, --output <path>   where to save the PNG: a .png file, or a folder
      --port <n>        the running Melzin's port (default: found on 4321 to 4340)
      --config <file>   the config, for a Melzin started for the shot
      --json            where it went and its size, as JSON
  -h, --help            print this help`

const OPTIONS = {
  ...SHARED,
  selector: { type: 'string', short: 's' },
  size: { type: 'string' },
  theme: { type: 'string' },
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
      if (positionals.length !== 1) throw new UsageError(positionals.length === 0 ? 'name a story to shoot, like src/Poll.stories.ts:AsDesigned' : `name one story, not ${positionals.length}`)
      if (values.selector !== undefined && values.selector.trim() === '') throw new UsageError('--selector needs a CSS selector')
      const { selector } = values
      const output = outputOption(values.output, context.cwd)
      const max = maxOption(values.max)
      const scale = scaleOption(values.scale)
      const port = portOption(values.port)
      const where = { ...(values.config === undefined ? {} : { config: values.config }), ...(port === undefined ? {} : { port }) }

      return withServer(context, { ...where, start: true, browser: true }, async (server) => {
        const known = await readKnown(server, context.signal)
        const wanted = { one: true, ...(values.size === undefined ? {} : { sizes: [values.size] }), ...(values.theme === undefined ? {} : { themes: [values.theme] }) }
        const resolution = resolveTargets(positionals, known, context.cwd, wanted)
        if ('error' in resolution) throw resolution.exit === 2 ? new UsageError(resolution.error) : new CommandError(resolution.error, 1)
        const design = resolution.designs[0]!
        const asked = { design: design.id, ...(selector === undefined ? {} : { selector }), ...(scale === undefined ? {} : { scale }), ...(max === undefined ? {} : { max }) }
        const answer = await postJson<Shot | { error?: unknown; said?: PageSaid | null; cause?: ModuleCause | null }>(new URL(SHOT_PATH, server.url), asked, context.signal)
        if (answer.status !== 200) {
          // An element it couldn't shoot: in a story that didn't load, say
          const { said, cause } = answer.body as Partial<Shot>
          const note = storyNote(said, cause)
          if (note !== undefined) context.err(`melzin shot: note: ${note}`)
          throw new CommandError(errorOf(answer.body) ?? `${server.url} answered ${answer.status}`, answer.status === 404 || answer.status === 422 ? 1 : 2)
        }
        const shot = answer.body as Shot

        const story = storyOf(design, known)
        const file = htmlFileOf(design)
        const named = shotName({ name: story?.id ?? file ?? design.id, selector, size: design.size, theme: design.theme })
        const path = output === undefined ? join(shotsFolder(server.root), named) : output.folder ? join(output.path, named) : output.path
        await save(path, Buffer.from(shot.png, 'base64'), context.cwd)

        const note = storyNote(shot.said, shot.cause, 'the shot shows')
        if (note !== undefined) context.err(`melzin shot: note: ${note}`)
        const name = story === undefined ? (file ?? design.id) : addressOf(story)
        if (values.json) {
          const about = {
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
          }
          context.out(JSON.stringify(about, null, 2))
        } else {
          const frame = frameName(design)
          const part = selector === undefined ? '' : `, ${selector}${shot.matches > 1 ? ` (the first of ${shot.matches} matches)` : ''}`
          context.out(`${name}${frame === '' ? '' : ` at ${frame}`}${part}: ${shownPath(path, context.cwd)} (${shot.width} × ${shot.height})`)
        }
        return EXIT.ok
      })
    }),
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
 * Saves the PNG, and its folder when it isn't there. What goes wrong is a line, with the file it
 * happened to when that's another: "couldn't save shots/a.png: file already exists (shots)".
 */
async function save(path: string, png: Buffer, cwd: string): Promise<void> {
  try {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, png)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    // Node's "EACCES: permission denied, open '/a.png'", in its few words
    const why = /^[A-Z]+: ([^,\n]+)/.exec(message)?.[1] ?? message.split('\n')[0]
    const at = (error as { path?: unknown }).path
    throw new CommandError(`couldn't save ${shownPath(path, cwd)}: ${why}${typeof at === 'string' && resolve(cwd, at) !== path ? ` (${shownPath(resolve(cwd, at), cwd)})` : ''}`, 2)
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

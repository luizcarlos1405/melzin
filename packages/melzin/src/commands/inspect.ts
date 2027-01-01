// `melzin inspect`: prints a story's elements as text, a row each, with their selectors, boxes, text
// and styles and what the check finds wrong with them, for an AI agent to read sizes, positions and
// gaps as numbers. The story renders afresh in Melzin's server, out of sight in headless Chrome
// (routes/inspect.ts): this names the story, asks for the rows and prints them.

import type { Inspection, PageSaid } from '../canvas/core/inspector.ts'
import { INSPECT_PATH } from '../routes/paths.ts'
import { addressOf, frameName, htmlFileOf, resolveTargets, storyOf } from './addresses.ts'
import { listOption, namesOption, parseCommand, portOption, SHARED, UsageError } from './args.ts'
import { postJson } from './http.ts'
import { CommandError, onDisk, readKnown, withServer } from './project.ts'
import { storyNote, type ModuleCause } from './said.ts'
import { list } from './text.ts'
import { EXIT, exitCode, type Command } from './types.ts'

const HELP = `Usage: melzin inspect <story> [selector] [options]

Prints a story's elements as text, one row each, for an AI agent to read sizes, positions and gaps
as numbers, and the structure without reading the files. Each row has the selector that finds the
element (for shot -s), its box (x,y width×height, in CSS px), a bit of its text, the computed
styles asked for, and what melzin check finds wrong with it (text cut off or spilling out, content
past the frame's edge, low contrast).

With a selector, it prints that element and what's in it, 3 levels deep. Without one, it prints the
story's outline: its landmarks, headings, lists, tables, forms and buttons, a dialog it adds to the
page's body too. At most 60 rows, then how many more.

A story is its file and export: src/Poll.stories.ts:AsDesigned. A view with just one goes by its own
file too: src/Poll.svelte.

Exits with 1 when it can't inspect as asked (no such story, no element matches), 2 when it can't
reach Melzin, a browser or the story's page.

Options:
  -s, --selector <css>  that element and what's in it (or give it after the story)
      --styles <names>  computed styles to give for each element: --styles font-size,gap,color
      --depth <n>       levels below the element (default 3)
      --size <name>     at this size (default: the story's first)
      --theme <name>    in this theme (default: the first)
      --port <n>        the running Melzin's port (default: found on 4321 to 4340)
      --config <file>   the config, for a Melzin started for the inspection
      --json            the rows as JSON
  -h, --help            print this help`

const OPTIONS = {
  ...SHARED,
  selector: { type: 'string', short: 's' },
  styles: { type: 'string' },
  depth: { type: 'string' },
  size: { type: 'string', multiple: true },
  theme: { type: 'string', multiple: true },
} as const

/** What the server answers for an inspection (routes/inspect.ts). */
type Answer = Inspection & { width: number; height: number; said: PageSaid | null; cause: ModuleCause | null }

export const command: Command = {
  name: 'inspect',
  summary: "prints a story's elements: their selectors, boxes, text and styles",
  help: HELP,
  run: (argv, context) =>
    exitCode('inspect', context, async () => {
      const { values, positionals } = parseCommand(argv, OPTIONS)
      if (values.help) {
        context.out(HELP)
        return EXIT.ok
      }
      if (positionals.length === 0) throw new UsageError('name a story to inspect, like src/Poll.stories.ts:AsDesigned')
      if (positionals.length > 2) throw new UsageError(`name one story and one selector, not ${positionals.length} things`)
      if (positionals.length === 2 && values.selector !== undefined) throw new UsageError('give the selector once: after the story, or with -s')
      const selector = positionals[1] ?? values.selector
      if (selector !== undefined && selector.trim() === '') throw new UsageError('--selector needs a CSS selector')
      const styles = listOption(values.styles)
      if (styles !== undefined && styles.length === 0) throw new UsageError('--styles needs the names of styles, like --styles font-size,gap')
      const depth = depthOption(values.depth)
      const sizes = oneName(values.size, '--size', 'mobile')
      const themes = oneName(values.theme, '--theme', 'dark')
      const port = portOption(values.port)
      const where = { ...(values.config === undefined ? {} : { config: values.config }), ...(port === undefined ? {} : { port }) }

      return withServer(context, { ...where, start: true, browser: true }, async (server) => {
        const known = await readKnown(server, context.signal)
        const wanted = { one: true, ...(sizes === undefined ? {} : { sizes }), ...(themes === undefined ? {} : { themes }) }
        const names = positionals.slice(0, 1)
        const resolution = resolveTargets(names, { ...known, onDisk: onDisk(names, server.root, context.cwd) }, context.cwd, wanted)
        if ('error' in resolution) throw resolution.exit === 2 ? new UsageError(resolution.error) : new CommandError(resolution.error, 1)
        const design = resolution.designs[0]!
        const asked = { design: design.id, ...(selector === undefined ? {} : { selector }), ...(styles === undefined ? {} : { styles }), ...(depth === undefined ? {} : { depth }) }
        const answer = await postJson<Answer | { error?: unknown; said?: PageSaid | null; cause?: ModuleCause | null }>(new URL(INSPECT_PATH, server.url), asked, context.signal)
        // Also when it found no element: in a story that didn't load, say
        const note = storyNote((answer.body as Partial<Answer>).said, (answer.body as Partial<Answer>).cause)
        if (note !== undefined) context.err(`melzin inspect: note: ${note}`)
        if (answer.status !== 200) throw new CommandError(errorOf(answer.body) ?? `${server.url} answered ${answer.status}`, answer.status === 404 ? 1 : 2)
        const { said, cause: _, ...inspection } = answer.body as Answer
        const story = storyOf(design, known)
        const file = htmlFileOf(design)
        const name = story === undefined ? (file ?? design.id) : addressOf(story)
        if (values.json) {
          const about = {
            story: story === undefined ? null : name,
            file: story?.file ?? file ?? null,
            design: design.id,
            size: design.size ?? null,
            theme: design.theme ?? null,
            status: said?.status ?? null,
            ...inspection,
          }
          context.out(JSON.stringify(about, null, 2))
        } else {
          context.out(formatInspection(name, frameName(design), inspection))
        }
        return EXIT.ok
      })
    }),
}

/** --size's or --theme's name, in a list: one, where shot takes several. */
function oneName(values: readonly string[] | undefined, option: string, example: string): string[] | undefined {
  const names = namesOption(values, option, example)
  if (names !== undefined && names.length > 1) throw new UsageError(`${option} takes one name here, not ${list(names)}`)
  return names
}

/**
 * The rows as text: what was inspected, then a line for each element, indented by its depth, with
 * the selector that finds it, its box (x,y width×height), its text, the styles asked for and what's
 * wrong with it:
 *
 *   src/Poll.stories.ts:AsDesigned at mobile (390 × 612): .option (the first of 3 matches)
 *   li.option:nth-child(1)  16,148 358×56  "Pizza 42%"  font-size: 16px; gap: 8px
 *     li.option:nth-child(1) .label  72,164 200×24  "Pizza"  font-size: 16px; gap: normal
 */
export function formatInspection(name: string, frame: string, inspection: Inspection & { width: number; height: number }): string {
  const { kind, selector, matches = 0, rows, more, width, height } = inspection
  const what =
    kind === 'element'
      ? `${selector}${matches > 1 ? ` (the first of ${matches} matches)` : ''}`
      : kind === 'outline'
        ? 'its outline (landmarks, headings, lists, tables, forms and buttons)'
        : 'its first levels (it has no landmarks or headings to outline)'
  const lines = [`${name}${frame === '' ? '' : ` at ${frame}`} (${width} × ${height}): ${what}`]
  for (const row of rows) {
    const parts = [`${'  '.repeat(row.depth)}${row.selector}`, `${row.x},${row.y} ${row.width}×${row.height}`]
    if (row.text !== undefined) parts.push(`"${row.text}"`)
    if (row.styles !== undefined) parts.push(Object.entries(row.styles).map(([style, value]) => `${style}: ${value || '-'}`).join('; '))
    if (row.problems !== undefined && row.problems.length > 0) parts.push(`! ${row.problems.join('; ')}`)
    lines.push(parts.join('  '))
  }
  if (rows.length === 0) lines.push('nothing shows in it')
  if (more > 0) lines.push(`and ${more} more (a selector, or a smaller --depth, lists fewer)`)
  return lines.join('\n')
}

/** --depth's value: a whole number of levels. */
function depthOption(value: string | undefined): number | undefined {
  if (value === undefined) return undefined
  if (!/^\d+$/.test(value.trim())) throw new UsageError(`--depth must be a whole number of levels, like 3, and '${value}' isn't one`)
  return Number(value)
}

/** The server's word on what went wrong: its answer's `error`. */
function errorOf(body: unknown): string | undefined {
  const error = body !== null && typeof body === 'object' ? (body as { error?: unknown }).error : undefined
  return typeof error === 'string' && error !== '' ? error : undefined
}

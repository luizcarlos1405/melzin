// `melzin state`: says what the canvas open in a browser shows, for an AI agent to know what the
// person means by "this": the story selected, at its size and theme, the element picked in it and
// where it's written, the search, and the sizes, themes and files hidden. Each canvas tells its server what it shows (see
// canvas/server/tabs.ts), and with several open, the one used last answers, whichever Melzin it's on,
// of those running for the project or for a folder above it. It never starts a server: only a canvas the
// person has open can say what they're looking at.

import type { StateReport } from '../canvas/core/pick.ts'
import type { Board, Design } from '../canvas/core/types.ts'
import { BOARD_PATH, STATE_PATH } from '../canvas/paths.ts'
import { usedLast, type Current } from '../canvas/server/tabs.ts'
import { INDEX_JSON_PATH } from '../html.ts'
import { addressOf, htmlFileOf, knownOf, storyOf, type IndexJson, type Known } from './addresses.ts'
import { parseCommand, portOption, SHARED, UsageError } from './args.ts'
import { getJson } from './http.ts'
import { projectRoot, runningServers, type UsedServer } from './project.ts'
import { list } from './text.ts'
import { CommandError, EXIT, exitCode, type Command } from './types.ts'

const HELP = `Usage: melzin state [options]

Prints what the canvas shows in the browser: the story selected, with its size and theme; the
element picked in it (a click inside the selected design picks the element under the pointer), and
the line it's written on; the search; and the sizes, themes and files hidden. It's for an AI agent to know what the person means
by "this" or "the selected one". With several tabs open, it reads the one used last, on any of the
Melzins running for the project, or for a folder above it.

Exits with 2 when no Melzin is running there, or no canvas is open in a browser.

Options:
      --port <n>  the running Melzin's port (default: all found on 4321 to 4340)
      --json      as JSON
  -h, --help      print this help`

const OPTIONS = {
  port: SHARED.port,
  json: SHARED.json,
  help: SHARED.help,
} as const

/** What `melzin state` prints, as --json gives it. */
export interface StateResult {
  /** Where the Melzin whose canvas this is runs. */
  url: string
  /** The tabs that have the canvas open, on all the Melzins for the project: the one used last answers. */
  open: number
  /**
   * The design selected: its story (src/Poll.stories.ts:AsDesigned), or null for an HTML design; its
   * file (the story file, or the HTML design's); its id on the canvas, and its name there; its size
   * and theme; and its frame's size now, a page's measured height.
   */
  selected: {
    story: string | null
    file: string | null
    design: string
    name: string
    size: string | null
    theme: string | null
    width: number
    height: number
  } | null
  /** The element picked, and where it's written (`src/Poll.svelte:47:5`), or null when its page doesn't say, as an HTML design's doesn't. */
  element: { selector: string; text: string; source: string | null } | null
  /** The search's words, in lower case and without accents. */
  search: string
  /** The sizes and themes the menus hide, and the files (an HTML design's section, by its name) hidden from the canvas. */
  hidden: { sizes: string[]; themes: string[]; sections: string[] }
}

export const command: Command = {
  name: 'state',
  summary: 'says what the canvas shows: the story selected and the element picked in it',
  help: HELP,
  run: (argv, context) =>
    exitCode('state', context, async () => {
      const { values, positionals } = parseCommand(argv, OPTIONS)
      if (values.help) {
        context.out(HELP)
        return EXIT.ok
      }
      if (positionals.length > 0) throw new UsageError(`it takes no arguments, and got '${positionals[0]}'`)
      const port = portOption(values.port)
      const servers = await runningServers(context, port === undefined ? {} : { port })
      const { root, result } = await readState(servers, context.signal)
      context.out(values.json ? JSON.stringify(result, null, 2) : formatState(result))
      // Both hold the cwd, so the shorter path is the one above
      const project = projectRoot(context.cwd)
      if (root.length < project.length) context.err(`melzin: note: this is the canvas of ${root}, which its paths are from, and this project is ${project}`)
      return EXIT.ok
    }),
}

/**
 * What the canvas used last shows, of those open on the Melzins running for the project, with its
 * story named, and the root of the project it's of: an error (exit 2) when no canvas is open, or none
 * has said yet.
 */
async function readState(servers: readonly UsedServer[], signal: AbortSignal): Promise<{ root: string; result: StateResult }> {
  const answers = await Promise.all(servers.map((server) => askState(server, signal)))
  const open = answers.reduce((sum, { shown }) => sum + shown.open, 0)
  if (open === 0) throw new CommandError(`Melzin runs at ${list(servers.map((server) => server.url))}, but no canvas is open: open it in a browser`, 2)
  const told = answers.flatMap(({ server, shown }) => (shown.state === null ? [] : [{ server, state: shown.state, usedAt: shown.usedAt, toldAt: shown.toldAt }]))
  const last = usedLast(told)
  if (last === undefined) {
    const at = answers.filter(({ shown }) => shown.open > 0).map(({ server }) => server.url)
    throw new CommandError(`Melzin runs at ${list(at)}, but the canvas open hasn't said what it shows yet: try again in a moment`, 2)
  }
  const { server, state } = last
  const [index, board] = await Promise.all([
    getJson<IndexJson>(new URL(INDEX_JSON_PATH, server.url), signal),
    getJson<Board>(new URL(BOARD_PATH, server.url), signal),
  ])
  for (const answer of [index, board]) {
    if (answer.status !== 200) throw new CommandError(`${server.url} answered ${answer.status} when asked what the canvas shows`, 2)
  }
  return { root: server.root, result: stateResult(server.url, open, state, knownOf(server.root, index.body, board.body), board.body) }
}

/** What a Melzin's canvases show: the tabs open, and the report of the one used last, with when it was used. */
async function askState(server: UsedServer, signal: AbortSignal): Promise<{ server: UsedServer; shown: Current }> {
  const shown = await getJson<Current>(new URL(STATE_PATH, server.url), signal)
  if (shown.status !== 200) throw new CommandError(`${server.url} answered ${shown.status} when asked what the canvas shows`, 2)
  return { server, shown: shown.body }
}

/** The report of the tab used last, with its story and files named from what the server knows. */
export function stateResult(url: string, open: number, report: StateReport, known: Known, board: Pick<Board, 'sections'>): StateResult {
  const { selected } = report
  let shown: StateResult['selected'] = null
  if (selected !== null) {
    // The design as the canvas had it: its address names its story, even if the board changed since
    const design: Design = { id: selected.id, url: selected.url, name: selected.name, section: '', width: selected.width }
    const story = storyOf(design, known)
    shown = {
      story: story === undefined ? null : addressOf(story),
      file: story?.file ?? htmlFileOf(design) ?? null,
      design: selected.id,
      name: selected.name,
      size: selected.size ?? null,
      theme: selected.theme ?? null,
      width: selected.width,
      height: selected.height,
    }
  }
  return {
    url,
    open,
    selected: shown,
    element: report.element === null ? null : { selector: report.element.selector, text: report.element.text, source: report.element.source ?? null },
    search: report.search,
    hidden: { sizes: report.hidden.sizes, themes: report.hidden.themes, sections: report.hidden.sections.map((id) => sectionName(id, known, board)) },
  }
}

/**
 * What the canvas shows, in a few lines:
 *
 *   selected: src/Poll.stories.ts:LongQuestion at mobile (390 × 712)
 *   element: .question "What should we have for the team lunch…" (src/Poll.svelte:47:5)
 *   search: "long" · hidden: tablet
 */
export function formatState(result: StateResult): string {
  const lines: string[] = []
  const { selected, element } = result
  if (selected === null) {
    lines.push('selected: nothing')
  } else {
    const frame = [selected.size, selected.theme].filter((name) => name !== null).join(' · ')
    const at = selected.story !== null && frame !== '' ? ` at ${frame}` : ''
    lines.push(`selected: ${selected.story ?? selected.file ?? selected.design}${at} (${selected.width} × ${selected.height})`)
  }
  if (element !== null) lines.push(`element: ${element.selector}${element.text === '' ? '' : ` "${element.text}"`}${element.source === null ? '' : ` (${element.source})`}`)
  const hidden = [...result.hidden.sizes, ...result.hidden.themes, ...result.hidden.sections]
  const narrowed = [...(result.search === '' ? [] : [`search: "${result.search}"`]), ...(hidden.length === 0 ? [] : [`hidden: ${list(hidden)}`])]
  if (narrowed.length > 0) lines.push(narrowed.join(' · '))
  if (result.open > 1) lines.push(`(${result.open} tabs have the canvas open: this is the one used last)`)
  return lines.join('\n')
}

/** A section hidden from the canvas, by what names it: where its stories are, as said under its title, else its name there. */
function sectionName(id: string, known: Known, board: Pick<Board, 'sections'>): string {
  const section = board.sections.find((section) => section.id === id)
  const hasStories = known.designs.some((design) => design.section === id && storyOf(design, known) !== undefined)
  return (hasStories ? section?.description : section?.name) || id
}

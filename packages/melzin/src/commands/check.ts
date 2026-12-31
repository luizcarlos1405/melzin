// `melzin check`: renders every story out of sight, at each size and in each theme, checks the
// isolation rules in their views, and says what's wrong, for an AI agent or CI. It asks the Melzin
// running for the project (or one it starts out of sight) what it shows, has it check the designs named
// (routes/check.ts: each loads in a tab of the server's headless browser) and the rules in their views,
// and reports what it found (check-report.ts). With --changed, git says which files changed (git.ts),
// and the server which designs those touch (routes/changed.ts): only those are checked. With --staged,
// the files staged, and the server also says which designs load the files on disk that aren't as
// staged: when one it would check does, the check stops, since it reads the disk. A direction's designs
// that the commit doesn't have are left out.

import { existsSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { BOARD_PATH } from '../canvas/paths.ts'
import type { Board, Design } from '../canvas/core/types.ts'
import { INDEX_JSON_PATH } from '../html.ts'
import { VERSION } from '../package.ts'
import type { Loaders } from '../changes/touched.ts'
import type { ChangedJson } from '../routes/changed.ts'
import type { CheckLine } from '../routes/check.ts'
import { CHANGED_PATH, CHECK_PATH, RULES_PATH, VIEWS_PATH } from '../routes/paths.ts'
import type { ViewsJson } from '../routes/views.ts'
import type { RulesJson } from '../rules/types.ts'
import { addressOf, knownOf, pathsNamed, resolveTargets, storyOf, touchedOf, withoutDrafts, type IndexJson, type Known, type KnownView, type Wanted } from './addresses.ts'
import { namesOption, parseCommand, portOption, SHARED, UsageError } from './args.ts'
import { buildReport, exitCodeOf, filesChanged, formatCheck, type ChangedReport, type FrameOutcome } from './check-report.ts'
import { changedSince, committedIn, stagedChanges, type Changed, type Staged, type Unstaged } from './git.ts'
import { getJson, HttpError, postJson, postLines } from './http.ts'
import { CommandError, projectRoot, withServer, type UsedServer } from './project.ts'
import { list } from './text.ts'
import { EXIT, exitCode, type Command, type CommandContext } from './types.ts'

const HELP = `Usage: melzin check [stories, files or folders…] [options]

Renders each story at each size and in each theme, out of sight in headless Chrome, and says what's
wrong, in a few lines of text: a story that doesn't load (with Vite's reason: the file, line and
error), throws while rendering or fails its play function; script errors and console.error; files
that aren't there; fonts that didn't load; content cut at the frame's edge, text cut off or spilling
out of its box. Notes, which don't fail the check, say when content goes on below a fullscreen
story's frame and when text is too close in color to its background (WCAG AA). It doesn't
type-check: svelte-check does that.

It also looks for what each view can't hold. In one story of each file, AsDesigned or else the
first, at each size, it renders the story again with longer texts, no items, one and many, and
values left out or changed as the props' types allow, and notes what breaks: "title over 25
characters: text spills out of …". The stories file can say what the app sends, next to args, like
limits: { title: 80, options: [2, 10], icon: 'fixed' }, and the check fails when the view can't
hold that. Take the numbers from what the app lets through, in its forms and its data, and not from
the notes.

And it checks the isolation rules, which let the same file work on the canvas and in the app:
typed props, callbacks that take one object, links that come in as props, lists with keys, Svelte
5's syntax, and nothing from outside the view, like the network, the app's own modules, the clock
or localStorage. It checks them in the views of the stories it renders, and in what those import.
Each finding says where it is, what's wrong and what to write instead. ESLint's comment silences
one, with ESLint or without: // eslint-disable-next-line melzin/no-clock -- why

It checks every story and every HTML design, or only those you name:
  src/Poll.stories.ts:AsDesigned  a story: its file and export (or its id, in the canvas's address)
  src/Poll.stories.ts             a story file: the stories in it
  src/Poll.svelte                 a view, a component with stories: its stories, wherever they are
  src/forms                       a folder: its stories, its views' stories and its HTML designs
  explore/bold                    a direction: its versions of the project's views
  designs/home.html               an HTML design, which has no isolation rules

With --changed <ref>, it checks only what the files changed since a git ref touch, committed or
not, and new files git doesn't ignore: the stories that load a changed file at any depth, and the
HTML designs that load one or have it in their folder. What every design loads or builds with
touches everything: the preview file and what it loads, the config, the build configs, tsconfigs,
package.json and .env files, in the root or above it, Vite's public folder, and with a
preprocessor's options in the Vite config, every stylesheet of its kind. So does what Melzin can't
place: an asset no design imports or links, like an image, which a page can load by its address,
a file deleted, and a git submodule. It can't see what a script fetches, or imports by a name
only known as it runs, what a Vite plugin reads by itself, the classes Tailwind finds by scanning
files, or files git ignores. When the changes touch nothing, it passes. --changed HEAD checks the
work not committed yet; once it's committed, name the ref the work started from: --changed main.
Names, --size and --theme narrow it further.

With --staged, it checks what the files staged touch, as --changed does, for a pre-commit hook: what
a commit made now changes, git commit -a's and git commit <file>'s too. It renders the files on
disk, so when the stories or HTML designs it would check load a file whose changes aren't all
staged, or one the commit doesn't have, it stops before checking, names them, and says how to set
them aside. It leaves out a direction's designs that the commit doesn't have. It only reads git: it
never changes the files.

It runs on the Melzin running for the project, or starts one out of sight for the check and stops
it after. MELZIN_BROWSER names the browser: Chrome, Chromium or Edge.

Exits with 1 when it finds problems, 2 when it can't check the stories or the isolation rules.

Options:
      --changed <ref>  only what changed since this git ref touches: --changed HEAD, --changed main
      --staged         only what the files staged touch, for a pre-commit hook
      --size <names>   only at these sizes: --size mobile,desktop
      --theme <names>  only in these themes: --theme dark
      --quiet          leave the notes out, which takes less time
      --port <n>       the running Melzin's port (default: found on 4321 to 4340)
      --config <file>  the config, for a Melzin started for the check
      --json           the report as JSON
  -h, --help           print this help`

const OPTIONS = {
  ...SHARED,
  changed: { type: 'string' },
  staged: { type: 'boolean' },
  size: { type: 'string', multiple: true },
  theme: { type: 'string', multiple: true },
  quiet: { type: 'boolean' },
} as const

/** How often the progress line can change, at most. */
const PROGRESS_MS = 100

export const command: Command = {
  name: 'check',
  summary: "renders every story out of sight and says what's wrong: script errors, missing files, broken layout, broken isolation rules",
  help: HELP,
  run: (argv, context) =>
    exitCode('check', context, async () => {
      const { values, positionals } = parseCommand(argv, OPTIONS)
      if (values.help) {
        context.out(HELP)
        return EXIT.ok
      }
      const port = portOption(values.port)
      const sizes = namesOption(values.size, '--size', 'mobile,desktop')
      const themes = namesOption(values.theme, '--theme', 'dark')
      const since = refOption(values.changed)
      const staged = values.staged === true
      if (staged && since !== undefined) throw new UsageError('--staged checks what a commit made now changes, since HEAD: it takes no --changed')
      const wanted: Wanted = { ...(sizes === undefined ? {} : { sizes }), ...(themes === undefined ? {} : { themes }) }
      const json = values.json === true
      const quiet = values.quiet === true
      const options = { ...(values.config === undefined ? {} : { config: values.config }), ...(port === undefined ? {} : { port }), start: true, browser: true }
      const cwd = realPath(context.cwd)

      // What changed, before any Melzin: when nothing did, there's nothing to start
      const toCommit: Staged | undefined = staged ? await stagedChanges(cwd, context.env, context.signal) : undefined
      const changed: Changed | undefined = toCommit ?? (since === undefined ? undefined : await changedSince(since, cwd, context.env, context.signal))
      const scope = staged ? ({ since: 'HEAD', staged: true } as const) : since === undefined ? undefined : { since }
      const unstaged = toCommit?.unstaged
      if (scope !== undefined && changed !== undefined && changed.files.length === 0) {
        const report = emptyReport(projectRoot(cwd), null, { ...scope, files: 0 })
        context.out(json ? JSON.stringify(report, null, 2) : staged ? 'Nothing to check: nothing is staged.' : `Nothing to check: nothing changed since ${since}.`)
        return EXIT.ok
      }

      return withServer(context, options, async (server) => {
        const explored = toCommit === undefined ? [] : await committedIn(join(server.root, 'explore'), toCommit, context.env, context.signal)
        const shown = await readShown(server, context.signal, { views: positionals.length > 0 || explored.length > 0, changed: changed?.files, unstaged: unstaged?.map((each) => each.file) })
        const onDisk = pathsNamed(positionals, server.root, cwd).filter((path) => existsSync(resolve(server.root, path)))
        const resolution = resolveTargets(positionals, { ...shown.known, onDisk }, cwd, wanted)
        if ('error' in resolution) {
          // The name can be a view's, which only the server knows
          const unread = shown.viewsError === undefined ? '' : `couldn't read the views (${shown.viewsError}), and `
          throw new CommandError(`${unread}${resolution.error}`, resolution.exit)
        }
        const touched = shown.touched
        const changes: ChangedReport | undefined = scope === undefined || changed === undefined ? undefined : { ...scope, files: changed.files.length, ...(touched?.all ? { all: touched.all } : {}) }
        const reached = touched === undefined || touched.all !== null ? resolution : touchedOf(resolution, touched, fromRoot(server.root, changed?.files ?? []), shown.known)
        const named = toCommit === undefined ? reached : withoutDrafts(reached, fromRoot(server.root, explored), shown.known)
        // The problems of the story files named, and of the preview, which every story loads
        const files = new Set(named.files)
        const stories = named.designs.some((design) => storyOf(design, shown.known) !== undefined)
        const fileProblems = shown.problems.filter((problem) => files.has(problem.file) || (stories && problem.file === shown.preview))
        if (named.designs.length === 0 && fileProblems.length === 0) {
          if (changes === undefined) throw new CommandError(nothingToCheck(positionals, wanted, server.root), 2)
          const report = emptyReport(server.root, { url: server.url, own: server.own }, changes)
          context.out(json ? JSON.stringify(report, null, 2) : nothingTouched(positionals, changes))
          return EXIT.ok
        }
        // The check reads the disk: a file on it that the commit doesn't have as it is would make it check another commit
        if (unstaged !== undefined && touched?.loaded !== undefined) {
          const loading = loadingUnstaged(touched.loaded, unstaged, server.root, named, shown.known)
          if (loading.length > 0) throw new CommandError(notAsStaged(loading), 2)
        }

        // The rules of the views of the stories checked, while the server checks their frames
        const checkedStories = [...new Set(named.designs.flatMap((design) => storyOf(design, shown.known) ?? []).map(addressOf))]
        const [rules, checked] = await Promise.all([
          checkedStories.length === 0 ? ({ views: [], imported: [] } satisfies RulesJson) : readRules(server, checkedStories, context.signal),
          named.designs.length === 0 ? { browser: null, results: new Map<string, FrameOutcome>() } : check(server, named.designs, context, { quiet, progress: context.tty && !json }),
        ])
        const report = buildReport(
          {
            version: VERSION,
            root: server.root,
            server: { url: server.url, own: server.own },
            browser: checked.browser,
            ...(changes === undefined ? {} : { changed: changes }),
            known: shown.known,
            checked: named.designs,
            results: checked.results,
            fileProblems,
            rules,
          },
          { quiet },
        )
        context.out(json ? JSON.stringify(report, null, 2) : formatCheck(report))
        return exitCodeOf(report)
      })
    }),
}

/** What the server shows, and what's wrong in its story files and preview file, by their messages. */
interface Shown {
  known: Known
  problems: readonly { file: string; message: string }[]
  /** The preview file, from the root; null for none. */
  preview: string | null
  /** Why the views couldn't be had, when they were asked for: then a view's file names nothing. */
  viewsError?: string
  /** With --changed or --staged: what the files changed touch, and with --staged, which designs load the files not staged. */
  touched?: ChangedJson
}

/**
 * What the server shows; the views too when `views` (for names), what the files `changed` touch, and
 * which designs load the files `unstaged`.
 */
async function readShown(
  server: UsedServer,
  signal: AbortSignal,
  asked: { views: boolean; changed?: readonly string[] | undefined; unstaged?: readonly string[] | undefined },
): Promise<Shown> {
  const [index, board, views, touched] = await Promise.all([
    getJson<IndexJson & { problems?: { file: string; message: string }[] }>(new URL(INDEX_JSON_PATH, server.url), signal),
    getJson<Board>(new URL(BOARD_PATH, server.url), signal),
    asked.views ? readViews(server, signal) : undefined,
    asked.changed === undefined ? undefined : readTouched(server, asked.changed, asked.unstaged, signal),
  ])
  for (const answer of [index, board]) {
    if (answer.status !== 200) throw new CommandError(`${server.url} answered ${answer.status} when asked for what it shows`, 2)
  }
  return {
    known: { ...knownOf(server.root, index.body, board.body), ...(views === undefined || 'error' in views ? {} : { views }) },
    problems: index.body.problems ?? [],
    preview: index.body.preview ?? null,
    ...(views !== undefined && 'error' in views ? { viewsError: views.error } : {}),
    ...(touched === undefined ? {} : { touched }),
  }
}

/** The views, each with its stories, or why they can't be had. */
async function readViews(server: UsedServer, signal: AbortSignal): Promise<KnownView[] | Unanswered> {
  const answer = await askServer(() => getJson<ViewsJson | { error: string }>(new URL(VIEWS_PATH, server.url), signal), server)
  if (!('error' in answer)) return answer.views
  if (answer.older !== true) return answer
  // One older than this command says them with every view's rules
  const rules = await readEveryRule(server, signal)
  return 'error' in rules ? rules : rules.views.map(({ file, stories }) => ({ file, stories }))
}

/**
 * What breaks the isolation rules in the views of these stories (`file:Export`), or why that can't be
 * had, which doesn't keep the stories from being checked.
 */
async function readRules(server: UsedServer, stories: readonly string[], signal: AbortSignal): Promise<RulesJson | Unanswered> {
  const answer = await askServer(() => postJson<RulesJson | { error: string }>(new URL(RULES_PATH, server.url), { stories }, signal), server)
  // One older than this command, like 0.4.0, says every view's: the report keeps those of the stories checked
  return 'error' in answer && answer.older === true ? readEveryRule(server, signal) : answer
}

/** What breaks the isolation rules in every view. */
function readEveryRule(server: UsedServer, signal: AbortSignal): Promise<RulesJson | Unanswered> {
  return askServer(() => getJson<RulesJson | { error: string }>(new URL(RULES_PATH, server.url), signal), server)
}

/**
 * What the files changed touch, as the server says, and which designs load the files `unstaged`. It has
 * to say: else there's no telling what to check, or whether the files on disk are the commit's.
 */
async function readTouched(server: UsedServer, files: readonly string[], unstaged: readonly string[] | undefined, signal: AbortSignal): Promise<ChangedJson> {
  const body = unstaged === undefined ? { files } : { files, unstaged }
  const answer = await askServer(() => postJson<ChangedJson | { error: string }>(new URL(CHANGED_PATH, server.url), body, signal), server)
  if ('error' in answer) throw new CommandError(answer.older === true ? answer.error : `couldn't tell what the changes touch: ${answer.error}`, 2)
  // One older than this command doesn't say who loads them
  if (unstaged !== undefined && unstaged.length > 0 && answer.loaded === undefined) throw new CommandError(`the Melzin at ${server.url} is older than this command: restart it`, 2)
  return answer
}

/** Why the server's answer isn't one: its own error, or that it's older than this command, which has no such route. */
interface Unanswered {
  error: string
  older?: true
}

/** The server's answer, or why there's none. */
async function askServer<T extends object>(ask: () => Promise<{ status: number; body: T | { error: string } }>, server: UsedServer): Promise<T | Unanswered> {
  const older: Unanswered = { error: `the Melzin at ${server.url} is older than this command: restart it`, older: true }
  try {
    const { status, body } = await ask()
    // A route it doesn't have, or doesn't take that way: 0.4.0 takes rules.json with GET alone, and says so in JSON
    if (status === 404 || status === 405) return older
    return 'error' in body ? { error: `Melzin itself failed: ${body.error}` } : body
  } catch (error) {
    if (!(error instanceof HttpError)) throw error
    // No JSON, so it has no such route
    return older
  }
}

/** Has the server check the designs, and gathers what it found in each, as it comes. `quiet`: without looking for what only notes would say. */
async function check(
  server: UsedServer,
  designs: readonly Design[],
  context: CommandContext,
  { quiet, progress }: { quiet: boolean; progress: boolean },
): Promise<{ browser: string | null; results: Map<string, FrameOutcome> }> {
  const results = new Map<string, FrameOutcome>()
  const show = progressLine(context, designs.length, progress)
  let browser: string | null = null
  for await (const line of postLines<CheckLine>(new URL(CHECK_PATH, server.url), { designs: designs.map((design) => design.id), quiet }, context.signal)) {
    if (line.type === 'start') {
      browser = line.browser
      show(0)
    } else if (line.type === 'design') {
      results.set(line.id, { status: line.status, ms: line.ms, problems: line.problems })
      show(results.size)
    } else if (line.type === 'error') {
      throw new CommandError(line.error, 2)
    } else if (line.type === 'end') {
      return { browser, results }
    }
  }
  throw new CommandError(`${server.url} stopped answering before the check's end`, 2)
}

/** On stderr, when it's a terminal: "checking 12/36 frames", in place. */
function progressLine(context: CommandContext, total: number, on: boolean): (done: number) => void {
  if (!on) return () => {}
  let shown = false
  let last = 0
  return (done) => {
    const now = performance.now()
    if (shown && done < total && now - last < PROGRESS_MS) return
    last = now
    // Up a line and clear it: the line before is the last progress
    context.err(`${shown ? '\x1b[1A\x1b[2K' : ''}checking ${done}/${total} frames`)
    shown = true
  }
}

/** --changed's ref; a usage error when it's empty. */
function refOption(value: string | undefined): string | undefined {
  if (value !== undefined && value.trim() === '') throw new UsageError('--changed takes a git ref, like --changed HEAD or --changed main')
  return value?.trim()
}

/** Files, by their whole paths, as their paths from the root: the ones inside it. */
function fromRoot(root: string, files: readonly string[]): Set<string> {
  const inside = files.map((file) => relative(root, file)).filter((file) => file !== '' && file !== '..' && !file.startsWith(`..${sep}`) && !isAbsolute(file))
  return new Set(inside.map((file) => file.split(sep).join('/')))
}

/** The report of a check with nothing to check, as --changed found it. `server`: null when none was needed. */
function emptyReport(root: string, server: { url: string; own: boolean } | null, changed: ChangedReport) {
  const known: Known = { root, stories: [], designs: [], storyFiles: [] }
  return buildReport({ version: VERSION, root, server, browser: null, changed, known, checked: [], results: new Map(), fileProblems: [], rules: { views: [], imported: [] } })
}

/** A file on disk that the commit doesn't have as it is, which a design to check loads. */
interface Loading {
  /** From the root, as the server names it. */
  file: string
  how: Unstaged['how']
  /** Who loads it: why every design does, or one of those to check. */
  by: string
}

/**
 * The files on disk that aren't as the commit has them, which the designs to check load: every design
 * when it's one they all load or build with, or one of those named.
 */
function loadingUnstaged(
  loaded: readonly Loaders[],
  unstaged: readonly Unstaged[],
  root: string,
  named: { designs: readonly Design[]; files: readonly string[] },
  known: Known,
): Loading[] {
  const how = new Map(unstaged.map((each) => [showFile(root, each.file), each.how]))
  const storyFiles = new Set([...named.files, ...named.designs.flatMap((design) => storyOf(design, known)?.file ?? [])])
  const designs = new Set(named.designs.filter((design) => storyOf(design, known) === undefined).map((design) => design.id))
  const found: Loading[] = []
  for (const each of loaded) {
    const story = each.storyFiles.find((file) => storyFiles.has(file))
    const design = each.designs.find((id) => designs.has(id))
    const by = each.every ?? (story === each.file ? 'its stories would be checked' : story !== undefined ? `${story} loads it` : design !== undefined ? `the HTML design ${design} loads it` : undefined)
    if (by !== undefined) found.push({ file: each.file, how: how.get(each.file) ?? 'changed', by })
  }
  return found
}

/** Why --staged stops: the files it names, and how to set them aside. */
function notAsStaged(loading: readonly Loading[]): string {
  const HOW: Record<Unstaged['how'], string> = { changed: "has changes that aren't staged", deleted: "is deleted, but that isn't staged", new: "isn't in the commit" }
  const one = loading.length === 1
  return [
    `can't check what's staged from the files on disk: what it would check loads ${one ? 'one' : 'some'} that the commit doesn't have as ${one ? 'it is' : 'they are'}.`,
    ...loading.map((each) => `  ${each.file} ${HOW[each.how]}, and ${each.by}`),
    `Stage ${one ? 'it' : 'them'}, or set ${one ? 'it' : 'them'} aside while you commit: git stash push --keep-index --include-untracked, then git stash pop.`,
  ].join('\n')
}

/** A whole path as the server names it: from the root, with forward slashes, or whole outside it. */
function showFile(root: string, file: string): string {
  const path = relative(root, file)
  return path === '' || path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path) ? file.split(sep).join('/') : path.split(sep).join('/')
}

/** Why --changed checks nothing, though files changed: they touch nothing named. */
function nothingTouched(args: readonly string[], changed: ChangedReport): string {
  return `Nothing to check: ${filesChanged(changed)} no story or HTML design${args.length === 0 ? '' : ` in ${list(args)}`}.`
}

/** Why there's nothing to check: no stories and no HTML designs, or none of those named at the sizes and themes asked. */
function nothingToCheck(args: readonly string[], wanted: Wanted, root: string): string {
  const where = [...(wanted.sizes === undefined ? [] : [`at ${list(wanted.sizes, 'or')}`]), ...(wanted.themes === undefined ? [] : [`in ${list(wanted.themes, 'or')}`])].join(' ')
  if (args.length === 0) {
    return where === '' ? `nothing to check: there are no stories in ${root}, and no HTML designs` : `nothing to check: no story shows ${where}, and there are no HTML designs`
  }
  const one = args.length === 1
  return `nothing to check: ${list(args)} ${where === '' ? `${one ? 'has' : 'have'} no stories` : `${one ? 'shows' : 'show'} nothing ${where}`}`
}

/** The path with its links followed, as the server's root is; as it is when it can't be. */
function realPath(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return resolve(path)
  }
}

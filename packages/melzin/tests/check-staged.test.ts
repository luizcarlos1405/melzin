// `melzin check --staged`: who surely loads the files on disk that aren't as staged (changes/touched.ts:
// loadersOf); what a commit made now changes, as git says in a pre-commit hook (commands/git.ts); what
// the server answers for those files (routes/changed.ts); what's left without the designs in explore/
// that the commit doesn't have (commands/addresses.ts: withoutDrafts); and the command on a project in
// a git repository, on a running Melzin and as a pre-commit hook runs it.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import type { Design } from '../src/canvas/core/types.ts'
import { loadersOf, type Loads, type Reach } from '../src/changes/touched.ts'
import { withoutDrafts, type IndexStory } from '../src/commands/addresses.ts'
import type { CheckReport } from '../src/commands/check-report.ts'
import { committedIn, stagedChanges, type Staged } from '../src/commands/git.ts'
import type { ChangedJson } from '../src/routes/changed.ts'
import { CHANGED_PATH } from '../src/routes/paths.ts'
import { startServer, type MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, chromium, makeProject, runCli, writeIn } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const BIN = join(import.meta.dir, '..', 'bin', 'melzin.js')
/** The bin runs on Node, as an installed melzin does, or on Bun without it. */
const RUNTIME = Bun.which('node') ?? process.execPath
/** A Melzin started cold optimizes Vite's dependencies first. */
const BIN_TIMEOUT = 120_000
const GIT_TS = join(import.meta.dir, '..', 'src', 'commands', 'git.ts')

describe('who surely loads a file', () => {
  const POLL = 'src/Poll.stories.ts'
  const CARD = 'src/Card.stories.ts'
  /** A page that's a view, which is its own story file. */
  const ABOUT = 'designs/about.html'
  const reach = (files: string[], { wanted = [], globs = [] }: { wanted?: string[]; globs?: string[] } = {}): Reach => ({ files: new Set(files), wanted: new Set(wanted), globs })
  const LOADS: Loads = {
    root: '/home/someone/app',
    publicDir: 'public',
    served: [''],
    buildFolders: [],
    preprocessed: [],
    shared: [
      { file: 'melzin.preview.ts', why: "it's the preview file, which every story loads", loads: 'the preview file loads it', reach: reach(['melzin.preview.ts', 'src/app.css'], { wanted: ['src/setup.ts'] }) },
      { file: 'tsconfig.json', why: 'it says how every module builds', loads: 'tsconfig.json extends it', reach: reach(['tsconfig.json', 'config/base.json']) },
    ],
    stories: new Map([
      [POLL, reach([POLL, 'src/Poll.svelte', 'src/lib/format.ts'], { globs: ['src/icons/*.svg'] })],
      [CARD, reach([CARD, 'src/Card.svelte', 'src/lib/format.ts', '/home/someone/shared/Button.svelte'], { wanted: ['src/lib/money'] })],
      [ABOUT, reach([ABOUT, 'designs/about.css'])],
    ]),
    pages: [
      { id: 'home', kind: 'design', file: 'designs/home.html', folders: ['designs'], reach: reach(['designs/home.html', 'src/shared/site.css']) },
      { id: ABOUT, kind: 'view', file: ABOUT, folders: ['designs'], reach: reach([ABOUT, 'designs/about.css']) },
    ],
  }
  const loaders = (...files: string[]) => loadersOf(files, LOADS)

  test('the story files and HTML designs whose reach has it: as a file, where an import of it leads, or by a pattern', () => {
    expect(loaders('src/lib/format.ts')).toEqual([{ file: 'src/lib/format.ts', storyFiles: [POLL, CARD], designs: [] }])
    expect(loaders('src/icons/new.svg')).toEqual([{ file: 'src/icons/new.svg', storyFiles: [POLL], designs: [] }])
    expect(loaders('src/lib/money.ts')).toEqual([{ file: 'src/lib/money.ts', storyFiles: [CARD], designs: [] }])
    expect(loaders('/home/someone/shared/Button.svelte')).toEqual([{ file: '/home/someone/shared/Button.svelte', storyFiles: [CARD], designs: [] }])
    expect(loaders('src/shared/site.css')).toEqual([{ file: 'src/shared/site.css', storyFiles: [], designs: ['home'] }])
    // A page that's a view loads its own file, as its own story file
    expect(loaders('designs/about.css', ABOUT)).toEqual([
      { file: 'designs/about.css', storyFiles: [ABOUT], designs: [] },
      { file: ABOUT, storyFiles: [ABOUT], designs: [] },
    ])
  })

  test('every design, for a file every design loads or builds with, or one of them loads, and why', () => {
    expect(loaders('melzin.preview.ts', 'src/app.css', 'src/setup.ts', 'config/base.json')).toEqual([
      { file: 'melzin.preview.ts', every: "it's the preview file, which every story loads", storyFiles: [], designs: [] },
      { file: 'src/app.css', every: 'the preview file loads it', storyFiles: [], designs: [] },
      { file: 'src/setup.ts', every: 'the preview file loads it', storyFiles: [], designs: [] },
      { file: 'config/base.json', every: 'tsconfig.json extends it', storyFiles: [], designs: [] },
    ])
  })

  test("not what a design may load, which touches it for --changed: a file in an HTML design's folder, an asset or a file deleted that the server can't place, a folder, a package's files", () => {
    expect(loaders('designs/other.css', 'src/unused.png', 'src/gone.ts', 'vendor/ui', 'package.json', 'bun.lock', 'public/logo.svg', 'docs/notes.md')).toEqual([])
  })
})

/** What git needs to run in a test: its own home, no config of the machine's, and a name for commits. */
function gitEnv(home: string): Record<string, string> {
  return {
    HOME: home,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CEILING_DIRECTORIES: dirname(home),
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
  }
}

/** Runs git in `cwd`: what it printed. Throws when it fails. */
function git(env: Record<string, string>, cwd: string, ...args: string[]): string {
  const child = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...env } })
  if (child.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${child.stderr}`)
  return child.stdout
}

/** Writes files, by their paths from `root`. */
async function write(root: string, files: Record<string, string>): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), content)
  }
}

describe('what a commit made now changes', () => {
  let home: string
  let env: Record<string, string>
  let repo: string
  const signal = new AbortController().signal
  /** What git says, with the paths from `top`, sorted. */
  const seen = ({ top, files, unstaged }: Staged, from = top) => ({
    files: files.map((file) => relative(from, file)).sort(),
    unstaged: unstaged.map(({ file, how }) => `${relative(from, file)} ${how}`).sort(),
  })
  const staged = async (cwd = repo) => {
    const found = await stagedChanges(cwd, { ...process.env, ...env }, signal)
    expect(found.top).toBe(repo)
    return seen(found)
  }
  /**
   * Commits as `args` say, with a pre-commit hook that says what git tells it is staged, from `cwd`
   * (the hook runs in the top folder, and goes there first), and refuses the commit.
   */
  const inHook = async (cwd: string, args: string[], into = '.') => {
    const out = join(home, 'seen.json')
    await rm(out, { force: true })
    const see = join(home, 'see.ts')
    await writeFile(see, `import { stagedChanges } from ${JSON.stringify(GIT_TS)}\nawait Bun.write(${JSON.stringify(out)}, JSON.stringify(await stagedChanges(process.cwd(), process.env, new AbortController().signal)))\n`)
    const hooks = git(env, cwd, 'rev-parse', '--git-path', 'hooks').trim()
    await mkdir(join(cwd, hooks), { recursive: true })
    await writeFile(join(cwd, hooks, 'pre-commit'), `#!/bin/sh\ncd ${JSON.stringify(into)} && "${process.execPath}" "${see}"\nexit 1\n`, { mode: 0o755 })
    const child = spawnSync('git', ['commit', '-q', '-m', 'Refused', ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...env } })
    expect(child.status).toBe(1)
    return JSON.parse(await readFile(out, 'utf8')) as Staged
  }

  beforeAll(async () => {
    home = await realpath(await mkdtemp(join(tmpdir(), 'melzin-git-')))
    env = gitEnv(home)
    repo = join(home, 'repo')
    await write(repo, { 'a.ts': 'a\n', 'b.ts': 'b\n', 'c.ts': 'c\n', 'f.ts': 'f\n', 'g.ts': 'g\n', 'sub/e.ts': 'e\n', '.gitignore': 'dist/\n' })
    git(env, repo, 'init', '-q', '-b', 'main')
    git(env, repo, 'add', '-A')
    git(env, repo, 'commit', '-q', '-m', 'One')
    // Staged; changed, not staged; deleted, not staged; new; ignored; staged and changed again; deleted
    // and staged; new and staged
    await write(repo, { 'a.ts': 'a, staged\n', 'f.ts': 'f, staged\n', 'h.ts': 'h\n' })
    git(env, repo, 'add', 'a.ts', 'f.ts', 'h.ts')
    git(env, repo, 'rm', '-q', 'g.ts')
    await write(repo, { 'b.ts': 'b, not staged\n', 'd.ts': 'd\n', 'dist/e.js': 'e\n', 'f.ts': 'f, changed again\n' })
    await unlink(join(repo, 'c.ts'))
  })
  afterAll(async () => {
    if (home !== undefined) await rm(home, { recursive: true, force: true })
  })

  const AS_STAGED = { files: ['a.ts', 'f.ts', 'g.ts', 'h.ts'], unstaged: ['b.ts changed', 'c.ts deleted', 'd.ts new', 'f.ts changed'] }

  test('the files staged, and those on disk that differ from what is, or that git has none of, but not those it ignores', async () => {
    expect(await staged()).toEqual(AS_STAGED)
    // From a folder inside it, the same files
    expect(await staged(join(repo, 'sub'))).toEqual(AS_STAGED)
  })

  test("in a pre-commit hook, the commit's: git commit's, git commit -a's, git commit <file>'s, from a folder of the repository too", async () => {
    expect(seen(await inHook(repo, []))).toEqual(AS_STAGED)
    expect(seen(await inHook(repo, [], 'sub'))).toEqual(AS_STAGED)
    // Every change to a file git tracks, and the new file it doesn't stays out
    expect(seen(await inHook(repo, ['-a']))).toEqual({ files: ['a.ts', 'b.ts', 'c.ts', 'f.ts', 'g.ts', 'h.ts'], unstaged: ['d.ts new'] })
    // Only b.ts: the commit has what HEAD has of the others
    expect(seen(await inHook(repo, ['--', 'b.ts']))).toEqual({ files: ['b.ts'], unstaged: ['a.ts changed', 'c.ts deleted', 'd.ts new', 'f.ts changed', 'g.ts deleted', 'h.ts new'] })
    // The repository's own index is as it was
    expect(await staged()).toEqual(AS_STAGED)
  })

  test("in a linked worktree's hook, its own index", async () => {
    const tree = join(home, 'tree')
    git(env, repo, 'worktree', 'add', '-q', '--detach', tree, 'HEAD')
    try {
      await write(tree, { 'b.ts': 'b, in the worktree\n', 'x.ts': 'x\n' })
      git(env, tree, 'add', 'b.ts')
      const found = await inHook(tree, [])
      expect(found.top).toBe(tree)
      expect(seen(found)).toEqual({ files: ['b.ts'], unstaged: ['x.ts new'] })
    } finally {
      git(env, repo, 'worktree', 'remove', '--force', tree)
    }
  })

  test('a file added with --intent-to-add is new: a commit leaves it out', async () => {
    await write(repo, { 'i.ts': 'i\n' })
    git(env, repo, 'add', '--intent-to-add', 'i.ts')
    try {
      expect(await staged()).toEqual({ ...AS_STAGED, unstaged: [...AS_STAGED.unstaged, 'i.ts new'].sort() })
    } finally {
      git(env, repo, 'rm', '-q', '--cached', 'i.ts')
      await unlink(join(repo, 'i.ts'))
    }
  })

  test("what it has of a folder: the files git tracks and those staged, not those new, ignored or only meant to be added", async () => {
    const has = async (folder: string, more: Record<string, string> = {}) => {
      const own = { ...process.env, ...env, ...more }
      return (await committedIn(folder, await stagedChanges(repo, own, signal), own, signal)).map((file) => relative(repo, file)).sort()
    }
    // A hook's index, as git commit <file> makes: what HEAD has, whatever is staged
    const index = join(home, 'index')
    git({ ...env, GIT_INDEX_FILE: index }, repo, 'read-tree', 'HEAD')
    await write(repo, { 'sub/staged.ts': 's\n', 'sub/later.ts': 'l\n', 'sub/new.ts': 'n\n', 'sub/dist/out.js': 'o\n', 'sub/dist/kept.js': 'k\n' })
    git(env, repo, 'add', '--force', 'sub/staged.ts', 'sub/dist/kept.js')
    git(env, repo, 'add', '--intent-to-add', 'sub/later.ts')
    try {
      expect(await has(join(repo, 'sub'))).toEqual(['sub/dist/kept.js', 'sub/e.ts', 'sub/staged.ts'])
      expect(await has(join(repo, 'sub'), { GIT_INDEX_FILE: index })).toEqual(['sub/e.ts'])
      expect(await has(join(repo, 'elsewhere'))).toEqual([])
      expect(await has(join(home, 'outside'))).toEqual([])
    } finally {
      git(env, repo, 'rm', '-q', '--cached', 'sub/staged.ts', 'sub/later.ts', 'sub/dist/kept.js')
      for (const file of ['sub/staged.ts', 'sub/later.ts', 'sub/new.ts']) await unlink(join(repo, file))
      await rm(join(repo, 'sub', 'dist'), { recursive: true })
      await rm(index)
    }
  })

  test('before the first commit, every file staged is new', async () => {
    const fresh = join(home, 'fresh')
    await write(fresh, { 'src/a.ts': 'a\n', 'b.ts': 'b\n' })
    git(env, fresh, 'init', '-q', '-b', 'main')
    git(env, fresh, 'add', 'b.ts')
    const found = await stagedChanges(fresh, { ...process.env, ...env }, signal)
    expect(seen(found)).toEqual({ files: ['b.ts'], unstaged: ['src/a.ts new'] })
  })

  test("says plainly when there's no repository or no git", async () => {
    const outside = join(home, 'elsewhere')
    await mkdir(outside, { recursive: true })
    await expect(stagedChanges(outside, { ...process.env, ...env }, signal)).rejects.toThrow(`--staged needs a git repository, and ${outside} isn't in one`)
    await expect(stagedChanges(repo, { ...process.env, ...env, PATH: join(home, 'no-bin') }, signal)).rejects.toThrow("--staged needs git, and there's none on the PATH")
  })
})

test("the designs in explore/ whose own file the commit doesn't have are left out, and no others: not those of a stories file of a view that it has", () => {
  const story = (file: string): IndexStory => ({ id: file, file, story: 'Default', name: 'Default', title: file, url: `/__melzin/frame?file=${encodeURIComponent(file)}&story=Default` })
  const design = ({ id, url }: IndexStory): Design => ({ id: `${id}:mobile`, url, name: 'Default', section: id, width: 390, column: id })
  const files = ['src/Card.stories.ts', 'explore/bold/src/Card.svelte', 'explore/calm/src/Card.svelte', 'explore/Card.stories.ts', 'explore/bold/src/Row.stories.ts', 'explore/calm/src/Row.stories.ts']
  const views = ['bold', 'calm'].map((direction) => ({ file: `explore/${direction}/src/Row.svelte`, stories: [`explore/${direction}/src/Row.stories.ts:Default`] }))
  const known = { stories: files.map(story), views }
  const page: Design = { id: 'home', url: '/designs/home.html', name: 'home', section: 'designs', width: 1280 }
  const [card, , calm, unplaced, , row] = known.stories.map(design)
  // The commit has one direction of the two. The project's own file stays though the commit doesn't have it, and so does one in explore/ that's in no direction
  expect(withoutDrafts({ designs: [...known.stories.map(design), page], files }, new Set(['explore/calm/src/Card.svelte', 'explore/calm/src/Row.svelte']), known)).toEqual({
    designs: [card, calm, unplaced, row, page],
    files: ['src/Card.stories.ts', 'explore/calm/src/Card.svelte', 'explore/Card.stories.ts', 'explore/calm/src/Row.stories.ts'],
  } as { designs: Design[]; files: string[] })
})

/** A project of two stories and a view, whose preview file loads a stylesheet, and a module two of them load. */
const PROJECT = {
  'melzin.config.js': "export default {\n  sizes: { tablet: false, desktop: false },\n  views: ['src/ui/Badge.svelte'],\n  alias: { $lib: 'src/lib' },\n}\n",
  'melzin.preview.js': "import './src/app.css'\n\nexport default {}\n",
  'src/app.css': 'body { margin: 0; }\n',
  'src/lib/text.ts': 'export const shout = (text: string): string => text.toUpperCase()\n',
  'src/ui/Title.svelte': "<script lang=\"ts\">\n  import { shout } from '$lib/text.ts'\n</script>\n\n<h1>{shout('pizza')}</h1>\n",
  'src/ui/Card.svelte': "<script lang=\"ts\">\n  import Title from './Title.svelte'\n</script>\n\n<article><Title /></article>\n",
  'src/ui/Badge.svelte': '<span class="badge">New</span>\n',
  'stories/Title.stories.ts': "import Title from '../src/ui/Title.svelte'\n\nexport default { component: Title }\n\nexport const Default = {}\n",
  'stories/Card.stories.ts': "import Card from '../src/ui/Card.svelte'\n\nexport default { component: Card }\n\nexport const Default = {}\n",
  '.gitignore': 'node_modules/\n',
}
const CARD_WITH_NOTE = "<script lang=\"ts\">\n  import Title from './Title.svelte'\n  import Note from './Note.svelte'\n</script>\n\n<article><Title /><Note /></article>\n"

describe("what the server says loads the files on disk that aren't as staged", () => {
  let root: string
  let server: MelzinServer
  const ask = async (body: unknown) => {
    const response = await fetch(new URL(CHANGED_PATH, server.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    return { status: response.status, body: (await response.json()) as ChangedJson | { error: string } }
  }
  const whole = (...files: string[]) => files.map((file) => join(root, file))

  beforeAll(async () => {
    root = await makeProject(PROJECT)
    server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.vite'), browser: null })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('which designs load each, and why every design does; those no design loads are left out', async () => {
    const { status, body } = await ask({ files: whole('src/ui/Card.svelte'), unstaged: whole('src/app.css', 'src/lib/text.ts', 'src/ui/Badge.svelte', 'src/ui/Note.svelte', 'docs/notes.md') })
    expect(status).toBe(200)
    expect(body).toEqual({
      all: null,
      storyFiles: ['stories/Card.stories.ts'],
      designs: [],
      loaded: [
        { file: 'src/app.css', every: 'the preview file loads it', storyFiles: [], designs: [] },
        { file: 'src/lib/text.ts', storyFiles: ['stories/Card.stories.ts', 'stories/Title.stories.ts'], designs: [] },
        { file: 'src/ui/Badge.svelte', storyFiles: ['src/ui/Badge.svelte'], designs: [] },
      ],
    })
  })

  test("without them, it says nothing of them; and it asks for them by their whole paths too", async () => {
    expect((await ask({ files: whole('src/ui/Card.svelte') })).body).not.toHaveProperty('loaded')
    const answer = await ask({ files: whole('src/ui/Card.svelte'), unstaged: ['src/app.css'] })
    expect(answer.status).toBe(400)
  })
})

describe.skipIf(BROWSER_PATH === undefined)('melzin check --staged, in a git repository', () => {
  let home: string
  let env: Record<string, string>
  let root: string
  let server: MelzinServer
  const run = (args: string[], cwd = root) => runCli(['check', ...args], { cwd, env })
  const onServer = async (...args: string[]) => {
    const { code, out, err } = await run(['--staged', ...args, '--port', new URL(server.url).port])
    return { code, out: out.replace(/\s+/g, ' '), err }
  }
  const json = async (...args: string[]) => {
    const { code, out, err } = await run(['--staged', ...args, '--port', new URL(server.url).port, '--json'])
    expect(err).toBe('')
    const report = JSON.parse(out) as CheckReport
    return { code, stories: report.stories.map((story) => story.story), changed: report.changed }
  }
  /** Puts the files and the index back as they were committed, once the watcher has seen them change. */
  const restore = async () => {
    await Bun.sleep(100)
    git(env, root, 'reset', '-q', '--hard')
    git(env, root, 'clean', '-fdq')
    await Bun.sleep(300)
  }

  beforeAll(async () => {
    home = await realpath(await mkdtemp(join(tmpdir(), 'melzin-home-')))
    env = { ...gitEnv(home), ...(BROWSER_PATH === undefined ? {} : { MELZIN_BROWSER: BROWSER_PATH }) }
    root = await makeProject(PROJECT)
    git(env, root, 'init', '-q', '-b', 'main')
    git(env, root, 'add', '-A')
    git(env, root, 'commit', '-q', '-m', 'One')
    server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.vite'), browser: chromium() })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    for (const folder of [root, home]) if (folder !== undefined) await rm(folder, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('nothing staged: nothing to check, which passes, with no Melzin needed, whatever changed on disk', async () => {
    await write(root, { 'src/lib/text.ts': 'export const shout = (text: string): string => `${text}!`\n' })
    try {
      expect(await run(['--staged'])).toEqual({ code: 0, out: 'Nothing to check: nothing is staged.', err: '' })
      const { code, out } = await run(['--staged', '--json'])
      expect(code).toBe(0)
      expect(JSON.parse(out)).toMatchObject({ root, server: null, browser: null, changed: { since: 'HEAD', staged: true, files: 0 }, summary: { stories: 0, designs: 0, frames: 0 }, stories: [] })
    } finally {
      await restore()
    }
  })

  test('a change staged checks what it touches, and a change on disk that none of that loads is no problem', async () => {
    await write(root, { 'src/lib/text.ts': 'export const shout = (text: string): string => `${text.toUpperCase()}!`\n' })
    git(env, root, 'add', 'src/lib/text.ts')
    await write(root, { 'src/ui/Badge.svelte': '<span class="badge">Newer</span>\n' })
    await Bun.sleep(300)
    try {
      expect(await json()).toEqual({ code: 0, stories: ['stories/Card.stories.ts:Default', 'stories/Title.stories.ts:Default'], changed: { since: 'HEAD', staged: true, files: 1 } })
      const { code, out } = await onServer()
      expect(code).toBe(0)
      expect(out).toMatch(/^Checked what the one file staged touches: 2 stories \(2 frames: mobile\), in headless \S+ \d+, on the Melzin at \S+: no problems found\.$/)
      // Names narrow it, as with --changed
      expect(await onServer('src/ui/Badge.svelte')).toEqual({ code: 0, out: 'Nothing to check: the one file staged touches no story or HTML design in src/ui/Badge.svelte.', err: '' })
    } finally {
      await restore()
    }
  })

  test("stops when what it would check loads a file the commit doesn't have as it is on disk, names each, and says how to set them aside", async () => {
    await write(root, { 'src/ui/Card.svelte': CARD_WITH_NOTE })
    git(env, root, 'add', 'src/ui/Card.svelte')
    await write(root, {
      'src/ui/Note.svelte': '<p>Hot</p>\n',
      'src/lib/text.ts': 'export const shout = (text: string): string => `${text}!`\n',
      'src/app.css': 'body { margin: 1px; }\n',
    })
    await Bun.sleep(300)
    try {
      expect(await run(['--staged', '--port', new URL(server.url).port])).toEqual({
        code: 2,
        out: '',
        err: [
          "melzin check: can't check what's staged from the files on disk: what it would check loads some that the commit doesn't have as they are.",
          "  src/app.css has changes that aren't staged, and the preview file loads it",
          "  src/lib/text.ts has changes that aren't staged, and stories/Card.stories.ts loads it",
          "  src/ui/Note.svelte isn't in the commit, and stories/Card.stories.ts loads it",
          'Stage them, or set them aside while you commit: git stash push --keep-index --include-untracked, then git stash pop.',
        ].join('\n'),
      })
      // Set aside, the commit is what's checked: the card loads a view it doesn't have
      git(env, root, 'stash', 'push', '-q', '--keep-index', '--include-untracked')
      await Bun.sleep(300)
      const aside = await json()
      expect(aside).toEqual({ code: 1, stories: ['stories/Card.stories.ts:Default'], changed: { since: 'HEAD', staged: true, files: 1 } })
      git(env, root, 'stash', 'pop', '-q', '--index')
    } finally {
      await restore()
    }
  })

  test('a view staged whose own file changed again on disk: its stories would be checked from the disk', async () => {
    await write(root, { 'src/ui/Badge.svelte': '<span class="badge">Staged</span>\n' })
    git(env, root, 'add', 'src/ui/Badge.svelte')
    await write(root, { 'src/ui/Badge.svelte': '<span class="badge">On disk</span>\n' })
    await Bun.sleep(300)
    try {
      const { code, err } = await run(['--staged', '--port', new URL(server.url).port])
      expect(code).toBe(2)
      expect(err).toContain("\n  src/ui/Badge.svelte has changes that aren't staged, and its stories would be checked\n")
    } finally {
      await restore()
    }
  })

  test("a direction that the commit doesn't have, new or ignored, is left out with what it breaks, and one it has is checked", async () => {
    const ignored = join(root, '.git', 'info', 'exclude')
    const before = await readFile(ignored, 'utf8')
    // It would fail the check, as it throws
    await writeIn(root, 'explore/bold/src/ui/Title.svelte', "<script lang=\"ts\">\n  const words: string[] = undefined as never\n</script>\n\n<h1>{words.join(' ')}</h1>\n")
    await write(root, { 'stories/Title.stories.ts': `${PROJECT['stories/Title.stories.ts']}\n// Staged\n` })
    git(env, root, 'add', 'stories')
    await Bun.sleep(300)
    try {
      const changed = { since: 'HEAD', staged: true as const, files: 1 }
      const own = { code: 0, stories: ['stories/Title.stories.ts:Default'], changed }
      expect(await json()).toEqual(own)
      await writeFile(ignored, `${before}\nexplore/\n`)
      expect(await json()).toEqual(own)
      expect(await onServer('explore/bold')).toEqual({ code: 0, out: 'Nothing to check: the one file staged touches no story or HTML design in explore/bold.', err: '' })
      // When every design is touched too
      await write(root, { 'melzin.preview.js': `${PROJECT['melzin.preview.js']}\n// Staged\n` })
      git(env, root, 'add', 'melzin.preview.js')
      await Bun.sleep(300)
      const { code, stories } = await json()
      expect({ code, stories: stories.sort() }).toEqual({ code: 0, stories: ['src/ui/Badge.svelte:AsDesigned', 'stories/Card.stories.ts:Default', 'stories/Title.stories.ts:Default'] })
      git(env, root, 'reset', '-q', 'melzin.preview.js')
      git(env, root, 'checkout', '-q', 'melzin.preview.js')
      // Added, it's the commit's, and the check finds what's wrong in it
      await writeFile(ignored, before)
      git(env, root, 'add', 'explore')
      await Bun.sleep(300)
      expect(await json()).toEqual({ code: 1, stories: ['stories/Title.stories.ts:Default', 'explore/bold/src/ui/Title.svelte:Default'], changed: { ...changed, files: 2 } })
      // And one whose own stories file was forgotten stops it
      await write(root, { 'explore/bold/stories/Title.stories.ts': PROJECT['stories/Title.stories.ts'] })
      await Bun.sleep(300)
      expect(await onServer()).toEqual({ code: 2, out: '', err: expect.stringContaining("explore/bold/stories/Title.stories.ts isn't in the commit") })
    } finally {
      await writeFile(ignored, before)
      await restore()
    }
  })

  test('takes no --changed', async () => {
    const { code, err } = await run(['--staged', '--changed', 'HEAD'])
    expect(code).toBe(2)
    expect(err).toContain('--staged checks what a commit made now changes, since HEAD: it takes no --changed')
  })

  test("on a Melzin older than this command, which doesn't say what loads the files not staged: it says to restart it", async () => {
    // It answers as 0.5.0 does, without "loaded"
    const proxy = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      async fetch(request) {
        const { pathname } = new URL(request.url)
        const answer = await fetch(new URL(pathname, server.url), request)
        if (pathname !== CHANGED_PATH) return answer
        const { loaded: _, ...older } = (await answer.json()) as ChangedJson
        return Response.json(older)
      },
    })
    await write(root, { 'src/lib/text.ts': 'export const shout = (text: string): string => `${text.toUpperCase()}!`\n' })
    git(env, root, 'add', 'src/lib/text.ts')
    await write(root, { 'src/app.css': 'body { margin: 1px; }\n' })
    try {
      expect(await run(['--staged', '--port', String(proxy.port)])).toEqual({ code: 2, out: '', err: expect.stringMatching(/^melzin check: the Melzin at http:\/\/127\.0\.0\.1:\d+\/ is older than this command: restart it$/) })
    } finally {
      await proxy.stop(true)
      await restore()
    }
  })

  test(
    'as a pre-commit hook, through the bin on a Melzin started for it: a commit of a change undone on disk is refused, and git commit -a checks what it commits',
    async () => {
      const hook = join(root, '.git', 'hooks', 'pre-commit')
      await writeFile(hook, `#!/bin/sh\nexec "${RUNTIME}" "${BIN}" check --staged\n`, { mode: 0o755 })
      try {
        // The title staged throws; on disk, it's another title, which doesn't
        await write(root, { 'src/ui/Title.svelte': "<script lang=\"ts\">\n  const words: string[] = undefined as never\n</script>\n\n<h1>{words.join(' ')}</h1>\n" })
        git(env, root, 'add', 'src/ui/Title.svelte')
        await write(root, { 'src/ui/Title.svelte': "<script lang=\"ts\">\n  import { shout } from '$lib/text.ts'\n</script>\n\n<h1>{shout('tacos')}</h1>\n" })
        const commit = (...args: string[]) => spawnSync('git', ['commit', '-q', ...args], { cwd: root, encoding: 'utf8', timeout: BIN_TIMEOUT, env: { ...process.env, ...env } })
        const refused = commit('-m', 'Break the title')
        // git fails as the hook does, whatever its code, and the hook's output goes to its stderr
        expect(refused.status).toBe(1)
        expect(refused.stderr).toContain("\n  src/ui/Title.svelte has changes that aren't staged, and stories/Card.stories.ts loads it\n")
        expect(git(env, root, 'log', '--format=%s')).toBe('One\n')
        const passed = commit('-a', '-m', 'Order tacos')
        expect(passed.status).toBe(0)
        expect(passed.stderr.replace(/\s+/g, ' ')).toMatch(/^Checked what the one file staged touches: 2 stories \(2 frames: mobile\), in headless .*, on a Melzin started for the check: no problems found\. $/)
        expect(git(env, root, 'log', '--format=%s')).toBe('Order tacos\nOne\n')
      } finally {
        await rm(hook, { force: true })
        if (git(env, root, 'log', '--format=%s') !== 'One\n') git(env, root, 'reset', '-q', '--hard', 'HEAD~1')
        await restore()
      }
    },
    2 * BIN_TIMEOUT,
  )
})

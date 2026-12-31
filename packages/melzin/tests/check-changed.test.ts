// `melzin check --changed <ref>`: which designs a change touches (changes/touched.ts) and what that leaves
// of the designs named (touchedOf); the files git says changed (commands/git.ts), in repositories of
// their own; what the server answers for a project's files (routes/changed.ts); and the command on a
// project in a git repository, on a running Melzin and on one it starts, as a pre-commit hook runs it.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, realpath, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import type { Design } from '../src/canvas/core/types.ts'
import { isWhere, touched, type Loads, type Reach } from '../src/changes/touched.ts'
import { touchedOf, type IndexStory } from '../src/commands/addresses.ts'
import type { CheckReport } from '../src/commands/check-report.ts'
import { changedSince } from '../src/commands/git.ts'
import type { ChangedJson } from '../src/routes/changed.ts'
import { CHANGED_PATH } from '../src/routes/paths.ts'
import { startServer, type MelzinServer } from '../src/server.ts'
import { BROWSER_PATH, HOOK_TIMEOUT, TEST_TIMEOUT, chromium, makeProject, runCli } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const BIN = join(import.meta.dir, '..', 'bin', 'melzin.js')
/** The bin runs on Node, as an installed melzin does, or on Bun without it. */
const RUNTIME = Bun.which('node') ?? process.execPath
/** A Melzin started cold optimizes Vite's dependencies first. */
const BIN_TIMEOUT = 120_000

describe('what a change touches', () => {
  const POLL = 'src/Poll.stories.ts'
  const CARD = 'src/Card.stories.ts'
  /** A view with no stories file, which is its own story file. */
  const BADGE = 'src/Badge.svelte'
  /** A page that's a view. */
  const ABOUT = 'designs/about.html'
  const reach = (files: string[], { wanted = [], globs = [] }: { wanted?: string[]; globs?: string[] } = {}): Reach => ({ files: new Set(files), wanted: new Set(wanted), globs })
  const LOADS: Loads = {
    root: '/home/someone/app',
    publicDir: 'public',
    // The workspace's folder holds the root
    served: ['', '/home/someone'],
    // Vite's envDir, and where it looks for the PostCSS config
    buildFolders: ['/home/someone/env', 'config/postcss'],
    preprocessed: [],
    shared: [
      { file: 'melzin.preview.ts', why: "it's the preview file, which every story loads", loads: 'the preview file loads it', reach: reach(['melzin.preview.ts', 'src/app.css', 'src/theme.css', 'src/fonts/brand.woff2'], { wanted: ['src/setup.ts'] }) },
      { file: 'melzin.config.ts', why: "it's Melzin's config", loads: "Melzin's config loads it", reach: reach(['melzin.config.ts']) },
      { file: 'tailwind.config.js', why: 'it says how every module builds', loads: 'tailwind.config.js loads it', reach: reach(['tailwind.config.js', 'tokens/colors.js']) },
      { file: 'tsconfig.json', why: 'it says how every module builds', loads: 'tsconfig.json extends it', reach: reach(['tsconfig.json', '/home/someone/tsconfig.base.json']) },
    ],
    stories: new Map([
      [POLL, reach([POLL, 'src/Poll.svelte', 'src/lib/format.ts', 'src/icons/pizza.svg'], { globs: ['src/icons/*.svg'] })],
      [BADGE, reach([BADGE, 'src/shadow.css'])],
      [CARD, reach([CARD, 'src/Card.svelte', 'src/lib/format.ts', 'src/card.css', 'src/shadow.css', '/home/someone/shared/Button.svelte'], { wanted: ['src/lib/money', 'src/lib/date.js', 'src/lib/ui'] })],
      [ABOUT, reach([ABOUT, 'designs/about.css'])],
    ]),
    pages: [
      { id: 'home', kind: 'design', file: 'designs/home.html', folders: ['designs'], reach: reach(['designs/home.html', 'src/shared/site.css']) },
      { id: 'home-dark', kind: 'design', file: 'designs/home.html', folders: ['designs'], reach: reach(['designs/home.html', 'src/shared/site.css']) },
      { id: ABOUT, kind: 'view', file: ABOUT, folders: ['designs'], reach: reach([ABOUT, 'designs/about.css']) },
      { id: 'checkout', kind: 'design', file: 'mockups/checkout.html', folders: ['mockups'], reach: reach(['mockups/checkout.html']) },
    ],
  }
  const touches = (...changed: string[]) => touched(changed, LOADS)
  const none = { storyFiles: [], designs: [] }
  const all = (file: string, why: string) => ({ all: { file, why }, storyFiles: [POLL, BADGE, CARD, ABOUT], designs: ['home', 'home-dark', 'checkout'] })

  test('a story file, its view, or a file they load at any depth touches its stories', () => {
    expect(touches('src/Poll.svelte')).toEqual({ storyFiles: [POLL], designs: [] })
    expect(touches(POLL)).toEqual({ storyFiles: [POLL], designs: [] })
    expect(touches('src/icons/pizza.svg')).toEqual({ storyFiles: [POLL], designs: [] })
    expect(touches(BADGE)).toEqual({ storyFiles: [BADGE], designs: [] })
    // A stylesheet that a view imports, and another @imports
    expect(touches('src/shadow.css')).toEqual({ storyFiles: [BADGE, CARD], designs: [] })
    // Outside the root, by its whole path
    expect(touches('/home/someone/shared/Button.svelte')).toEqual({ storyFiles: [CARD], designs: [] })
    // In the server's order, each once
    expect(touches('src/Card.svelte', 'src/lib/format.ts', 'src/Poll.svelte')).toEqual({ storyFiles: [POLL, CARD], designs: [] })
  })

  test('a file that a pattern of a story finds, a new one too', () => {
    expect(touches('src/icons/salad.svg')).toEqual({ storyFiles: [POLL], designs: [] })
    // A pattern from outside the root that finds files in it too, like a workspace package's
    const outside: Loads = { ...LOADS, stories: new Map([[BADGE, reach([BADGE], { globs: ['/home/someone/**/flags/*.svg'] })]]) }
    expect(touched(['src/flags/br.svg', '/home/someone/shared/flags/pt.svg'], outside)).toEqual({ storyFiles: [BADGE], designs: [] })
    expect(touched(['src/flags/br.svg'], outside)).toEqual({ storyFiles: [BADGE], designs: [] })
    expect(touches('src/icons/more/salad.svg')).toEqual(all('src/icons/more/salad.svg', "Melzin can't tell which designs load it, and a page can load it by its address"))
  })

  test('a file no page can load touches nothing: a module no story loads, docs, tests, and files outside what the server serves', () => {
    expect(touches('README.md', 'docs/guide.md', 'server/api.ts', 'src/Unused.svelte', 'src/lib/format.test.ts', 'src/vite.config.ts', 'src/data.json')).toEqual(none)
    expect(touches('/elsewhere/logo.png', '/elsewhere/package.json')).toEqual(none)
    expect(touches()).toEqual(none)
  })

  test('what every design loads, or what says how every module builds, touches everything, and says why', () => {
    expect(touches('src/Poll.svelte', 'src/app.css')).toEqual(all('src/app.css', 'the preview file loads it'))
    expect(touches('melzin.preview.ts')).toEqual(all('melzin.preview.ts', "it's the preview file, which every story loads"))
    // What it loads, deleted: the stylesheet its CSS @imports, the font it names, the module it imports
    expect(touches('src/theme.css')).toEqual(all('src/theme.css', 'the preview file loads it'))
    expect(touches('src/fonts/brand.woff2')).toEqual(all('src/fonts/brand.woff2', 'the preview file loads it'))
    expect(touches('src/setup.ts')).toEqual(all('src/setup.ts', 'the preview file loads it'))
    expect(touches('melzin.config.ts')).toEqual(all('melzin.config.ts', "it's Melzin's config"))
    // A build config, what it imports, and the tsconfig.json the root's tsconfig.json extends
    expect(touches('tokens/colors.js')).toEqual(all('tokens/colors.js', 'tailwind.config.js loads it'))
    expect(touches('/home/someone/tsconfig.base.json')).toEqual(all('/home/someone/tsconfig.base.json', 'tsconfig.json extends it'))
    for (const file of ['vite.config.ts', 'svelte.config.js', 'postcss.config.cjs', 'tailwind.config.mjs', 'tsconfig.json', 'tsconfig.app.json', 'jsconfig.json', '.env', '.env.production.local']) {
      expect(touches(file)).toEqual(all(file, 'it says how every module builds'))
    }
    // The root's, or a workspace's above it
    for (const file of ['package.json', 'bun.lock', 'pnpm-lock.yaml', '/home/someone/package.json', '/home/package-lock.json']) {
      expect(touches(file)).toEqual(all(file, 'it says which packages are installed'))
    }
  })

  test('a file in the public folder, or one the server can\'t place that a page can load by its address, touches everything', () => {
    for (const file of ['public/logo.svg', 'public/fonts/brand.woff2', 'public/data.json']) {
      expect(touches(file)).toEqual(all(file, "it's in the public folder, whose files any page can load by their address"))
    }
    for (const file of ['src/hero.png', 'src/new.css', 'src/ui/panel.scss', 'assets/brand.woff2', '/home/someone/shared/icon.svg']) {
      expect(touches('README.md', file)).toEqual(all(file, "Melzin can't tell which designs load it, and a page can load it by its address"))
    }
    // Once placed, only where it's loaded
    expect(touches('src/card.css')).toEqual({ storyFiles: [CARD], designs: [] })
  })

  test('a package.json or a tsconfig.json in a folder of its own touches the designs that load a file there', () => {
    // A workspace package's
    expect(touches('/home/someone/shared/package.json')).toEqual({ storyFiles: [CARD], designs: [] })
    expect(touches('/home/someone/shared/tsconfig.json')).toEqual({ storyFiles: [CARD], designs: [] })
    expect(touches('src/lib/package.json')).toEqual({ storyFiles: [POLL, CARD], designs: [] })
    // An HTML design that links a file there
    expect(touches('src/shared/tsconfig.json')).toEqual({ storyFiles: [], designs: ['home', 'home-dark'] })
    expect(touches('server/tsconfig.json', '/home/someone/other/package.json')).toEqual(none)
    // One where every design loads a file: the preview file loads src/app.css
    for (const file of ['src/package.json', 'tokens/package.json']) expect(touches(file)).toEqual(all(file, 'it says how the files in its folder build, and every design loads some of them'))
  })

  test('a file where an import that leads nowhere would lead touches its story, wherever the import would lead: a new one the server has yet to see', () => {
    // ./money, ./date.js (date.ts, as Vite resolves it) and ./ui (ui/index.ts)
    for (const file of ['src/lib/money.ts', 'src/lib/money.svelte', 'src/lib/date.ts', 'src/lib/ui.ts', 'src/lib/ui/index.ts']) {
      expect(touches(file)).toEqual({ storyFiles: [CARD], designs: [] })
    }
    for (const file of ['src/lib/moneys.ts', 'src/lib/money.test.ts', 'src/lib/ui/Button.svelte', 'src/money.ts']) expect(touches(file)).toEqual(none)
    expect([isWhere('src/a.ts', 'src/a.ts'), isWhere('src/a/index.svelte', 'src/a'), isWhere('src/ab.ts', 'src/a')]).toEqual([true, true, false])
  })

  test('a file deleted touches everything: a design may have loaded it by a name that leads nowhere now, or to another file', () => {
    const deleted = (...files: string[]) => touched(files, LOADS, { gone: new Set(files) })
    const why = "it's deleted, and Melzin can't tell which designs loaded it"
    // Through a tsconfig.json's paths, a package.json's imports or a package of the workspace, or ./alt, which is alt/index.ts now
    for (const file of ['src/lib/format-old.ts', 'src/alt.ts', '/home/someone/shared/Chip.svelte', 'melzin.preview.js', 'docs/guide.md']) {
      expect(deleted(file)).toEqual(all(file, why))
    }
    // A package.json or a tsconfig.json may have been how a design found its files
    for (const file of ['/home/someone/shared/package.json', 'src/lib/tsconfig.json']) expect(deleted(file)).toEqual(all(file, why))
    // Though a story still imports it, or its pattern finds it, another may have loaded it by another name, and an
    // HTML page in its folder
    for (const file of ['src/lib/money.ts', 'src/icons/salad.svg', 'designs/old.png']) expect(deleted(file)).toEqual(all(file, why))
    // What every design loads says why itself
    expect(deleted('src/theme.css')).toEqual(all('src/theme.css', 'the preview file loads it'))
    // Outside what the server serves, no page loaded it
    expect(deleted('/elsewhere/lib/format.ts')).toEqual(none)
    // Not deleted, it touches what it did
    expect(touches('src/lib/format-old.ts', 'docs/guide.md')).toEqual(none)
  })

  test("a folder, as a git submodule is, touches everything, as Melzin can't tell which of its files changed", () => {
    const why = "it's a folder, as a git submodule is, and Melzin can't tell which of its files changed"
    expect(touched(['vendor/ui'], LOADS, { folders: new Set(['vendor/ui']) })).toEqual(all('vendor/ui', why))
    expect(touched(['/elsewhere/vendor/ui'], LOADS, { folders: new Set(['/elsewhere/vendor/ui']) })).toEqual(none)
  })

  test('a build file above the root, where Vite looks for some, or in a folder the config names, touches everything', () => {
    for (const file of ['/home/someone/postcss.config.cjs', '/home/.postcssrc.json', '/home/someone/.env', '/home/someone/env/.env.local', 'config/postcss/postcss.config.js', 'config/.postcssrc']) {
      expect(touches(file)).toEqual(all(file, 'it says how every module builds'))
    }
    // Beside the root, or in a folder below it that the config doesn't name
    expect(touches('/home/someone/other/vite.config.ts', 'src/postcss.config.js', 'config/env/.env')).toEqual(none)
    // A tsconfig.json above the root that the root's files don't build with says how the files below it build
    const own: Loads = { ...LOADS, shared: LOADS.shared.filter((root) => root.file !== 'tsconfig.json') }
    expect(touched(['/home/someone/tsconfig.json'], own)).toEqual({ storyFiles: [CARD], designs: [] })
  })

  test("with a preprocessor's options in the Vite config, a stylesheet of its kind touches everything, which they can make load it", () => {
    const sassy: Loads = { ...LOADS, preprocessed: ['scss', 'sass'] }
    for (const file of ['src/styles/_vars.scss', 'src/old.sass']) {
      expect(touched([file], sassy)).toEqual(all(file, `the Vite config gives .${file.split('.').at(-1)} stylesheets options, which can make every one load it`))
    }
    expect(touched(['src/card.css'], sassy)).toEqual({ storyFiles: [CARD], designs: [] })
  })

  test("an HTML page's own file touches it alone, another file in its folder every page there, and what it links elsewhere", () => {
    expect(touches('designs/home.html')).toEqual({ storyFiles: [], designs: ['home', 'home-dark'] })
    expect(touches(ABOUT)).toEqual({ storyFiles: [ABOUT], designs: [] })
    expect(touches('designs/style.css')).toEqual({ storyFiles: [ABOUT], designs: ['home', 'home-dark'] })
    expect(touches('mockups/img/cart.png')).toEqual({ storyFiles: [], designs: ['checkout'] })
    expect(touches('src/shared/site.css')).toEqual({ storyFiles: [], designs: ['home', 'home-dark'] })
    expect(touches('designs-old/page.html', '/elsewhere/designs/style.css')).toEqual(none)
    // In the order of the story files given, page views too
    const reversed: Loads = { ...LOADS, stories: new Map([...LOADS.stories].reverse()) }
    expect(touched(['designs/style.css', 'src/lib/format.ts'], reversed).storyFiles).toEqual([ABOUT, CARD, POLL])
    // A page in the root can load any file in it, but none outside
    const root: Loads = { ...LOADS, pages: [{ id: 'landing', kind: 'design', file: 'index.html', folders: [''], reach: reach(['index.html']) }] }
    expect(touched(['src/Poll.svelte'], root)).toEqual({ storyFiles: [POLL], designs: ['landing'] })
    expect(touched(['/home/someone/shared/Button.svelte'], root)).toEqual({ storyFiles: [CARD], designs: [] })
  })
})

describe('what a change leaves of the designs named', () => {
  const story = (file: string, name: string): IndexStory => {
    const id = `${file.replace(/\W+/g, '-').toLowerCase()}--${name.toLowerCase()}`
    return { id, file, story: name, name, title: file, url: `/__melzin/frame?file=${encodeURIComponent(file)}&story=${name}` }
  }
  const designOf = (entry: IndexStory, size: string): Design => ({ id: `${entry.id}:${size}:light`, url: `${entry.url}&theme=light`, name: entry.name, section: entry.file, width: 390, column: entry.id, size, theme: 'light' })
  const POLL = story('src/Poll.stories.ts', 'Default')
  const CARD = story('src/Card.stories.ts', 'Default')
  const HOME: Design = { id: 'home', url: '/designs/home.html', name: 'home', section: 'designs', width: 1280 }
  const ABOUT: Design = { id: 'about', url: '/designs/about.html', name: 'about', section: 'designs', width: 1280 }
  const known = { stories: [POLL, CARD] }
  const named = { designs: [designOf(POLL, 'mobile'), designOf(CARD, 'mobile'), designOf(POLL, 'desktop'), HOME, ABOUT], files: ['src/Card.stories.ts', 'src/Broken.stories.ts', 'src/Poll.stories.ts'] }

  test('the designs of the story files and the HTML designs touched, in order, and the story files touched or changed', () => {
    expect(touchedOf(named, { storyFiles: ['src/Poll.stories.ts'], designs: ['about'] }, new Set(['src/Broken.stories.ts', 'src/Poll.svelte']), known)).toEqual({
      designs: [designOf(POLL, 'mobile'), designOf(POLL, 'desktop'), ABOUT],
      files: ['src/Broken.stories.ts', 'src/Poll.stories.ts'],
    })
    // Only what's named: a story file touched but not named stays out
    expect(touchedOf({ designs: [HOME], files: [] }, { storyFiles: ['src/Poll.stories.ts'], designs: [] }, new Set(['src/Poll.stories.ts']), known)).toEqual({ designs: [], files: [] })
  })
})

/** git with none of the user's config (no hooks, no ignores of theirs), and nothing above `home` taken for a repository. */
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

describe('the files changed since a git ref', () => {
  let home: string
  let env: Record<string, string>
  let repo: string
  const signal = new AbortController().signal
  const changed = async (ref: string, cwd = repo) => {
    const found = await changedSince(ref, cwd, { ...process.env, ...env }, signal)
    expect(found.top).toBe(repo)
    return found.files.map((file) => relative(repo, file)).sort()
  }

  beforeAll(async () => {
    home = await realpath(await mkdtemp(join(tmpdir(), 'melzin-git-')))
    env = gitEnv(home)
    repo = join(home, 'repo')
    await write(repo, { 'a.ts': 'a\n', 'b.ts': 'b\n', 'c.ts': 'c\n', 'd.ts': 'd\n', 'café.ts': 'café\n', 'sub/e.ts': 'e\n', 'sub/same.ts': 'same\n', '.gitignore': 'dist/\n' })
    git(env, repo, 'init', '-q', '-b', 'main')
    git(env, repo, 'add', '-A')
    git(env, repo, 'commit', '-q', '-m', 'One')
    await writeFile(join(repo, 'a.ts'), 'a, again\n')
    git(env, repo, 'commit', '-q', '-am', 'Two')
    // Staged, not staged, deleted, renamed, new, ignored, and changed back as it was
    await writeFile(join(repo, 'b.ts'), 'b, staged\n')
    git(env, repo, 'add', 'b.ts')
    await writeFile(join(repo, 'c.ts'), 'c, not staged\n')
    await unlink(join(repo, 'd.ts'))
    git(env, repo, 'mv', 'sub/e.ts', 'sub/f.ts')
    await write(repo, { 'g new.ts': 'g\n', 'ação.ts': 'ação\n', 'café.ts': 'café, again\n', 'dist/h.js': 'h\n', 'sub/same.ts': 'other\n' })
    await writeFile(join(repo, 'sub/same.ts'), 'same\n')
  })
  afterAll(async () => {
    if (home !== undefined) await rm(home, { recursive: true, force: true })
  })

  test('committed or not, staged or not, deleted, renamed and new, but not ignored, by their whole paths', async () => {
    // Names as they are, which git would quote otherwise
    const sinceHead = ['ação.ts', 'b.ts', 'c.ts', 'café.ts', 'd.ts', 'g new.ts', 'sub/e.ts', 'sub/f.ts']
    expect(await changed('HEAD')).toEqual(sinceHead)
    expect(await changed('HEAD~1')).toEqual(['a.ts', ...sinceHead].sort())
    expect(await changed('main~1')).toEqual(['a.ts', ...sinceHead].sort())
    // From a folder inside it, the same files
    expect(await changed('HEAD', join(repo, 'sub'))).toEqual(sinceHead)
  })

  test('in the repository that holds the folder, whatever the environment says of another, as a hook gets it', async () => {
    // A hook in a linked worktree gets GIT_DIR, one in a commit of some files GIT_INDEX_FILE
    const other = join(home, 'other')
    await write(other, { 'x.ts': 'x\n' })
    git(env, other, 'init', '-q', '-b', 'main')
    git(env, other, 'add', '-A')
    const elsewhere = { GIT_DIR: join(other, '.git'), GIT_WORK_TREE: other, GIT_INDEX_FILE: join(other, '.git', 'index'), GIT_COMMON_DIR: join(other, '.git') }
    const found = await changedSince('HEAD', join(repo, 'sub'), { ...process.env, ...env, ...elsewhere }, signal)
    expect(found.top).toBe(repo)
    expect(found.files.map((file) => relative(repo, file)).sort()).toEqual(['ação.ts', 'b.ts', 'c.ts', 'café.ts', 'd.ts', 'g new.ts', 'sub/e.ts', 'sub/f.ts'])
  })

  test("a submodule whose files or commit changed, and a repository in a folder git doesn't track yet, as their folders", async () => {
    const lib = join(home, 'lib')
    await write(lib, { 'Button.svelte': '<button>Go</button>\n' })
    git(env, lib, 'init', '-q', '-b', 'main')
    git(env, lib, 'add', '-A')
    git(env, lib, 'commit', '-q', '-m', 'UI')
    const top = join(home, 'with-submodule')
    await write(top, { 'a.ts': 'a\n' })
    git(env, top, 'init', '-q', '-b', 'main')
    git(env, top, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', lib, 'vendor/ui')
    git(env, top, 'add', '-A')
    git(env, top, 'commit', '-q', '-m', 'One')
    const since = async () => (await changedSince('HEAD', top, { ...process.env, ...env }, signal)).files.map((file) => relative(top, file)).sort()
    expect(await since()).toEqual([])
    await writeFile(join(top, 'vendor/ui/Button.svelte'), '<button>Stop</button>\n')
    expect(await since()).toEqual(['vendor/ui'])
    git(env, join(top, 'vendor/ui'), 'commit', '-q', '-am', 'Stop')
    expect(await since()).toEqual(['vendor/ui'])
    await write(top, { 'other/x.ts': 'x\n' })
    git(env, join(top, 'other'), 'init', '-q', '-b', 'main')
    expect(await since()).toEqual(['other', 'vendor/ui'])
  })

  test("says plainly when there's no repository, no such commit, or no git", async () => {
    const outside = join(home, 'elsewhere')
    await mkdir(outside, { recursive: true })
    await expect(changedSince('HEAD', outside, { ...process.env, ...env }, signal)).rejects.toThrow(`--changed needs a git repository, and ${outside} isn't in one`)
    // A ref that looks like one of git's options is a ref like any other, and a tree is no commit
    const written = join(home, 'written')
    for (const ref of ['nope', 'HEAD~5', 'HEAD^{tree}', `--output=${written}`]) {
      await expect(changedSince(ref, repo, { ...process.env, ...env }, signal)).rejects.toThrow(`there's no commit ${ref} in the git repository at ${repo}`)
    }
    expect(existsSync(written)).toBe(false)
    await expect(changedSince('HEAD', repo, { ...process.env, ...env, PATH: join(home, 'no-bin') }, signal)).rejects.toThrow("--changed needs git, and there's none on the PATH")
  })

  test('before the first commit, every file is new to HEAD', async () => {
    const fresh = join(home, 'fresh')
    await write(fresh, { 'src/a.ts': 'a\n', 'b.ts': 'b\n' })
    git(env, fresh, 'init', '-q', '-b', 'main')
    git(env, fresh, 'add', 'b.ts')
    const found = await changedSince('HEAD', fresh, { ...process.env, ...env }, signal)
    expect(found.files.map((file) => relative(fresh, file)).sort()).toEqual(['b.ts', 'src/a.ts'])
    await expect(changedSince('main', fresh, { ...process.env, ...env }, signal)).rejects.toThrow(`there's no commit main in the git repository at ${fresh}`)
  })
})

/**
 * A project of views and stories, with a preview file that loads a module and a stylesheet with a font, an
 * alias, pages that are views, an HTML design, and views that load files in each of the ways a change
 * can reach them: a stylesheet another @imports, one a view's <style> @imports, an image its style names, a
 * file in the public folder, files found by a pattern, a file new URL() points to, a module a page's own
 * script imports, and what the build configs import.
 */
const PROJECT = {
  'melzin.config.js': [
    'export default {',
    "  sizes: { tablet: false, desktop: false },",
    "  views: ['src/ui/Badge.svelte', 'src/ui/Tokens.svelte', 'src/ui/Panel.svelte', 'src/ui/Hero.svelte', 'src/ui/Logo.svelte', 'src/ui/Icons.svelte', 'src/ui/Asset.svelte', 'pages/about.html', 'pages/greet.html'],",
    "  html: 'designs',",
    "  alias: { $lib: 'src/lib' },",
    '}',
    '',
  ].join('\n'),
  'melzin.preview.js': "import './src/app.css'\nimport './src/setup.ts'\n\nexport default {}\n",
  'src/app.css': "@import './theme.css';\n\n@font-face {\n  font-family: Brand;\n  src: url('./fonts/brand.woff2') format('woff2');\n}\n\nbody { margin: 0; font-family: Brand, sans-serif; }\n",
  'src/theme.css': ':root { --ink: #222; }\n',
  'src/setup.ts': "document.documentElement.dataset.setUp = 'yes'\n",
  'src/lib/text.ts': 'export const shout = (text: string): string => text.toUpperCase()\n',
  'src/lib/greet.ts': "export const greet = (name: string): string => `Hello, ${name}`\n",
  'src/ui/Title.svelte': "<script lang=\"ts\">\n  import { shout } from '$lib/text.ts'\n  import note from './title.txt?raw'\n</script>\n\n<h1>{shout('pizza')}</h1>\n<p>{note}</p>\n",
  'src/ui/title.txt': 'Hot from the oven\n',
  'src/ui/Card.svelte': "<script lang=\"ts\">\n  import Title from './Title.svelte'\n  import './card.css'\n</script>\n\n<article><Title /></article>\n",
  'src/ui/card.css': "@import './shadow.css';\n\narticle { padding: 1rem; }\n",
  'src/ui/shadow.css': 'article, .badge { box-shadow: 0 1px 2px #0002; }\n',
  'src/ui/Badge.svelte': "<script lang=\"ts\">\n  import './shadow.css'\n</script>\n\n<span class=\"badge\">New</span>\n",
  'src/ui/Tokens.svelte': "<p class=\"tokens\">Tokens</p>\n\n<style>\n  @import './tokens.css';\n</style>\n",
  'src/ui/tokens.css': '.tokens { color: #222; }\n',
  'src/ui/Panel.svelte': "<script lang=\"ts\">\n  import './panel.css'\n</script>\n\n<section class=\"panel\">Panel</section>\n",
  'src/ui/panel.css': "@import './partial.css';\n\n.panel { padding: 1rem; }\n",
  'src/ui/partial.css': '.panel { border: 1px solid #ccc; }\n',
  'src/ui/Hero.svelte': '<div class="hero"></div>\n\n<style>\n  .hero { min-height: 2rem; background: url(./hero.png); }\n</style>\n',
  'src/ui/Logo.svelte': '<img src="/logo.svg" alt="Logo" width="24" height="24" />\n',
  'public/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="#222" /></svg>\n',
  'src/ui/Icons.svelte': "<script lang=\"ts\">\n  const icons = import.meta.glob('./icons/*.svg', { eager: true, query: '?raw', import: 'default' })\n  const sizes = import.meta.glob<number>('./sizes/*.ts', { eager: true, import: 'size' })\n</script>\n\n{#each Object.entries(icons) as [file, icon] (file)}\n  <span style:width=\"{Object.values(sizes)[0]}px\">{@html icon}</span>\n{/each}\n",
  'src/ui/sizes/small.ts': "import { units } from '../../lib/units.ts'\n\nexport const size = units(4)\n",
  'src/lib/units.ts': 'export const units = (count: number): number => count * 4\n',
  'src/ui/icons/one.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="8" /></svg>\n',
  'src/ui/Asset.svelte': "<script lang=\"ts\">\n  const src = new URL('./asset.png', import.meta.url).href\n  // A folder a script could fetch any file from\n  const parts = new URL('./parts/', import.meta.url).href\n</script>\n\n<img {src} alt=\"Asset\" width=\"16\" height=\"16\" data-parts={parts} />\n",
  'stories/Title.stories.ts': "import Title from '../src/ui/Title.svelte'\n\nexport default { component: Title }\n\nexport const Default = {}\n",
  'stories/Card.stories.ts': "import Card from '../src/ui/Card.svelte'\n\nexport default { component: Card }\n\nexport const Default = {}\n",
  'pages/about.html': '<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><title>About</title><link rel="stylesheet" href="./about.css"></head>\n<body><h1>About</h1></body>\n</html>\n',
  'pages/about.css': 'h1 { color: #222; }\n',
  'pages/greet.html': "<!doctype html>\n<html lang=\"en\">\n<head><meta charset=\"utf-8\"><title>Greet</title></head>\n<body><h1>Hi</h1>\n<script type=\"module\">\n  import { greet } from '/src/lib/greet.ts'\n  document.querySelector('h1').textContent = greet('Ana')\n</script>\n</body>\n</html>\n",
  'designs/home/home.html': '<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><title>Home</title><link rel="stylesheet" href="../site.css"><link rel="stylesheet" href="/src/shared/site.css"><style>@import \'/src/shared/print.css\';</style></head>\n<body><main><h1>Home</h1></main></body>\n</html>\n',
  'designs/site.css': 'main { margin: 0 auto; }\n',
  'src/shared/site.css': 'h1 { letter-spacing: 0.01em; }\n',
  'src/shared/print.css': '@media print { h1 { color: #000; } }\n',
  'tailwind.config.js': "import colors from './tokens/colors.js'\n\nexport default { theme: { colors } }\n",
  'tokens/colors.js': "export default { ink: '#222' }\n",
  'postcss.config.js': "import local from './postcss/local.js'\n\nexport default { plugins: [local()] }\n",
  'postcss/local.js': "export default () => ({ postcssPlugin: 'local' })\n",
  // Its options from files of their own: one named as TypeScript lets it be, without .json, and a package's
  'tsconfig.json': '{\n  // The project\'s options\n  "extends": ["./config/base", "@acme/tsconfig/base.json"],\n}\n',
  'config/base.json': '{ "compilerOptions": {} }\n',
  'node_modules/@acme/tsconfig/package.json': '{ "name": "@acme/tsconfig", "version": "1.0.0" }\n',
  'node_modules/@acme/tsconfig/base.json': '{ "compilerOptions": {} }\n',
  'server/api.ts': 'export const port = 3000\n',
  'docs/notes.md': '# Notes\n',
}

/** A picture of one pixel. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')

/** The project, with its pictures and its font. */
async function makeChangedProject(more: Record<string, string> = {}): Promise<string> {
  const root = await makeProject({ ...PROJECT, ...more })
  await writeFile(join(root, 'src/ui/hero.png'), PNG)
  await writeFile(join(root, 'src/ui/asset.png'), PNG)
  await writeFile(join(root, 'src/ui/unused.png'), PNG)
  await mkdir(join(root, 'src/fonts'), { recursive: true })
  await copyFile(join(import.meta.dir, 'fixtures', 'meteor', 'public', 'fonts', 'fixture-sans.woff2'), join(root, 'src/fonts/brand.woff2'))
  return root
}

/** Every story file of the project, in the server's order. */
const STORY_FILES = [
  'pages/about.html',
  'pages/greet.html',
  'src/ui/Asset.svelte',
  'src/ui/Badge.svelte',
  'src/ui/Hero.svelte',
  'src/ui/Icons.svelte',
  'src/ui/Logo.svelte',
  'src/ui/Panel.svelte',
  'src/ui/Tokens.svelte',
  'stories/Card.stories.ts',
  'stories/Title.stories.ts',
]

describe('what the server says a change touches', () => {
  let root: string
  let server: MelzinServer
  const ask = async (body: unknown) => {
    const response = await fetch(new URL(CHANGED_PATH, server.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    return { status: response.status, body: (await response.json()) as ChangedJson | { error: string } }
  }
  const touches = async (...files: string[]) => {
    const { status, body } = await ask({ files: files.map((file) => join(root, file)) })
    expect(status).toBe(200)
    return body
  }
  const stories = (...storyFiles: string[]) => ({ all: null, storyFiles, designs: [] })
  const designs = { all: null, storyFiles: [], designs: [expect.any(String)] }
  const everything = (file: string, why: string) => ({ all: { file, why }, storyFiles: STORY_FILES, designs: [expect.any(String)] })
  /** What a file touches when it's gone, as git says a deleted file changed. */
  const touchesGone = async (file: string) => {
    const path = join(root, file)
    const kept = await Bun.file(path).bytes()
    await unlink(path)
    try {
      return await touches(file)
    } finally {
      await writeFile(path, kept)
    }
  }

  beforeAll(async () => {
    root = await makeChangedProject()
    server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.vite'), browser: null })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (root !== undefined) await rm(root, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('the stories whose story file, view, or a module they load changed, through an alias too', async () => {
    expect(await touches('src/lib/text.ts')).toEqual(stories('stories/Card.stories.ts', 'stories/Title.stories.ts'))
    expect(await touches('src/ui/Card.svelte')).toEqual(stories('stories/Card.stories.ts'))
    expect(await touches('stories/Title.stories.ts')).toEqual(stories('stories/Title.stories.ts'))
    // A file imported as its text
    expect(await touches('src/ui/title.txt')).toEqual(stories('stories/Card.stories.ts', 'stories/Title.stories.ts'))
    // A view with no stories file
    expect(await touches('src/ui/Badge.svelte')).toEqual(stories('src/ui/Badge.svelte'))
    expect(await touches('server/api.ts', 'docs/notes.md')).toEqual(stories())
  })

  test('a stylesheet, through what @imports it, a view that imports it, or a view whose <style> @imports it', async () => {
    expect(await touches('src/ui/card.css')).toEqual(stories('stories/Card.stories.ts'))
    // Badge imports it, and card.css @imports it
    expect(await touches('src/ui/shadow.css')).toEqual(stories('src/ui/Badge.svelte', 'stories/Card.stories.ts'))
    expect(await touches('src/ui/tokens.css')).toEqual(stories('src/ui/Tokens.svelte'))
    // Which only panel.css @imports
    expect(await touches('src/ui/partial.css')).toEqual(stories('src/ui/Panel.svelte'))
  })

  test('a file deleted: everything, and why, whoever names it', async () => {
    for (const file of ['src/ui/tokens.css', 'src/ui/partial.css', 'src/ui/hero.png', 'src/ui/asset.png', 'src/shared/site.css', 'src/lib/text.ts', 'docs/notes.md']) {
      expect(await touchesGone(file)).toEqual(everything(file, "it's deleted, and Melzin can't tell which designs loaded it"))
    }
  })

  test('an image a style names, a file or a folder new URL() points to, and the files a pattern finds, a new one too', async () => {
    expect(await touches('src/ui/hero.png')).toEqual(stories('src/ui/Hero.svelte'))
    expect(await touches('src/ui/asset.png')).toEqual(stories('src/ui/Asset.svelte'))
    await write(root, { 'src/ui/parts/list.json': '[]\n', 'src/ui/icons/two.svg': '<svg xmlns="http://www.w3.org/2000/svg" />\n' })
    try {
      expect(await touches('src/ui/parts/list.json')).toEqual(stories('src/ui/Asset.svelte'))
      expect(await touches('src/ui/icons/two.svg')).toEqual(stories('src/ui/Icons.svelte'))
    } finally {
      await rm(join(root, 'src/ui/parts'), { recursive: true })
      await rm(join(root, 'src/ui/icons/two.svg'))
    }
    expect(await touches('src/ui/icons/one.svg')).toEqual(stories('src/ui/Icons.svelte'))
    // What a module a pattern finds imports
    expect(await touches('src/lib/units.ts')).toEqual(stories('src/ui/Icons.svelte'))
  })

  test('an HTML page, by its own file, a file in its folder, what it links elsewhere, and what its own script imports', async () => {
    expect(await touches('designs/home/home.html')).toEqual(designs)
    // A file in the html folder, for a design in a folder of it
    expect(await touches('designs/site.css')).toEqual(designs)
    expect(await touches('src/shared/site.css')).toEqual(designs)
    // What its own <style> @imports
    expect(await touches('src/shared/print.css')).toEqual(designs)
    // A page that's a view, by a file in its folder, and the module its own script imports
    expect(await touches('pages/about.css')).toEqual(stories('pages/about.html', 'pages/greet.html'))
    expect(await touches('src/lib/greet.ts')).toEqual(stories('pages/greet.html'))
  })

  test('the preview file, what it loads, the config, a build config and what it imports, or package.json: everything, and why', async () => {
    expect(await touches('melzin.preview.js')).toEqual(everything('melzin.preview.js', "it's the preview file, which every story loads"))
    expect(await touches('src/app.css')).toEqual(everything('src/app.css', 'the preview file loads it'))
    expect(await touches('src/theme.css')).toEqual(everything('src/theme.css', 'the preview file loads it'))
    // Gone: the stylesheet its CSS @imports, the module it imports, and the font its CSS names
    for (const file of ['src/theme.css', 'src/setup.ts', 'src/fonts/brand.woff2']) expect(await touchesGone(file)).toEqual(everything(file, 'the preview file loads it'))
    expect(await touches('melzin.config.js')).toEqual(everything('melzin.config.js', "it's Melzin's config"))
    expect(await touches('tokens/colors.js')).toEqual(everything('tokens/colors.js', 'tailwind.config.js loads it'))
    expect(await touches('postcss/local.js')).toEqual(everything('postcss/local.js', 'postcss.config.js loads it'))
    // What tsconfig.json extends: a file named without .json, and a package's
    for (const file of ['config/base.json', 'node_modules/@acme/tsconfig/base.json']) expect(await touches(file)).toEqual(everything(file, 'tsconfig.json extends it'))
    expect(await touches('package.json')).toEqual(everything('package.json', 'it says which packages are installed'))
  })

  test('a tsconfig.json above the root, for a project that has none of its own: everything, and why', async () => {
    const top = await makeProject({
      'tsconfig.json': '{ "compilerOptions": { "strict": true } }\n',
      'app/src/Title.svelte': '<h1>Pizza</h1>\n',
      'app/src/Title.stories.ts': "import Title from './Title.svelte'\n\nexport default { component: Title }\n\nexport const Default = {}\n",
    })
    const above = await startServer({ root: join(top, 'app'), port: 0, logLevel: 'silent', cacheDir: join(top, 'node_modules', '.vite'), browser: null })
    try {
      const files = [join(top, 'tsconfig.json')]
      const response = await fetch(new URL(CHANGED_PATH, above.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files }) })
      expect(await response.json()).toEqual({ all: { file: `${top}/tsconfig.json`, why: 'it says how every module builds' }, storyFiles: ['src/Title.stories.ts'], designs: [] })
    } finally {
      await above.close()
      await rm(top, { recursive: true, force: true })
    }
  })

  test("in the workspace around the root, which Vite serves too: a package's stylesheet touches what @imports it, and a picture the server can't place everything", async () => {
    const top = await makeProject({
      'package.json': '{ "name": "workspace", "private": true, "workspaces": ["app", "packages/*"] }\n',
      'packages/theme/package.json': '{ "name": "@acme/theme", "private": true }\n',
      'packages/theme/theme.css': ':root { --ink: #222; }\n',
      'app/package.json': '{ "name": "app", "private": true, "type": "module" }\n',
      'app/src/Title.svelte': "<script lang=\"ts\">\n  import './title.css'\n</script>\n\n<h1>Pizza</h1>\n",
      'app/src/title.css': "@import '@acme/theme/theme.css';\n\nh1 { color: var(--ink); }\n",
      'app/src/Title.stories.ts': "import Title from './Title.svelte'\n\nexport default { component: Title }\n\nexport const Default = {}\n",
      'app/src/Note.svelte': '<p>Note</p>\n',
      'app/src/Note.stories.ts': "import Note from './Note.svelte'\n\nexport default { component: Note }\n\nexport const Default = {}\n",
      'shared/logo.png': 'a picture\n',
    })
    // The workspace's package, linked as a package manager links it
    await mkdir(join(top, 'node_modules', '@acme'), { recursive: true })
    await symlink(join(top, 'packages', 'theme'), join(top, 'node_modules', '@acme', 'theme'))
    const app = await startServer({ root: join(top, 'app'), port: 0, logLevel: 'silent', cacheDir: join(top, 'node_modules', '.vite'), browser: null })
    try {
      const ask = async (file: string) => {
        const response = await fetch(new URL(CHANGED_PATH, app.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files: [file] }) })
        return response.json()
      }
      expect(await ask(`${top}/packages/theme/theme.css`)).toEqual({ all: null, storyFiles: ['src/Title.stories.ts'], designs: [] })
      const file = `${top}/shared/logo.png`
      expect(await ask(file)).toEqual({ all: { file, why: "Melzin can't tell which designs load it, and a page can load it by its address" }, storyFiles: ['src/Note.stories.ts', 'src/Title.stories.ts'], designs: [] })
      // Outside what Vite serves, no page can load it
      expect(await ask(join(dirname(top), 'elsewhere.png'))).toEqual({ all: null, storyFiles: [], designs: [] })
    } finally {
      await app.close()
      await rm(top, { recursive: true, force: true })
    }
  })

  test("a file in the public folder, or a picture or a stylesheet the server can't place: everything, and why", async () => {
    expect(await touchesGone('public/logo.svg')).toEqual(everything('public/logo.svg', "it's in the public folder, whose files any page can load by their address"))
    expect(await touches('src/ui/unused.png')).toEqual(everything('src/ui/unused.png', "Melzin can't tell which designs load it, and a page can load it by its address"))
  })

  test('a new file where an import that leads nowhere would lead, through an alias or by its path from the root too, touches its stories', async () => {
    await writeFile(join(root, 'src/ui/Price.svelte'), "<script lang=\"ts\">\n  import { money } from '$lib/money'\n  import { day } from './dates.js'\n  import { tax } from '/src/lib/tax.ts'\n</script>\n\n<p>{money(1)} {day()} {tax(1)}</p>\n")
    await writeFile(join(root, 'stories/Price.stories.ts'), "import Price from '../src/ui/Price.svelte'\n\nexport default { component: Price }\n\nexport const Default = {}\n")
    try {
      // The watcher has seen the new story file when the server knows it
      for (let tries = 0; ; tries++) {
        const { storyFiles } = (await touches('src/ui/Price.svelte')) as ChangedJson
        if (storyFiles.includes('stories/Price.stories.ts')) break
        if (tries > 100) throw new Error("the server doesn't know stories/Price.stories.ts")
        await Bun.sleep(100)
      }
      // Whether the server has seen them yet or not
      const added = ['src/lib/money.ts', 'src/ui/dates.ts', 'src/lib/tax.ts', 'src/lib/moneys.ts']
      await write(root, Object.fromEntries(added.map((file) => [file, 'export const money = 1, day = 2, tax = 3\n'])))
      expect(await touches('src/lib/money.ts')).toEqual(stories('stories/Price.stories.ts'))
      expect(await touches('src/ui/dates.ts')).toEqual(stories('stories/Price.stories.ts'))
      expect(await touches('src/lib/tax.ts')).toEqual(stories('stories/Price.stories.ts'))
      expect(await touches('src/lib/moneys.ts')).toEqual(stories())
      for (const file of added) await rm(join(root, file))
    } finally {
      await rm(join(root, 'stories/Price.stories.ts'))
      await rm(join(root, 'src/ui/Price.svelte'))
    }
  })

  test("a folder, as a git submodule is: everything, and why", async () => {
    await write(root, { 'vendor/ui/Button.svelte': '<button>Go</button>\n' })
    try {
      const why = "it's a folder, as a git submodule is, and Melzin can't tell which of its files changed"
      expect(((await touches('vendor/ui')) as ChangedJson).all).toEqual({ file: 'vendor/ui', why })
      // As git names a repository it doesn't track yet
      expect(((await touches('vendor/ui/')) as ChangedJson).all).toEqual({ file: 'vendor/ui', why })
    } finally {
      await rm(join(root, 'vendor'), { recursive: true })
    }
  })

  test('asks for whole paths', async () => {
    for (const body of [{}, { files: 'src/ui/Card.svelte' }, { files: ['src/ui/Card.svelte'] }]) {
      const answer = await ask(body)
      expect(answer.status).toBe(400)
      expect(answer.body).toEqual({ error: expect.stringContaining('by their whole paths') })
    }
  })
})

describe('what the server says a change touches, through the names Vite resolves and the build files the config names', () => {
  let top: string
  let server: MelzinServer
  const touches = async (...files: string[]) => {
    const response = await fetch(new URL(CHANGED_PATH, server.url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files: files.map((file) => join(top, file)) }) })
    expect(response.status).toBe(200)
    return (await response.json()) as ChangedJson
  }
  /** What a file touches when it's gone. */
  const touchesGone = async (file: string) => {
    const path = join(top, file)
    const kept = await Bun.file(path).bytes()
    await unlink(path)
    try {
      return await touches(file)
    } finally {
      await writeFile(path, kept)
    }
  }
  const story = (name: string) => `import View from '../src/${name}.svelte'\n\nexport default { component: View }\n\nexport const Default = {}\n`
  const STORIES = ['stories/Composed.stories.ts', 'stories/Deep.stories.ts', 'stories/Fallback.stories.ts', 'stories/Icons.stories.ts', 'stories/Paths.stories.ts', 'stories/Plain.stories.ts', 'stories/Price.stories.ts', 'stories/Widgets.stories.ts']
  const stories = (...storyFiles: string[]) => ({ all: null, storyFiles, designs: [] })
  const everything = (file: string, why: string) => ({ all: { file: file.startsWith('/') ? file : file.replace(/^app\//, ''), why }, storyFiles: STORIES, designs: [] })

  beforeAll(async () => {
    top = await makeProject({
      'package.json': '{ "name": "workspace", "private": true, "workspaces": ["app", "packages/*"] }\n',
      '.env': 'VITE_TITLE=Pizza\n',
      'env/.env': 'VITE_TITLE=Pasta\n',
      'postcss.config.cjs': 'module.exports = { plugins: [] }\n',
      'packages/ui/package.json': '{ "name": "@acme/ui", "private": true, "type": "module", "exports": { "./*": "./src/*" } }\n',
      'packages/ui/src/Button.svelte': '<button>Go</button>\n',
      'app/package.json': '{ "name": "app", "private": true, "type": "module", "imports": { "#lib/*": "./src/lib/*" } }\n',
      // Its paths lead the files it includes, views too
      'app/tsconfig.json': '{ "include": ["src/**/*.ts", "src/**/*.svelte", "stories/**/*.ts"], "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }\n',
      'app/melzin.config.js': [
        'export default {',
        "  viteConfig: 'config/vite.app.js',",
        "  vite: { resolve: { tsconfigPaths: true }, envDir: '../env', css: { postcss: 'config/postcss', preprocessorOptions: { scss: { additionalData: '@use \"vars\" as *;' } } } },",
        '}',
        '',
      ].join('\n'),
      'app/config/vite.app.js': "import { greeting } from './greeting.js'\n\nexport default { define: { __GREETING__: JSON.stringify(greeting) } }\n",
      'app/config/greeting.js': "export const greeting = 'Hello'\n",
      // Through a tsconfig.json's paths, a package.json's imports, a package of the workspace, and ./alt, which is alt.ts until it's gone
      'app/src/lib/format.ts': 'export const format = (n: number): string => `#${n}`\n',
      'app/src/Paths.svelte': "<script lang=\"ts\">\n  import { format } from '@/lib/format'\n</script>\n\n<p>{format(3)}</p>\n",
      'app/src/lib/money.ts': 'export const money = (n: number): string => `$${n}`\n',
      'app/src/Price.svelte': "<script lang=\"ts\">\n  import { money } from '#lib/money.ts'\n</script>\n\n<p>{money(3)}</p>\n",
      'app/src/Deep.svelte': "<script lang=\"ts\">\n  import Button from '@acme/ui/Button.svelte'\n</script>\n\n<Button />\n",
      'app/src/alt.ts': "export const word = 'Alt'\n",
      'app/src/alt/index.ts': "export const word = 'Index'\n",
      'app/src/Fallback.svelte': "<script lang=\"ts\">\n  import { word } from './alt'\n</script>\n\n<p>{word}</p>\n",
      // A pattern through a tsconfig.json's paths
      'app/src/icons/Star.svelte': '<b>*</b>\n',
      'app/src/Icons.svelte': "<script lang=\"ts\">\n  const icons = import.meta.glob('@/icons/*.svelte', { eager: true, import: 'default' })\n</script>\n\n{#each Object.values(icons) as Icon}<Icon />{/each}\n",
      // And one through a name Vite can't resolve
      'app/src/Widgets.svelte': "<script lang=\"ts\">\n  const widgets = import.meta.glob('@nowhere/widgets/*.svelte', { eager: true, import: 'default' })\n</script>\n\n{#each Object.values(widgets) as Widget}<Widget />{/each}\n",
      // A CSS module that composes a class from another, which a view imports itself too
      'app/src/base.module.css': '.base { padding: 4px; }\n',
      'app/src/a.module.css': ".box { composes: base from './base.module.css'; color: #222; }\n",
      'app/src/Composed.svelte': "<script lang=\"ts\">\n  import styles from './a.module.css'\n</script>\n\n<p class={styles.box}>Composed</p>\n",
      'app/src/Plain.svelte': "<script lang=\"ts\">\n  import styles from './base.module.css'\n</script>\n\n<i class={styles.base}>Plain</i>\n",
      'app/src/styles/_vars.scss': '$width: 200px;\n',
      ...Object.fromEntries(['Composed', 'Deep', 'Fallback', 'Icons', 'Paths', 'Plain', 'Price', 'Widgets'].map((name) => [`app/stories/${name}.stories.ts`, story(name)])),
    })
    // The workspace's package, linked as a package manager links it
    await mkdir(join(top, 'node_modules', '@acme'), { recursive: true })
    await symlink(join(top, 'packages', 'ui'), join(top, 'node_modules', '@acme', 'ui'))
    server = await startServer({ root: join(top, 'app'), port: 0, logLevel: 'silent', cacheDir: join(top, 'node_modules', '.vite'), browser: null })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    if (top !== undefined) await rm(top, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('a file a name Vite resolves leads to touches what imports it, but deleted, everything, as the name leads nowhere now, or elsewhere', async () => {
    expect(await touches('app/src/lib/format.ts')).toEqual(stories('stories/Paths.stories.ts'))
    expect(await touches('app/src/lib/money.ts')).toEqual(stories('stories/Price.stories.ts'))
    // And Widgets, whose pattern Vite can't place, may load any view
    expect(await touches('packages/ui/src/Button.svelte')).toEqual(stories('stories/Deep.stories.ts', 'stories/Widgets.stories.ts'))
    expect(await touches('app/src/alt.ts')).toEqual(stories('stories/Fallback.stories.ts'))
    for (const file of ['app/src/lib/format.ts', 'app/src/lib/money.ts', 'packages/ui/src/Button.svelte', 'packages/ui/package.json', 'app/src/alt.ts']) {
      expect(await touchesGone(file)).toEqual(everything(file.startsWith('app/') ? file : join(top, file), "it's deleted, and Melzin can't tell which designs loaded it"))
    }
  })

  test("the files a pattern through a tsconfig.json's paths finds, a new one too, and any file of its kind for a pattern Vite can't place", async () => {
    // Widgets' pattern, which Vite can't place, may find any view
    expect(await touches('app/src/icons/Star.svelte')).toEqual(stories('stories/Icons.stories.ts', 'stories/Widgets.stories.ts'))
    await writeFile(join(top, 'app/src/icons/Moon.svelte'), '<b>)</b>\n')
    try {
      expect(await touches('app/src/icons/Moon.svelte')).toEqual(stories('stories/Icons.stories.ts', 'stories/Widgets.stories.ts'))
    } finally {
      await rm(join(top, 'app/src/icons/Moon.svelte'))
    }
    expect(await touches('packages/ui/src/Button.svelte')).toEqual(stories('stories/Deep.stories.ts', 'stories/Widgets.stories.ts'))
    expect(await touches('app/src/lib/format.ts')).toEqual(stories('stories/Paths.stories.ts'))
  })

  test('the Vite config the config names, and what it imports: everything, and why', async () => {
    expect(await touches('app/config/vite.app.js')).toEqual(everything('app/config/vite.app.js', "it's the Vite config Melzin's config names, which every module builds with"))
    expect(await touches('app/config/greeting.js')).toEqual(everything('app/config/greeting.js', 'config/vite.app.js loads it'))
  })

  test('a .env file in envDir, and a PostCSS config where Vite looks for one, above the root too: everything, and why', async () => {
    for (const file of ['env/.env', 'env/.env.development', '.env', 'postcss.config.cjs', 'app/config/postcss/postcss.config.js']) {
      expect(await touches(file)).toEqual(everything(file.startsWith('app/') ? file : join(top, file), 'it says how every module builds'))
    }
  })

  test("a CSS module that another composes from touches what imports either, and with a preprocessor's options, a stylesheet of its kind everything", async () => {
    expect(await touches('app/src/base.module.css')).toEqual(stories('stories/Composed.stories.ts', 'stories/Plain.stories.ts'))
    expect(await touches('app/src/styles/_vars.scss')).toEqual(everything('app/src/styles/_vars.scss', 'the Vite config gives .scss stylesheets options, which can make every one load it'))
  })
})

describe.skipIf(BROWSER_PATH === undefined)('melzin check --changed, in a git repository', () => {
  let home: string
  let env: Record<string, string>
  let root: string
  let server: MelzinServer
  const run = (args: string[], cwd = root) => runCli(['check', ...args], { cwd, env })
  const onServer = async (...args: string[]) => {
    const { code, out, err } = await run(['--changed', ...args, '--port', new URL(server.url).port])
    return { code, out: out.replace(/\s+/g, ' '), err }
  }
  const json = async (...args: string[]) => {
    const { code, out, err } = await run(['--changed', ...args, '--port', new URL(server.url).port, '--json'])
    expect(err).toBe('')
    const report = JSON.parse(out) as CheckReport
    return { code, stories: report.stories.map((story) => story.story), designs: report.designs.map((design) => design.file), files: report.files.map((file) => file.file), changed: report.changed }
  }

  beforeAll(async () => {
    home = await realpath(await mkdtemp(join(tmpdir(), 'melzin-home-')))
    env = { ...gitEnv(home), ...(BROWSER_PATH === undefined ? {} : { MELZIN_BROWSER: BROWSER_PATH }) }
    root = await makeChangedProject({ '.gitignore': 'node_modules/\n' })
    git(env, root, 'init', '-q', '-b', 'main')
    git(env, root, 'add', '-A')
    git(env, root, 'commit', '-q', '-m', 'One')
    // A view that breaks an isolation rule, committed before
    await writeFile(join(root, 'src/ui/Badge.svelte'), "<script lang=\"ts\">\n  import './shadow.css'\n  const now = Date.now()\n</script>\n\n<span class=\"badge\">New {now}</span>\n")
    git(env, root, 'commit', '-q', '-am', 'Two')
    server = await startServer({ root, port: 0, logLevel: 'silent', cacheDir: join(root, 'node_modules', '.vite'), browser: chromium() })
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    await server?.close()
    for (const folder of [root, home]) if (folder !== undefined) await rm(folder, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test('nothing changed: nothing to check, which passes, with no Melzin needed', async () => {
    expect(await run(['--changed', 'HEAD'])).toEqual({ code: 0, out: 'Nothing to check: nothing changed since HEAD.', err: '' })
    const { code, out } = await run(['--changed', 'HEAD', '--json'])
    expect(code).toBe(0)
    expect(JSON.parse(out)).toMatchObject({ root, server: null, browser: null, changed: { since: 'HEAD', files: 0 }, summary: { stories: 0, designs: 0, frames: 0 }, stories: [], files: [] })
  })

  test('a change to a module checks the stories that load it, and the rules in their views alone', async () => {
    await writeFile(join(root, 'src/lib/text.ts'), 'export const shout = (text: string): string => `${text.toUpperCase()}!`\n')
    expect(await json('HEAD')).toEqual({ code: 0, stories: ['stories/Card.stories.ts:Default', 'stories/Title.stories.ts:Default'], designs: [], files: [], changed: { since: 'HEAD', files: 1 } })
    const { code, out } = await onServer('HEAD')
    expect(code).toBe(0)
    expect(out).toMatch(/^Checked what the one file changed since HEAD touches: 2 stories \(2 frames: mobile\), in headless \S+ \d+, on the Melzin at \S+: no problems found\.$/)
    // Since the commit before, the view that breaks a rule is checked too
    expect(await json('HEAD~1')).toEqual({ code: 1, stories: ['src/ui/Badge.svelte:AsDesigned', 'stories/Card.stories.ts:Default', 'stories/Title.stories.ts:Default'], designs: [], files: ['src/ui/Badge.svelte'], changed: { since: 'HEAD~1', files: 2 } })
  })

  test('names, --size and --theme narrow it, and a change they leave out is no problem', async () => {
    expect((await json('HEAD', 'stories/Title.stories.ts')).stories).toEqual(['stories/Title.stories.ts:Default'])
    expect((await json('HEAD', 'src/ui', '--size', 'mobile')).stories).toEqual(['stories/Card.stories.ts:Default', 'stories/Title.stories.ts:Default'])
    expect((await onServer('HEAD', '--size', 'desktop')).code).toBe(2)
    expect(await onServer('HEAD', 'src/ui/Badge.svelte')).toEqual({ code: 0, out: 'Nothing to check: the one file changed since HEAD touches no story or HTML design in src/ui/Badge.svelte.', err: '' })
    // A name it doesn't know is still an error
    expect((await onServer('HEAD', 'src/ui/Nope.svelte')).code).toBe(2)
  })

  test('a change to what the preview file loads checks everything, and says why', async () => {
    await writeFile(join(root, 'src/theme.css'), ':root { --ink: #111; }\n')
    try {
      const { code, out } = await onServer('HEAD')
      expect(code).toBe(1)
      expect(out).toMatch(/^Checked everything, as src\/theme\.css changed since HEAD and the preview file loads it: 11 stories .* and 1 HTML design, in headless .*: 1 file with problems\. /)
    } finally {
      git(env, root, 'checkout', '--', 'src/theme.css')
    }
  })

  /** What a check of the changes since HEAD checked, and the stories and HTML designs it found errors in. */
  const failing = (code: number, out: string) => {
    const report = JSON.parse(out) as CheckReport
    const hasErrors = ({ problems }: { problems: { level: string }[] }) => problems.some((problem) => problem.level === 'error')
    const failed = [...report.stories.filter(hasErrors).map((each) => each.story), ...report.designs.filter(hasErrors).map((each) => each.file)]
    return { code, all: report.changed?.all?.file, checked: [...report.stories.map((each) => each.story), ...report.designs.map((each) => each.file)], failed }
  }
  /** Puts the files back as they were committed, once the watcher has seen them change. */
  const restore = async () => {
    await Bun.sleep(100)
    git(env, root, 'checkout', '--', '.')
    git(env, root, 'clean', '-fdq')
    await Bun.sleep(300)
  }

  // Each a change that broke a story while `--changed HEAD` passed, in the review of #26
  const BREAKS: { change: string; make: () => Promise<unknown>; fails: string; all?: string }[] = [
    { change: 'the stylesheet the preview file\'s CSS @imports, deleted', make: () => unlink(join(root, 'src/theme.css')), fails: 'stories/Title.stories.ts:Default', all: 'src/theme.css' },
    { change: 'the module the preview file imports, deleted', make: () => unlink(join(root, 'src/setup.ts')), fails: 'stories/Title.stories.ts:Default', all: 'src/setup.ts' },
    { change: "the font the preview file's CSS names, deleted", make: () => unlink(join(root, 'src/fonts/brand.woff2')), fails: 'stories/Title.stories.ts:Default', all: 'src/fonts/brand.woff2' },
    { change: 'a stylesheet that a view imports and another stylesheet @imports', make: () => writeFile(join(root, 'src/ui/shadow.css'), 'article, .badge { background: url(./gone.png); }\n'), fails: 'stories/Card.stories.ts:Default' },
    { change: "a stylesheet that a view's <style> @imports", make: () => writeFile(join(root, 'src/ui/tokens.css'), '.tokens { background: url(./gone.png); }\n'), fails: 'src/ui/Tokens.svelte:AsDesigned' },
    { change: "a stylesheet that a view's <style> @imports, deleted", make: () => unlink(join(root, 'src/ui/tokens.css')), fails: 'src/ui/Tokens.svelte:AsDesigned', all: 'src/ui/tokens.css' },
    { change: 'a stylesheet that only another stylesheet @imports, deleted', make: () => unlink(join(root, 'src/ui/partial.css')), fails: 'src/ui/Panel.svelte:AsDesigned', all: 'src/ui/partial.css' },
    { change: "an image a view's style names, deleted", make: () => unlink(join(root, 'src/ui/hero.png')), fails: 'src/ui/Hero.svelte:AsDesigned', all: 'src/ui/hero.png' },
    { change: 'a file in the public folder, deleted', make: () => unlink(join(root, 'public/logo.svg')), fails: 'src/ui/Logo.svelte:AsDesigned', all: 'public/logo.svg' },
    { change: 'a file that import.meta.glob finds', make: () => writeFile(join(root, 'src/ui/icons/one.svg'), '<img src="/gone.png" alt="" />\n'), fails: 'src/ui/Icons.svelte:AsDesigned' },
    { change: 'a file that import.meta.glob finds, added', make: () => writeFile(join(root, 'src/ui/icons/two.svg'), '<img src="/gone.png" alt="" />\n'), fails: 'src/ui/Icons.svelte:AsDesigned' },
    { change: 'a file new URL() points to, deleted', make: () => unlink(join(root, 'src/ui/asset.png')), fails: 'src/ui/Asset.svelte:AsDesigned', all: 'src/ui/asset.png' },
    { change: 'a stylesheet an HTML design links outside its folder, deleted', make: () => unlink(join(root, 'src/shared/site.css')), fails: 'designs/home/home.html', all: 'src/shared/site.css' },
    { change: "a module that a page's own script imports", make: () => writeFile(join(root, 'src/lib/greet.ts'), "export const greet = (name: string): string => {\n  throw new Error(`No one called ${name}`)\n}\n"), fails: 'pages/greet.html:AsDesigned' },
  ]

  test(
    'each change that breaks a story is checked, with what it touches or everything, and fails',
    async () => {
      git(env, root, 'checkout', '--', '.')
      for (const { change, make, fails, all } of BREAKS) {
        await make()
        await Bun.sleep(300)
        try {
          const { code, out, err } = await run(['--changed', 'HEAD', '--port', new URL(server.url).port, '--json'])
          expect(err).toBe('')
          const found = failing(code, out)
          expect({ change, code: found.code, all: found.all, checked: found.checked.includes(fails), failed: found.failed.includes(fails) }).toEqual({ change, code: 1, all, checked: true, failed: true })
        } finally {
          await restore()
        }
      }
    },
    BREAKS.length * 30_000,
  )

  test(
    'a module that a build config imports, on a Melzin started for the check, which reads the config again',
    async () => {
      git(env, root, 'checkout', '--', '.')
      await writeFile(join(root, 'postcss/local.js'), "throw new Error('No PostCSS today')\n")
      try {
        // In a process of its own, as a hook runs it: this one has loaded the config already
        const checked = spawnSync(RUNTIME, [BIN, 'check', '--changed', 'HEAD', '--json'], { cwd: root, encoding: 'utf8', timeout: BIN_TIMEOUT, env: { ...process.env, ...env } })
        const found = failing(checked.status ?? -1, checked.stdout)
        // Every story's CSS goes through PostCSS, and so does the stylesheet in src/ that the HTML design links. The
        // pages that are views link only their own, which are served as they are.
        const stories = STORY_FILES.filter((file) => !file.startsWith('pages/')).map((file) => `${file}:${file.endsWith('.stories.ts') ? 'Default' : 'AsDesigned'}`)
        expect({ code: found.code, all: found.all, failed: found.failed }).toEqual({ code: 1, all: 'postcss/local.js', failed: [...stories, 'designs/home/home.html'] })
      } finally {
        await restore()
      }
    },
    BIN_TIMEOUT,
  )

  test("on a Melzin older than this command, which can't say what a change touches: it says to restart it", async () => {
    const proxy = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch(request) {
        const { pathname } = new URL(request.url)
        return pathname === CHANGED_PATH ? new Response('Not Found', { status: 404 }) : fetch(new URL(pathname, server.url), request)
      },
    })
    git(env, root, 'checkout', '--', '.')
    await writeFile(join(root, 'src/lib/text.ts'), 'export const shout = (text: string): string => `${text.toUpperCase()}!`\n')
    try {
      const older = await run(['--changed', 'HEAD', '--port', String(proxy.port)])
      expect(older).toEqual({ code: 2, out: '', err: expect.stringMatching(/^melzin check: the Melzin at http:\/\/127\.0\.0\.1:\d+\/ is older than this command: restart it$/) })
    } finally {
      await proxy.stop(true)
      git(env, root, 'checkout', '--', '.')
    }
  })

  test("a ref git doesn't know, or no repository: it can't check as asked", async () => {
    expect(await run(['--changed', 'nope'])).toEqual({ code: 2, out: '', err: `melzin check: there's no commit nope in the git repository at ${root}` })
    expect((await run(['--changed', ' '])).err).toContain('--changed takes a git ref, like --changed HEAD or --changed main')
    const plain = await makeProject({ 'src/Title.svelte': '<h1>Pizza</h1>\n' })
    try {
      expect(await run(['--changed', 'HEAD'], plain)).toEqual({ code: 2, out: '', err: `melzin check: --changed needs a git repository, and ${plain} isn't in one` })
    } finally {
      await rm(plain, { recursive: true, force: true })
    }
  })

  test(
    'as a pre-commit hook, through the bin on a Melzin started for it: a commit that breaks a story is refused',
    async () => {
      const hook = join(root, '.git', 'hooks', 'pre-commit')
      await writeFile(hook, `#!/bin/sh\nexec "${RUNTIME}" "${BIN}" check --changed HEAD\n`, { mode: 0o755 })
      git(env, root, 'checkout', '--', '.')
      // The title throws, and the card shows the title
      await writeFile(join(root, 'src/ui/Title.svelte'), "<script lang=\"ts\">\n  import { shout } from '$lib/text.ts'\n  const words: string[] = undefined as never\n</script>\n\n<h1>{shout(words.join(' '))}</h1>\n")
      const commit = (message: string) => spawnSync('git', ['commit', '-qam', message], { cwd: root, encoding: 'utf8', timeout: BIN_TIMEOUT, env: { ...process.env, ...env } })
      const refused = commit('Break the title')
      expect(refused.status).toBe(1)
      // A hook's output goes to git's stderr
      const report = refused.stderr.replace(/\s+/g, ' ')
      expect(report).toMatch(/^Checked what the one file changed since HEAD touches: 2 stories \(2 frames: mobile\), in headless .*, on a Melzin started for the check: 2 stories with problems\. /)
      expect(refused.stderr).toContain('\n\nstories/Title.stories.ts:Default\n  error  threw while rendering: TypeError:')
      expect(git(env, root, 'log', '--format=%s')).toBe('Two\nOne\n')
      git(env, root, 'checkout', '--', 'src/ui/Title.svelte')
      await writeFile(join(root, 'src/lib/text.ts'), 'export const shout = (text: string): string => `${text.toUpperCase()}!`\n')
      const passed = commit('Shout the title')
      expect(passed.status).toBe(0)
      expect(git(env, root, 'log', '--format=%s')).toBe('Shout the title\nTwo\nOne\n')
    },
    2 * BIN_TIMEOUT,
  )
})

describe.skipIf(BROWSER_PATH === undefined)('melzin check --changed, in a workspace', () => {
  let home: string
  let env: Record<string, string>
  let repo: string
  let app: string
  /** Checks the changes since HEAD in a process of its own, as a hook does: a Melzin running already wouldn't see what's outside its root change. */
  const check = () => {
    const checked = spawnSync(RUNTIME, [BIN, 'check', '--changed', 'HEAD', '--json'], { cwd: app, encoding: 'utf8', timeout: BIN_TIMEOUT, env: { ...process.env, ...env } })
    const report = JSON.parse(checked.stdout) as CheckReport
    const failed = report.stories.filter((each) => each.problems.some((problem) => problem.level === 'error')).map((each) => each.story)
    return { code: checked.status, all: report.changed?.all ?? null, checked: report.stories.map((each) => each.story), failed }
  }

  beforeAll(async () => {
    home = await realpath(await mkdtemp(join(tmpdir(), 'melzin-home-')))
    env = { ...gitEnv(home), ...(BROWSER_PATH === undefined ? {} : { MELZIN_BROWSER: BROWSER_PATH }) }
    repo = await makeProject({
      'package.json': '{ "name": "workspace", "private": true, "type": "module", "workspaces": ["app", "packages/*"] }\n',
      '.gitignore': 'node_modules/\n',
      'tsconfig.base.json': '{\n  // What the workspace\'s packages share\n  "compilerOptions": { "strict": true },\n}\n',
      'packages/ui/package.json': '{ "name": "@acme/ui", "private": true, "type": "module", "exports": { "./Button.svelte": "./Button.svelte" } }\n',
      'packages/ui/Button.svelte': '<button type="button">Go</button>\n',
      'app/package.json': '{ "name": "app", "private": true, "type": "module" }\n',
      'app/tsconfig.json': '{ "extends": "../tsconfig.base.json" }\n',
      'app/melzin.config.js': "export default {\n  sizes: { tablet: false, desktop: false },\n  views: ['src/Shape.svelte', 'src/Go.svelte'],\n}\n",
      'app/src/types.ts': 'export interface Shape {\n  sides: number\n}\n',
      'app/src/geo.ts': "import { Shape } from './types.ts'\n\nexport const described = (shape: Shape): string => `${shape.sides} sides`\n",
      'app/src/Shape.svelte': "<script lang=\"ts\">\n  import { described } from './geo.ts'\n</script>\n\n<p>{described({ sides: 4 })}</p>\n",
      'app/src/Go.svelte': "<script lang=\"ts\">\n  import Button from '@acme/ui/Button.svelte'\n</script>\n\n<Button />\n",
    })
    // The workspace's package, linked as a package manager links it
    await mkdir(join(repo, 'node_modules', '@acme'), { recursive: true })
    await symlink(join(repo, 'packages', 'ui'), join(repo, 'node_modules', '@acme', 'ui'))
    app = join(repo, 'app')
    git(env, repo, 'init', '-q', '-b', 'main')
    git(env, repo, 'add', '-A')
    git(env, repo, 'commit', '-q', '-m', 'One')
  }, HOOK_TIMEOUT)
  afterAll(async () => {
    for (const folder of [repo, home]) if (folder !== undefined) await rm(folder, { recursive: true, force: true })
  }, HOOK_TIMEOUT)

  test(
    'as committed, its stories pass',
    () => {
      const checked = spawnSync(RUNTIME, [BIN, 'check', '--json'], { cwd: app, encoding: 'utf8', timeout: BIN_TIMEOUT, env: { ...process.env, ...env } })
      expect({ code: checked.status, stories: (JSON.parse(checked.stdout) as CheckReport).summary.stories }).toEqual({ code: 0, stories: 2 })
    },
    BIN_TIMEOUT,
  )

  test(
    'the tsconfig.json that the root\'s extends, above the root, touches everything',
    async () => {
      // Now the import of a type stays when the code runs, and finds nothing
      await writeFile(join(repo, 'tsconfig.base.json'), '{\n  "compilerOptions": { "strict": true, "verbatimModuleSyntax": true },\n}\n')
      try {
        expect(check()).toEqual({
          code: 1,
          all: { file: join(repo, 'tsconfig.base.json'), why: 'tsconfig.json extends it' },
          checked: ['src/Go.svelte:AsDesigned', 'src/Shape.svelte:AsDesigned'],
          failed: ['src/Shape.svelte:AsDesigned'],
        })
      } finally {
        git(env, repo, 'checkout', '--', '.')
      }
    },
    BIN_TIMEOUT,
  )

  test(
    'as a pre-commit hook in a linked worktree, run in the folder of the project: what the commit changes alone',
    async () => {
      const linked = join(home, 'linked')
      git(env, repo, 'worktree', 'add', '-q', '-b', 'linked', linked)
      // Its packages, installed as in the repository's first worktree
      await mkdir(join(linked, 'node_modules', '@acme'), { recursive: true })
      await symlink(await realpath(join(repo, 'node_modules', 'svelte')), join(linked, 'node_modules', 'svelte'))
      await symlink(join(linked, 'packages', 'ui'), join(linked, 'node_modules', '@acme', 'ui'))
      // The repository's hooks are its linked worktrees' too, where git gives them GIT_DIR
      const hook = join(repo, '.git', 'hooks', 'pre-commit')
      await writeFile(hook, `#!/bin/sh\ncd app && exec "${RUNTIME}" "${BIN}" check --changed HEAD\n`, { mode: 0o755 })
      try {
        await writeFile(join(linked, 'app/src/geo.ts'), "import type { Shape } from './types.ts'\n\nexport const described = (shape: Shape): string => {\n  throw new Error(`no ${shape.sides} sides`)\n}\n")
        const refused = spawnSync('git', ['commit', '-qam', 'Break the shape'], { cwd: linked, encoding: 'utf8', timeout: BIN_TIMEOUT, env: { ...process.env, ...env } })
        expect(refused.status).toBe(1)
        expect(refused.stderr.replace(/\s+/g, ' ')).toMatch(/^Checked what the one file changed since HEAD touches: 1 story \(1 frame: mobile\), in headless .*: 1 story with problems\. /)
        expect(refused.stderr).toContain('\n\nsrc/Shape.svelte:AsDesigned\n  error  threw while rendering: Error: no 4 sides')
      } finally {
        await rm(hook, { force: true })
      }
    },
    BIN_TIMEOUT,
  )

  test(
    "a workspace package's package.json touches the stories that import the package, though the import leads nowhere now",
    async () => {
      await writeFile(join(repo, 'packages/ui/package.json'), '{ "name": "@acme/ui", "private": true, "type": "module", "exports": { "./Button.svelte": "./src/Button.svelte" } }\n')
      try {
        expect(check()).toEqual({ code: 1, all: null, checked: ['src/Go.svelte:AsDesigned'], failed: ['src/Go.svelte:AsDesigned'] })
      } finally {
        git(env, repo, 'checkout', '--', '.')
      }
    },
    BIN_TIMEOUT,
  )
})

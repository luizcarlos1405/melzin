// The plugin in ESLint, with eslint-plugin-svelte's own config: as a project runs it, on the fixture's
// files, and on components written here. They're all JavaScript, since typescript-eslint doesn't run
// beside this package's TypeScript 7: the poll lints TypeScript ones.

import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { ESLint, type Linter } from 'eslint'
import { defineConfig } from 'eslint/config'
import svelte from 'eslint-plugin-svelte'
import melzin from '../src/eslint.ts'
import { VERSION } from '../src/package.ts'

const FIXTURE = join(import.meta.dir, 'fixtures', 'eslint')
const COMMAND = join(dirname(createRequire(import.meta.url).resolve('eslint/package.json')), 'bin', 'eslint.js')
const RUNTIME = Bun.which('node') ?? process.execPath
/** Its stories are beside it, in the fixture. */
const VIEW = 'src/lib/Poll.svelte'
const PAGE = 'src/routes/+page.svelte'
const CONFIG = defineConfig(svelte.configs.recommended, melzin.views(svelte))

/** What ESLint says, as '4:17 melzin/no-clock', or with the message when it isn't a rule's. */
function said(messages: readonly Linter.LintMessage[]): string[] {
  return messages.map(({ line, column, ruleId, message }) => `${line}:${column} ${ruleId ?? message}`)
}

function eslint(config: Linter.Config[], cwd = FIXTURE): ESLint {
  return new ESLint({ cwd, overrideConfigFile: true, overrideConfig: config })
}

/** What ESLint says of a component with this text, saved or not. */
async function lint(file: string, text: string, config = CONFIG): Promise<string[]> {
  const [result] = await eslint(config).lintText(text, { filePath: file })
  return said(result!.messages)
}

test("a project's views get Melzin's findings, and its other components eslint-plugin-svelte's", () => {
  const { stdout, stderr, status } = spawnSync(RUNTIME, [COMMAND, '--format', 'json', 'src'], { cwd: FIXTURE, encoding: 'utf8', timeout: 60_000 })
  expect(stderr).toBe('')
  const results = JSON.parse(stdout) as ESLint.LintResult[]
  expect(Object.fromEntries(results.map(({ filePath, messages }) => [basename(filePath), said(messages)]))).toEqual({
    'Poll.stories.js': [],
    'Poll.svelte': ['4:17 melzin/no-clock', '16:24 melzin/no-location'],
    '+page.svelte': ['7:1 svelte/require-each-key', '10:4 svelte/no-navigation-without-resolve'],
  })
  expect(status).toBe(1)
}, 70_000)

test('a project whose stories are elsewhere names its views', async () => {
  const named = [...svelte.configs.recommended, melzin.views(svelte, ['src/routes/**'])]
  expect(await lint(PAGE, '<p>{Date.now()}</p>', named)).toEqual(['1:5 melzin/no-clock'])
  expect(await lint(VIEW, '<p>{Date.now()}</p>', named)).toEqual([])
})

test('a ! glob leaves components out of the views, in a direction too: of those named, or of those with their stories beside them', async () => {
  const clock = '<p>{Date.now()}</p>'
  const views = (...files: string[]) => [...svelte.configs.recommended, melzin.views(svelte, files)]
  const linted = async (config: Linter.Config[]) => {
    const files = [VIEW, PAGE, 'src/lib/Other.svelte', `explore/bold/${VIEW}`, `explore/bold/${PAGE}`]
    const views = await Promise.all(files.map(async (file) => ((await lint(file, clock, config)).includes('1:5 melzin/no-clock') ? [file] : [])))
    return views.flat()
  }
  expect(await linted(views('src/**', '!src/routes/**'))).toEqual([VIEW, 'src/lib/Other.svelte', `explore/bold/${VIEW}`])
  expect(await linted(views('src/**', '!src/routes/**', '!explore/**'))).toEqual([VIEW, 'src/lib/Other.svelte'])
  expect(await linted(views('!explore/**'))).toEqual([VIEW])
  expect(await linted(views('!src/lib/**'))).toEqual([])
})

test('a component in a direction is a view when the one it stands in for is', async () => {
  const clock = '<p>{Date.now()}</p>'
  const named = [...svelte.configs.recommended, melzin.views(svelte, ['src/routes/**'])]
  const bold = (file: string) => `explore/bold/${file}`
  expect(await lint(bold(VIEW), clock)).toEqual(['1:5 melzin/no-clock'])
  expect(await lint(bold(PAGE), clock)).toEqual([])
  expect(await lint(bold(PAGE), clock, named)).toEqual(['1:5 melzin/no-clock'])
  expect(await lint(bold(VIEW), clock, named)).toEqual([])
  // In a project that is itself in a folder named explore, with its config at its root
  const project = await mkdtemp(join(tmpdir(), 'melzin-eslint-'))
  try {
    const root = join(project, 'explore', 'app')
    await mkdir(join(root, 'src'), { recursive: true })
    await symlink(join(import.meta.dir, '..', 'node_modules'), join(root, 'node_modules'))
    for (const file of ['melzin.config.js', 'src/Poll.stories.js']) await writeFile(join(root, file), '')
    const ofRoot = async (file: string) => said((await eslint(CONFIG, root).lintText(clock, { filePath: file }))[0]!.messages)
    expect(await ofRoot(bold('src/Poll.svelte'))).toEqual(['1:5 melzin/no-clock'])
    // A folder of the app's own that's named explore holds no directions, though it has the stories' name beside it
    expect(await ofRoot(`src/${bold('Poll.svelte')}`)).toEqual([])
  } finally {
    await rm(project, { recursive: true, force: true })
  }
})

test("a view's findings are in the text ESLint has, which an editor hasn't saved", async () => {
  expect(await lint(VIEW, '<p>{Date.now()}</p>\n\n<p>{Math.random()}</p>')).toEqual(['1:5 melzin/no-clock', '3:5 melzin/no-random'])
})

test("what's wrong with a view that doesn't parse is ESLint's to say", async () => {
  expect(await lint(VIEW, '<p>{Date.now(}</p>')).toEqual([expect.stringContaining('1:13 Parsing error: ')])
})

test("when Melzin can't check a view, ESLint's error there says it's Melzin's", async () => {
  const folder = tmpdir() // with no Svelte to read the view with
  const named = defineConfig(svelte.configs.recommended, melzin.views(svelte, ['**']))
  const [result] = await eslint(named, folder).lintText('<p>Lunch?</p>', { filePath: 'Poll.svelte' })
  expect(result!.messages.map((each) => each.message)).toEqual([`Preprocessing error: Melzin couldn't check its rules: there's no Svelte in ${folder} or a folder above it`])
})

test("ESLint stops when eslint-plugin-svelte's processor comes after Melzin's, and says where it goes", async () => {
  const before: Linter.Config[] = [melzin.views(svelte), ...svelte.configs.recommended]
  await expect(lint(VIEW, '<p>Lunch?</p>', before)).rejects.toThrow("Put melzin.views(svelte) after all of eslint-plugin-svelte's configs")
})

test("ESLint doesn't call a comment unused when melzin check needs it", async () => {
  const silenced = (rule: string, code: string) => `<script>\n  // eslint-disable-next-line ${rule} -- the stories answer it\n  ${code}\n</script>`
  // melzin check follows the import to a call to the network
  expect(await lint(VIEW, silenced('melzin/no-network', "import { vote } from './votes.js'"))).toEqual([])
  // In a component that a view imports, and that's no view to ESLint
  expect(await lint('src/lib/Votes.svelte', silenced('melzin/no-network', "fetch('/votes')"))).toEqual([])
  expect(await lint(VIEW, silenced('melzin/no-clock', 'const now = 0'))).toEqual(["2:3 Unused eslint-disable directive (no problems were reported from 'melzin/no-clock')."])
})

test("a rule's level can be set for every file, though it's only about views", async () => {
  const warned: Linter.Config[] = [...CONFIG, { plugins: { melzin }, rules: { 'melzin/no-clock': 'warn' } }]
  const [view] = await eslint(warned).lintText('<p>{Date.now()}</p>', { filePath: VIEW })
  expect(view!.warningCount).toBe(1)
  expect(await lint('src/lib/Poll.stories.js', 'export const now = Date.now()', warned)).toEqual([])
})

test("ESLint's cache goes by Melzin's version, so a new one lints every file again", async () => {
  const config = JSON.parse(JSON.stringify(await eslint(CONFIG).calculateConfigForFile(VIEW)))
  expect(config).toMatchObject({ plugins: expect.arrayContaining([`melzin:melzin@${VERSION}`]), processor: `melzin/views@${VERSION}` })
})

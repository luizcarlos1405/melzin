// The folder Melzin keeps what it makes for a project in (cache.ts): one for each project, also when their
// node_modules is one folder, as when a git worktree links to its checkout's. On two servers, that the second
// leaves the Vite cache that the first one runs on as it is.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { cacheFolder } from '../src/cache.ts'
import { shotsFolder } from '../src/commands/shot-path.ts'
import { startServer, type MelzinServer } from '../src/server.ts'
import { HOOK_TIMEOUT, TEST_TIMEOUT, eventually, makeProject } from './helpers.ts'

setDefaultTimeout(TEST_TIMEOUT)

const PROJECT = {
  'src/Note.svelte': '<script>let { text } = $props()</script>\n<p>{text}</p>\n',
  'src/Note.stories.js': "import Note from './Note.svelte'\nexport default { component: Note, args: { text: 'Hi' } }\nexport const Typical = {}\n",
}

/** A project in a folder of another, with its files, whose node_modules is a link to the other's. */
async function worktreeOf(root: string, name: string): Promise<string> {
  const worktree = join(root, '.claude', 'worktrees', name)
  for (const [path, content] of Object.entries({ ...PROJECT, 'package.json': '{ "name": "project", "private": true, "type": "module" }\n' })) {
    await mkdir(dirname(join(worktree, path)), { recursive: true })
    await writeFile(join(worktree, path), content)
  }
  await symlink(join(root, 'node_modules'), join(worktree, 'node_modules'))
  return worktree
}

describe('the folder', () => {
  let root: string
  beforeAll(async () => {
    root = await makeProject(PROJECT)
  })
  afterAll(() => rm(root, { recursive: true, force: true }))

  test("is the project's, in its node_modules, there yet or not", async () => {
    expect(cacheFolder(root)).toBe(join(root, 'node_modules', '.cache', 'melzin'))
    expect(cacheFolder(join(root, 'src'))).toBe(join(root, 'src', 'node_modules', '.cache', 'melzin'))
    expect(cacheFolder(join(root, 'gone'))).toBe(join(root, 'gone', 'node_modules', '.cache', 'melzin'))
    expect(shotsFolder(root)).toBe(join(root, 'node_modules', '.cache', 'melzin', 'shots'))
  })

  test('is one for each project when their node_modules is one, and one for a project by any path to it', async () => {
    const [task, other] = [await worktreeOf(root, 'task'), await worktreeOf(root, 'other')]
    const folders = [root, task, other].map(cacheFolder)
    expect(new Set(folders).size).toBe(3)
    expect(folders[1]).toStartWith(join(task, 'node_modules', '.cache', 'melzin', 'roots', '/'))
    expect(shotsFolder(task)).toBe(join(folders[1]!, 'shots'))
    // The project itself reached through a link: its node_modules is its own
    await symlink(root, join(root, 'link'))
    expect(cacheFolder(join(root, 'link'))).toBe(join(root, 'link', 'node_modules', '.cache', 'melzin'))
    expect(cacheFolder(join(root, 'link', '.claude', 'worktrees', 'task')).slice(-16)).toBe(folders[1]!.slice(-16))
  })
})

test("a worktree's Melzin leaves the cache of the checkout's running one as it is", async () => {
  const root = await makeProject(PROJECT)
  const servers: MelzinServer[] = []
  try {
    const serve = async (at: string) => void servers.push(await startServer({ root: at, port: 0, logLevel: 'silent', browser: null }))
    // What Vite says it made of the packages, once it's done, which can be after the server listens
    const listOf = (at: string) => eventually(() => readFile(join(cacheFolder(at), 'deps', '_metadata.json'), 'utf8'))
    await serve(root)
    const before = await listOf(root)
    const worktree = await worktreeOf(root, 'task')
    await serve(worktree)
    await listOf(worktree)
    expect(await listOf(root)).toBe(before)
  } finally {
    for (const server of servers) await server.close()
    await rm(root, { recursive: true, force: true })
  }
}, HOOK_TIMEOUT)

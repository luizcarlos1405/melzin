// The files that changed since a git ref, for `melzin check --changed`: those that differ between the ref
// and the files as they are now, committed or not, deleted ones included, and the files git doesn't
// track yet, but not those it ignores. A rename is the old file deleted and the new one added. A submodule
// whose commit or files changed is its folder, as is a repository in a folder that git doesn't track
// yet: git doesn't say which of their files changed. The ref is turned into its commit first, as
// `<ref>^{commit}`, which git never reads as one of its options, and only the commit goes on to git diff.
// git finds the repository from the folder it runs in, whatever the environment says
// (REPOSITORY_VARIABLES).

import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { CommandError } from './types.ts'

/**
 * What tells git which repository to work in, and how, which it leaves out itself when it runs a command
 * in another repository (git rev-parse --local-env-vars). A hook gets some: in a linked worktree,
 * GIT_DIR, with which git takes the folder it runs in for the top of the repository, and in a commit
 * of some files, GIT_INDEX_FILE. A project in a folder of the repository finds it from there instead.
 */
const REPOSITORY_VARIABLES = [
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_CONFIG',
  'GIT_CONFIG_PARAMETERS',
  'GIT_CONFIG_COUNT',
  'GIT_OBJECT_DIRECTORY',
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_IMPLICIT_WORK_TREE',
  'GIT_GRAFT_FILE',
  'GIT_INDEX_FILE',
  'GIT_NO_REPLACE_OBJECTS',
  'GIT_REPLACE_REF_BASE',
  'GIT_PREFIX',
  'GIT_SHALLOW_FILE',
  'GIT_COMMON_DIR',
]

export interface Changed {
  /** The repository's top folder: absolute. */
  top: string
  /** The files changed, by their whole paths, each once. */
  files: string[]
}

/** The files changed since `ref`, in the repository that holds `cwd`. A CommandError (exit 2) when there's no git, no repository, or no such ref. */
export async function changedSince(ref: string, cwd: string, env: Readonly<Record<string, string | undefined>>, signal: AbortSignal): Promise<Changed> {
  const run = (args: string[], at = cwd) => git(args, at, env, signal)
  const top = await run(['rev-parse', '--show-toplevel'])
  if (top.code !== 0) throw new CommandError(`--changed needs a git repository, and ${cwd} isn't in one`, 2)
  const root = top.out.trim()
  const commit = await run(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], root)
  let base = commit.out.trim()
  if (commit.code !== 0 || base === '') {
    // Before the first commit, every file is new: they're compared with no files at all
    const anyCommit = await run(['rev-parse', '--verify', '--quiet', 'HEAD'], root)
    if (ref !== 'HEAD' || anyCommit.code === 0) throw new CommandError(`there's no commit ${ref} in the git repository at ${root}`, 2)
    base = (await run(['hash-object', '-t', 'tree', '--stdin'], root)).out.trim()
  }
  const [differ, untracked] = await Promise.all([
    run(['diff', '--name-only', '--no-renames', '--no-ext-diff', '--ignore-submodules=none', '-z', base, '--'], root),
    run(['ls-files', '--others', '--exclude-standard', '-z'], root),
  ])
  for (const { code, err } of [differ, untracked]) if (code !== 0) throw new CommandError(`git couldn't say what changed since ${ref}: ${err.trim()}`, 2)
  const files = [...new Set([...names(differ.out), ...names(untracked.out)])].map((file) => join(root, file))
  return { top: root, files }
}

/** The paths of git's -z output, from the repository's top. */
function names(out: string): string[] {
  return out.split('\0').filter((name) => name !== '')
}

/** Runs git: what it printed and its exit code. A CommandError when there's no git to run. */
function git(args: string[], cwd: string, env: Readonly<Record<string, string | undefined>>, signal: AbortSignal): Promise<{ code: number; out: string; err: string }> {
  return new Promise((resolve, reject) => {
    const own = Object.fromEntries(Object.entries(env).filter(([name]) => !REPOSITORY_VARIABLES.includes(name)))
    const child = spawn('git', args, { cwd, env: { ...own, GIT_OPTIONAL_LOCKS: '0' } as NodeJS.ProcessEnv, signal, stdio: ['ignore', 'pipe', 'pipe'] })
    const out: Buffer[] = []
    const err: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk))
    child.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') reject(new CommandError("--changed needs git, and there's none on the PATH", 2))
      else reject(error)
    })
    child.on('close', (code) => resolve({ code: code ?? 1, out: Buffer.concat(out).toString('utf8'), err: Buffer.concat(err).toString('utf8') }))
  })
}

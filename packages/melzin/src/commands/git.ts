// The files that changed since a git ref, for `melzin check --changed`: those that differ between the ref
// and the files as they are now, committed or not, deleted ones included, and the files git doesn't
// track yet, but not those it ignores. A rename is the old file deleted and the new one added. A submodule
// whose commit or files changed is its folder, as is a repository in a folder that git doesn't track
// yet: git doesn't say which of their files changed. The ref is turned into its commit first, as
// `<ref>^{commit}`, which git never reads as one of its options, and only the commit goes on to git diff.
// git finds the repository from the folder it runs in, whatever the environment says
// (REPOSITORY_VARIABLES).
//
// And for `melzin check --staged`, what a commit made now changes: the files staged, which differ
// between HEAD and the index, and the files on disk that aren't as staged. In a pre-commit hook, the
// index is the one git names (GIT_INDEX_FILE), which `git commit -a` and `git commit <file>` make of
// their own. And which files of a folder that commit has, as those of explore/, where a direction is most
// often tried before git has it, if it ever does.

import { spawn } from 'node:child_process'
import { isAbsolute, join, relative, sep } from 'node:path'
import { CommandError } from './types.ts'

/**
 * What tells git which repository to work in, and how, which it leaves out itself when it runs a command
 * in another repository (git rev-parse --local-env-vars). A hook gets some: in a linked worktree,
 * GIT_DIR, with which git takes the folder it runs in for the top of the repository, and in a commit,
 * GIT_INDEX_FILE. A project in a folder of the repository finds it from there instead, and --staged
 * reads the commit's index from GIT_INDEX_FILE, in the repository it found (stagedChanges).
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

/** What a commit made now changes, and what on disk it doesn't have. */
export interface Staged {
  /** The repository's top folder: absolute. */
  top: string
  /** The files the commit changes, by their whole paths, deleted ones too, each once. */
  files: string[]
  /** The files on disk that aren't as the commit has them, by their whole paths, each once. */
  unstaged: Unstaged[]
}

export interface Unstaged {
  file: string
  /** `changed`: on disk since it was staged, or never staged; `deleted`: from the disk, not from the commit; `new`: a file the commit doesn't have. */
  how: 'changed' | 'deleted' | 'new'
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

/**
 * What a commit made now, in the repository that holds `cwd`, changes: the files that differ between
 * HEAD (before the first commit, no files at all) and the index. And the files on disk that differ
 * from the index, or that it doesn't have, but not those git ignores. A CommandError (exit 2) when
 * there's no git or no repository.
 */
export async function stagedChanges(cwd: string, env: Readonly<Record<string, string | undefined>>, signal: AbortSignal): Promise<Staged> {
  const top = await git(['rev-parse', '--show-toplevel'], cwd, env, signal, {}, '--staged')
  if (top.code !== 0) throw new CommandError(`--staged needs a git repository, and ${cwd} isn't in one`, 2)
  const root = top.out.trim()
  const run = (args: string[]) => git(args, root, env, signal, commitIndex(env), '--staged')
  const head = await run(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'])
  // Before the first commit, every file staged is new
  const base = head.code === 0 && head.out.trim() !== '' ? head.out.trim() : (await run(['hash-object', '-t', 'tree', '--stdin'])).out.trim()
  const [staged, differ, untracked] = await Promise.all([
    run(['diff', '--cached', '--name-only', '--no-renames', '--no-ext-diff', '--ignore-submodules=none', '-z', base, '--']),
    run(['diff', '--name-status', '--no-renames', '--no-ext-diff', '--ignore-submodules=none', '-z', '--']),
    run(['ls-files', '--others', '--exclude-standard', '-z']),
  ])
  for (const { code, err } of [staged, differ, untracked]) if (code !== 0) throw new CommandError(`git couldn't say what's staged: ${err.trim()}`, 2)
  const unstaged = new Map<string, Unstaged['how']>()
  const statuses = names(differ.out)
  // A file added with --intent-to-add is new: a commit leaves it out
  for (let i = 0; i + 1 < statuses.length; i += 2) unstaged.set(statuses[i + 1]!, statuses[i] === 'D' ? 'deleted' : statuses[i] === 'A' ? 'new' : 'changed')
  for (const file of names(untracked.out)) unstaged.set(file, 'new')
  return {
    top: root,
    files: [...new Set(names(staged.out))].map((file) => join(root, file)),
    unstaged: [...unstaged].map(([file, how]) => ({ file: join(root, file), how })),
  }
}

/**
 * The files in `folder` that a commit made now, with these changes `staged`, has, by their whole paths: those
 * git tracks, and not those it ignores, those not added yet, or those only said to be added one day
 * (--intent-to-add). None when the folder isn't in the repository.
 */
export async function committedIn(folder: string, { top, unstaged }: Staged, env: Readonly<Record<string, string | undefined>>, signal: AbortSignal): Promise<string[]> {
  const path = relative(top, folder)
  if (path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path)) return []
  const { code, out, err } = await git(['ls-files', '--cached', '-z', '--', path], top, env, signal, commitIndex(env), '--staged')
  if (code !== 0) throw new CommandError(`git couldn't say what the commit has in ${folder}: ${err.trim()}`, 2)
  const left = new Set(unstaged.filter(({ how }) => how === 'new').map(({ file }) => file))
  return names(out).map((file) => join(top, file)).filter((file) => !left.has(file))
}

/** A hook's index, which git names from the top folder, where it runs the hook, and where git runs here; outside a hook, the repository's own. */
function commitIndex(env: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const index = env.GIT_INDEX_FILE
  return index === undefined || index === '' ? {} : { GIT_INDEX_FILE: index }
}

/** The paths of git's -z output, from the repository's top. */
function names(out: string): string[] {
  return out.split('\0').filter((name) => name !== '')
}

/**
 * Runs git: what it printed and its exit code. A CommandError when there's no git to run, which says
 * the option that needs it. `set`: what git is told of its repository after all, as a hook's index.
 */
function git(
  args: string[],
  cwd: string,
  env: Readonly<Record<string, string | undefined>>,
  signal: AbortSignal,
  set: Readonly<Record<string, string>> = {},
  option = '--changed',
): Promise<{ code: number; out: string; err: string }> {
  return new Promise((done, reject) => {
    const own = Object.fromEntries(Object.entries(env).filter(([name]) => !REPOSITORY_VARIABLES.includes(name)))
    const child = spawn('git', args, { cwd, env: { ...own, ...set, GIT_OPTIONAL_LOCKS: '0' } as NodeJS.ProcessEnv, signal, stdio: ['ignore', 'pipe', 'pipe'] })
    const out: Buffer[] = []
    const err: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk))
    child.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') reject(new CommandError(`${option} needs git, and there's none on the PATH`, 2))
      else reject(error)
    })
    child.on('close', (code) => done({ code: code ?? 1, out: Buffer.concat(out).toString('utf8'), err: Buffer.concat(err).toString('utf8') }))
  })
}

// Melzin's agent skills, which `melzin skills install` copies from the package's skills/ folder into
// the folders agents read them from: .claude/skills for Claude Code, and .agents/skills for Codex and
// the others, in the project or in the home folder. Beside each copy, a .melzin-lock.json records the
// Melzin that wrote it and the sha256 of each file it wrote, so the next install can tell a copy
// nobody changed, which it updates, from one someone did, which it keeps. `decide` makes that call
// from the hashes alone, and the functions after it read and write the files.

import { createHash } from 'node:crypto'
import { cp, lstat, mkdir, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { PACKAGE_ROOT, VERSION } from './package.ts'

/** The skills the package ships: a folder each, with its SKILL.md and the files it links to. */
export const SKILLS_DIR = join(PACKAGE_ROOT, 'skills')

/** What install leaves beside each SKILL.md: what it wrote, for the next install to compare with. */
export const LOCK_FILE = '.melzin-lock.json'

/** Where each agent reads skills, from the project's root or the home folder. */
export const AGENTS = { claude: '.claude/skills', agents: '.agents/skills' } as const
export type Agent = keyof typeof AGENTS
export const AGENT_NAMES = Object.keys(AGENTS) as Agent[]

/** A skill's files, by their paths in its folder (with / on every system), each with its sha256. */
export type Files = Readonly<Record<string, string>>

/** A copy's lock: the Melzin that installed it, and the files it wrote. */
export interface Lock {
  melzin: string
  files: Files
}

/** A skill's copy as it is: its files, and its lock, if it has one. */
export interface Copy {
  files: Files
  lock?: Lock
}

/**
 * Why install keeps a copy rather than update it: it was changed since it was installed, it has no
 * lock to say whether it was, or a newer Melzin installed it.
 */
export type Kept = 'edited' | 'unrecorded' | 'newer'

/** What install does with a skill's copy. `none` writes a lock when the copy needs one. */
export type Decision = { action: 'install' } | { action: 'update' } | { action: 'none'; lock: boolean } | { action: 'keep'; reason: Kept }

export interface SkillResult {
  skill: string
  agent: Agent
  /** The copy's folder. */
  path: string
  status: 'installed' | 'updated' | 'unchanged' | 'kept' | 'removed' | 'absent'
  /** Why it was kept. */
  reason?: Kept
  /** The version of Melzin that installed a copy kept as newer. */
  by?: string
}

/**
 * What install does with a skill's copy (undefined when there's none), from the hashes of its files as
 * they are, as this Melzin ships them (`bundled`), and as its lock says they were installed. A copy
 * with the same files stays as it is, and gets a lock when it has none, or one that says other files.
 * A copy whose files are still those its lock lists, from this Melzin or an older one, is updated.
 * Otherwise it's kept, unless `force`.
 */
export function decide(copy: Copy | undefined, bundled: Files, version: string, force = false): Decision {
  if (copy === undefined) return { action: 'install' }
  const { files, lock } = copy
  if (sameFiles(files, bundled)) return { action: 'none', lock: lock === undefined || !sameFiles(lock.files, bundled) }
  const reason: Kept | undefined =
    lock === undefined ? 'unrecorded' : !sameFiles(files, lock.files) ? 'edited' : isNewer(lock.melzin, version) ? 'newer' : undefined
  return reason !== undefined && !force ? { action: 'keep', reason } : { action: 'update' }
}

/** Whether two sets of files are the same files, with the same contents. */
export function sameFiles(a: Files, b: Files): boolean {
  const names = Object.keys(a)
  return names.length === Object.keys(b).length && names.every((name) => Object.hasOwn(b, name) && a[name] === b[name])
}

/** Whether version `a` comes after `b`, by major, minor and patch: '0.10.0' after '0.9.1'. */
export function isNewer(a: string, b: string): boolean {
  const parts = (version: string) => version.split('-')[0]!.split('.').map((part) => Number(part) || 0)
  const [pa, pb] = [parts(a), parts(b)]
  for (let at = 0; at < 3; at++) {
    const [x = 0, y = 0] = [pa[at], pb[at]]
    if (x !== y) return x > y
  }
  return false
}

/** Where the skills go, and which: for these agents, under `into`. A test passes the skills and version of another Melzin. */
export interface SkillsOptions {
  /** The folder whose .claude/skills and .agents/skills get the skills: the project's root, or the home folder. */
  into: string
  /** Default: all of them. */
  agents?: readonly Agent[]
  /** Replace a copy install would keep. */
  force?: boolean
  /** The skills to install: this package's own. */
  from?: string
  /** The version of Melzin they come from, as the lock records it: this package's. */
  version?: string
}

/**
 * Copies the skills into each agent's folder, with a lock beside each, and says what it did with each
 * copy: installed, updated, left as it was (unchanged), or kept, and why (see `decide`). A copy whose
 * folder is a link stays one: the folder it points to gets the files.
 */
export async function installSkills(options: SkillsOptions): Promise<SkillResult[]> {
  const { into, agents = AGENT_NAMES, force = false, from = SKILLS_DIR, version = VERSION } = options
  const skills = await bundledSkills(from)
  const bundled = new Map(await Promise.all(skills.map(async (skill) => [skill, await filesOf(join(from, skill))] as const)))
  const results: SkillResult[] = []
  for (const agent of agents) {
    for (const skill of skills) {
      const files = bundled.get(skill)!
      const path = join(into, AGENTS[agent], skill)
      const copy = await readCopy(path)
      const decision = decide(copy, files, version, force)
      if (decision.action === 'keep') {
        const by = decision.reason === 'newer' ? { by: copy!.lock!.melzin } : {}
        results.push({ skill, agent, path, status: 'kept', reason: decision.reason, ...by })
        continue
      }
      if (decision.action === 'none') {
        if (decision.lock) await writeLock(path, files, version)
        results.push({ skill, agent, path, status: 'unchanged' })
        continue
      }
      const folder = copy === undefined ? path : await realpath(path).catch(() => path)
      await rm(folder, { recursive: true, force: true })
      await mkdir(dirname(folder), { recursive: true })
      await cp(join(from, skill), folder, { recursive: true })
      await writeLock(folder, files, version)
      results.push({ skill, agent, path, status: decision.action === 'install' ? 'installed' : 'updated' })
    }
  }
  return results
}

/** Removes the skills from each agent's folder, whatever their copies hold, and says which it found. */
export async function uninstallSkills(options: Pick<SkillsOptions, 'into' | 'agents' | 'from'>): Promise<SkillResult[]> {
  const { into, agents = AGENT_NAMES, from = SKILLS_DIR } = options
  const skills = await bundledSkills(from)
  const results: SkillResult[] = []
  for (const agent of agents) {
    for (const skill of skills) {
      const path = join(into, AGENTS[agent], skill)
      const there = await lstat(path).then(
        () => true,
        () => false,
      )
      // A link is removed, not the folder it points to
      if (there) await rm(path, { recursive: true, force: true })
      results.push({ skill, agent, path, status: there ? 'removed' : 'absent' })
    }
  }
  return results
}

/** The skills in a folder: its folders with a SKILL.md, by name. */
export async function bundledSkills(from: string): Promise<string[]> {
  const entries = await readdir(from, { withFileTypes: true })
  const skills = await Promise.all(
    entries.filter((entry) => entry.isDirectory()).map(async ({ name }) => ((await isFile(join(from, name, 'SKILL.md'))) ? name : undefined)),
  )
  return skills.filter((name) => name !== undefined).sort()
}

/** A skill folder's files but its lock, each with its sha256. */
export async function filesOf(folder: string): Promise<Files> {
  const paths = (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
  const files = await Promise.all(paths.map(async (path) => [path.slice(folder.length + 1).replaceAll('\\', '/'), await hashFile(path)] as const))
  return Object.fromEntries(files.filter(([name]) => name !== LOCK_FILE).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
}

/**
 * A file's sha256, what `sha256sum` prints for it, with its line endings as LF: a checkout that turns
 * them into CRLF, as Git on Windows can, hasn't changed the file.
 */
export async function hashFile(path: string): Promise<string> {
  const text = (await readFile(path, 'latin1')).replaceAll('\r\n', '\n')
  return createHash('sha256').update(text, 'latin1').digest('hex')
}

/** A copy's files and lock, or undefined when there's nothing there. Something there that isn't a folder has a file and no lock. */
async function readCopy(path: string): Promise<Copy | undefined> {
  const found = await stat(path).catch(() => undefined)
  if (found === undefined) return (await lstat(path).catch(() => undefined)) === undefined ? undefined : { files: { '': '' } }
  if (!found.isDirectory()) return { files: { '': await hashFile(path) } }
  const lock = await readLock(path)
  return { files: await filesOf(path), ...(lock === undefined ? {} : { lock }) }
}

/** The lock in a copy's folder, or undefined when it has none, or one that isn't a lock. */
export async function readLock(folder: string): Promise<Lock | undefined> {
  try {
    const lock: unknown = JSON.parse(await readFile(join(folder, LOCK_FILE), 'utf8'))
    if (typeof lock !== 'object' || lock === null) return undefined
    const { melzin, files } = lock as Record<string, unknown>
    const valid = typeof melzin === 'string' && typeof files === 'object' && files !== null && Object.values(files).every((hash) => typeof hash === 'string')
    return valid ? { melzin, files: files as Files } : undefined
  } catch {
    return undefined
  }
}

async function writeLock(folder: string, files: Files, version: string): Promise<void> {
  await writeFile(join(folder, LOCK_FILE), `${JSON.stringify({ melzin: version, files } satisfies Lock, null, 2)}\n`)
}

async function isFile(path: string): Promise<boolean> {
  return (await stat(path).catch(() => undefined))?.isFile() === true
}
